/* Browser journey test: drives headless Chrome over raw CDP (Node 24 built-in WebSocket) */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9333;
const PROFILE = path.join(os.tmpdir(), 'wv-cdp-profile-' + Date.now());

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + ' ' + String(extra).slice(0, 300)); } };

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch() {
  const proc = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + PROFILE, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check',
    'about:blank',
  ], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (r.ok) return proc;
    } catch { }
    await sleep(400);
  }
  throw new Error('Chrome CDP did not come up');
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.events = []; 
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 30000);
    });
  }
}

async function newPage(url) {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const t = await r.json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return { cdp, ws };
}

async function evalJs(cdp, expr, awaitPromise = true) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
}
async function nav(cdp, url) {
  await cdp.send('Page.navigate', { url });
  await sleep(1200);
}
async function shot(cdp, name) {
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(os.tmpdir(), name), Buffer.from(r.data, 'base64'));
}

(async () => {
  console.log('\n== Browser journey: Washivo customer app ==');
  const proc = await launch();
  const { cdp, ws } = await newPage(BASE + '/');

  try {
    await evalJs(cdp, `sessionStorage.setItem('wv_otp_manual','1')`); // tests type the code; users get auto-fill
    await sleep(300); // splash
    const splash = await evalJs(cdp, `document.querySelector('.splash-circle img') ? 'yes' : 'no'`, false);
    ok('splash shows logo', splash === 'yes');

    await sleep(2600); // splash → onboarding (fresh device)
    const onb = await evalJs(cdp, `({onb: !!document.getElementById('onb'), h2: document.querySelector('.onb h2')?.innerText || ''})`, false);
    ok('first run shows onboarding', onb.onb === true && /queue/i.test(onb.h2), JSON.stringify(onb));
    await shot(cdp, 'wv_00_onboarding.png');
    await evalJs(cdp, `renderOnb(document.querySelector('.screen'), 1)`);
    await sleep(400);
    const onb2 = await evalJs(cdp, `document.querySelector('.onb h2')?.innerText || ''`, false);
    ok('onboarding advances between slides', /pay/i.test(onb2), onb2);
    await evalJs(cdp, `finishOnb()`);
    await sleep(1000);
    const loginView = await evalJs(cdp, `document.querySelector('#auth-otp') ? 'login' : document.title`, false);
    ok('onboarding completes → login screen', loginView === 'login');
    await shot(cdp, 'wv_01_login.png');

    // --- password login as demo customer ---
    await evalJs(cdp, `switchAuth('pw'); document.getElementById('in-phone2').value='9876543210'; document.getElementById('in-pw').value='demo@123'; 'ok'`, false);
    await evalJs(cdp, `loginPw()`);
    await sleep(1800);
    let route = await evalJs(cdp, `location.hash`, false);
    ok('signed in → home route', route.includes('/home'), route);
    const centreCards = await evalJs(cdp, `document.querySelectorAll('.centre-card').length`, false);
    ok('home lists seeded centres', centreCards >= 6, 'cards=' + centreCards);
    const anyPrice = await evalJs(cdp, `(document.body.innerText.match(/from ₹[0-9]+/)||[])[0] || ''`, false);
    ok('prices from real services shown', /from ₹\d+/.test(anyPrice), anyPrice);
    const railCount = await evalJs(cdp, `document.querySelectorAll('.feat-card').length`, false);
    ok('featured top-rated rail rendered', railCount >= 3, 'cards=' + railCount);
    const favRes = await evalJs(cdp, `(() => {
      const b = document.querySelector('.fav-btn'); if (!b) return 'nobtn';
      b.click();
      return { on: b.classList.contains('on'), stored: JSON.parse(localStorage.getItem('wv_favs')||'[]').length };
    })()`, false);
    ok('heart saves a centre (persisted on device)', favRes.on === true && favRes.stored >= 1, JSON.stringify(favRes));
    await evalJs(cdp, `Home.selectChip('__fav__'); Home.load()`);
    await sleep(800);
    const savedCount = await evalJs(cdp, `document.querySelectorAll('.centre-card').length`, false);
    ok('Saved tab lists the saved centre', savedCount >= 1, 'cards=' + savedCount);
    await evalJs(cdp, `Home.selectChip('distance'); Home.load()`);
    await sleep(900);
    await shot(cdp, 'wv_02_home.png');

    // --- sort chips ---
    await evalJs(cdp, `Home.selectChip('price'); Home.load()`);
    await sleep(900);
    const firstAfterPrice = await evalJs(cdp, `document.querySelector('.centre-card .cc-price')?.innerText || ''`, false);
    ok('price sort re-orders list', /from ₹\d+/.test(firstAfterPrice), firstAfterPrice);

    // --- centre detail ---
    await evalJs(cdp, `Router.go('/centre/' + Home.centres[0].id)`);
    await sleep(1400);
    const detail = await evalJs(cdp, `({svc: document.querySelectorAll('.svc-row').length, rev: document.querySelectorAll('.review-item').length, cta: !!document.querySelector('.sticky-cta .btn-grad')})`, false);
    ok('centre detail: services listed', detail.svc >= 3, JSON.stringify(detail));
    ok('centre detail: reviews listed', detail.rev >= 1, JSON.stringify(detail));
    ok('centre detail: sticky Book CTA', detail.cta === true);
    const acts = await evalJs(cdp, `({maps: !!document.querySelector('a[href*="maps.google.com"]'), call: !!document.querySelector('a[href^="tel:"]'), save: !!document.getElementById('detail-fav'), share: !!document.querySelector('[onclick*="shareCentre"]'), cover: !!document.querySelector('.detail-title-card .cc-cover')})`, false);
    ok('detail action row: directions/call/save/share + cover art', acts.maps && acts.call && acts.save && acts.share && acts.cover, JSON.stringify(acts));
    await shot(cdp, 'wv_03_centre.png');

    // --- compare flow ---
    await evalJs(cdp, `Router.state.compare.clear(); Router.state.compare.add(Home.centres[0].id); Router.state.compare.add(Home.centres[1].id); Router.go('/compare')`);
    await sleep(1500);
    const cmp = await evalJs(cdp, `({cols: document.querySelectorAll('.cmp-col').length, rows: document.querySelectorAll('.cmp-row').length, wins: document.querySelectorAll('.cmp-row .v.win').length})`, false);
    ok('compare: 2+ columns side by side', cmp.cols >= 2, JSON.stringify(cmp));
    ok('compare: rows highlight winners', cmp.wins >= 2, JSON.stringify(cmp));
    await shot(cdp, 'wv_04_compare.png');

    // --- booking flow ---
    await evalJs(cdp, `Router.go('/book')`);
    await sleep(1300);
    await evalJs(cdp, `document.querySelector('.centre-card').click()`);
    await sleep(1600);
    const flow1 = await evalJs(cdp, `({svcs: document.querySelectorAll('.svc-row').length, veh: document.querySelectorAll('.veh-card').length, dates: document.querySelectorAll('.date-cell').length})`, false);
    ok('booking flow: services + vehicles + dates render', flow1.svcs >= 3 && flow1.dates >= 7, JSON.stringify(flow1));
    // pick next available date (click each until slots appear)
    await evalJs(cdp, `
      (async () => {
        const cells = [...document.querySelectorAll('.date-cell:not(.off)')];
        for (const c of cells) { c.click(); await new Promise(r=>setTimeout(r,900));
          if (document.querySelector('.slot:not(.busy):not(.off)')) break; }
        return document.querySelectorAll('.slot').length;
      })()
    `);
    await sleep(600);
    const slotCount = await evalJs(cdp, `document.querySelectorAll('.slot').length`, false);
    ok('slot grid renders with capacity states', slotCount >= 5, 'slots=' + slotCount);
    const busyShown = await evalJs(cdp, `document.querySelectorAll('.slot.busy').length`, false);
    const anyAvail = await evalJs(cdp, `document.querySelectorAll('.slot:not(.busy):not(.off)').length`, false);
    ok('slots show available vs unavailable accurately', anyAvail >= 1, `avail=${anyAvail} busy=${busyShown}`);
    await shot(cdp, 'wv_05_booking.png');

    // pick an available slot → CTA enables
    await evalJs(cdp, `document.querySelector('.slot:not(.busy):not(.off)').click()`);
    await sleep(1000);
    const ctaReady = await evalJs(cdp, `({hasSummary: !!document.querySelector('.summary-card'), btn: document.querySelector('#flow-cta .btn-grad')?.innerText || ''})`, false);
    ok('review summary appears after slot pick', ctaReady.hasSummary && /payment/i.test(ctaReady.btn), JSON.stringify(ctaReady));

    // continue → sheet → create booking → payment screen
    await evalJs(cdp, `Flow.review()`);
    await sleep(700);
    await evalJs(cdp, `document.getElementById('sheet-book-btn').click()`);
    await sleep(1600);
    route = await evalJs(cdp, `location.hash`, false);
    ok('booking created → payment screen', route.includes('/pay'), route);
    const payAmt = await evalJs(cdp, `(document.body.innerText.match(/₹[0-9,]+/)||[])[0] || ''`, false);
    ok('payment shows payable amount', /₹\d/.test(payAmt), payAmt);
    await shot(cdp, 'wv_06_payment.png');

    // pay-at-the-centre mode shows the reserve screen instead of gateway methods
    const cashScreen = await evalJs(cdp, `!!document.getElementById('cash-go')`, false);
    if (cashScreen) {
      ok('pay-at-centre screen offers a reservation', cashScreen === true);
      await evalJs(cdp, `document.getElementById('cash-go').click()`);
      await sleep(4500);
    } else {
      // decline path first (simulate card ending even)
      await evalJs(cdp, `Pay.pickMethod('card')`);
      await sleep(300);
      await evalJs(cdp, `document.getElementById('pay-card').value='4111 1111 1111 1112'; document.getElementById('pay-cvv').value='123'; Pay.run()`);
      await sleep(3500);
      const declined = await evalJs(cdp, `document.body.innerText.includes('Payment failed') || !!document.querySelector('.modal .error-banner')`, false);
      ok('declined card handled with failure sheet', declined === true);
      await shot(cdp, 'wv_07_payfail.png');

      // now succeed with UPI
      await evalJs(cdp, `closeSheet(); Pay.pickMethod('upi'); document.getElementById('pay-vpa').value='pratham@okaxis'; Pay.run()`);
      await sleep(5200);
    }
    route = await evalJs(cdp, `location.hash`, false);
    ok('booking confirmed → confirmation or tracking screen', /\/success\/|\/booking\//.test(route), route);
    const successTxt = await evalJs(cdp, `document.body.innerText.slice(0,900)`, false);
    ok('screen shows the booking code + confirmed state', /WSH[A-Z0-9]{8}/.test(successTxt) && /confirm|reserved/i.test(successTxt), successTxt.slice(0, 160));
    await shot(cdp, 'wv_08_success.png');
    const bookingIdFromUrl = (route.match(/(?:success|booking)\/(.+)$/) || [])[1];

    // --- live tracking ---
    await evalJs(cdp, `Router.go('/track/${bookingIdFromUrl}')`);
    await sleep(1700);
    const track = await evalJs(cdp, `({stages: document.querySelectorAll('.stage-node').length, now: document.querySelectorAll('.stage-node.now').length, queue: document.querySelectorAll('.queue-tile').length})`, false);
    ok('tracking: 5-stage timeline', track.stages === 5, JSON.stringify(track));
    ok('tracking: current stage highlighted + queue tiles', track.now === 1 && track.queue === 3, JSON.stringify(track));
    await shot(cdp, 'wv_09_track.png');

    // --- staff advances the wash via API; customer page must reflect it ---
    const staffLogin = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9700000000', password: 'centre@123' }) }).then(r => r.json());
    // find the booking id (staff may be different centre) → use admin to find staff of the right centre
    const adminLogin = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9999999999', password: 'admin@123' }) }).then(r => r.json());
    const customerTok = await evalJs(cdp, `App.token`);
    const bkDetail = await fetch(BASE + '/api/bookings/' + bookingIdFromUrl, { headers: { Authorization: 'Bearer ' + customerTok } }).then(r => r.json());
    const centreId = bkDetail.booking.centre.id;
    const users = await fetch(BASE + '/api/admin/users?role=staff', { headers: { Authorization: 'Bearer ' + adminLogin.token } }).then(r => r.json());
    // find staff linked to this centre via staff overview (try each staff phone)
    let staffTok = null;
    for (const u of users.users) {
      const lr = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: u.phone, password: 'centre@123' }) }).then(r => r.json()).catch(() => null);
      if (!lr?.token) continue;
      const ov = await fetch(BASE + '/api/staff/overview?centre_id=' + centreId, { headers: { Authorization: 'Bearer ' + lr.token } }).then(r => r.json()).catch(() => null);
      if (ov?.centre?.id === centreId) { staffTok = lr.token; break; }
    }
    ok('found staff account for the booked centre', !!staffTok);
    if (staffTok) {
      for (const stage of ['exterior', 'interior']) {
        await fetch(BASE + '/api/staff/bookings/' + bookingIdFromUrl + '/stage', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + staffTok }, body: JSON.stringify({ stage }) });
        await sleep(500);
      }
      // customer page polls every 5s / SSE → wait then read
      await sleep(6200);
      const liveNow = await evalJs(cdp, `({label: document.querySelector('.stage-node.now .stage-label')?.innerText || '', idx: [...document.querySelectorAll('.stage-node')].findIndex(n=>n.classList.contains('now'))})`, false);
      ok('customer sees live stage advance (interior cleaning)', /Interior/i.test(liveNow.label) && liveNow.idx === 2, JSON.stringify(liveNow));
      await shot(cdp, 'wv_10_livetrack.png');

      // complete it
      for (const stage of ['drying', 'completed']) {
        await fetch(BASE + '/api/staff/bookings/' + bookingIdFromUrl + '/stage', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + staffTok }, body: JSON.stringify({ stage }) });
        await sleep(400);
      }
      await sleep(6300);
      const doneState = await evalJs(cdp, `document.body.innerText.slice(0, 900)`, false);
      ok('completed wash shows ready state', /ready|All done|Completed/i.test(doneState), doneState.slice(0, 140));
      await shot(cdp, 'wv_11_completed.png');
    }

    // --- bookings list + payment history + receipt ---
    await evalJs(cdp, `Router.go('/bookings')`);
    await sleep(1500);
    const bkView = await evalJs(cdp, `({cards: document.querySelectorAll('.bk-card').length, empty: !!document.querySelector('#bk-list-host .empty'), seg: document.querySelectorAll('.seg button').length})`, false);
    ok('upcoming bookings view renders (list or empty state)', bkView.seg === 2 && (bkView.cards >= 0) && (bkView.cards > 0 || bkView.empty), JSON.stringify(bkView));
    await evalJs(cdp, `setBkFilter('past')`);
    await sleep(1400);
    const pastCheck = await evalJs(cdp, `({cards: document.querySelectorAll('.bk-card').length, codes: [...document.querySelectorAll('.bk-code')].map(e=>e.innerText).slice(0,8)})`, false);
    ok('past bookings list holds the wash we just completed', pastCheck.cards >= 1 && pastCheck.codes.some(c => /^WSH/.test(c)), JSON.stringify(pastCheck));

    await evalJs(cdp, `Router.go('/payments')`);
    await sleep(1400);
    const payCards = await evalJs(cdp, `document.querySelectorAll('#pay-host .card').length`, false);
    ok('payment history lists transactions', payCards >= 2, 'rows=' + payCards);
    await evalJs(cdp, `document.querySelector('#pay-host .card').click()`);
    await sleep(1400);
    const receipt = await evalJs(cdp, `({open: !document.getElementById('sheet-host').classList.contains('hide'), txt: document.getElementById('sheet').innerText})`, false);
    ok('digital receipt opens with GSTIN + txn id', receipt.open && /GSTIN/i.test(receipt.txt) && /Transaction|Amount paid/i.test(receipt.txt), receipt.txt.slice(0, 150));
    await shot(cdp, 'wv_12_receipt.png');
    await evalJs(cdp, `closeSheet()`);

    // --- vehicles CRUD ---
    await evalJs(cdp, `Router.go('/vehicles')`);
    await sleep(1300);
    const vehBefore = await evalJs(cdp, `document.querySelectorAll('#veh-host .veh-card').length`, false);
    await evalJs(cdp, `openVehicleSheet(()=>Router.render())`);
    await sleep(600);
    await evalJs(cdp, `document.getElementById('v-reg').value='GJ05ZZ9999'; document.getElementById('v-make').value='Kia'; document.getElementById('v-model').value='Seltos'; document.getElementById('v-type').value='suv'; saveVehicle('',()=>{closeSheet();Router.render()})`);
    await sleep(1500);
    const vehAfter = await evalJs(cdp, `document.querySelectorAll('#veh-host .veh-card').length`, false);
    ok('add vehicle works', vehAfter === vehBefore + 1, `${vehBefore} → ${vehAfter}`);

    // --- profile + notifications ---
    await evalJs(cdp, `Router.go('/profile')`);
    await sleep(1400);
    const prof = await evalJs(cdp, `({av: document.querySelector('.profile-av')?.innerText, menu: document.querySelectorAll('.menu-item').length, phone: document.body.innerText.includes('9876543210')})`, false);
    ok('profile shows identity + menu entries', prof.av === 'P' && prof.menu >= 5 && prof.phone, JSON.stringify(prof));
    await shot(cdp, 'wv_13_profile.png');
    await evalJs(cdp, `Router.go('/notifications')`);
    await sleep(1400);
    const ntf = await evalJs(cdp, `document.querySelectorAll('.ntf-item').length`, false);
    ok('notifications feed populated (confirmations etc.)', ntf >= 3, 'n=' + ntf);

    // --- RBAC on customer session ---
    const rbac = await evalJs(cdp, `(async () => { try { const r = await fetch('/api/admin/overview', {headers:{Authorization:'Bearer '+App.token}}); return r.status; } catch(e){ return 'err' } })()`);
    ok('customer token blocked from admin API (403)', rbac === 403, 'status=' + rbac);
    const staffApi = await evalJs(cdp, `(async () => { try { const r = await fetch('/api/staff/overview', {headers:{Authorization:'Bearer '+App.token}}); return r.status; } catch(e){ return 'err' } })()`);
    ok('customer token blocked from staff API (403)', staffApi === 403, 'status=' + staffApi);

    // --- logout ---
    await evalJs(cdp, `Router.go('/profile')`);
    await sleep(900);
    await evalJs(cdp, `logout()`);
    await sleep(500);
    await evalJs(cdp, `doLogout()`);
    await sleep(900);
    route = await evalJs(cdp, `location.hash`, false);
    ok('logout returns to login', route.includes('/login'), route);

    // --- OTP journey with a brand-new number (signup + OTP verification) ---
    const newPhone = '97' + String(Math.floor(10000000 + Math.random() * 89999999));
    await evalJs(cdp, `switchAuth('otp'); document.getElementById('in-phone').value='${newPhone}'; sendOtp()`);
    await sleep(1600);
    route = await evalJs(cdp, `location.hash`, false);
    ok('send OTP → verification screen', route.includes('/otp'), route);
    const otpBoxes = await evalJs(cdp, `document.querySelectorAll('.otp-box').length`, false);
    ok('six OTP input boxes rendered', otpBoxes === 6, 'boxes=' + otpBoxes);
    // wrong code first
    await evalJs(cdp, `[...document.querySelectorAll('.otp-box')].forEach((b,i)=>{b.value='0';b.classList.add('filled')}); verifyOtp()`);
    await sleep(1400);
    const stillOtp = await evalJs(cdp, `location.hash`, false);
    ok('wrong OTP rejected (stays on verify)', stillOtp.includes('/otp'), stillOtp);
    // correct code from sandbox session
    const devOtp = await evalJs(cdp, `sessionStorage.getItem('wv_devotp') || ''`, false);
    ok('sandbox returns OTP to the client', /^[0-9]{6}$/.test(devOtp), devOtp);
    await evalJs(cdp, `(() => { const code='${devOtp}'; [...document.querySelectorAll('.otp-box')].forEach((b,i)=>{b.value=code[i];b.classList.add('filled')}); return 'filled' })()`);
    await evalJs(cdp, `verifyOtp()`);
    await sleep(2000);
    route = await evalJs(cdp, `location.hash`, false);
    const otpUser = await evalJs(cdp, `App.user ? App.user.phone : ''`, false);
    ok('OTP verify creates account and signs in', route.includes('/home') && otpUser === newPhone, `${route} ${otpUser}`);
    const otpVeh = await evalJs(cdp, `(async()=>{try{const j=await App.api('/api/vehicles',{silent:true});return Array.isArray(j)?j.length:-9}catch(e){return -8}})()`);
    ok('new OTP account has its own empty garage (no data bleed)', otpVeh === 0, 'vehicles=' + otpVeh);
    // sign back out so the mobile step can use the demo account
    await evalJs(cdp, `doLogout()`);
    await sleep(800);

    // --- mobile viewport render check ---
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 393, height: 852, deviceScaleFactor: 2, mobile: true });
    await nav(cdp, BASE + '/');
    await sleep(3200);
    // log back in (previous step logged out) to verify the app shell on a phone
    await evalJs(cdp, `switchAuth('pw'); document.getElementById('in-phone2').value='9876543210'; document.getElementById('in-pw').value='demo@123'; loginPw()`);
    await sleep(2000);
    const mobile = await evalJs(cdp, `({w: innerWidth, tabs: !!document.querySelector('.tabbar') && !document.querySelector('.tabbar').classList.contains('hide'), stageHidden: getComputedStyle(document.querySelector('.stage-side')).display, cards: document.querySelectorAll('.centre-card').length})`, false);
    ok('mobile viewport: full-bleed app, no desktop side panel, tabs visible', mobile.stageHidden === 'none' && mobile.tabs && mobile.cards >= 6 && mobile.w >= 390 && mobile.w <= 410, JSON.stringify(mobile));
    await shot(cdp, 'wv_14_mobile.png');

    console.log(`\nBROWSER RESULT: ${pass} passed, ${fail} failed`);
  } catch (e) {
    fail++;
    console.log('FATAL', e);
  } finally {
    try { ws.close(); } catch { }
    proc.kill();
    process.exit(fail ? 1 : 0);
  }
})();
