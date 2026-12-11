/* Team (washers), owner name, photos on the customer page, OTP delivery info. */
const BASE = 'http://localhost:4173';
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

  // owner name on the public page
  const det = await api('/api/centres/' + centreId);
  ok('centre page exposes the owner name', det.ok && det.data.owner_name !== undefined, det.data.owner_name);

  // add a worker
  const added = await api('/api/staff/workers', { method: 'POST', token: staff, body: { name: 'Ramesh Solanki', phone: '9876500011', role: 'washer' } });
  ok('worker added to the team', added.ok && added.data.worker.name === 'Ramesh Solanki', JSON.stringify(added.data).slice(0, 140));
  const workerId = added.data.worker.id;

  const list = await api('/api/staff/workers', { token: staff });
  ok('team lists the worker', (list.data.workers || []).some((w) => w.id === workerId), (list.data.workers || []).length);

  // customer sees the team on the centre page
  const det2 = await api('/api/centres/' + centreId);
  ok('customer page lists the team', (det2.data.team || []).some((t) => t.name === 'Ramesh Solanki'), JSON.stringify(det2.data.team).slice(0, 120));

  // assign the worker to a live booking
  const veh = (await api('/api/vehicles', { token: cust })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  const svc = det2.data.services[0];
  let bookingId = null;
  for (const d of [today(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
    const slots = (await api(`/api/centres/${centreId}/slots?date=${d}&service_id=${svc.id}`)).data.slots || [];
    const free = slots.find((s) => s.available);
    if (!free) continue;
    const bk = await api('/api/bookings', { method: 'POST', token: cust, body: { centre_id: centreId, vehicle_id: vehicle.id, service_id: svc.id, date: d, slot_start: free.start } });
    if (!bk.ok) continue;
    await api('/api/payments/checkout', { method: 'POST', token: cust, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    bookingId = bk.data.booking.id; break;
  }
  ok('live booking for worker assignment', !!bookingId);

  const assign = await api(`/api/staff/bookings/${bookingId}/worker`, { method: 'POST', token: staff, body: { worker_id: workerId } });
  ok('worker assigned to the booking', assign.ok && assign.data.worker === 'Ramesh Solanki', JSON.stringify(assign.data));

  const track = await api('/api/bookings/' + bookingId, { token: cust });
  ok('customer tracking names the washer', track.data.track.worker_name === 'Ramesh Solanki', JSON.stringify(track.data.track).slice(0, 160));

  const notes = await api('/api/notifications', { token: cust });
  const listN = Array.isArray(notes.data) ? notes.data : notes.data.notifications;
  ok('customer notified who is washing', listN.some((n) => /washer/i.test(n.title) && /Ramesh/.test(n.body || '')));

  // remove from the team keeps history
  const del = await api('/api/staff/workers/' + workerId, { method: 'DELETE', token: staff });
  ok('worker removed from active team', del.ok);
  const track2 = await api('/api/bookings/' + bookingId, { token: cust });
  ok('past booking still shows who washed it', track2.data.track.worker_name === 'Ramesh Solanki');

  // OTP delivery info (sandbox: onscreen; with a key: sms + masked)
  const phone = '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const otp = await api('/api/auth/send-otp', { method: 'POST', body: { phone } });
  ok('OTP response reports the channel', otp.ok && ['sms', 'onscreen'].includes(otp.data.channel), JSON.stringify(otp.data).slice(0, 120));
  ok('OTP response masks the number', /\+91 \d{2}•+\d{3}/.test(otp.data.masked_phone || ''), otp.data.masked_phone);

  console.log(`\nTEAM+OTP RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('RUN FAILED', e); process.exit(1); });
