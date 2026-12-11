/* Capture gallery screenshots of all three surfaces (saved to the project /screenshots) */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9341;
const OUT = path.join(__dirname, '..', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + path.join(os.tmpdir(), 'wv-shot-' + Date.now()), '--window-size=1440,900', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch { } await sleep(400); }

  async function open(url) {
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pend = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
    const send = (m, p = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
    await send('Page.enable'); await send('Runtime.enable');
    return { ws, send, ev: async (expr, aw = true) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: aw, returnByValue: true }); return r.result?.value; },
      shot: async (name, w = 1440, h = 900) => {
        await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: w < 600 });
        await sleep(700);
        const r = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'));
        console.log('  📸', name);
      } };
  }

  // ---- customer (desktop phone-frame view) ----
  let c = await open(BASE + '/');
  await c.ev(`localStorage.setItem('wv_onboarded','1'); 'ok'`, false);
  await sleep(3400);
  await c.shot('01-customer-login.png');
  await c.ev(`switchAuth('pw'); document.getElementById('in-phone2').value='9876543210'; document.getElementById('in-pw').value='demo@123'; loginPw()`);
  await sleep(2400);
  await c.shot('02-customer-home.png');
  await c.ev(`Router.go('/centre/' + Home.centres[0].id)`);
  await sleep(1800);
  await c.shot('03-customer-centre.png');
  await c.ev(`Router.state.compare.clear(); Home.centres.slice(0,3).forEach(x=>Router.state.compare.add(x.id)); Router.go('/compare')`);
  await sleep(1900);
  await c.shot('04-customer-compare.png');
  await c.ev(`Router.go('/book')`);
  await sleep(1700);
  await c.ev(`document.querySelector('.centre-card').click()`);
  await sleep(2000);
  await c.ev(`(async()=>{const cells=[...document.querySelectorAll('.date-cell:not(.off)')];for(const x of cells){x.click();await new Promise(r=>setTimeout(r,800));if(document.querySelector('.slot:not(.busy):not(.off)'))break}})()`);
  await sleep(1200);
  await c.shot('05-customer-booking-slots.png');
  await c.ev(`Router.go('/bookings')`);
  await sleep(1700);
  await c.shot('06-customer-bookings.png');
  // live track: pick any active booking of this user
  const trackId = await c.ev(`(async()=>{
    const r = await App.api('/api/bookings?filter=upcoming');
    let b = r.bookings.find(x=>['confirmed','in_progress'].includes(x.status));
    if (!b) {
      const cs = await App.api('/api/centres?sort=distance');
      const c0 = cs.centres[0];
      const det = await App.api('/api/centres/'+c0.id);
      const veh = (await App.api('/api/vehicles'))[0];
      if (!veh) return '';
      const d = new Date();
      const ds = d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      const ds2 = (()=>{const x=new Date(Date.now()+86400000);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')})();
      for (const day of [ds, ds2]) {
        const sl = await App.api('/api/centres/'+c0.id+'/slots?date='+day+'&service_id='+det.services[0].id);
        const free = sl.slots.find(s=>s.available);
        if (!free) continue;
        const bk = await App.api('/api/bookings',{method:'POST',body:{centre_id:c0.id,vehicle_id:veh.id,service_id:det.services[0].id,date:day,slot_start:free.start}});
        await App.api('/api/payments/checkout',{method:'POST',body:{order_id:bk.payment_order.order_id,method:'upi',vpa:'pratham@okaxis'}});
        b = bk.booking; break;
      }
    }
    return b ? b.id : '';
  })()`);
  if (trackId) { await c.ev(`Router.go('/track/${trackId}')`); await sleep(2400); await c.shot('07-customer-tracking.png'); console.log('  ✓ tracking shot with live booking', trackId.slice(0,12)); }
  else console.log('  (no active booking to track)');
  // mobile view of home
  await c.ev(`Router.go('/home')`);
  await sleep(1600);
  await c.shot('08-customer-mobile-home.png', 393, 852);
  // onboarding capture (fresh-device view)
  await c.ev(`localStorage.removeItem('wv_onboarded'); location.hash='#/welcome'`);
  await sleep(1400);
  await c.shot('15-onboarding.png', 393, 852);

  await c.ws.close();

  // ---- centre dashboard ----
  c = await open(BASE + '/centre');
  await sleep(2400);
  await c.shot('09-centre-login.png');
  await c.ev(`(()=>{const ins=[...document.querySelectorAll('input')];const ph=ins.find(i=>/tel|phone/.test(i.type+' '+(i.id+i.name+i.placeholder)))||ins[0];const pw=ins.find(i=>i.type==='password');if(ph){ph.value='9700000000';ph.dispatchEvent(new Event('input',{bubbles:true}))}if(pw){pw.value='centre@123';pw.dispatchEvent(new Event('input',{bubbles:true}))}return 1})()`);
  await c.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/sign in|log ?in|continue/i.test(x.innerText));if(b)b.click();return 1})()`);
  await sleep(3200);
  await c.shot('10-centre-today-queue.png');
  // visit services section
  await c.ev(`(()=>{const el=[...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].find(e=>/service/i.test(e.innerText));if(el)el.click();return !!el})()`);
  await sleep(1600);
  await c.shot('11-centre-services.png');
  await c.ws.close();

  // ---- admin dashboard ----
  c = await open(BASE + '/admin');
  await sleep(2400);
  await c.ev(`(()=>{const ins=[...document.querySelectorAll('input')];const ph=ins.find(i=>/tel|phone/.test(i.type+' '+(i.id+i.name+i.placeholder)))||ins[0];const pw=ins.find(i=>i.type==='password');if(ph){ph.value='9999999999';ph.dispatchEvent(new Event('input',{bubbles:true}))}if(pw){pw.value='admin@123';pw.dispatchEvent(new Event('input',{bubbles:true}))}return 1})()`);
  await c.ev(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>/sign in|log ?in|continue/i.test(x.innerText));if(b)b.click();return 1})()`);
  await sleep(3400);
  await c.shot('12-admin-overview.png');
  await c.ev(`(()=>{const el=[...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].find(e=>/centre/i.test(e.innerText));if(el)el.click();return !!el})()`);
  await sleep(1700);
  await c.shot('13-admin-centres.png');
  await c.ev(`(()=>{const el=[...document.querySelectorAll('nav a, nav button, .sidebar a, .sidebar button')].find(e=>/transaction|payment/i.test(e.innerText));if(el)el.click();return !!el})()`);
  await sleep(1700);
  await c.shot('14-admin-transactions.png');
  await c.ws.close();

  proc.kill();
  console.log('\nGallery saved to', OUT);
  process.exit(0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
