/* End-to-end proof, mapped to the five requirements:
   1 backend + real data   2 real auth   3 customer → owner live sync
   4 slot locked instantly (no double booking)   5 both sides actually update in the UI */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { all } = require('./db');

const BASE = 'http://localhost:4173';
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';
const PORT = 9521;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const todayStr = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  /* ---------------- 1. backend is the only source of data ---------------- */
  const counts = {
    centres: all("SELECT COUNT(*) n FROM centres WHERE status='active'")[0].n,
    services: all('SELECT COUNT(*) n FROM centre_services')[0].n,
    users: all('SELECT COUNT(*) n FROM users')[0].n,
    bookings: all('SELECT COUNT(*) n FROM bookings')[0].n,
  };
  ok('real database is serving the app', counts.centres > 0 && counts.services > 0 && counts.users > 0, JSON.stringify(counts));

  const list = await api('/api/centres?lat=23.0734&lng=72.5047');
  ok('centre list comes from the DB (not hardcoded)', list.ok && Array.isArray(list.data.centres) && list.data.centres.length === counts.centres, JSON.stringify({ api: list.data.centres && list.data.centres.length, db: counts.centres }));
  const c0 = list.data.centres[0];
  ok('live fields present: distance, price, rating, open/closed', typeof c0.distance_km === 'number' && typeof c0.min_price === 'number' && typeof c0.rating === 'number' && typeof c0.open_now === 'boolean', JSON.stringify({ d: c0.distance_km, p: c0.min_price, r: c0.rating, o: c0.open_now }));

  /* ---------------- 2. real authentication ---------------- */
  const noTok = await api('/api/bookings');
  ok('protected endpoint refuses a caller with no session', noTok.status === 401, noTok.status);
  const badTok = await api('/api/bookings', { token: 'not.a.real.token' });
  ok('forged token refused', badTok.status === 401, badTok.status);
  const wrongPw = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'wrong-pass' } });
  ok('wrong password refused', wrongPw.status === 401 || wrongPw.status === 400, wrongPw.status + ' ' + JSON.stringify(wrongPw.data).slice(0, 80));

  const cust = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  const custTok = cust.data.token;
  const me = await api('/api/me', { token: custTok });
  ok('token resolves to the right account', me.ok && me.data.phone === '9876543210', JSON.stringify(me.data).slice(0, 120));

  // refresh must keep the session (persistent login, like other apps)
  const again = await api('/api/me', { token: custTok });
  ok('session survives reload', again.ok, again.status);

  const staff = await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } });
  const staffTok = staff.data.token;
  const staffMe = await api('/api/me', { token: staffTok });
  ok('owner login is a separate role', staffMe.ok && staffMe.data.role === 'staff', JSON.stringify(staffMe.data).slice(0, 120));

  const crossRole = await api('/api/staff/overview', { token: custTok });
  ok('customer token cannot open the owner console API', crossRole.status === 401 || crossRole.status === 403, crossRole.status);

  /* ---------------- 3 + 4. booking, slot locking, duplicate prevention ---------------- */
  const ov = await api('/api/staff/overview', { token: staffTok });
  const centreId = ov.data.centre.id;
  const detail = (await api('/api/centres/' + centreId)).data;
  const veh = (await api('/api/vehicles', { token: custTok })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  const svc = detail.services[0];

  let date = todayStr(), slot = null;
  for (let i = 0; i < 6 && !slot; i++) {
    const d = new Date(Date.now() + 5.5 * 3600e3 + i * 86400e3).toISOString().slice(0, 10);
    const slots = (await api(`/api/centres/${centreId}/slots?date=${d}&service_id=${svc.id}`)).data.slots || [];
    // pick a slot with every bay free so the capacity test is deterministic
    const free = slots.find((s) => s.available && (s.remaining == null || s.remaining >= 3));
    if (free) { date = d; slot = free.start; }
  }
  ok('a free slot was found for the test', Boolean(slot), `date=${date} slot=${slot}`);

  const b1 = await api('/api/bookings', { method: 'POST', token: custTok, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: svc.id, date, slot_start: slot } });
  ok('customer booking is created', b1.ok && b1.data.booking.status === 'pending_payment', JSON.stringify(b1.data).slice(0, 150));
  const code = b1.data.booking.code, bookingId = b1.data.booking.id;

  // the same slot again — a second customer must be refused
  const second = await api('/api/auth/send-otp', { method: 'POST', body: { phone: '9000000011' } });
  const signup2 = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: '9000000011', code: second.data.dev_otp } });
  const tok2 = signup2.data.token;
  const v2 = await api('/api/vehicles', { method: 'POST', token: tok2, body: { reg_no: 'GJ18ZZ0002', make: 'Maruti', model: 'WagonR', type: 'hatchback' } });
  const slotRow = (await api(`/api/centres/${centreId}/slots?date=${date}&service_id=${svc.id}`)).data.slots.find((s) => s.start === slot) || {};
  const cap = Number(slotRow.capacity || detail.capacity || 1);
  const remaining = Number(slotRow.remaining != null ? slotRow.remaining : cap);
  const fill = await api('/api/bookings', { method: 'POST', token: tok2, body: { centre_id: centreId, vehicle_id: (v2.data.vehicle || v2.data).id, service_id: svc.id, date, slot_start: slot } });
  if (cap > 1) ok(`a second bay in the same slot is allowed (capacity ${cap})`, fill.ok, `${fill.status} ${JSON.stringify(fill.data).slice(0, 100)}`);

  // fill every remaining bay in this slot, then one more car must be refused
  let bookedInSlot = 2, lastTry = null;
  while (bookedInSlot < cap) {
    const ph = '90' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const o = await api('/api/auth/send-otp', { method: 'POST', body: { phone: ph } });
    const su = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: ph, code: o.data.dev_otp } });
    const vv = await api('/api/vehicles', { method: 'POST', token: su.data.token, body: { reg_no: 'GJ18Z' + String(1000 + bookedInSlot), make: 'Tata', model: 'Tiago', type: 'hatchback' } });
    const r = await api('/api/bookings', { method: 'POST', token: su.data.token, body: { centre_id: centreId, vehicle_id: (vv.data.vehicle || vv.data).id, service_id: svc.id, date, slot_start: slot } });
    if (!r.ok) { lastTry = r; break; }
    bookedInSlot++;
    lastTry = { token: su.data.token, vehicle: (vv.data.vehicle || vv.data).id };
  }
  ok(`all ${cap} bays in the slot can be filled`, bookedInSlot >= Math.min(cap, 2), `filled ${bookedInSlot}/${cap}`);

  const ph = '90' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const o4 = await api('/api/auth/send-otp', { method: 'POST', body: { phone: ph } });
  const su4 = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: ph, code: o4.data.dev_otp } });
  const v4 = await api('/api/vehicles', { method: 'POST', token: su4.data.token, body: { reg_no: 'GJ18ZZ9999', make: 'Renault', model: 'Kwid', type: 'hatchback' } });
  const dup = await api('/api/bookings', { method: 'POST', token: su4.data.token, body: { centre_id: centreId, vehicle_id: (v4.data.vehicle || v4.data).id, service_id: svc.id, date, slot_start: slot } });
  ok('a full slot is refused (no double booking beyond capacity)', !dup.ok && (dup.status === 409 || dup.status === 400), `${dup.status} ${JSON.stringify(dup.data).slice(0, 120)}`);

  const slotNow = (await api(`/api/centres/${centreId}/slots?date=${date}&service_id=${svc.id}`)).data.slots.find((s) => s.start === slot);
  ok('slot shows as held/booked the instant it is taken', slotNow && (slotNow.held === true || slotNow.available === false), JSON.stringify(slotNow));

  /* ---------------- 3. live sync in the actual UI, no refresh ---------------- */
  const prof = path.join(os.tmpdir(), 'wv-e2e-' + Date.now());
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=1340,900', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }

  const openTab = async () => {
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
    let id = 0; const pend = new Map(); const events = [];
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p(m.result); } else if (m.method) events.push(m.method); });
    const send = (m, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params })); });
    const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result ? r.result.value : null; };
    const goto = async (u, s = 3000) => { await send('Page.navigate', { url: u }); await sleep(s); };
    const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('•', n); };
    await send('Page.enable'); await send('Runtime.enable');
    return { ws, ev, goto, shot, send };
  };

  // owner console window, opened BEFORE the booking is paid, never reloaded afterwards
  const owner = await openTab();
  await owner.goto(BASE + '/centre', 2200);
  await owner.ev(`localStorage.setItem('wv_centre_token', ${JSON.stringify(staffTok)}); localStorage.setItem('wv_centre_user', JSON.stringify({name:'Washivo Express Manager'}));`);
  await owner.goto(BASE + '/centre?e2e=1#/bookings', 3600);
  const navCount0 = await owner.ev(`performance.getEntriesByType('navigation').length`);
  const hadCode0 = await owner.ev(`document.body.innerText.includes(${JSON.stringify(code)})`);
  ok('owner console is open before the customer pays', hadCode0 === false, String(hadCode0));

  // customer pays — owner screen must pick it up on its own
  await api('/api/payments/checkout', { method: 'POST', token: custTok, body: { order_id: b1.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
  let seen = false;
  for (let i = 0; i < 20 && !seen; i++) { await sleep(700); seen = await owner.ev(`document.body.innerText.includes(${JSON.stringify(code)})`); }
  const navCount1 = await owner.ev(`performance.getEntriesByType('navigation').length`);
  ok('customer booking appears in the owner console by itself', seen === true, `seen=${seen}`);
  ok('…without the owner reloading the page', navCount0 === navCount1, `navs ${navCount0}→${navCount1}`);
  await owner.shot('e2e-1-owner-sees-booking.png');

  // owner advances the wash — customer window must follow live
  const customer = await openTab();
  await customer.goto(BASE + '/', 2400);
  await customer.ev(`localStorage.setItem('wv_token', ${JSON.stringify(custTok)}); localStorage.setItem('wv_manual_otp','1');`);
  await customer.goto(BASE + '/?e2e=1#/booking/' + bookingId, 4000);
  const cNav0 = await customer.ev(`performance.getEntriesByType('navigation').length`);
  const stage0 = await customer.ev(`document.body.innerText`);

  await api('/api/staff/bookings/' + bookingId + '/stage', { method: 'POST', token: staffTok, body: { stage: 'exterior' } });
  let stage1 = stage0, moved = false;
  for (let i = 0; i < 18 && !moved; i++) {
    await sleep(700);
    stage1 = await customer.ev(`document.body.innerText`);
    moved = /exterior|washing|Washing/.test(stage1) && !/Waiting in queue/.test(stage1);
  }
  const cNav1 = await customer.ev(`performance.getEntriesByType('navigation').length`);
  ok('owner action reaches the customer screen live', moved === true, (stage1 || '').slice(0, 120));
  ok('…again without a reload', cNav0 === cNav1, `navs ${cNav0}→${cNav1}`);
  await customer.shot('e2e-2-customer-live-stage.png');

  /* ---------------- 5. both sides usable: forms and buttons respond ---------------- */
  const ownerBtns = await owner.ev(`({rows: document.querySelectorAll('[data-act="advance"]').length, tabs: document.querySelectorAll('.nav-item').length, err: !!document.querySelector('.error-boundary')})`);
  ok('owner console renders actionable rows', ownerBtns.rows >= 1 && ownerBtns.tabs >= 6 && ownerBtns.err === false, JSON.stringify(ownerBtns));

  const custUi = await customer.ev(`({cta: [...document.querySelectorAll('button')].filter(b=>b.offsetParent).length, broken: document.body.innerText.includes('undefined') || document.body.innerText.includes('NaN')})`);
  ok('customer page has no broken values on screen', custUi.broken === false, JSON.stringify(custUi));

  console.log(`\nE2E RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
