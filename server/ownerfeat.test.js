/* Owner features + assistant: self-registration, photos, reschedule, slot board, AI answers. */
const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  // ---- 1. owner self-registration with OTP ----
  const phone = '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const sent = await api('/api/auth/send-otp', { method: 'POST', body: { phone } });
  const code = sent.data && (sent.data.dev_otp || sent.data.code);
  ok('OTP sent for owner signup', !!code, JSON.stringify(sent.data).slice(0, 120));

  const apply = await api('/api/owner/apply', {
    method: 'POST',
    body: {
      name: 'Test Owner', phone, code, password: 'owner@123', email: 'owner@test.in',
      centre: { name: 'Demo Shine Wash', address: 'Station Road, Kalol', area: 'Station Road', phone,
        hours_open: '09:00', hours_close: '20:00', capacity: 2, about: 'Quick exterior washes' },
    },
  });
  ok('centre created from self-signup', apply.ok && apply.data.centre && apply.data.centre.status === 'pending', JSON.stringify(apply.data).slice(0, 200));
  const st = apply.data.token, centreId = apply.data.centre.id;

  const svcs = (await api('/api/staff/centre', { token: st }));
  ok('default services seeded for the new centre', svcs.ok && (svcs.data.services || []).length === 3, (svcs.data.services || []).length);

  // ---- 2. photo upload ----
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';
  const big = 'data:image/png;base64,' + png.repeat(60);
  const up = await api('/api/staff/photos', { method: 'POST', token: st, body: { data: big } });
  ok('photo uploads and returns a URL', up.ok && (up.data.photos || []).length === 1 && /^\/uploads\//.test(up.data.photos[0]), JSON.stringify(up.data).slice(0, 160));

  // ---- 3. reschedule + slot board on an existing centre ----
  const centreStaff = (await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } })).data;
  const cst = centreStaff.token;
  const cust = (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token;
  const ov = await api('/api/staff/overview', { token: cst });
  const cid = ov.data.centre.id;
  const veh = (await api('/api/vehicles', { token: cust })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  const detail = (await api('/api/centres/' + cid)).data;
  const svc = detail.services[0];

  let bookingId = null, day = null, slot = null;
  for (const d of [today(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
    const slots = (await api(`/api/centres/${cid}/slots?date=${d}&service_id=${svc.id}`)).data.slots || [];
    const free = slots.filter((s) => s.available)[1] || slots.find((s) => s.available);
    if (!free) continue;
    const bk = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: cid, vehicle_id: vehicle.id, service_id: svc.id, date: d, slot_start: free.start } });
    if (!bk.ok) continue;
    await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    bookingId = bk.data.booking.id; day = d; slot = free.start;
    break;
  }
  ok('booking created for reschedule test', !!bookingId);

  const board = await api('/api/staff/slots?date=' + day, { token: cst });
  const takenSlot = (board.data.slots || []).find((s) => s.booked > 0);
  ok('slot board shows booked vs free', board.ok && takenSlot && takenSlot.free >= 0 && (board.data.totals.slots > 5), JSON.stringify(board.data.totals));

  // prefer a slot with spare capacity; test data can pack the day, so try a few
  const candidates = (board.data.slots || []).filter((s) => s.free > 0 && s.start !== slot).sort((a, b) => b.free - a.free);
  let move = { ok: false, data: {} }, movedTo = '';
  for (const cand of candidates.slice(0, 5)) {
    move = await api(`/api/staff/bookings/${bookingId}/reschedule`, {
      method: 'POST', token: cst, body: { date: day, slot_start: cand.start, reason: 'Bay blocked for repair' },
    });
    if (move.ok) { movedTo = cand.start; break; }
  }
  ok('owner moves booking to another slot', move.ok && move.data.booking.slot_start === movedTo, JSON.stringify(move.data).slice(0, 180));

  const notes = await api('/api/notifications', { token: cust });
  const list = Array.isArray(notes.data) ? notes.data : notes.data.notifications;
  ok('customer notified of the move', list.some((n) => /moved/i.test(n.title)));

  // ---- 4. assistant answers from live data ----
  const a1 = await api('/api/assistant', { method: 'POST', body: { message: 'What are the prices?' } });
  ok('assistant answers price question', a1.ok && /₹/.test(a1.data.reply || ''), JSON.stringify(a1.data).slice(0, 200));

  const a2 = await api('/api/assistant', { method: 'POST', body: { message: 'સેન્ટર ક્યાં આવેલું છે?' } });
  ok('assistant answers in Gujarati', a2.ok && /[\u0A80-\u0AFF]/.test(a2.data.reply || ''), JSON.stringify(a2.data).slice(0, 200));

  const a3 = await api('/api/assistant', { method: 'POST', token: cust, body: { message: 'where is my car?' } });
  ok('assistant reads the customer account', a3.ok && /WSH|booking|queue|exterior|interior|cleaning|drying|completed|no active|awaiting/i.test(a3.data.reply || ''), JSON.stringify(a3.data).slice(0, 200));
  ok('assistant reports its mode honestly', ['llm', 'data'].includes(a3.data.mode), a3.data.mode);

  console.log(`\nOWNER+AI RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('RUN FAILED', e); process.exit(1); });
