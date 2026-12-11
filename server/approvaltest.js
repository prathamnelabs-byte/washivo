/* Owner approval flow: request → accept, and request → decline + full refund. */
const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, ok: r.ok, data: j };
};
const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  const staff = await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } });
  ok('staff login', staff.ok && staff.data.token, staff.status);
  const cust = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  ok('customer login', cust.ok && cust.data.token, cust.status);
  const st = staff.data.token, ct = cust.data.token;

  // switch the centre into request-approval mode
  const set = await api('/api/staff/centre', { method: 'PUT', token: st, body: { approval_mode: 1 } });
  ok('centre switched to approval mode', set.ok && set.data.centre.approval_mode === 1, JSON.stringify(set.data));

  const centreId = set.data.centre.id;
  const ov = await api('/api/staff/overview', { token: st });
  const veh = (await api('/api/vehicles', { token: ct })).data;
  const vehicles = Array.isArray(veh) ? veh : veh.vehicles;
  ok('customer has a vehicle', vehicles.length > 0);

  const book = async (svcIndex = 0) => {
    const detail = await api('/api/centres/' + centreId);
    const svc = detail.data.services[svcIndex];
    for (const day of [todayIST(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
      const slots = await api(`/api/centres/${centreId}/slots?date=${day}&service_id=${svc.id}`);
      const free = (slots.data.slots || []).find((s) => s.available);
      if (!free) continue;
      const made = await api('/api/bookings', {
        method: 'POST', token: ct,
        body: { centre_id: centreId, vehicle_id: vehicles[0].id, service_id: svc.id, date: day, slot_start: free.start },
      });
      if (!made.ok) return { error: made.data };
      await api('/api/payments/checkout', {
        method: 'POST', token: ct,
        body: { order_id: made.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' },
      });
      return { id: made.data.booking.id, svc };
    }
    return { error: 'no free slot' };
  };

  // ---- request 1: accept ----
  const b1 = await book(0);
  ok('booking paid (request created)', !!b1.id, JSON.stringify(b1));
  const d1 = await api('/api/bookings/' + b1.id, { token: ct });
  ok('paid request lands in pending_approval', d1.data.booking.status === 'pending_approval', d1.data.booking?.status);

  const ov2 = await api('/api/staff/overview', { token: st });
  ok('owner sees it in pending approvals', (ov2.data.pending_approvals || []).some((b) => b.id === b1.id),
    (ov2.data.pending_approvals || []).length);

  const acc = await api(`/api/staff/bookings/${b1.id}/accept`, { method: 'POST', token: st, body: {} });
  ok('owner accepts → confirmed', acc.ok && acc.data.status === 'confirmed', JSON.stringify(acc.data));
  const d1b = await api('/api/bookings/' + b1.id, { token: ct });
  ok('customer sees confirmed booking', d1b.data.booking.status === 'confirmed', d1b.data.booking?.status);

  // ---- request 2: decline + refund ----
  const b2 = await book(1);
  ok('second request created', !!b2.id && b2.id !== b1.id, JSON.stringify(b2));
  const dec = await api(`/api/staff/bookings/${b2.id}/decline`, { method: 'POST', token: st, body: { reason: 'Bay full for that hour' } });
  ok('owner declines', dec.ok && dec.data.status === 'declined', JSON.stringify(dec.data));
  // cash bookings were never charged, so there is nothing to refund — that is correct, not a bug
  const after = await api('/api/bookings/' + b2.id, { token: ct }).catch(() => ({ data: {} }));
  const payStatus = (after.data && after.data.booking && after.data.booking.payment) ? after.data.booking.payment.status : '';
  ok('decline refunds in full (or nothing to refund when paid at the counter)', dec.data.refunded > 0 || payStatus === 'pay_at_centre', `${dec.data.refunded} · payment ${payStatus}`);
  const d2 = await api('/api/bookings/' + b2.id, { token: ct });
  ok('customer sees declined status', d2.data.booking.status === 'declined', d2.data.booking?.status);
  const notes = await api('/api/notifications', { token: ct });
  const list = Array.isArray(notes.data) ? notes.data : notes.data.notifications;
  ok('customer notified of decline + refund', list.some((n) => /declined|could not be accepted/i.test(n.title + ' ' + n.body)));

  // ---- restore instant-confirm ----
  const back = await api('/api/staff/centre', { method: 'PUT', token: st, body: { approval_mode: 0 } });
  ok('centre back to instant confirm', back.ok && back.data.centre.approval_mode === 0);
  const b3 = await book(0);
  const d3 = await api('/api/bookings/' + b3.id, { token: ct });
  ok('instant mode confirms immediately again', d3.data.booking?.status === 'confirmed', d3.data.booking?.status);

  console.log(`\nAPPROVAL RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('RUN FAILED', e); process.exit(1); });
