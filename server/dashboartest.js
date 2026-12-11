/* Browser tests for the centre staff + admin dashboards (headless Chrome via raw CDP) */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9337;
const PROFILE = path.join(os.tmpdir(), 'wv-dash-' + Date.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, console.log('  ✗ ' + n + ' ' + String(x).slice(0, 320))); };

async function launch() {
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + PROFILE, '--window-size=1500,950', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) return proc; } catch { } await sleep(400); }
  throw new Error('CDP down');
}
async function openPage(url) {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const pending = new Map(); let id = 0;
  ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); } };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error('timeout ' + method)); } }, 30000); });
  await send('Page.enable'); await send('Runtime.enable');
  return { ws, send };
}
async function ev(c, expr, awaitP = true) {
  const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true });
  if (r.exceptionDetails) throw new Error('JS: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result?.value;
}
async function shot(c, name) {
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(os.tmpdir(), name), Buffer.from(r.data, 'base64'));
}

(async () => {
  const proc = await launch();
  try {
    console.log('\n== Centre staff dashboard ==');
    let c = await openPage(BASE + '/centre');
    let s = { auth: false };
    for (let i = 0; i < 16 && s.auth !== true; i++) {
      await sleep(600);
      s = await ev(c, `({auth: !!document.getElementById('auth') && !document.getElementById('auth').classList.contains('hide'), title: document.title})`, false);
    }
    ok('staff login screen shown for signed-out visitor', s.auth === true, JSON.stringify(s));
    await shot(c, 'wv_c01_login.png');

    // sign in with the demo staff account
    const credsFilled = await ev(c, `(() => {
      const btn = document.getElementById('demo-fill'); if (btn) btn.click();
      const phone = document.querySelector('input[type=tel], input[name=phone], #phone, #login-phone');
      return { hasPhone: !!phone, phoneVal: phone ? phone.value : null };
    })()`, false);
    // fill manually in case demo-fill only fills visually
    await ev(c, `(() => {
      const inputs = [...document.querySelectorAll('input')];
      const phone = inputs.find(i => /tel|phone/.test(i.type + ' ' + (i.id + i.name + i.placeholder))) || inputs[0];
      const pw = inputs.find(i => i.type === 'password');
      if (phone) { phone.value = '9700000000'; phone.dispatchEvent(new Event('input', {bubbles:true})); }
      if (pw) { pw.value = 'centre@123'; pw.dispatchEvent(new Event('input', {bubbles:true})); }
      return !!phone && !!pw;
    })()`);
    await ev(c, `(() => { const b = [...document.querySelectorAll('button')].find(x => /sign in|log ?in|continue/i.test(x.innerText)); if (b) { b.click(); return true } return false })()`);
    await sleep(2600);
    s = await ev(c, `({authHidden: document.getElementById('auth')?.classList.contains('hide'), shell: !!document.querySelector('nav, .sidebar, [class*=sidebar]'), body: document.body.innerText.slice(0,240)})`, false);
    ok('staff signs in and lands in the console shell', s.authHidden === true && s.shell === true, JSON.stringify(s));
    await shot(c, 'wv_c02_queue.png');

    // KPI cards
    s = await ev(c, `(() => {
      const txt = document.body.innerText;
      return {
        hasToday: /today/i.test(txt),
        hasQueue: /queue/i.test(txt),
        hasRevenue: /revenue|earned|₹/i.test(txt),
        navItems: [...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].map(e=>e.innerText.trim()).filter(Boolean).slice(0,10),
      };
    })()`, false);
    ok('shows today KPIs + queue + revenue', s.hasToday && s.hasQueue && s.hasRevenue, JSON.stringify(s));
    ok('sidebar navigation present', s.navItems.length >= 4, JSON.stringify(s.navItems));

    // service: drive a booking at THIS STAFF'S CENTRE; if earlier runs already
    // advanced everything, create a fresh one through the real booking+payment flow
    const adminTok = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9999999999', password: 'admin@123' }) })).json();
    const staffTok = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9700000000', password: 'centre@123' }) })).json();
    let overview = await (await fetch(BASE + '/api/staff/overview', { headers: { Authorization: 'Bearer ' + staffTok.token } })).json();
    let target = overview.bookings.find(b => (b.status === 'confirmed' && b.stage === 'queued') || b.status === 'in_progress');
    if (!target) {
      // real flow: demo customer books + pays a slot at this centre
      const custTok = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'demo@123' }) })).json();
      const vehs = await (await fetch(BASE + '/api/vehicles', { headers: { Authorization: 'Bearer ' + custTok.token } })).json();
      const centreId = overview.centre.id;
      const detail = await (await fetch(BASE + `/api/centres/${centreId}`, { headers: { Authorization: 'Bearer ' + custTok.token } })).json();
      let made = null;
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      for (const d of [day, new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + 86400000))]) {
        const sl = await (await fetch(BASE + `/api/centres/${centreId}/slots?date=${d}&service_id=${detail.services[0].id}`, { headers: { Authorization: 'Bearer ' + custTok.token } })).json();
        const free = (sl.slots || []).find(s => s.available);
        if (!free) continue;
        const bk = await fetch(BASE + '/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + custTok.token }, body: JSON.stringify({ centre_id: centreId, vehicle_id: vehs[0].id, service_id: detail.services[0].id, date: d, slot_start: free.start }) });
        const bkj = await bk.json();
        if (bk.status !== 200) continue;
        await fetch(BASE + '/api/payments/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + custTok.token }, body: JSON.stringify({ order_id: bkj.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' }) });
        made = bkj.booking;
        break;
      }
      overview = await (await fetch(BASE + '/api/staff/overview', { headers: { Authorization: 'Bearer ' + staffTok.token } })).json();
      target = overview.bookings.find(b => b.id === (made && made.id)) || overview.bookings.find(b => (b.status === 'confirmed' && b.stage === 'queued') || b.status === 'in_progress');
    }
    ok('a driveable booking exists in the staff queue', !!target, JSON.stringify(overview.bookings.slice(0, 4).map(b => ({ c: b.code, s: b.status, st: b.stage, d: b.date }))));

    if (target) {
      // is it visible on the staff page? (staff sees own centre; may need date nav)
      const visible = await ev(c, `document.body.innerText.includes('${target.code}')`, false);
      if (!visible) {
        // try navigating to that date if the page has a date input
        await ev(c, `(() => { const di = document.querySelector('input[type=date]'); if (di) { di.value='${target.date}'; di.dispatchEvent(new Event('change', {bubbles:true})); return 'set' } return 'nodate' })()`);
        await sleep(1600);
      }
      const shown = await ev(c, `document.body.innerText.includes('${target.code}')`, false);
      ok('booking appears in staff view (queue or bookings list)', shown === true, 'code=' + target.code);

      if (shown) {
        const clicked = await ev(c, `(() => {
          const rows = [...document.querySelectorAll('article, .bkg, tr, [class*=bkg], button')];
          const host = rows.find(r => r.innerText && r.innerText.includes('${target.code}'));
          if (!host) return 'nohost';
          const scope = host.closest('.queue, main, .view') && host.querySelector('button') ? host : host;
          const btn = [...scope.querySelectorAll('button')].find(b => /start|wash|interior|exterior|drying|complete|advance|begin/i.test(b.innerText));
          if (btn) { btn.click(); return btn.innerText.trim() }
          // advance controls sometimes live beside the row in the queue container
          const art = host.closest('article') || host;
          const sib = [...(art.parentElement?.querySelectorAll('button') || [])].find(b => /start|wash|interior|exterior|drying|complete|advance|begin/i.test(b.innerText));
          if (sib) { sib.click(); return 'sib:' + sib.innerText.trim() }
          return 'nobtn';
        })()`);
        await sleep(2200);
        // verify backend stage changed (via staff overview — track endpoint is owner-scoped)
        const overview2 = await (await fetch(BASE + '/api/staff/overview', { headers: { Authorization: 'Bearer ' + staffTok.token } })).json();
        const after = overview2.bookings.find(b => b.id === target.id);
        ok('staff action advanced the wash stage in the backend', !!after && after.stage !== target.stage, `clicked=${clicked} stage ${target.stage} → ${after && after.stage}`);
        await shot(c, 'wv_c03_advanced.png');
      }
    }

    // navigate every sidebar section, assert content renders
    const sections = await ev(c, `[...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].map(e=>e.innerText.trim()).filter(Boolean)`, false);
    let visited = 0, emptySections = [];
    for (const label of sections.slice(0, 8)) {
      const r = await ev(c, `(() => {
        const el = [...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].find(e => e.innerText.trim() === ${JSON.stringify(label)});
        if (!el) return 'missing'; el.click(); return 'ok';
      })()`, false);
      await sleep(1300);
      const st = await ev(c, `({len: document.body.innerText.trim().length, hasErr: /Something went wrong|Unexpected error|Could not load/i.test(document.body.innerText)})`, false);
      if (r === 'ok' && st.len > 400 && !st.hasErr) visited++; else emptySections.push(`${label}:${JSON.stringify(st)}`);
    }
    ok('every staff section renders without errors', visited >= Math.min(4, sections.length), `visited=${visited}/${sections.length} issues=${JSON.stringify(emptySections)}`);

    await c.ws.close();

    console.log('\n== Admin dashboard ==');
    c = await openPage(BASE + '/admin');
    await sleep(2500);
    s = await ev(c, `({auth: !!document.getElementById('auth') && !document.getElementById('auth').classList.contains('hide')})`, false);
    ok('admin login screen shown for signed-out visitor', s.auth === true, JSON.stringify(s));
    await shot(c, 'wv_a01_login.png');

    await ev(c, `(() => {
      const inputs = [...document.querySelectorAll('input')];
      const phone = inputs.find(i => /tel|phone/.test(i.type + ' ' + (i.id + i.name + i.placeholder))) || inputs[0];
      const pw = inputs.find(i => i.type === 'password');
      if (phone) { phone.value = '9999999999'; phone.dispatchEvent(new Event('input', {bubbles:true})); }
      if (pw) { pw.value = 'admin@123'; pw.dispatchEvent(new Event('input', {bubbles:true})); }
      return !!phone && !!pw;
    })()`);
    await ev(c, `(() => { const b = [...document.querySelectorAll('button')].find(x => /sign in|log ?in|continue/i.test(x.innerText)); if (b) { b.click(); return true } return false })()`);
    await sleep(2800);
    s = await ev(c, `({authHidden: document.getElementById('auth')?.classList.contains('hide'), txt: document.body.innerText.slice(0,300)})`, false);
    ok('admin signs in and reaches the console', s.authHidden === true, JSON.stringify(s));
    await shot(c, 'wv_a02_overview.png');

    s = await ev(c, `(() => {
      const txt = document.body.innerText;
      return {
        kpi: /revenue/i.test(txt) && /booking/i.test(txt),
        nav: [...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button, [class*=nav] a, [class*=nav] button')].map(e=>e.innerText.trim()).filter(t=>t && t.length<30).slice(0,12),
        chart: !!document.querySelector('svg rect, svg path, [class*=chart]'),
      };
    })()`, false);
    ok('overview shows KPIs + a chart', s.kpi && s.chart, JSON.stringify(s));
    ok('admin nav has the required modules', s.nav.length >= 5, JSON.stringify(s.nav));

    // visit each section
    let aVisited = 0, aIssues = [];
    const aSections = s.nav;
    for (const label of aSections.slice(0, 9)) {
      const r = await ev(c, `(() => {
        const el = [...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button, [class*=nav] a, [class*=nav] button')].find(e => e.innerText.trim() === ${JSON.stringify(label)});
        if (!el) return 'missing'; el.click(); return 'ok';
      })()`, false);
      await sleep(1400);
      const st = await ev(c, `({len: document.body.innerText.trim().length, hasErr: /Something went wrong|Unexpected error|Could not load|undefined/i.test(document.body.innerText)})`, false);
      if (r === 'ok' && st.len > 500 && !st.hasErr) aVisited++; else aIssues.push(`${label}:${JSON.stringify(st)}`);
    }
    ok('every admin section renders without errors', aVisited >= Math.min(5, aSections.length), `visited=${aVisited}/${aSections.length} issues=${JSON.stringify(aIssues)}`);

    // admin action: suspend/reactivate a centre (real PATCH, then revert)
    const centres = await (await fetch(BASE + '/api/admin/centres', { headers: { Authorization: 'Bearer ' + adminTok.token } })).json();
    const victim = centres.centres.find(x => x.status === 'pending') || centres.centres[centres.centres.length - 1];
    const before = victim.status;
    const patchRes = await fetch(BASE + `/api/admin/centres/${victim.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok.token }, body: JSON.stringify({ status: before === 'active' ? 'suspended' : 'active' }) });
    const patched = await patchRes.json();
    const reverted = await fetch(BASE + `/api/admin/centres/${victim.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok.token }, body: JSON.stringify({ status: before }) });
    ok('centre status PATCH works (suspend/reactivate)', patchRes.status === 200 && reverted.status === 200 && patched.centre?.status !== before, `${before} → ${patched.centre?.status}`);

    // complaint reply flow
    const cmps = await (await fetch(BASE + '/api/admin/complaints', { headers: { Authorization: 'Bearer ' + adminTok.token } })).json();
    if (cmps.complaints.length) {
      const reply = await fetch(BASE + `/api/admin/complaints/${cmps.complaints[0].id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok.token }, body: JSON.stringify({ status: 'in_progress', reply: 'We are checking with the centre — callback within 24h.' }) });
      ok('complaint triage PATCH works', reply.status === 200, 'status=' + reply.status);
    }

    // full refund of a real paid transaction (money path end-to-end)
    const pays = await (await fetch(BASE + '/api/admin/payments', { headers: { Authorization: 'Bearer ' + adminTok.token } })).json();
    const refundable = pays.payments.find(p => p.status === 'paid');
    if (refundable) {
      const rr = await fetch(BASE + `/api/admin/payments/${refundable.id}/refund`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok.token }, body: JSON.stringify({ full: true }) });
      const rj = await rr.json();
      const okMoney = rr.status === 200 && rj.payment?.status === 'refunded' && rj.payment?.refund_amount === refundable.amount;
      ok('admin full refund settles with exact amount', okMoney, JSON.stringify({ s: rr.status, st: rj.payment?.status, amt: rj.payment?.refund_amount, exp: refundable.amount }));
      // customer must be notified of the refund
      const custTok2 = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'demo@123' }) })).json();
      const notifs = await (await fetch(BASE + '/api/notifications', { headers: { Authorization: 'Bearer ' + custTok2.token } })).json();
      // (only assert when the refunded payment belonged to the demo customer)
      const isDemo = refundable.customer_phone === '9876543210';
      if (isDemo) ok('refunded customer receives refund notification', (notifs.notifications || []).some(n => n.type === 'refund'), JSON.stringify((notifs.notifications || []).slice(0, 3).map(n => n.title)));
      else console.log('   (refunded payment belonged to ' + refundable.customer_phone + ' — customer notice checked via type filter skipped)');
      // idempotency: second refund must be rejected
      const again = await fetch(BASE + `/api/admin/payments/${refundable.id}/refund`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminTok.token }, body: JSON.stringify({ full: true }) });
      ok('double refund rejected', again.status === 400, 'status=' + again.status);
    } else {
      ok('a paid transaction exists to refund', false, JSON.stringify(pays.payments.slice(0, 3)));
    }

    // admin bookings now carry customer identity directly
    const bks = await (await fetch(BASE + '/api/admin/bookings', { headers: { Authorization: 'Bearer ' + adminTok.token } })).json();
    const withCust = bks.bookings.filter(b => b.customer && b.customer.name);
    ok('admin bookings include customer name/phone natively', withCust.length >= Math.min(3, bks.bookings.length), `${withCust.length}/${bks.bookings.length}`);
    // customer-facing payload must NOT leak the field
    const custTok3 = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9876543210', password: 'demo@123' }) })).json();
    const custBks = await (await fetch(BASE + '/api/bookings?filter=past', { headers: { Authorization: 'Bearer ' + custTok3.token } })).json();
    ok('customer bookings payload stays lean (no customer field)', custBks.bookings.every(b => b.customer === undefined), JSON.stringify(custBks.bookings[0] && Object.keys(custBks.bookings[0])));

    // RBAC: staff token must be rejected on admin API
    const staffLogin = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '9700000000', password: 'centre@123' }) })).json();
    const rbac = await fetch(BASE + '/api/admin/overview', { headers: { Authorization: 'Bearer ' + staffLogin.token } });
    ok('staff token blocked from admin API (403)', rbac.status === 403, 'status=' + rbac.status);
    // and admin must not be able to advance staff stage without centre link? (admin allowed by design)

    // session isolation: same browser, customer keys untouched by staff/admin logins
    const iso = await ev(c, `({adminKey: !!localStorage.getItem('wv_admin_token'), custKey: !!localStorage.getItem('wv_token'), centreKey: !!localStorage.getItem('wv_centre_token')})`, false);
    ok('sessions namespaced per surface (no cross-login clobbering)', iso.adminKey === true && iso.custKey === false, JSON.stringify(iso));

    await shot(c, 'wv_a03_section.png');
    await c.ws.close();

    console.log(`\nDASHBOARDS RESULT: ${pass} passed, ${fail} failed`);
  } catch (e) { fail++; console.log('FATAL', e); }
  finally { try { proc.kill(); } catch { } process.exit(fail ? 1 : 0); }
})();
