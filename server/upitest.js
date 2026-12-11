/* Direct UPI: permanent QR, intent links, UTR submission, owner confirmation. */
const fs = require('node:fs');
const path = require('node:path');
const { all, run, now } = require('./db');

const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body, raw } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (raw) return { ok: r.ok, status: r.status, buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') };
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const setSetting = (k, v) => run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', k, String(v), now());
const dayStr = (off = 0) => new Date(Date.now() + 5.5 * 3600e3 + off * 86400e3).toISOString().slice(0, 10);

(async () => {
  const adminTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } })).data.token;
  const custTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token;
  const staffTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } })).data.token;

  try {
    /* 1. switch to UPI and give it a real ID */
    const VPA = 'washivo.test@okaxis';
    const saved = await api('/api/admin/payments/settings', { method: 'POST', token: adminTok, body: { mode: 'upi', vpa: VPA, payee: 'Washivo Kalol' } });
    ok('admin can switch to direct UPI and set the ID', saved.ok && saved.data.mode === 'upi' && saved.data.vpa === VPA, JSON.stringify(saved.data).slice(0, 160));

    const bad = await api('/api/admin/payments/settings', { method: 'POST', token: adminTok, body: { vpa: 'not-a-upi-id' } });
    ok('a malformed UPI ID is rejected', !bad.ok, JSON.stringify(bad.data).slice(0, 100));

    /* 2. the QR is permanent and real */
    const cfg = await api('/api/pay/config');
    ok('config exposes the UPI ID + QR', cfg.ok && cfg.data.mode === 'upi' && cfg.data.qr && cfg.data.qr.url, JSON.stringify(cfg.data).slice(0, 160));
    const qr1 = await api('/api/pay/qr.png', { raw: true });
    ok('the QR endpoint returns a PNG image', qr1.ok && qr1.type === 'image/png' && qr1.buf.length > 1000 && qr1.buf.slice(1, 4).toString() === 'PNG', `${qr1.status} ${qr1.buf.length}b`);
    const cfg2 = await api('/api/pay/config');
    ok('the same UPI ID always yields the same QR file (permanent)', cfg.data.qr.url === cfg2.data.qr.url, `${cfg.data.qr.url} vs ${cfg2.data.qr.url}`);
    const onDisk = path.join(__dirname, '..', 'public', cfg.data.qr.url);
    ok('the QR is stored on disk, so it prints and reuses', fs.existsSync(onDisk), onDisk);
    const poster = await api('/pay-poster.html');
    ok('a printable shop poster exists', poster.ok, poster.status);

    /* 3. a booking asks for exactly the right UPI payment */
    const centres = (await api('/api/centres')).data.centres;
    const c = centres[0];
    const detail = (await api('/api/centres/' + c.id)).data;
    const veh = (await api('/api/vehicles', { token: custTok })).data;
    const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
    let booked = null, order = null;
    for (let i = 0; i < 7 && !booked; i++) {
      const d = dayStr(i);
      const slots = (await api(`/api/centres/${c.id}/slots?date=${d}&service_id=${detail.services[0].id}`)).data.slots || [];
      const free = slots.find((s) => s.available);
      if (!free) continue;
      const b = await api('/api/bookings', { method: 'POST', token: custTok, body: { centre_id: c.id, vehicle_id: vehicle.id, service_id: detail.services[0].id, date: d, slot_start: free.start } });
      if (b.ok) { booked = b.data; order = b.data.payment_order; }
    }
    ok('a booking produces a UPI payment order', Boolean(order) && order.provider === 'upi', JSON.stringify(order || {}).slice(0, 200));
    ok('the order carries a prefilled UPI link', /^upi:\/\/pay\?/.test(order.upi_intent || '') && order.upi_intent.includes('pa=' + VPA), (order.upi_intent || '').slice(0, 140));
    ok('the amount is inside the link', (order.upi_intent || '').includes('am=' + Number(order.amount).toFixed(2)), order.upi_intent);

    const sandboxTry = await api('/api/payments/checkout', { method: 'POST', token: custTok, body: { order_id: order.order_id, method: 'upi', vpa: 'x@y' } });
    ok('the sandbox charge is refused while UPI mode is on', !sandboxTry.ok, `${sandboxTry.status}`);

    /* 4. the customer submits the reference number */
    const badUtr = await api('/api/payments/upi/submit', { method: 'POST', token: custTok, body: { order_id: order.order_id, utr: '123' } });
    ok('a short reference is refused', !badUtr.ok, JSON.stringify(badUtr.data).slice(0, 100));

    const utr = String(Math.floor(1e11 + Math.random() * 8.9e11));
    const submitted = await api('/api/payments/upi/submit', { method: 'POST', token: custTok, body: { order_id: order.order_id, utr } });
    ok('a valid 12-digit reference is accepted', submitted.ok && submitted.data.status === 'awaiting_confirmation', JSON.stringify(submitted.data).slice(0, 140));

    const dupe = await api('/api/payments/upi/submit', { method: 'POST', token: custTok, body: { order_id: order.order_id, utr } });
    ok('the same reference cannot be reused', !dupe.ok && dupe.status === 409, `${dupe.status}`);

    /* 5. the owner sees it and confirms the money arrived */
    const pend = await api('/api/staff/payments/pending', { token: staffTok });
    const row = (pend.data.pending || []).find((p) => p.code === booked.booking.code);
    ok('the owner sees the pending payment with its UTR', Boolean(row) && row.utr === utr, JSON.stringify(pend.data).slice(0, 200));

    const conf = await api('/api/staff/payments/' + row.id + '/confirm', { method: 'POST', token: staffTok, body: {} });
    ok('confirming confirms the booking', conf.ok, JSON.stringify(conf.data).slice(0, 140));
    const bk = all('SELECT status FROM bookings WHERE id=?', booked.booking.id)[0];
    ok('the booking is now confirmed', bk.status === 'confirmed', bk.status);
    const notif = all("SELECT title FROM notifications WHERE user_id=(SELECT id FROM users WHERE phone='9876543210') ORDER BY created_at DESC LIMIT 1")[0];
    ok('the customer is notified', Boolean(notif) && /confirmed|Payment/i.test(notif.title), JSON.stringify(notif || {}));

    /* 6. the rejection path */
    let second = null;
    for (let i = 0; i < 9 && !second; i++) {
      const d = dayStr(i);
      const slots = (await api(`/api/centres/${c.id}/slots?date=${d}&service_id=${detail.services[1] ? detail.services[1].id : detail.services[0].id}`)).data.slots || [];
      const free = slots.find((s) => s.available);
      if (!free) continue;
      const b = await api('/api/bookings', { method: 'POST', token: custTok, body: { centre_id: c.id, vehicle_id: vehicle.id, service_id: (detail.services[1] || detail.services[0]).id, date: d, slot_start: free.start } });
      if (b.ok) second = b.data;
    }
    if (second) {
      const utr2 = String(Math.floor(1e11 + Math.random() * 8.9e11));
      await api('/api/payments/upi/submit', { method: 'POST', token: custTok, body: { order_id: second.payment_order.order_id, utr: utr2 } });
      const pend2 = await api('/api/staff/payments/pending', { token: staffTok });
      const row2 = (pend2.data.pending || []).find((p) => p.code === second.booking.code);
      const rej = await api('/api/staff/payments/' + row2.id + '/reject', { method: 'POST', token: staffTok, body: { reason: 'Money not received' } });
      ok('the owner can reject a payment', rej.ok, JSON.stringify(rej.data).slice(0, 120));
      const st = all('SELECT status FROM bookings WHERE id=?', second.booking.id)[0];
      ok('a rejected payment cancels the booking', st.status === 'cancelled', st.status);
    } else {
      ok('the owner can reject a payment', false, 'no second slot available');
    }
  } finally {
    // leave the app in the launch mode (pay at the centre) — never sandbox
    setSetting('pay_mode', 'cash');
  }

  console.log(`\nUPI RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message, e.stack && e.stack.split('\n')[1]); process.exit(1); });
