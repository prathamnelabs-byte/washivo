/* Washivo end-to-end API smoke test — exercises the real flows over HTTP */
const BASE = 'http://localhost:4173';
/* IST dates — the platform runs on Asia/Kolkata; toISOString() gives UTC which
   flips to 'yesterday' between 00:00–05:30 IST and makes valid slots look past. */
const IST = 'Asia/Kolkata';
const istDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: IST }).formatToParts(d);
  const get = t => parts.find(p => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + ' ' + extra); } };

async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: 'Bearer ' + opts.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

(async () => {
  console.log('\n== 1. Discovery ==');
  let r = await api('/api/centres?sort=distance');
  ok('centres list 200', r.status === 200 && r.data.centres.length >= 6, JSON.stringify(r.data).slice(0, 200));
  const centre = r.data.centres[0];
  ok('has distance/price/rating/open_now', centre.distance_km != null && centre.min_price > 0 && Number(centre.rating) >= 0 && typeof centre.open_now === 'boolean');

  r = await api(`/api/centres/${centre.id}`);
  ok('centre detail + services + reviews', r.status === 200 && r.data.services.length >= 3 && Array.isArray(r.data.reviews));

  const svc = r.data.services.find(s => s.category === 'full') || r.data.services[0];
  // pick the first bookable day (today's slots may already be past — the test runs at any hour)
  let today = istDate();
  let slotsRes = await api(`/api/centres/${centre.id}/slots?date=${today}&service_id=${svc.id}`);
  if (!slotsRes.data.slots?.some(s => s.available)) {
    today = istDate(1);
    slotsRes = await api(`/api/centres/${centre.id}/slots?date=${today}&service_id=${svc.id}`);
  }
  r = slotsRes;
  ok('slot grid computed', r.status === 200 && r.data.slots.length > 4 && r.data.capacity >= 1, JSON.stringify(r.data).slice(0, 300));
  const freeSlot = r.data.slots.find(s => s.available);
  ok('at least one free slot', Boolean(freeSlot));

  console.log('\n== 2. Auth: OTP + password ==');
  const otpPhone = '93' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  r = await api('/api/auth/send-otp', { method: 'POST', body: { phone: otpPhone } });
  ok('send otp (dev_otp returned in sandbox)', r.status === 200 && /^[0-9]{6}$/.test(r.data.dev_otp || ''));
  const otp = r.data.dev_otp;
  r = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: otpPhone, code: '000000' } });
  ok('wrong OTP rejected', r.status === 400, JSON.stringify(r.data));
  r = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: otpPhone, code: otp, name: 'Test User' } });
  ok('otp login ok', r.status === 200 && r.data.token && r.data.user.role === 'customer');
  const tok = r.data.token;

  r = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  ok('password login (seeded demo)', r.status === 200 && r.data.user.name.includes('Pratham'));
  const demoTok = r.data.token;

  console.log('\n== 3. Vehicles ==');
  r = await api('/api/vehicles', { token: tok });
  ok('empty vehicle list', r.status === 200 && r.data.vehicles?.length === 0 || Array.isArray(r.data));
  r = await api('/api/vehicles', { method: 'POST', token: tok, body: { reg_no: 'gj 05 xy 4321', make: 'Tata', model: 'Nexon', type: 'suv' } });
  ok('add vehicle (normalised reg)', r.status === 200 && r.data.reg_no === 'GJ05XY4321', JSON.stringify(r.data));
  const veh = r.data;
  r = await api('/api/vehicles', { method: 'POST', token: tok, body: { reg_no: 'x', make: 'A', model: 'B', type: 'suv' } });
  ok('bad reg rejected', r.status === 400);

  console.log('\n== 4. Booking + slot conflict ==');
  r = await api('/api/bookings', { method: 'POST', token: tok, body: { centre_id: centre.id, vehicle_id: veh.id, service_id: svc.id, date: today, slot_start: freeSlot.start } });
  ok('booking created pending payment + order', r.status === 200 && r.data.booking.status === 'pending_payment' && r.data.payment_order.order_id, JSON.stringify(r.data).slice(0, 300));
  const booking = r.data.booking;
  const order = r.data.payment_order;
  ok('payment order has amount == service price', order.amount === svc.price);

  // double booking attempt with a second user on the SAME slot while capacity unknown
  const r2vehs = await api('/api/vehicles', { method: 'POST', token: tok, body: { reg_no: 'GJ01ZZ9999', make: 'Honda', model: 'City', type: 'sedan' } });
  const veh2 = r2vehs.data;
  let conflictSeen = 0;
  for (let i = 0; i < 8; i++) {
    const rr = await api('/api/bookings', { method: 'POST', token: tok, body: { centre_id: centre.id, vehicle_id: veh2.id, service_id: svc.id, date: today, slot_start: freeSlot.start } });
    if (rr.status === 200) {
      const co = rr.data.payment_order;
      await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: co.order_id, method: 'upi', vpa: 'test@okhdfc' } });
    } else if (rr.status === 409) { conflictSeen = 1; break; }
    else { break; }
  }
  ok('capacity enforced (409 at some point) OR capacity>1 handled', conflictSeen === 1 || centre.capacity > 1, 'conflictSeen=' + conflictSeen);

  console.log('\n== 5. Payments ==');
  const payCfg = (await api('/api/pay/config')).data || {};
  const cash = (order && order.provider === 'cash') || payCfg.mode === 'cash';
  if (cash) {
    // pay-at-the-centre: no gateway leg to exercise, the booking is settled at the counter
    ok('pay-at-centre order created', order && order.provider === 'cash', JSON.stringify(order || {}).slice(0, 120));
    r = await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    ok('reserving a pay-at-centre slot confirms the booking', r.status === 200 && r.data.booking.status === 'confirmed', JSON.stringify(r.data).slice(0, 200));
  } else {
    r = await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: order.order_id, method: 'upi', vpa: 'bad-vpa' } });
    ok('invalid UPI rejected', r.status === 200 && r.data.status === 'failed', JSON.stringify(r.data));
    r = await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: order.order_id, method: 'card', card_number: '4111111111111111', card_cvv: '123', simulate_decline: true } });
    ok('declined card handled', r.status === 200 && r.data.status === 'failed', JSON.stringify(r.data));
    r = await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    ok('UPI payment success + booking confirmed', r.status === 200 && r.data.status === 'success' && r.data.booking.status === 'confirmed', JSON.stringify(r.data).slice(0, 300));
  }
  r = await api('/api/bookings/' + booking.id, { token: tok });
  const pstat = r.data.booking.payment?.status;
  ok('booking detail shows how it is paid', pstat === 'paid' || pstat === 'pay_at_centre', String(pstat));
  ok('track shape', r.status === 200 && r.data.track.stage === 'queued' && r.data.track.eta_at > 0, JSON.stringify(r.data.track).slice(0, 300));
  ok('queue position assigned', r.data.track.queue_pos >= 1);

  r = await api('/api/payments', { token: tok });
  ok('payment history', r.status === 200 && r.data.payments.length >= 1);
  r = await api('/api/payments/' + r.data.payments[0].id + '/receipt', { token: tok });
  ok('digital receipt', r.status === 200 && r.data.receipt.code && r.data.receipt.centre.name);

  console.log('\n== 6. Staff flow (find seeded centre staff) ==');
  r = await api('/api/admin/overview', { token: tok });
  ok('customer blocked from admin', r.status === 403, JSON.stringify(r.data));
  // login as staff: discover staff phone via admin? we don't have admin token yet -> use seeded first staff phone
  const staffPhone = '9700000000';
  r = await api('/api/auth/login', { method: 'POST', body: { phone: staffPhone, password: 'centre@123' } });
  ok('staff login (' + staffPhone + ')', r.status === 200 && r.data.user.role === 'staff', JSON.stringify(r.data));
  if (r.status === 200) {
    const staffTok = r.data.token;
    r = await api('/api/staff/overview', { token: staffTok });
    const hasBooking = r.data.bookings?.some(b => b.id === booking.id);
    if (r.data.centre.id !== centre.id) {
      // booking at a different centre: fetch staff of that centre by trying stage update anyway -> expect 403
      const st = await api('/api/staff/bookings/' + booking.id + '/stage', { method: 'POST', token: staffTok, body: { stage: 'exterior' } });
      ok('staff of other centre blocked', st.status === 403, JSON.stringify(st.data));
    } else {
      const st = await api('/api/staff/bookings/' + booking.id + '/stage', { method: 'POST', token: staffTok, body: { stage: 'exterior' } });
      ok('stage -> exterior', st.status === 200 && st.data.booking.stage === 'exterior' && st.data.booking.status === 'in_progress', JSON.stringify(st.data).slice(0, 200));
      const tr = await api('/api/bookings/' + booking.id + '/track', { token: tok });
      ok('customer sees live stage', tr.data.stage === 'exterior' && tr.data.stage_index === 1);
      for (const s of ['interior', 'drying', 'completed']) {
        const x = await api('/api/staff/bookings/' + booking.id + '/stage', { method: 'POST', token: staffTok, body: { stage: s } });
        if (x.status !== 200) ok('stage ' + s, false, JSON.stringify(x.data));
      }
      const fin = await api('/api/bookings/' + booking.id, { token: tok });
      ok('completed end-to-end', fin.data.booking.status === 'completed' && fin.data.track.stage === 'completed');
    }
  }

  console.log('\n== 7. Admin ==');
  r = await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } });
  ok('admin login', r.status === 200 && r.data.user.role === 'admin', JSON.stringify(r.data));
  const adminTok = r.data.token;
  r = await api('/api/admin/overview', { token: adminTok });
  ok('admin overview kpis', r.status === 200 && r.data.kpis.centres >= 6 && r.data.kpis.revenue_total > 0, JSON.stringify(r.data.kpis));
  r = await api('/api/admin/centres', { token: adminTok });
  ok('admin centres', r.status === 200 && r.data.centres.length >= 6 && Array.isArray(r.data.centres[0].staff));
  r = await api('/api/admin/bookings', { token: adminTok });
  ok('admin bookings', r.status === 200 && r.data.bookings.length >= 1);
  r = await api('/api/admin/payments', { token: adminTok });
  ok('admin payments', r.status === 200 && r.data.payments.length >= 1);
  r = await api('/api/admin/users?role=customer', { token: adminTok });
  ok('admin users', r.status === 200 && r.data.users.length >= 3);

  console.log('\n== 8. Complaints + notifications + cancel/refund ==');
  r = await api('/api/complaints', { method: 'POST', token: tok, body: { subject: 'Water spots on hood', body: 'Please look into it', booking_id: booking.id } });
  ok('complaint created', r.status === 200 && r.data.complaint.code.startsWith('CMP'));
  r = await api('/api/notifications', { token: tok });
  ok('notifications flow', r.status === 200 && r.data.notifications.length >= 3 && r.data.unread >= 1, JSON.stringify({ n: r.data.notifications?.length }));

  // new booking -> cancel with refund policy
  const tomorrow = istDate(1);
  const slotsT = await api(`/api/centres/${centre.id}/slots?date=${tomorrow}&service_id=${svc.id}`);
  const free2 = slotsT.data.slots.find(s => s.available);
  r = await api('/api/bookings', { method: 'POST', token: tok, body: { centre_id: centre.id, vehicle_id: veh.id, service_id: svc.id, date: tomorrow, slot_start: free2.start } });
  const b2 = r.data.booking, o2 = r.data.payment_order;
  await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: o2.order_id, method: 'card', card_number: '5321111111111111', card_cvv: '321' } });
  r = await api('/api/bookings/' + b2.id + '/cancel', { method: 'POST', token: tok, body: { reason: 'Plans changed' } });
  // online-paid bookings refund in full; pay-at-the-centre bookings were never charged
  const refundOk = r.data.refund && (r.data.refund.amount > 0 || /nothing to refund/i.test(r.data.refund.reason || ''));
  ok('cancel policy applied (full refund, or nothing to refund for pay-at-centre)', r.status === 200 && refundOk, JSON.stringify(r.data.refund));
  const slotAfter = await api(`/api/centres/${centre.id}/slots?date=${tomorrow}&service_id=${svc.id}`);
  const freed = slotAfter.data.slots.find(s => s.start === free2.start);
  ok('slot released after cancel', freed && freed.available, JSON.stringify(freed));

  console.log('\n== 9. Review after completed wash ==');
  if (r.status !== null) {
    // seed demo had a completed booking6 days ago
    const past = await api('/api/bookings?filter=past', { token: demoTok });
    const comp = past.data.bookings.find(b => b.status === 'completed' && !b.reviewed);
    if (comp) {
      const rv = await api(`/api/centres/${comp.centre.id}/reviews`, { method: 'POST', token: demoTok, body: { rating: 5, comment: 'Spotless!', booking_id: comp.id } });
      ok('review accepted + rating recalculated', rv.status === 200 && Number(rv.data.rating) > 0, JSON.stringify(rv.data));
      const rv2 = await api(`/api/centres/${comp.centre.id}/reviews`, { method: 'POST', token: demoTok, body: { rating: 5, comment: 'x', booking_id: comp.id } });
      ok('double review blocked', rv2.status === 409);
    } else ok('completed unreviewed booking exists', false, JSON.stringify(past.data.bookings.map(b=>b.status)));
  }

  console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
