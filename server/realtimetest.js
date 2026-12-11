/* Real-time, two-way sync: owner ↔ customer, no reloads.
   Opens two tabs (owner console + customer app) and asserts each side reflects the other within seconds. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';
const PORT = 9411;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

function makeClient(ws) {
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } });
  const send = (m, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params })); setTimeout(() => { if (pend.has(i)) { pend.delete(i); rej(new Error('timeout ' + m)); } }, 40000); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value; };
  const goto = async (u, s = 2400) => { await send('Page.navigate', { url: u }); await sleep(s); };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64')); console.log('  •', name); };
  return { send, ev, goto, shot, ws };
}

async function newTarget(size, mobile) {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  const c = makeClient(ws);
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: mobile ? 3 : 2, mobile });
  return c;
}

(async () => {
  const prof = path.join(os.tmpdir(), 'wv-rt-' + Date.now());
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }

  // ---- a fresh centre for this run (no interference from earlier test data) ----
  const adminTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } })).data.token;
  const ownerPhone = '99' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const otpReq = await api('/api/auth/send-otp', { method: 'POST', body: { phone: ownerPhone } });
  const apply = await api('/api/owner/apply', { method: 'POST', body: {
    name: 'RT Owner', phone: ownerPhone, code: otpReq.data.dev_otp, password: 'rt@12345',
    centre: { name: 'RT Test Wash', address: 'Test Road, Kalol', area: 'Test', capacity: 3, hours_open: '08:00', hours_close: '21:00' },
  } });
  const staff = apply.data.token;
  const centreId = apply.data.centre.id;
  // a centre can only go live with services + 2 photos (same rule real owners face)
  const seedPng = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAWklEQVR42u3OMQEAAAgDoC251a3gLwSgOXLVkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkqRPCzZ4AAFXH0eKAAAAAElFTkSuQmCC'.repeat(40);
  for (let i = 0; i < 2; i++) await api('/api/staff/photos', { method: 'POST', token: staff, body: { data: 'data:image/png;base64,' + seedPng } });
  await api('/api/admin/centres/' + centreId, { method: 'PATCH', token: adminTok, body: { verified: true, status: 'active' } });
  const cust = (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token;
  ok('fresh centre created and activated', !!centreId, JSON.stringify(apply.data).slice(0, 120));

  // ---- a live booking to track ----
  const veh = (await api('/api/vehicles', { token: cust })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  const det = (await api('/api/centres/' + centreId)).data;
  let bookingId = null, day = null;
  for (const d of [today(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
    const slots = (await api(`/api/centres/${centreId}/slots?date=${d}&service_id=${det.services[0].id}`)).data.slots || [];
    const free = slots.find((s) => s.available);
    if (!free) continue;
    const bk = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: det.services[0].id, date: d, slot_start: free.start } });
    if (!bk.ok) continue;
    await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    bookingId = bk.data.booking.id; day = d; break;
  }
  ok('live booking prepared', !!bookingId, bookingId);

  // ---- two tabs ----
  const owner = await newTarget([1440, 900], false);
  const client = await newTarget([390, 844], true);

  await owner.goto(BASE + '/centre', 2200);
  await owner.ev(`localStorage.setItem('wv_centre_token', ${JSON.stringify(staff)}); localStorage.setItem('wv_centre_user', JSON.stringify({name:'RT Owner'}));`);
  await owner.goto(BASE + '/centre?rt=1', 3600);

  await client.goto(BASE + '/', 2200);
  await client.ev(`localStorage.setItem('wv_token', ${JSON.stringify(cust)}); localStorage.setItem('wv_user', JSON.stringify({name:'Pratham Ramnani'})); localStorage.setItem('wv_onboarded','1');`);
  await client.goto(BASE + '/?rt=1#/track/' + bookingId, 3200);

  const p0 = await client.ev(`document.querySelector('.wash-progress b')?.innerText || ''`);
  ok('customer tracking shows a wash percentage', /%/.test(p0), p0);

  // ---- OWNER advances the stage → customer updates live ----
  const advanced = await owner.ev(`(()=>{ const b=document.querySelector('[data-act="advance"]'); if(!b) return false; b.click(); return true; })()`);
  ok('owner can advance a stage from the board', advanced);
  // advance OUR booking through the same endpoint the button uses (the board lists many cars)
  const step = await api(`/api/staff/bookings/${bookingId}/stage`, { method: 'POST', token: staff, body: { stage: 'exterior' } });
  ok('owner advanced this booking to exterior wash', step.ok, JSON.stringify(step.data).slice(0, 120));
  let live = false, label = '';
  for (let i = 0; i < 10; i++) {
    await sleep(800);
    const st = await client.ev(`({pct: document.querySelector('.wash-progress b')?.innerText || '', label: document.querySelector('.wash-progress span')?.innerText || ''})`);
    if (st && st.pct && parseInt(st.pct, 10) >= 40) { live = true; label = st.label + ' ' + st.pct; break; }
  }
  ok('customer page updates without reload when the owner updates progress', live, label);
  await client.shot('rt-1-customer-progress.png');

  // ---- OWNER closes a slot → customer slot grid shows it closed, live ----
  // use a date a week out: it is empty, so the capacity guard allows closing it
  const futureDay = (() => { const d = new Date(Date.now() + 6 * 86400e3 + 5.5 * 3600e3); return d.toISOString().slice(0, 10); })();
  const board = await api('/api/staff/slots?date=' + futureDay, { token: staff });
  const emptySlot = (board.data.slots || []).find((s) => s.booked === 0 && !s.blocked);
  ok('owner has an empty slot to close', !!emptySlot, JSON.stringify(board.data.totals));

  await client.goto(BASE + '/?rt=2#/book/' + centreId, 3200);
  await client.ev(`Flow.pickDate('${futureDay}')`);
  await sleep(1800);
  const beforeClosed = await client.ev(`document.querySelectorAll('.slot.blocked').length`);

  const blockResp = await api('/api/staff/slots/block', {
    method: 'POST', token: staff,
    body: { date: futureDay, start_time: emptySlot.start, end_time: emptySlot.end, reason: 'Bay under repair' },
  });
  ok('owner closes a slot', blockResp.ok, JSON.stringify(blockResp.data).slice(0, 140));
  let closedLive = false;
  for (let i = 0; i < 10; i++) {
    await sleep(700);
    const n = await client.ev(`document.querySelectorAll('.slot.blocked').length`);
    if (n > beforeClosed) { closedLive = true; break; }
  }
  ok('customer slot grid shows the closed slot without reload', closedLive);
  await client.shot('rt-2-customer-closed-slot.png');

  // cleanup the block so the demo data stays clean
  const blocks = await api(`/api/staff/slots?date=${futureDay}`, { token: staff });
  for (const b of (blocks.data.blocks || [])) await api('/api/staff/slots/block/' + b.id, { method: 'DELETE', token: staff });

  // ---- CUSTOMER books → owner board updates live ----
  let bk2 = null;
  for (const svc of det.services) {
    for (const d of [day, futureDay, (() => { const x = new Date(Date.now() + 5 * 86400e3 + 5.5 * 3600e3); return x.toISOString().slice(0, 10); })()]) {
      const slots2 = (await api(`/api/centres/${centreId}/slots?date=${d}&service_id=${svc.id}`)).data.slots || [];
      const free2 = slots2.find((s) => s.available);
      if (!free2) continue;
      const attempt = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: svc.id, date: d, slot_start: free2.start } });
      if (!attempt.ok) continue;
      await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: attempt.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
      bk2 = attempt; break;
    }
    if (bk2) break;
  }
  if (!bk2) { ok('a second booking could be created', false, 'no free slot anywhere'); process.exit(1); }
  let ownerSaw = false;
  for (let i = 0; i < 10; i++) {
    await sleep(800);
    const t = await owner.ev(`document.body.innerText`);
    if (t && t.includes(bk2.data.booking.code)) { ownerSaw = true; break; }
  }
  ok('new customer booking appears on the owner board without reload', ownerSaw, bk2.data.booking.code);
  await owner.shot('rt-3-owner-new-booking.png');

  // ---- OWNER adds a photo → customer centre page shows it live ----
  await client.goto(BASE + '/?rt=3#/centre/' + centreId, 3000);
  const photosBefore = await client.ev(`document.querySelectorAll('.photo-strip img').length`);
  // the centre may already hold the maximum of 8 photos from earlier runs
  const centreNow = await api('/api/centres/' + centreId);
  if ((centreNow.data.photos || []).length >= 8) {
    await api('/api/staff/photos', { method: 'DELETE', token: staff, body: { url: centreNow.data.photos[0] } });
    await sleep(400);
  }
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAWklEQVR42u3OMQEAAAgDoC251a3gLwSgOXLVkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkqRPCzZ4AAFXH0eKAAAAAElFTkSuQmCC';
  const up = await api('/api/staff/photos', { method: 'POST', token: staff, body: { data: 'data:image/png;base64,' + png.repeat(40) } });
  ok('owner uploads a shop photo', up.ok, JSON.stringify(up.data).slice(0, 100));
  let photoLive = false;
  for (let i = 0; i < 8; i++) {
    await sleep(800);
    const n = await client.ev(`document.querySelectorAll('.photo-strip img').length`);
    if (n > photosBefore) { photoLive = true; break; }
  }
  ok('customer centre page shows the new photo live', photoLive);
  await client.shot('rt-4-customer-photo.png');

  // park the throwaway centre so it never shows to real customers
  await api('/api/admin/centres/' + centreId, { method: 'PATCH', token: adminTok, body: { status: 'suspended' } });

  console.log(`\nREALTIME RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
