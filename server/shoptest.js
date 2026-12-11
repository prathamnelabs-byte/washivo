/* Shop mode: verify the phone screen and its one-tap actions, then capture it. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';
const PORT = 9481;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  const staff = (await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } })).data.token;
  const cust = (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token;
  const ov = await api('/api/staff/overview', { token: staff });
  const centreId = ov.data.centre.id;

  // make sure the shop has work on the board: one car in the queue, one in the bay
  const detail = (await api('/api/centres/' + centreId)).data;
  const veh = (await api('/api/vehicles', { token: cust })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  const team = (await api('/api/staff/workers', { token: staff })).data.workers || [];
  const created = [];
  for (const svc of detail.services.slice(0, 2)) {
    let done = false;
    for (const d of [today(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
      const slots = (await api(`/api/centres/${centreId}/slots?date=${d}&service_id=${svc.id}`)).data.slots || [];
      const free = slots.find((s) => s.available);
      if (!free) continue;
      const bk = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: svc.id, date: d, slot_start: free.start } });
      if (!bk.ok) continue;
      await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
      created.push(bk.data.booking.id);
      done = true; break;
    }
    if (done) break;
  }
  // second car, parked in the bay with a washer
  for (const svc of detail.services.slice(1, 3)) {
    const slots = (await api(`/api/centres/${centreId}/slots?date=${today()}&service_id=${svc.id}`)).data.slots || [];
    const free = slots.filter((s) => s.available)[1] || slots.find((s) => s.available);
    if (!free) continue;
    const bk = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: svc.id, date: today(), slot_start: free.start } });
    if (!bk.ok) continue;
    await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    created.push(bk.data.booking.id);
    if (team[0]) await api(`/api/staff/bookings/${bk.data.booking.id}/worker`, { method: 'POST', token: staff, body: { worker_id: team[0].id } });
    await api(`/api/staff/bookings/${bk.data.booking.id}/stage`, { method: 'POST', token: staff, body: { stage: 'exterior' } });
    break;
  }
  console.log('board prepared:', created.length, 'bookings');

  const prof = path.join(os.tmpdir(), 'wv-shop-' + Date.now());
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p(m.result); } });
  const send = (m, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value; };
  const goto = async (u, s = 3000) => { await send('Page.navigate', { url: u }); await sleep(s); };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('•', n); };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

  await goto(BASE + '/centre', 2400);
  await ev(`localStorage.setItem('wv_centre_token', ${JSON.stringify(staff)}); localStorage.setItem('wv_centre_user', JSON.stringify({name:'Washivo Express Manager'}));`);
  await goto(BASE + '/centre?shop=1#/shop', 3800);

  const view = await ev(`({
    hash: location.hash,
    hero: !!document.querySelector('.shop-hero'),
    cars: document.querySelectorAll('.shop-car').length,
    big: document.querySelectorAll('.shop-next').length,
    slots: document.querySelectorAll('.shop-slot').length,
    overflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2
  })`);
  ok('shop screen opens first', view.hero && (view.hash === '#/shop' || view.hash === ''), JSON.stringify(view));
  ok('cars show with one big action each', view.cars >= 1 && view.big >= 1, JSON.stringify(view));
  ok('free slots visible', view.slots >= 1, JSON.stringify(view));
  ok('no sideways scroll on a phone', view.overflow, JSON.stringify(view));
  await shot('shop-1-phone.png');

  // one tap on "Start wash"/"Next" must move the car forward
  const before = await ev(`document.querySelector('.shop-car.bay .sc-stage')?.innerText || ''`);
  await ev(`(()=>{ const b=document.querySelector('.shop-car.bay .shop-next') || document.querySelector('.shop-next'); b && b.click(); return true; })()`);
  await sleep(2600);
  const after = await ev(`({stage: document.querySelector('.shop-car.bay .sc-stage')?.innerText || document.querySelector('.sc-stage')?.innerText || '', toast: document.body.innerText.includes('updated')})`);
  ok('big button moves the wash forward', after.stage && after.stage !== before, `${before} → ${after.stage}`);
  await shot('shop-2-phone-next.png');

  // desktop view too
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await goto(BASE + '/centre?shop=2', 3200);
  await shot('shop-3-desktop.png');

  console.log(`\nSHOP MODE RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
