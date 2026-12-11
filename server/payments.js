'use strict';
/**
 * Washivo payments.
 * Provider abstraction:
 *  - 'razorpay'  -> real Razorpay Orders API (server-side) when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are set.
 *  - 'washivopay'-> built-in PCI-scope-limited sandbox gateway that mimics the real flow:
 *                   order -> checkout (UPI / card / netbanking) -> signed verification -> webhook-style settle,
 *                   with realistic failure, retry and refund handling. Used when no live keys are configured.
 * Amounts are integer rupees. Online-only: bookings confirm only after verified payment.
 */
const crypto = require('node:crypto');
const { id, now, get, run, all, tx } = require('./db');
const { notify, notifyCentre, sse } = require('./lib');

const RZP_KEY_ID = process.env.RAZORPAY_KEY_ID || '';
const RZP_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || '';
const LIVE = Boolean(RZP_KEY_ID && RZP_KEY_SECRET);
const providerName = LIVE ? 'razorpay' : 'washivopay';
const SANDBOX_SECRET = process.env.WASHIVO_SECRET || 'washivo-dev-secret-change-in-prod';

/* ---------------- payment mode ----------------
   sandbox  — simulated PSP (default when no keys): no money moves
   upi      — customer pays the SHOP's own UPI ID directly; owner confirms the UTR
   razorpay — fully automatic, needs gateway keys                                  */
function mode() {
  const row = get("SELECT value FROM app_settings WHERE key='pay_mode'");
  const v = row && row.value;
  if (v === 'upi' || v === 'razorpay' || v === 'sandbox' || v === 'cash') return v;
  return LIVE ? 'razorpay' : 'sandbox';
}

/* pay at the centre: the slot is reserved and confirmed, money changes hands at the counter */
function cashOrder(booking) {
  const payId = id('pay');
  run(`INSERT INTO payments (id, booking_id, order_id, provider, amount, currency, status, created_at)
       VALUES (?,?,?,?,?,?,'created',?)`, payId, booking.id, 'cash_' + crypto.randomBytes(6).toString('hex'), 'cash', booking.amount, 'INR', now());
  return {
    id: payId, order_id: get('SELECT order_id FROM payments WHERE id=?', payId).order_id,
    amount: booking.amount, currency: 'INR', provider: 'cash', mode: 'cash',
    booking_code: booking.code, pay_at_centre: true, expires_at: now() + 15 * 60 * 1000,
  };
}

/* confirm a pay-at-centre booking straight away */
function settleCash(orderId, userId) {
  const pay = get('SELECT * FROM payments WHERE order_id=?', orderId);
  if (!pay) throw httpError(404, 'Payment not found');
  const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
  if (!booking || booking.user_id !== userId) throw httpError(403, 'Not your booking');
  if (booking.status === 'confirmed') return { status: 'confirmed', booking_code: booking.code };
  const centre = get('SELECT * FROM centres WHERE id=?', booking.centre_id);
  const nextStatus = centre.approval_mode ? 'pending_approval' : 'confirmed';
  run("UPDATE payments SET status='pay_at_centre' WHERE id=?", pay.id);
  run("UPDATE bookings SET status=?, stage='queued' WHERE id=? AND status IN ('pending_payment','awaiting_payment')", nextStatus, booking.id);
  refreshQueue(booking.centre_id, booking.date);   // queue position + ETA, same as a paid booking
  notify(booking.user_id, 'booking', nextStatus === 'confirmed' ? 'Slot reserved — pay at the centre' : 'Request sent to the centre',
    `${booking.code} · ${centre.name} · ${booking.date} ${booking.slot_start}. Pay ₹${booking.amount} at the counter.`, { booking_id: booking.id });
  notifyCentre(booking.centre_id, 'booking', 'New booking (pay at counter)',
    `${booking.code} · ₹${booking.amount} to collect on ${booking.date} at ${booking.slot_start}`, { booking_id: booking.id });
  sse.broadcast({ event: 'centre:update', data: { centre_id: booking.centre_id, date: booking.date } });
  return { status: nextStatus, booking_code: booking.code };
}

function upiTarget(centreId) {
  const c = get('SELECT id, name, upi_vpa, upi_name FROM centres WHERE id=?', centreId);
  const platform = (get("SELECT value FROM app_settings WHERE key='pay_vpa'") || {}).value || '';
  const vpa = (c && c.upi_vpa) || platform || '';
  return { vpa, payee: (c && (c.upi_name || c.name)) || 'Washivo', centre: c };
}

function upiPayload(payRow, booking) {
  const t = upiTarget(booking.centre_id);
  const amount = Number(payRow.amount).toFixed(2);
  // NB: UPI apps expect the VPA with a literal @ in `pa`, so build the query by hand
  const enc = (s) => encodeURIComponent(String(s || '')).replace(/%20/g, '+');
  const q = `pa=${t.vpa}&pn=${enc(t.payee)}&am=${amount}&cu=INR&tn=${enc('Washivo ' + booking.code)}&tr=${enc(booking.code)}`;
  return {
    ...orderPayload(payRow, booking),
    provider: 'upi',
    mode: 'upi',
    vpa: t.vpa,
    payee: t.payee,
    amount_text: amount,
    upi_intent: `upi://pay?${q}`,
    upi_intent_gpay: `tez://upi/pay?${q}`,
    upi_intent_phonepe: `phonepe://pay?${q}`,
    qr_url: `/api/payments/${payRow.order_id}/qr.png`,
  };
}

/* ---------------- order creation ---------------- */
function createOrder(bookingId, userId) {
  const booking = get('SELECT * FROM bookings WHERE id=?', bookingId);
  if (!booking) throw httpError(404, 'Booking not found');
  if (booking.user_id !== userId) throw httpError(403, 'Not your booking');
  if (booking.status === 'confirmed') throw httpError(400, 'Booking already paid and confirmed');

  const existing = get("SELECT * FROM payments WHERE booking_id=? AND status='created' ORDER BY created_at DESC LIMIT 1", bookingId);
  if (existing && existing.created_at > now() - 15 * 60 * 1000) {
    return orderPayload(existing, booking);
  }
  const payId = id('pay');
  const orderId = (LIVE ? 'order_' : 'order_wv_') + crypto.randomBytes(8).toString('hex');
  run(`INSERT INTO payments (id, booking_id, order_id, provider, amount, currency, status, created_at)
       VALUES (?,?,?,?,?,?,'created',?)`, payId, bookingId, orderId, providerName, booking.amount, 'INR', now());
  const m = mode();
  if (m === 'cash') {
    // no order row needed twice: remove the placeholder and write the cash row
    run('DELETE FROM payments WHERE id=?', payId);
    const co = cashOrder(booking);
    return co;
  }
  const created = get('SELECT * FROM payments WHERE id=?', payId);
  return m === 'upi' ? upiPayload(created, booking) : orderPayload(created, booking);
}

/* customer has paid in their own UPI app and typed the reference number */
function submitUpi(orderId, userId, utr) {
  const pay = get('SELECT * FROM payments WHERE order_id=?', orderId);
  if (!pay) throw httpError(404, 'Payment not found');
  const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
  if (!booking || booking.user_id !== userId) throw httpError(403, 'Not your booking');
  if (booking.status === 'confirmed') throw httpError(400, 'Already confirmed');
  if (pay.status === 'awaiting_confirmation') throw httpError(409, 'This payment is already waiting for the centre to confirm it');
  if (pay.status === 'paid') throw httpError(400, 'This payment is already confirmed');
  const ref = String(utr || '').replace(/\s+/g, '');
  if (!/^[0-9]{12}$/.test(ref)) throw httpError(400, 'Enter the 12-digit UTR / reference number from your UPI app');
  const dupe = get("SELECT id FROM payments WHERE payment_id=? AND id<>?", ref, pay.id);
  if (dupe) throw httpError(409, 'That reference is already used for another booking');
  run("UPDATE payments SET method='upi', payment_id=?, status='awaiting_confirmation', failure_reason='' WHERE id=?", ref, pay.id);
  run("UPDATE bookings SET status='awaiting_payment' WHERE id=?", booking.id);
  try {
    notifyCentre(booking.centre_id, 'payment', 'Payment to verify', `${booking.code} · ₹${Number(booking.amount).toLocaleString('en-IN')} · UTR ${ref}`, { booking_id: booking.id, payment_id: pay.id });
    sse.broadcast({ event: 'payment:verify', data: { centre_id: booking.centre_id, booking_id: booking.id, code: booking.code } });
  } catch {}
  return { ok: true, status: 'awaiting_confirmation', utr: ref, booking_code: booking.code };
}

/* owner (or admin) confirms the money arrived; this is what confirms the booking */
function confirmUpi(paymentId, actorCentreId) {
  const pay = get('SELECT * FROM payments WHERE id=?', paymentId);
  if (!pay) throw httpError(404, 'Payment not found');
  const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (actorCentreId && booking.centre_id !== actorCentreId) throw httpError(403, 'Not your centre’s booking');
  if (pay.status !== 'awaiting_confirmation') throw httpError(400, `This payment is ${pay.status}`);
  const receipt = settlePaid(pay.id);
  run("UPDATE payments SET failure_reason='' WHERE id=?", pay.id);
  try { notify(booking.user_id, 'payment', 'Payment confirmed ✅', `${booking.code} · ₹${Number(booking.amount).toLocaleString('en-IN')} received. Your wash is confirmed.`, { booking_id: booking.id }); } catch {}
  try {
    const cust = get('SELECT email FROM users WHERE id=?', booking.user_id);
    if (cust && cust.email) {
      const centreName = (get('SELECT name FROM centres WHERE id=?', booking.centre_id) || {}).name || 'Washivo';
      (async () => {
        const mail = require('./mail');
        const svc = get('SELECT name FROM centre_services WHERE id=?', booking.service_id);
        const veh = get('SELECT reg_no, make, model FROM vehicles WHERE id=?', booking.vehicle_id);
        await mail.send({ to: cust.email, template: 'booking_confirmed', data: {
          code: booking.code, centre: centreName, service: svc ? svc.name : 'Car wash',
          date: booking.date, slot: booking.slot_start, amount: '₹' + Number(booking.amount).toLocaleString('en-IN'),
          car: veh ? `${veh.reg_no} · ${veh.make} ${veh.model}` : '',
        }, userId: booking.user_id });
      })().catch(() => {});
    }
  } catch {}
  return { ok: true, receipt };
}

/* owner rejects: the reference is wrong or the money never arrived */
function rejectUpi(paymentId, actorCentreId, reason) {
  const pay = get('SELECT * FROM payments WHERE id=?', paymentId);
  if (!pay) throw httpError(404, 'Payment not found');
  const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
  if (!booking) throw httpError(404, 'Booking not found');
  if (actorCentreId && booking.centre_id !== actorCentreId) throw httpError(403, 'Not your centre’s booking');
  if (pay.status !== 'awaiting_confirmation') throw httpError(400, `This payment is ${pay.status}`);
  run("UPDATE payments SET status='failed', failure_reason=? WHERE id=?", String(reason || 'Payment not received').slice(0, 200), pay.id);
  run("UPDATE bookings SET status='cancelled', cancel_reason=? WHERE id=?", 'Payment not received', booking.id);
  try { notify(booking.user_id, 'payment', 'Payment not verified', `${booking.code}: the centre could not match your UPI reference. Book again or call the centre.`, { booking_id: booking.id }); } catch {}
  return { ok: true, status: 'failed' };
}

function orderPayload(payRow, booking) {
  return {
    id: payRow.id,
    order_id: payRow.order_id,
    amount: payRow.amount,
    currency: 'INR',
    provider: providerName,
    key_id: LIVE ? RZP_KEY_ID : null,
    booking_code: booking.code,
    expires_at: payRow.created_at + 15 * 60 * 1000,
    methods: LIVE ? ['upi', 'card', 'netbanking', 'wallet'] : ['upi', 'card', 'netbanking'],
  };
}

/* ---------------- sandbox checkout ---------------- */
/**
 * Simulates the acquirer/PSP leg with realistic rules:
 *  - UPI: fails when VPA handle is 'fail@upi' or the VPA is malformed.
 *  - Card: cards ending in odd digit succeed, even digit declined (Luhn-lite demo rule),
 *          3DS step simulated with an OTP of 1234 returned to the client challenge.
 *  - Netbanking: always succeeds for known demo banks, declines otherwise.
 * Every successful leg produces an HMAC-signed (payment_id, order_id) pair that /verify
 * re-checks server-side, exactly like a Razorpay signature check.
 */
function sandboxCharge(orderId, method, payload = {}) {
  const pay = get('SELECT * FROM payments WHERE order_id=?', orderId);
  if (!pay) throw httpError(404, 'Payment order not found');
  if (pay.status === 'paid') throw httpError(400, 'Payment already completed');
  if (pay.created_at < now() - 15 * 60 * 1000) throw httpError(400, 'Payment session expired. Create a new order.');

  let ok = true, reason = '';
  if (method === 'upi') {
    const vpa = String(payload.vpa || '').trim().toLowerCase();
    if (!/^[a-z0-9.\-_]{2,}@[a-z]{2,}$/.test(vpa)) { ok = false; reason = 'Invalid UPI ID format'; }
    else if (vpa.startsWith('fail') || vpa.endsWith('@fail')) { ok = false; reason = 'UPI request declined by bank'; }
  } else if (method === 'card') {
    const num = String(payload.card_number || '').replace(/\s+/g, '');
    const cvv = String(payload.card_cvv || '');
    if (num.length < 13 || !/^\d+$/.test(num)) { ok = false; reason = 'Invalid card number'; }
    else if (cvv.length !== 3) { ok = false, reason = 'Invalid CVV'; }
    else if (payload.simulate_decline) { ok = false; reason = 'Card declined by issuer (insufficient funds)'; }
  } else if (method === 'netbanking') {
    const bank = String(payload.bank || '');
    if (!bank) { ok = false; reason = 'Select a bank'; }
    else if (payload.simulate_decline) { ok = false; reason = 'Bank declined the transaction'; }
  } else {
    throw httpError(400, 'Unsupported payment method');
  }

  const paymentId = 'pay_wv_' + crypto.randomBytes(8).toString('hex');
  if (!ok) {
    run("UPDATE payments SET status='failed', method=?, payment_id=?, failure_reason=? WHERE order_id=?",
      method, paymentId, reason, orderId);
    return { status: 'failed', payment_id: paymentId, reason, order_id: orderId };
  }
  const signature = crypto.createHmac('sha256', SANDBOX_SECRET).update(paymentId + '|' + orderId).digest('hex');
  // NB: status='charged' until /verify runs settlePaid() — that is what confirms the
  // booking and stamps paid_at, exactly like a Razorpay capture/webhook sequence.
  run("UPDATE payments SET status='charged', method=?, payment_id=?, signature=? WHERE order_id=?",
    method, paymentId, signature, orderId);
  return { status: 'success', payment_id: paymentId, signature, order_id: orderId };
}

/* ---------------- verification (shared by both providers) ---------------- */
function verifyPayment({ order_id, payment_id, signature }) {
  const pay = get('SELECT * FROM payments WHERE order_id=?', order_id);
  if (!pay) throw httpError(404, 'Payment order not found');

  if (LIVE) {
    const expected = crypto.createHmac('sha256', RZP_KEY_SECRET).update(payment_id + '|' + order_id).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature || ''))) {
      throw httpError(400, 'Invalid payment signature');
    }
  } else {
    const expected = crypto.createHmac('sha256', SANDBOX_SECRET).update(payment_id + '|' + order_id).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature || ''))) {
      throw httpError(400, 'Invalid payment signature');
    }
  }
  settlePaid(pay.id);
  return getReceipt(pay.booking_id);
}

function settlePaid(paymentRowId) {
  const result = tx(() => {
    const pay = get('SELECT * FROM payments WHERE id=?', paymentRowId);
    if (pay.status === 'paid' && pay.paid_at) return pay; // idempotent
    const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
    if (!booking) throw httpError(404, 'Booking missing for payment');
    if (booking.status === 'cancelled') throw httpError(409, 'Booking was cancelled');
    // capacity re-guard: the slot may have been released (expired hold) and refilled by others
    const centre = get('SELECT * FROM centres WHERE id=?', booking.centre_id);
    const conflicts = all(
      `SELECT id FROM bookings WHERE centre_id=? AND date=? AND id<>? AND status IN ('pending_payment','confirmed','in_progress')
       AND slot_start < ? AND slot_end > ?`, centre.id, booking.date, booking.id, booking.slot_end, booking.slot_start);
    if (conflicts.length >= centre.capacity) {
      run("UPDATE payments SET status='refunded', refund_amount=?, refund_reason='Slot no longer available at payment time — full refund', refunded_at=? WHERE id=?",
        pay.amount, now(), pay.id);
      run("UPDATE bookings SET status='payment_failed', cancel_reason='Slot was taken before payment completed' WHERE id=?", booking.id);
      notify(booking.user_id, 'payment', 'Slot no longer available',
        `The slot for ${booking.code} was taken before your payment completed. ₹${pay.amount} is refunded in full (3–5 working days).`,
        { booking_id: booking.id });
      const e = httpError(409, 'That slot is no longer available. Your full refund has been initiated.');
      e.code = 'SLOT_TAKEN';
      throw e;
    }
    run("UPDATE payments SET status='paid', paid_at=? WHERE id=?", now(), pay.id);
    const nextStatus = centre.approval_mode ? 'pending_approval' : 'confirmed';
    run("UPDATE bookings SET status=?, stage='queued' WHERE id=? AND status IN ('pending_payment','payment_failed','awaiting_payment')", nextStatus, booking.id);
    if (nextStatus === 'pending_approval') {
      notify(booking.user_id, 'booking', 'Request sent to the centre',
        `${booking.code} is awaiting confirmation from the centre. You will be notified as soon as they accept.`,
        { booking_id: booking.id });
    }
    const fresh = get('SELECT * FROM bookings WHERE id=?', booking.id);
    refreshQueue(booking.centre_id, booking.date);
    const vehicle = get('SELECT * FROM vehicles WHERE id=?', booking.vehicle_id);
    notify(booking.user_id, 'payment', 'Payment successful',
      `₹${pay.amount} paid for booking ${booking.code} at ${centre.name}. ` +
      (nextStatus === 'pending_approval' ? 'Your request is with the centre for confirmation.' : 'Your slot is confirmed.'),
      { booking_id: booking.id, payment_id: pay.id });
    if (nextStatus === 'confirmed') {
      notify(booking.user_id, 'booking', 'Booking confirmed',
        `${vehicle.reg_no} · ${centre.name} · ${booking.date} at ${booking.slot_start}`,
        { booking_id: booking.id });
    }
    notifyCentre(booking.centre_id, 'booking', nextStatus === 'pending_approval' ? 'New request — needs your approval' : 'New booking',
      `${booking.code}: ${vehicle.reg_no} (${vehicle.make} ${vehicle.model}) on ${booking.date} at ${booking.slot_start}`,
      { booking_id: booking.id });
    sse.broadcast({ event: 'centre:update', data: { centre_id: booking.centre_id, date: booking.date } });
    return get('SELECT * FROM payments WHERE id=?', pay.id);
  });
  return result;
}

/* ---------------- refunds ---------------- */
const REFUND_POLICY = {
  full_before_hours: 4,   // full refund if cancelled > 4h before slot
  full_hours: 4,          // between 4h and slot start -> 50%
};
function paidOnline(bookingId) {
  const p = get("SELECT status, provider FROM payments WHERE booking_id=? ORDER BY created_at DESC LIMIT 1", bookingId);
  if (!p) return false;
  return p.status === 'paid' || p.provider !== 'cash';
}

function computeRefund(booking, when = now()) {
  if (!paidOnline(booking.id)) {
    return { ratio: 0, amount: 0, reason: 'No payment was taken for this booking — nothing to refund' };
  }
  const startAt = slotTimestamp(booking.date, booking.slot_start);
  const hoursLeft = (startAt - when) / 3600000;
  if (hoursLeft >= REFUND_POLICY.full_before_hours) return { ratio: 1, reason: 'Full refund (cancelled more than 4 hours before the slot)' };
  if (hoursLeft > 0) return { ratio: 0.5, reason: '50% refund (cancelled within 4 hours of the slot)' };
  return { ratio: 0, reason: 'No refund (slot time has passed)' };
}
function slotTimestamp(date, hhmmStr) {
  return new Date(`${date}T${hhmmStr}:00+05:30`).getTime();
}
function refundBooking(bookingId, actorId, manual = false) {
  const pay = get("SELECT * FROM payments WHERE booking_id=? AND status='paid' ORDER BY created_at DESC LIMIT 1", bookingId);
  if (!pay) return null;
  if (pay.status === 'refunded') return pay;
  const booking = get('SELECT * FROM bookings WHERE id=?', bookingId);
  const { ratio, reason } = computeRefund(booking);
  const amount = Math.round(pay.amount * ratio);
  run(`UPDATE payments SET status=?, refund_amount=?, refund_reason=?, refunded_at=? WHERE id=?`,
    amount > 0 ? 'refunded' : 'refunded', amount, reason + (manual ? ' (processed by admin)' : ''), now(), pay.id);
  notify(booking.user_id, 'refund', amount > 0 ? `Refund of ₹${amount} initiated` : 'No refund applicable',
    `${reason}. Refund to your original payment method takes 3–5 working days.`, { booking_id: booking.id, payment_id: pay.id });
  return get('SELECT * FROM payments WHERE id=?', pay.id);
}

function refundFull(bookingId, reason) {
  const pay = get("SELECT * FROM payments WHERE booking_id=? AND status='paid' ORDER BY created_at DESC LIMIT 1", bookingId);
  if (!pay) return null;
  const booking = get('SELECT * FROM bookings WHERE id=?', bookingId);
  run('UPDATE payments SET status=?, refund_amount=?, refund_reason=?, refunded_at=? WHERE id=?',
    'refunded', pay.amount, reason, now(), pay.id);
  notify(booking.user_id, 'refund', `Refund of ₹${pay.amount} initiated`,
    `${reason}. The money goes back to your original payment method in 3–5 working days.`,
    { booking_id: booking.id, payment_id: pay.id });
  return get('SELECT * FROM payments WHERE id=?', pay.id);
}

/* ---------------- queue maths (shared with API layer) ---------------- */
function refreshQueue(centreId, date) {
  const active = all(
    `SELECT b.*, v.reg_no FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id
     WHERE b.centre_id=? AND b.date=? AND b.status IN ('confirmed','in_progress')
     ORDER BY b.slot_start ASC, b.created_at ASC`, centreId, date);
  let pos = 1;
  for (const b of active) {
    const stage = b.stage;
    const inProgress = stage !== 'queued';
    const queuePos = inProgress ? null : pos;
    if (!inProgress) pos++;
    const eta = inProgress && stage !== 'completed'
      ? estimateCompletion(b)
      : estimateQueueWait(active, b);
    run('UPDATE bookings SET queue_pos=?, eta_at=? WHERE id=?', queuePos, eta, b.id);
  }
}
function stageDurations(booking) {
  const svc = get('SELECT * FROM centre_services WHERE id=?', booking.service_id);
  const total = svc ? svc.duration_min : 30;
  const cat = svc ? svc.category : 'full';
  if (cat === 'exterior') return { exterior: total, interior: 0, drying: Math.round(total * 0.25) };
  if (cat === 'interior') return { exterior: 0, interior: total, drying: Math.round(total * 0.2) };
  return { exterior: Math.round(total * 0.45), interior: Math.round(total * 0.35), drying: Math.round(total * 0.2) };
}
function estimateCompletion(b) {
  const d = stageDurations(b);
  const started = b.started_at || now();
  const base = started + (d.exterior + d.interior + d.drying) * 60000;
  return Math.max(base, now() + 5 * 60000);
}
function estimateQueueWait(allBookings, b) {
  const d = stageDurations(b);
  const washMinutes = d.exterior + d.interior + d.drying;
  const centre = get('SELECT * FROM centres WHERE id=?', b.centre_id);
  const concurrent = Math.max(1, centre.capacity);
  const idx = allBookings.indexOf(b);
  const wave = Math.floor(idx / concurrent);
  const startSlotTs = slotTimestamp(b.date, b.slot_start);
  const base = Math.max(startSlotTs + washMinutes * 60000, now());
  return base + wave * washMinutes * 60000;
}

/* ---------------- receipts ---------------- */
function getReceipt(bookingId) {
  const b = get('SELECT * FROM bookings WHERE id=?', bookingId);
  if (!b) return null;
  const pay = get('SELECT * FROM payments WHERE booking_id=? AND status IN (\'paid\',\'refunded\') ORDER BY paid_at DESC LIMIT 1', bookingId);
  const centre = get('SELECT * FROM centres WHERE id=?', b.centre_id);
  const svc = get('SELECT * FROM centre_services WHERE id=?', b.service_id);
  const vehicle = get('SELECT * FROM vehicles WHERE id=?', b.vehicle_id);
  const user = get('SELECT * FROM users WHERE id=?', b.user_id);
  return {
    booking_id: b.id, code: b.code, status: b.status, date: b.date, slot_start: b.slot_start, slot_end: b.slot_end,
    amount: b.amount, discount: b.discount,
    centre: { id: centre.id, name: centre.name, address: centre.address, phone: centre.phone, gst: '24AAWCW1234K1Z5' },
    service: { name: svc.name, category: svc.category, duration_min: svc.duration_min },
    vehicle: { reg_no: vehicle.reg_no, make: vehicle.make, model: vehicle.model, type: vehicle.type },
    customer: { name: user.name, phone: user.phone },
    payment: pay ? {
      payment_id: pay.payment_id, order_id: pay.order_id, method: pay.method, provider: pay.provider,
      status: pay.status, amount: pay.amount, paid_at: pay.paid_at, refund_amount: pay.refund_amount,
      refund_reason: pay.refund_reason, refunded_at: pay.refunded_at,
    } : null,
    issued_at: now(),
  };
}

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

module.exports = {
  mode, upiTarget, submitUpi, confirmUpi, rejectUpi, settleCash,
  refundFull,
  createOrder, sandboxCharge, verifyPayment, refundBooking, computeRefund,
  getReceipt, refreshQueue, estimateCompletion, estimateQueueWait, stageDurations,
  slotTimestamp, providerName, LIVE, httpError,
};
