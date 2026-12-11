'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const Assistant = require('./assistant');
const { id, now, get, all, run, tx } = require('./db');
const {
  hashPassword, verifyPassword, signToken, issueOtp, checkOtp, haversine, KALOL,
  readBody, auth, notify, notifyCentre, sse, bookingCode, dateStr, minutesOf, hhmm,
} = require('./lib');
const P = require('./payments');
const SMS = require('./sms');
const { httpError } = P;

const DAY_MS = 86400000;

/* Accept 9876543210, +91 98765 43210, 09876543210, 91-9876543210… one canonical form. */
function normalisePhone(input) {
  let d = String(input || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}
const PHONE_RX = /^[6-9]\d{9}$/;

/* ===================== helpers ===================== */
function requireAuth(req, roles) {
  const u = auth(req);
  if (!u) throw httpError(401, 'Please sign in to continue');
  if (u.status !== 'active') throw httpError(403, 'Account is suspended. Contact support.');
  if (roles && !roles.includes(u.role)) throw httpError(403, 'You are not authorised for this action');
  return u;
}
function requireStaffCentre(u) {
  const link = get('SELECT * FROM centre_staff WHERE user_id=?', u.id);
  if (!link && u.role !== 'admin') throw httpError(403, 'You are not linked to a washing centre');
  return link ? link.centre_id : null; // admin may pass centre_id explicitly
}
function safeJson(s, fallback) {
  try { const v = JSON.parse(s); return v == null ? fallback : v; } catch { return fallback; }
}
function publicUser(u) {
  return { id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, city: u.city, created_at: u.created_at, status: u.status };
}
function serviceShape(s) {
  return { id: s.id, name: s.name, category: s.category, description: s.description, price: s.price, duration_min: s.duration_min, active: !!s.active };
}
function centreMinPrice(centreId) {
  return get('SELECT MIN(price) p FROM centre_services WHERE centre_id=? AND active=1', centreId)?.p ?? 0;
}
function centreShape(c, lat, lng, extra = {}) {
  const dist = lat != null ? haversine(lat, lng, c.lat, c.lng) : null;
  return {
    id: c.id, name: c.name, tagline: c.tagline, address: c.address, area: c.area, city: c.city,
    pincode: c.pincode, lat: c.lat, lng: c.lng, phone: c.phone, hours_open: c.hours_open,
    hours_close: c.hours_close, weekly_off: c.weekly_off, capacity: c.capacity, status: c.status,
    verified: !!c.verified, rating: Math.round(Number(c.rating || 0) * 10) / 10, review_count: c.review_count,
    approval_mode: c.approval_mode ? 1 : 0,
    photos: safeJson(c.photos, []),
    owner_name: c.owner_name || '',
    email: c.email || '',
    about: c.about || '',
    slot_minutes: c.slot_minutes || 30,
    min_price: centreMinPrice(c.id),
    distance_km: dist != null ? Number(dist.toFixed(1)) : null,
    open_now: isOpenNow(c),
    ...extra,
  };
}
function isOpenNow(c) {
  const d = new Date();
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const offs = (c.weekly_off || '').split(',').map((s) => s.trim()).filter(Boolean);
  const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day];
  if (offs.includes(dayName)) return false;
  const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return t >= c.hours_open && t < c.hours_close;
}
function expireStaleBookings() {
  const cut = now() - 12 * 60 * 1000;
  const stale = all("SELECT * FROM bookings WHERE status='pending_payment' AND created_at < ?", cut);
  for (const b of stale) {
    run("UPDATE bookings SET status='payment_failed', cancel_reason='Payment session expired' WHERE id=?", b.id);
    run("UPDATE payments SET status='failed', failure_reason='Payment session expired' WHERE booking_id=? AND status='created'", b.id);
    notify(b.user_id, 'payment', 'Payment window expired',
      `Booking ${b.code} was released because payment was not completed within 12 minutes. You can book the slot again.`,
      { booking_id: b.id });
    P.refreshQueue(b.centre_id, b.date);
  }
  return stale.length;
}

/* ===================== slot engine ===================== */
function slotGrid(centre, date, durationMin, ignoreBookingId) {
  const open = minutesOf(centre.hours_open), close = minutesOf(centre.hours_close);
  const step = 30;
  const endMin = close - durationMin;
  const nowTs = now();
  const today = dateStr();
  const bookings = all(
    `SELECT b.id, b.slot_start, b.slot_end FROM bookings b
     WHERE b.centre_id=? AND b.date=? AND b.status IN ('pending_payment','confirmed','in_progress','pending_approval')`,
    centre.id, date);
  const blocks = all('SELECT * FROM slot_blocks WHERE centre_id=? AND date=?', centre.id, date);
  const grid = [];
  for (let m = open; m <= endMin; m += step) {
    const start = hhmm(m), end = hhmm(m + durationMin);
    const used = bookings.filter(b =>
      b.id !== ignoreBookingId &&
      b.slot_start < end && b.slot_end > start).length;
    const inPast = date === today && (nowTs + 20 * 60000 > new Date(`${date}T${start}:00+05:30`).getTime());
    // a slot the owner closed by hand (holiday, repair, staff shortage…)
    const block = blocks.find((b) => b.start_time < end && b.end_time > start);
    grid.push({
      start, end,
      capacity: centre.capacity,
      booked: used,
      remaining: Math.max(0, centre.capacity - used),
      available: !inPast && !block && used < centre.capacity && isOpenOn(centre, date),
      past: inPast,
      blocked: !!block,
      block_reason: block ? block.reason : '',
      block_id: block ? block.id : null,
    });
  }
  return grid;
}
function isOpenOn(centre, date) {
  const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(date + 'T12:00:00+05:30').getDay()];
  const offs = (centre.weekly_off || '').split(',').map((s) => s.trim()).filter(Boolean);
  return !offs.includes(dayName);
}

/* ===================== ROUTES ===================== */
const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const rx = new RegExp('^' + pattern.replace(/:[a-zA-Z_]+/g, (m) => { keys.push(m.slice(1)); return '([^/]+)'; }) + '$');
  routes.push({ method, rx, keys, handler, opts });
}

/* ---------- AUTH ---------- */
/* Crude per-IP throttle: OTP endpoints must not be a free SMS pump. */
const ipHits = new Map();
function throttleIp(req, limit = 30, windowMs = 3600000) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
  // never throttle the machine itself: local dev, tests and Caddy's loopback proxy
  if (/^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1|localhost)$/.test(ip)) return true;
  const t = Date.now();
  const rec = ipHits.get(ip) || { n: 0, reset: t + windowMs };
  if (t > rec.reset) { rec.n = 0; rec.reset = t + windowMs; }
  rec.n += 1;
  ipHits.set(ip, rec);
  if (ipHits.size > 5000) for (const [k, v] of ipHits) if (t > v.reset) ipHits.delete(k);
  return rec.n <= limit;
}

function maskedOf(phone) { return '+91 ' + String(phone).slice(0, 2) + '•••••' + String(phone).slice(-3); }

route('POST', '/api/auth/send-otp', async (req, res) => {
  const b = await readBody(req);
  const phone = normalisePhone(b.phone);
  if (!PHONE_RX.test(phone)) throw httpError(400, 'Enter a valid 10-digit Indian mobile number');
  if (!throttleIp(req)) throw httpError(429, 'Too many requests from this network. Try again later.');

  const hourAgo = now() - 3600000;
  const recent = get('SELECT COUNT(*) AS n FROM otps WHERE phone=? AND created_at>?', phone, hourAgo);
  if ((recent ? recent.n : 0) >= 6) throw httpError(429, 'Too many OTP requests for this number. Please wait an hour.');

  const existing = get('SELECT * FROM users WHERE phone=?', phone);
  const ipNow = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const fromThisMachine = /^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(ipNow);

  // where should this code go? email (if we have one) and/or SMS
  const wantedEmail = String(b.email || '').trim().toLowerCase();
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(wantedEmail);
  /**
   * Who may choose the delivery address?
   *  - a brand new number  → the person signing up, any email they type
   *  - an existing account → ONLY the address already on file. Accepting an arbitrary
   *    address here would let anyone request a code for someone else's number, have it
   *    mailed to themselves, and sign in as that person.
   */
  const email = existing
    ? String(existing.email || '')
    : (validEmail ? wantedEmail : '');
  if (existing && validEmail && wantedEmail !== String(existing.email || '').toLowerCase()) {
    // tell the caller why their address was ignored, without leaking the stored one
    var emailNote = 'code sent to the email saved on this account';
  }

  // the code remembers which address belongs to this signup
  const code = issueOtp(phone, 'login', existing ? '' : (validEmail ? wantedEmail : ''));

  // a brand-new account without an email could never receive a code from a real device
  if (!existing && !validEmail && !fromThisMachine) {
    throw httpError(400, 'Add your email address so we can send your verification code.');
  }

  const delivery = await SMS.deliverOtp(phone, code);

  // ---- real email delivery, logged and pushed in real time ----
  let emailResult = null;
  if (email) {
    const mail = require('./mail');
    emailResult = await mail.send({
      to: email, template: 'otp',
      data: { code, minutes: 5, purpose: existing ? 'sign in to Washivo' : 'create your Washivo account' },
      userId: existing ? existing.id : null,
    });
    // keep the address on the account so the next login does not need to be told again
    if (existing && !existing.email) run('UPDATE users SET email=? WHERE id=?', email, existing.id);
  }

  // "captured" means the mail was built and logged but NOT delivered — never call that sent
  const emailDelivered = Boolean(emailResult && emailResult.ok && emailResult.mode === 'smtp');
  const emailCaptured = Boolean(emailResult && emailResult.ok && emailResult.mode !== 'smtp');

  // in-app notification (real time SSE + phone push), never containing the code
  if (existing) {
    const maskedEmail = email ? email.replace(/^(.).*(@.*)$/, '$1•••$2') : '';
    const where = emailDelivered ? `your email (${maskedEmail})` : maskedOf(phone);
    notify(existing.id, 'otp', 'Login code sent', `We sent a 6-digit code to ${where}. It expires in 5 minutes.`, { email_sent: Boolean(emailResult && emailResult.ok) });
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const loopback = /^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(ip);
  const onscreenSetting = (get("SELECT value FROM app_settings WHERE key='otp_onscreen'") || {}).value;
  const mayShowCode = loopback || onscreenSetting === 'true';

  // no real channel and no permission to show the code → do not leak it, refuse honestly
  if (delivery.channel === 'onscreen' && !emailDelivered && !mayShowCode) {
    throw httpError(503, 'We could not deliver your code right now. Please try again in a moment or contact the centre.');
  }
  if (delivery.channel === 'failed' && !emailDelivered) {
    throw httpError(503, 'Could not send the OTP right now. Please try again.');
  }

  const channel = emailDelivered ? 'email' : delivery.channel;
  return {
    ok: true,
    phone,
    masked_phone: maskedOf(phone),
    email: existing && email ? email.replace(/^(.)[^@]*(@.*)$/, '$1•••$2') : (email || null),
    email_note: typeof emailNote !== 'undefined' ? emailNote : undefined,
    existing_user: Boolean(existing),
    channel,                            // 'email' | 'sms' | 'onscreen'
    channels: {
      email: emailResult ? (emailDelivered ? 'sent' : (emailCaptured ? 'captured' : 'failed')) : 'none',
      sms: delivery.channel,
    },
    email_mode: emailResult ? emailResult.mode : null,
    email_captured: emailCaptured,      // built and logged, but no SMTP login — not delivered
    dev_otp: channel === 'onscreen' && mayShowCode ? code : undefined,
    expires_in: 300,
  };
});

route('POST', '/api/auth/verify-otp', async (req, res) => {
  const b = await readBody(req);
  const phone = normalisePhone(b.phone);
  if (!PHONE_RX.test(phone)) throw httpError(400, 'Enter a valid 10-digit Indian mobile number');
  const check = checkOtp(phone, String(b.code || '').trim());
  if (!check.ok) throw httpError(400, check.error);
  let user = get('SELECT * FROM users WHERE phone=?', phone);
  if (!user) {
    const userId = id('usr');
    // the address typed at signup is the one future codes go to — keep it
    const signupEmail = (get('SELECT email FROM otps WHERE phone=? ORDER BY created_at DESC LIMIT 1', phone) || {}).email || '';
    run('INSERT INTO users (id, phone, name, role, avatar_seed, email, created_at) VALUES (?,?,?,?,?,?,?)',
      userId, phone, String(b.name || '').trim() || 'Washivo user', 'customer', phone.slice(-4), signupEmail, now());
    user = get('SELECT * FROM users WHERE id=?', userId);
    notify(userId, 'welcome', 'Welcome to Washivo', 'Book a car wash in Kalol, pay online, and track your car live — no waiting in queues.', {});
  }
  if (user.status !== 'active') throw httpError(403, 'Account is suspended. Contact support.');
  const token = signToken({ sub: user.id, role: user.role });
  return { token, user: publicUser(user) };
});

route('POST', '/api/auth/signup', async (req, res, params, u) => {
  const { name, phone, email, password } = await readBody(req);
  if (!String(name || '').trim()) throw httpError(400, 'Name is required');
  if (!/^[6-9]\d{9}$/.test(String(phone || ''))) throw httpError(400, 'Enter a valid 10-digit Indian mobile number');
  if (String(password || '').length < 6) throw httpError(400, 'Password must be at least 6 characters');
  if (get('SELECT id FROM users WHERE phone=?', phone)) throw httpError(409, 'An account with this mobile number already exists. Please sign in.');
  const userId = id('usr');
  run('INSERT INTO users (id, phone, name, email, password_hash, role, avatar_seed, created_at) VALUES (?,?,?,?,?,?,?,?)',
    userId, phone, String(name).trim(), String(email || '').toLowerCase(), hashPassword(password), 'customer', String(phone).slice(-4), now());
  const user = get('SELECT * FROM users WHERE id=?', userId);
  notify(userId, 'welcome', 'Welcome to Washivo', 'Book a car wash in Kalol, pay online, and track your car live — no waiting in queues.', {});
  const token = signToken({ sub: user.id, role: user.role });
  return { token, user: publicUser(user) };
});

/* login brute force: 10 failures per phone+IP in 15 minutes, then a cooldown */
const loginFails = new Map();
function loginGuard(req, phone) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  if (/^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(ip)) return true;   // local testing
  const key = ip + '|' + phone;
  const now2 = Date.now();
  const rec = loginFails.get(key) || { n: 0, first: now2 };
  if (now2 - rec.first > 15 * 60 * 1000) { rec.n = 0; rec.first = now2; }
  if (rec.n >= 10) throw httpError(429, 'Too many failed sign-in attempts. Please wait 15 minutes.');
  loginFails.set(key, rec);
  return true;
}
function noteLoginFailure(req, phone) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const key = ip + '|' + phone;
  const rec = loginFails.get(key) || { n: 0, first: Date.now() };
  rec.n++;
  loginFails.set(key, rec);
}
function clearLoginFailures(req, phone) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  loginFails.delete(ip + '|' + phone);
}

route('POST', '/api/auth/login', async (req, res) => {
  const { phone, password } = await readBody(req);
  const phoneKey = String(phone || '').trim();
  loginGuard(req, phoneKey);
  const user = get('SELECT * FROM users WHERE phone=?', phoneKey);
  if (!user || !verifyPassword(String(password || ''), user.password_hash)) {
    noteLoginFailure(req, phoneKey);
    throw httpError(401, 'Incorrect mobile number or password');
  }
  clearLoginFailures(req, phoneKey);
  if (user.status !== 'active') throw httpError(403, 'Account is suspended. Contact support.');
  const token = signToken({ sub: user.id, role: user.role });
  return { token, user: publicUser(user) };
});

route('GET', '/api/health', async () => {
  // build stamp = when the customer app bundle was last written; lets anyone compare two hosts
  let build = null;
  try {
    const fsx = require('node:fs'), px = require('node:path');
    build = fsx.statSync(px.join(__dirname, '..', 'public', 'app', 'customer', 'app.js')).mtime.toISOString();
  } catch {}
  return { ok: true, app: 'washivo', build, t: Date.now() };
});
/* ---------- push notifications (real OS notifications) ---------- */
route('GET', '/api/push/key', async () => {
  const push = require('./push');
  return { available: push.available(), publicKey: push.publicKey() };
});

route('POST', '/api/push/subscribe', async (req) => {
  const u = requireAuth(req);
  const body = await readBody(req);
  const push = require('./push');
  if (!push.available()) throw httpError(503, 'Push is not available on this server');
  const r = push.save(u.id, body.subscription, String(body.platform || ''));
  return { ok: true, ...r, devices: push.stats().devices };
});

route('POST', '/api/push/unsubscribe', async (req) => {
  requireAuth(req);
  const body = await readBody(req);
  require('./push').remove((body.subscription || {}).endpoint || body.endpoint || '');
  return { ok: true };
});

/* ---------------- payments: mode, permanent QR, UPI verification ---------------- */
function paySetting(k, dflt = '') {
  const row = get('SELECT value FROM app_settings WHERE key=?', 'pay_' + k);
  return (row && row.value) || dflt;
}
function setPaySetting(k, v) {
  run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', 'pay_' + k, String(v), now());
}
function payMode() {
  const m = paySetting('mode');
  if (m === 'upi' || m === 'razorpay' || m === 'sandbox' || m === 'cash') return m;
  return P.LIVE ? 'razorpay' : 'sandbox';
}

/* the permanent QR: one image per UPI ID, cached on disk, never changes */
const QR_DIR = require('node:path').join(__dirname, '..', 'public', 'uploads', 'payqr');
async function permanentQr(vpa, name) {
  const fsx = require('node:fs'), px = require('node:path'), crypto2 = require('node:crypto');
  fsx.mkdirSync(QR_DIR, { recursive: true });
  const key = crypto2.createHash('sha1').update(vpa + '|' + name).digest('hex').slice(0, 16);
  const file = px.join(QR_DIR, `${key}.png`);
  if (!fsx.existsSync(file)) {
    const QR = require('qrcode');
    const enc = (s) => encodeURIComponent(String(s || '')).replace(/%20/g, '+');
    const uri = `upi://pay?pa=${vpa}&pn=${enc(name)}&cu=INR`;
    await QR.toFile(file, uri, { width: 640, margin: 2, color: { dark: '#0A1626', light: '#FFFFFF' }, errorCorrectionLevel: 'M' });
  }
  return { file: `/uploads/payqr/${key}.png`, key };
}

route('GET', '/api/pay/config', async () => {
  const vpa = paySetting('vpa');
  const payee = paySetting('payee', 'Washivo');
  let qr = null;
  if (vpa) { const q = await permanentQr(vpa, payee); qr = { url: q.file, vpa, payee }; }
  return { mode: payMode(), vpa, payee, qr, live: P.LIVE, at_centre: payMode() === 'cash' };
});

route('POST', '/api/admin/payments/settings', async (req) => {
  requireAuth(req, ['admin']);
  const b = await readBody(req);
  if (b.vpa !== undefined) {
    const vpa = String(b.vpa || '').trim();
    if (vpa && !/^[a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,}$/.test(vpa)) throw httpError(400, 'That does not look like a UPI ID (name@bank)');
    setPaySetting('vpa', vpa);
    // a real UPI ID means real money: go live without a second click
    if (vpa && (!b.mode || b.mode === 'upi')) setPaySetting('mode', 'upi');
  }
  if (b.mode) {
    if (b.mode === 'upi' && !(b.vpa ?? paySetting('vpa'))) throw httpError(400, 'Add your UPI ID first');
    setPaySetting('mode', b.mode);
  }
  if (b.payee !== undefined) setPaySetting('payee', String(b.payee || 'Washivo').trim());
  const vpa = paySetting('vpa'), payee = paySetting('payee', 'Washivo');
  const q = vpa ? await permanentQr(vpa, payee) : null;
  return { ok: true, mode: payMode(), vpa, payee, qr: q ? q.file : null };
});

/* the image itself — permanent URL per UPI ID */
route('GET', '/api/pay/qr.png', async (req, res) => {
  const vpa = paySetting('vpa');
  if (!vpa) throw httpError(404, 'No UPI ID configured');
  const q = await permanentQr(vpa, paySetting('payee', 'Washivo'));
  const px = require('node:path');
  const buf = require('node:fs').readFileSync(px.join(__dirname, '..', 'public', q.file));
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, immutable' });
  res.end(buf);
});

/* pay at the centre: reserve the slot, money is collected at the counter */
route('POST', '/api/payments/cash/confirm', async (req) => {
  const u = requireAuth(req);
  const b = await readBody(req);
  return P.settleCash(b.order_id, u.id);
});

/* customer says "I paid" with the UTR from their UPI app */
route('POST', '/api/payments/upi/submit', async (req) => {
  const u = requireAuth(req);
  const b = await readBody(req);
  return P.submitUpi(b.order_id, u.id, b.utr);
});

/* owner queue of payments waiting to be matched, and the two decisions */
route('GET', '/api/staff/payments/pending', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u);
  const rows = all(
    `SELECT p.id, p.order_id, p.amount, p.payment_id AS utr, p.status, p.created_at,
            b.code, b.date, b.slot_start, u2.name AS customer, u2.phone
       FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN users u2 ON u2.id=b.user_id
      WHERE p.status='awaiting_confirmation' ${centreId ? 'AND b.centre_id=?' : ''}
      ORDER BY p.created_at DESC LIMIT 50`, ...(centreId ? [centreId] : []));
  return { pending: rows };
});

route('POST', '/api/staff/payments/:id/confirm', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  return P.confirmUpi(p.id, requireStaffCentre(u));
});

route('POST', '/api/staff/payments/:id/reject', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  return P.rejectUpi(p.id, requireStaffCentre(u), b.reason);
});

/* ---------------- email (SMTP) ---------------- */
route('GET', '/api/admin/mail', async (req) => {
  requireAuth(req, ['admin']);
  const mail = require('./mail');
  return { status: mail.status(), recent: mail.recent(40), templates: mail.templates };
});

route('POST', '/api/admin/mail', async (req) => {
  requireAuth(req, ['admin']);
  const body = await readBody(req);
  const mail = require('./mail');
  mail.saveConfig(body || {});
  const check = await mail.verify();
  return { ok: true, status: mail.status(), verify: check };
});

route('POST', '/api/admin/mail/test', async (req) => {
  requireAuth(req, ['admin']);
  const { to } = await readBody(req);
  const mail = require('./mail');
  const target = String(to || '').trim() || mail.status().from_email;
  const res = await mail.send({ to: target, template: 'test', data: {} });
  return { ok: Boolean(res.ok), ...res, mode: res.mode };
});

route('POST', '/api/mail/test', async (req) => {
  const u = requireAuth(req);
  const me = get('SELECT email FROM users WHERE id=?', u.id);
  const body = await readBody(req);
  const to = String((body && body.to) || (me && me.email) || '').trim();
  if (!to) throw httpError(400, 'Add an email address to your profile first');
  const res = await require('./mail').send({ to, template: 'test', data: {}, userId: u.id });
  return { ok: Boolean(res.ok), to, mode: res.mode };
});

route('POST', '/api/admin/backup', async (req) => {
  requireAuth(req, ['admin']);
  const { backup } = require('./backup');
  const r = backup();
  return { ok: true, file: require('node:path').basename(r.file), kb: Math.round(r.size / 1024), integrity: r.integrity, tables: r.tables };
});

/* ---------- launch readiness: one honest status board ---------- */
route('GET', '/api/admin/readiness', async (req) => {
  requireAuth(req, ['admin']);
  const sms = require('./sms');
  const push = require('./push');
  const pay = require('./payments');
  const fsx = require('node:fs');
  const pathx = require('node:path');

  const smsStatus = sms.status();
  const pushStats = push.stats();

  // backups on this machine
  const bdir = pathx.join(__dirname, '..', 'backups');
  let backups = [];
  try {
    backups = fsx.readdirSync(bdir).filter(f => /^washivo-.*\.db$/.test(f))
      .map(f => (({ mtimeMs, size }) => ({ file: f, kb: Math.round(size / 1024), at: Math.round(mtimeMs) }))(fsx.statSync(pathx.join(bdir, f))))
      .sort((a, b) => b.at - a.at);
  } catch {}
  const lastBackupHrs = backups.length ? Math.round((Date.now() - backups[0].at) / 36e5) : null;

  const counts = {
    active_centres: get("SELECT COUNT(*) n FROM centres WHERE status='active'").n,
    pending_centres: get("SELECT COUNT(*) n FROM centres WHERE status<>'active'").n,
    customers: get("SELECT COUNT(*) n FROM users WHERE role='customer'").n,
    staff: get("SELECT COUNT(*) n FROM users WHERE role='staff'").n,
    admins: get("SELECT COUNT(*) n FROM users WHERE role='admin'").n,
    bookings: get('SELECT COUNT(*) n FROM bookings').n,
    payments: get('SELECT COUNT(*) n FROM payments').n,
    reviews: get('SELECT COUNT(*) n FROM reviews').n,
  };

  // is the public host serving this same build?
  let localBuild = null;
  try { const px = require('node:path'), fsx = require('node:fs'); localBuild = fsx.statSync(px.join(__dirname, '..', 'public', 'app', 'customer', 'app.js')).mtime.toISOString(); } catch {}
  const liveHost = await (async () => {
    const url = process.env.PUBLIC_URL || 'https://washivo.92.60.36.177.sslip.io';
    try {
      const r = await fetch(url + '/api/health', { signal: AbortSignal.timeout(5000) });
      if (!r.ok) {
        return { state: 'partial', detail: `Public link ${url} answers but has no build stamp — it is running an older release.`, fix: 'Deploy this build to the VPS' };
      }
      const j = await r.json();
      if (j && j.build && localBuild && j.build === localBuild) {
        return { state: 'ready', detail: `Public link ${url} is serving this exact build.`, fix: '' };
      }
      return { state: 'partial', detail: `Public link answers, but serves an older build (${j && j.build ? new Date(j.build).toLocaleString('en-IN') : 'unknown'}).`, fix: 'Deploy this build to the VPS' };
    } catch {
      return { state: 'partial', detail: `Public link ${url} did not answer; this copy is served from the PC.`, fix: 'Restore server access and deploy' };
    }
  })();

  const items = [
    {
      key: 'payments', title: 'Real payments', state: pay.LIVE ? 'ready' : 'blocked',
      detail: pay.LIVE ? 'Live gateway connected — customers are charged real money.' : 'Sandbox: bookings complete but no money moves. Add gateway keys to go live.',
      fix: pay.LIVE ? '' : 'Admin → Settings: enter the payment gateway key id + secret',
    },
    {
      key: 'sms', title: 'SMS / WhatsApp OTP', state: smsStatus.configured ? 'ready' : 'blocked',
      detail: smsStatus.configured ? `Sending through ${smsStatus.provider}.` : 'OTP is shown on screen instead of being sent to the phone.',
      fix: smsStatus.configured ? '' : 'Admin → SMS & OTP: paste a provider key, then press Send test',
    },
    {
      key: 'assistant', title: 'AI assistant',
      state: (() => { const u = (get("SELECT value FROM app_settings WHERE key='llm_url'") || {}).value || process.env.WASHIVO_LLM_URL || ''; return u ? 'ready' : 'partial'; })(),
      detail: (() => { const u = (get("SELECT value FROM app_settings WHERE key='llm_url'") || {}).value || process.env.WASHIVO_LLM_URL || ''; const m = (get("SELECT value FROM app_settings WHERE key='llm_model'") || {}).value || ''; return u ? `Conversational answers via ${m || 'configured model'} at ${u}, grounded on live data.` : 'Answers come from the data engine only (no model configured).'; })(),
      fix: (() => { const u = (get("SELECT value FROM app_settings WHERE key='llm_url'") || {}).value || process.env.WASHIVO_LLM_URL || ''; return u ? '' : 'Set an LLM endpoint (Ollama locally, or any OpenAI-compatible key)'; })(),
    },
    {
      key: 'email', title: 'Email delivery',
      state: (() => { try { const m = require('./mail').status(); return m.configured ? 'ready' : 'partial'; } catch { return 'partial'; } })(),
      detail: (() => { try { const m = require('./mail').status(); return m.configured ? `SMTP via ${m.host} · ${m.counts.sent} sent, ${m.counts.failed} failed.` : 'No SMTP configured — OTP and booking emails are captured locally, not delivered.'; } catch { return 'mail module unavailable'; } })(),
      fix: (() => { try { return require('./mail').status().configured ? '' : 'Admin → Email: paste SMTP details (Gmail app password works)'; } catch { return ''; } })(),
    },
    {
      key: 'push', title: 'Phone notifications', state: pushStats.available ? (pushStats.devices ? 'ready' : 'partial') : 'blocked',
      detail: !pushStats.available ? 'Push module not installed.' : pushStats.devices ? `${pushStats.devices} device(s) subscribed, ${pushStats.people} people.` : 'Ready — nobody has turned notifications on yet.',
      fix: pushStats.devices ? '' : 'Open the app on a phone and tap “Turn on notifications”',
    },
    {
      key: 'backup', title: 'Nightly backup', state: lastBackupHrs == null ? 'blocked' : lastBackupHrs <= 36 ? 'ready' : 'partial',
      detail: lastBackupHrs == null ? 'No backup has run yet.' : `${backups.length} snapshot(s), newest ${lastBackupHrs}h old (${backups[0].kb} KB).`,
      fix: lastBackupHrs == null ? 'Run: node server/backup.js' : '',
    },
    {
      key: 'hosting', title: 'Always-on hosting', state: liveHost.state,
      detail: liveHost.detail,
      fix: liveHost.fix,
    },
    {
      key: 'data', title: 'Launch-day data', state: counts.pending_centres === 0 ? 'ready' : 'partial',
      detail: `${counts.active_centres} live centres · ${counts.pending_centres} awaiting verification · ${counts.customers} customers · ${counts.bookings} bookings.`,
      fix: 'Clear test data before launch: node server/reset-demo.js --full',
    },
  ];

  const stateRank = { ready: 0, partial: 1, blocked: 2 };
  return {
    overall: items.every(i => i.state === 'ready') ? 'ready' : items.some(i => i.state === 'blocked') ? 'blocked' : 'partial',
    items, counts,
    payments: { live: pay.LIVE, provider: pay.providerName },
    sms: { configured: smsStatus.configured, provider: smsStatus.provider, channels: smsStatus.channels },
    push: pushStats,
    backups: { count: backups.length, newest: backups[0] || null, keep: 30 },
    checked_at: now(),
  };
});

route('GET', '/api/push/stats', async (req) => {
  requireAuth(req);
  const push = require('./push');
  const rows = all('SELECT user_id, platform, created_at, last_ok, fails FROM push_subs ORDER BY created_at DESC LIMIT 20');
  return { ...push.stats(), recent: rows };
});

route('POST', '/api/push/test', async (req) => {
  const u = requireAuth(req);
  const push = require('./push');
  const res = await push.sendToUsers(u.id, { title: 'Washivo test', body: 'Notifications are on. We will ping you about your wash.', tag: 'test' });
  return { ok: true, ...res };
});

route('GET', '/api/me', async (req) => publicUser(requireAuth(req)));
route('PATCH', '/api/me', async (req) => {
  const u = requireAuth(req);
  const { name, email } = await readBody(req);
  run('UPDATE users SET name=?, email=? WHERE id=?', String(name || u.name).trim() || u.name, String(email || '').toLowerCase(), u.id);
  return publicUser(get('SELECT * FROM users WHERE id=?', u.id));
});
route('POST', '/api/me/password', async (req) => {
  const u = requireAuth(req);
  const { old_password, new_password } = await readBody(req);
  if (!verifyPassword(String(old_password || ''), u.password_hash)) throw httpError(400, 'Current password is incorrect');
  if (String(new_password || '').length < 6) throw httpError(400, 'New password must be at least 6 characters');
  run('UPDATE users SET password_hash=? WHERE id=?', hashPassword(new_password), u.id);
  notify(u.id, 'security', 'Password changed', 'Your Washivo account password was updated successfully.', {});
  return { ok: true };
});

/* ---------- VEHICLES ---------- */
const VEHICLE_TYPES = ['hatchback', 'sedan', 'suv', 'mpv', 'luxury', 'suv_luxury'];
route('GET', '/api/vehicles', async (req) => {
  const u = requireAuth(req);
  return all('SELECT * FROM vehicles WHERE user_id=? ORDER BY created_at DESC', u.id)
    .map(v => ({ ...v, default: false }));
});
route('POST', '/api/vehicles', async (req) => {
  const u = requireAuth(req);
  const b = await readBody(req);
  const reg = String(b.reg_no || '').trim().toUpperCase().replace(/\s+/g, '');
  if (reg.length < 6) throw httpError(400, 'Enter a valid registration number (e.g. GJ01AB1234)');
  if (!b.make || !b.model) throw httpError(400, 'Car make and model are required');
  if (!VEHICLE_TYPES.includes(b.type)) throw httpError(400, 'Select a valid vehicle type');
  const vid = id('veh');
  run('INSERT INTO vehicles (id, user_id, reg_no, make, model, type, fuel, color, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    vid, u.id, reg, String(b.make).trim(), String(b.model).trim(), b.type, String(b.fuel || 'Petrol'), String(b.color || '').trim(), now());
  return get('SELECT * FROM vehicles WHERE id=?', vid);
});
route('PATCH', '/api/vehicles/:id', async (req, res, p) => {
  const u = requireAuth(req);
  const v = get('SELECT * FROM vehicles WHERE id=? AND user_id=?', p.id, u.id);
  if (!v) throw httpError(404, 'Vehicle not found');
  const b = await readBody(req);
  run('UPDATE vehicles SET reg_no=?, make=?, model=?, type=?, fuel=?, color=? WHERE id=?',
    String(b.reg_no ?? v.reg_no).trim().toUpperCase().replace(/\s+/g, ''), String(b.make ?? v.make).trim(),
    String(b.model ?? v.model).trim(), VEHICLE_TYPES.includes(b.type) ? b.type : v.type,
    String(b.fuel ?? v.fuel), String(b.color ?? v.color).trim(), v.id);
  return get('SELECT * FROM vehicles WHERE id=?', v.id);
});
route('DELETE', '/api/vehicles/:id', async (req, res, p) => {
  const u = requireAuth(req);
  const upcoming = get(`SELECT id FROM bookings WHERE vehicle_id=? AND user_id=? AND date>=? AND status IN ('pending_payment','confirmed','in_progress')`,
    p.id, u.id, dateStr());
  if (upcoming) throw httpError(409, 'This vehicle has upcoming bookings. Cancel them first.');
  const del = run('DELETE FROM vehicles WHERE id=? AND user_id=?', p.id, u.id);
  // only claim success if a row of THIS user was actually removed
  if (!del || del.changes === 0) throw httpError(404, 'Vehicle not found');
  return { ok: true };
});

/* ---------- CENTRES ---------- */
route('GET', '/api/centres', async (req) => {
  const u = auth(req);
  const lat = req.query.lat != null && req.query.lat !== '' ? Number(req.query.lat) : KALOL.lat;
  const lng = req.query.lng != null && req.query.lng !== '' ? Number(req.query.lng) : KALOL.lng;
  expireStaleBookings();
  let list = all("SELECT * FROM centres WHERE status='active'");
  const today = dateStr();
  list = list.map(c => {
    const svc = all('SELECT * FROM centre_services WHERE centre_id=? AND active=1 ORDER BY price ASC', c.id);
    const nextSlot = nextAvailable(c, today);
    return centreShape(c, lat, lng, {
      services: svc.map(serviceShape),
      categories: [...new Set(svc.map(s => s.category))],
      next_slot: nextSlot,
      is_booked_peak: false,
    });
  });
  const sort = req.query.sort || 'distance';
  const sorters = {
    distance: (a, b) => (a.distance_km ?? 99) - (b.distance_km ?? 99),
    price: (a, b) => a.min_price - b.min_price,
    rating: (a, b) => b.rating - a.rating,
    availability: (a, b) => (a.next_slot?.start || 'zz').localeCompare(b.next_slot?.start || 'zz'),
  };
  if (req.query.open_now === '1') list = list.filter(c => c.open_now);
  if (req.query.category) list = list.filter(c => c.categories.includes(req.query.category));
  list.sort(sorters[sort] || sorters.distance);
  return { centres: list, user_location: { lat, lng }, total: list.length };
});

function nextAvailable(centre, today) {
  for (let d = 0; d < 7; d++) {
    const date = new Date(Date.now() + d * DAY_MS);
    const ds = dateStr(date);
    if (!isOpenOn(centre, ds)) continue;
    const grid = slotGrid(centre, ds, 30);
    const free = grid.find(s => s.available);
    if (free) return { date: ds, start: free.start };
  }
  return null;
}

route('GET', '/api/centres/:id', async (req, res, p) => {
  const c = get('SELECT * FROM centres WHERE id=?', p.id);
  if (!c) throw httpError(404, 'Centre not found');
  const lat = req.query.lat != null && req.query.lat !== '' ? Number(req.query.lat) : KALOL.lat;
  const lng = req.query.lng != null && req.query.lng !== '' ? Number(req.query.lng) : KALOL.lng;
  const svc = all('SELECT * FROM centre_services WHERE centre_id=? ORDER BY sort ASC, price ASC', c.id);
  const reviews = all(
    `SELECT r.*, u.name AS user_name FROM reviews r JOIN users u ON u.id=r.user_id
     WHERE r.centre_id=? ORDER BY r.created_at DESC LIMIT 20`, c.id);
  const today = dateStr();
  return {
    ...centreShape(c, lat, lng, { next_slot: nextAvailable(c, today) }),
    services: svc.map(serviceShape),
    team: all('SELECT name, role FROM centre_workers WHERE centre_id=? AND active=1 ORDER BY created_at ASC', c.id),
    worker_count: get('SELECT COUNT(*) n FROM centre_workers WHERE centre_id=? AND active=1', c.id).n,
    reviews: reviews.map(r => ({ id: r.id, rating: r.rating, comment: r.comment, user_name: r.user_name.split(' ')[0] + ' ' + (r.user_name.split(' ')[1]?.[0] || ''), created_at: r.created_at })),
    upcoming: slotGrid(c, today, 30).filter(s => s.available).length,
  };
});

route('GET', '/api/centres/:id/slots', async (req, res, p) => {
  const c = get('SELECT * FROM centres WHERE id=?', p.id);
  if (!c) throw httpError(404, 'Centre not found');
  const date = String(req.query.date || dateStr());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Invalid date');
  const svc = get('SELECT * FROM centre_services WHERE id=? AND centre_id=?', req.query.service_id || null, c.id);
  const duration = svc ? svc.duration_min : 30;
  expireStaleBookings();
  const grid = slotGrid(c, date, duration);
  return {
    date, centre_id: c.id, service_id: svc?.id || null, duration_min: duration,
    hours_open: c.hours_open, hours_close: c.hours_close, capacity: c.capacity,
    open_today: isOpenOn(c, date),
    slots: grid,
    available_count: grid.filter(s => s.available).length,
  };
});

route('GET', '/api/compare', async (req, res, p) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 4);
  if (ids.length < 2) throw httpError(400, 'Pick at least 2 centres to compare');
  const lat = req.query.lat != null ? Number(req.query.lat) : KALOL.lat;
  const lng = req.query.lng != null ? Number(req.query.lng) : KALOL.lng;
  const today = dateStr();
  const centres = ids.map(cid => {
    const c = get('SELECT * FROM centres WHERE id=?', cid);
    if (!c) return null;
    const svc = all('SELECT * FROM centre_services WHERE centre_id=? AND active=1 ORDER BY price ASC', c.id);
    return {
      ...centreShape(c, lat, lng, { next_slot: nextAvailable(c, today) }),
      services: svc.map(serviceShape),
      categories: [...new Set(svc.map(s => s.category))],
    };
  }).filter(Boolean);
  return { centres, baseline: { cheapest: centres.reduce((a, b) => a.min_price <= b.min_price ? a : b).id, closest: centres.reduce((a, b) => (a.distance_km ?? 99) <= (b.distance_km ?? 99) ? a : b).id, top_rated: centres.reduce((a, b) => a.rating >= b.rating ? a : b).id } };
});

route('POST', '/api/centres/:id/reviews', async (req, res, p) => {
  const u = requireAuth(req);
  const { rating, comment, booking_id } = await readBody(req);
  const r = Math.min(5, Math.max(1, Number(rating) || 0));
  if (!r) throw httpError(400, 'Select a rating');
  const b = get('SELECT * FROM bookings WHERE id=? AND user_id=?', booking_id, u.id);
  if (!b || b.status !== 'completed') throw httpError(403, 'You can review only after a completed wash');
  if (b.reviewed) throw httpError(409, 'You already reviewed this wash');
  run('INSERT INTO reviews (id, centre_id, user_id, booking_id, rating, comment, created_at) VALUES (?,?,?,?,?,?,?)',
    id('rev'), p.id, u.id, booking_id, r, String(comment || '').slice(0, 500), now());
  run('UPDATE bookings SET reviewed=1 WHERE id=?', booking_id);
  const agg = get('SELECT AVG(rating) a, COUNT(*) n FROM reviews WHERE centre_id=?', p.id);
  run('UPDATE centres SET rating=?, review_count=? WHERE id=?', Number(agg.a).toFixed(2), agg.n, p.id);
  notifyCentre(p.id, 'review', 'New review', `${'★'.repeat(r)}${'☆'.repeat(5 - r)} — ${String(comment || '').slice(0, 120)}`, { booking_id });
  return { ok: true, rating: Number(agg.a).toFixed(1), review_count: agg.n };
});

/* ---------- BOOKINGS ---------- */
route('POST', '/api/bookings', async (req) => {
  const u = requireAuth(req);
  expireStaleBookings();
  const b = await readBody(req);
  const centre = get('SELECT * FROM centres WHERE id=? AND status=\'active\'', b.centre_id);
  if (!centre) throw httpError(404, 'Centre not found or not accepting bookings');
  const vehicle = get('SELECT * FROM vehicles WHERE id=? AND user_id=?', b.vehicle_id, u.id);
  if (!vehicle) throw httpError(400, 'Select one of your vehicles');
  const svc = get('SELECT * FROM centre_services WHERE id=? AND centre_id=? AND active=1', b.service_id, centre.id);
  if (!svc) throw httpError(400, 'Select a valid service package');
  const date = String(b.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Select a valid date');
  if (date < dateStr()) throw httpError(400, 'Cannot book a slot in the past');
  if (date > dateStr(new Date(Date.now() + 30 * DAY_MS))) throw httpError(400, 'Bookings open up to 30 days ahead');
  if (!isOpenOn(centre, date)) throw httpError(400, 'The centre is closed on this day');
  const start = String(b.slot_start || '');
  const end = hhmm(minutesOf(start) + svc.duration_min);
  if (minutesOf(start) < minutesOf(centre.hours_open) || minutesOf(end) > minutesOf(centre.hours_close))
    throw httpError(400, 'That slot is outside the centre’s operating hours');

  const bookingId = id('bkg');
  const code = bookingCode();
  try {
    tx(() => {
      const blocked = get('SELECT * FROM slot_blocks WHERE centre_id=? AND date=? AND start_time < ? AND end_time > ?',
        centre.id, date, end, start);
      if (blocked) {
        const e = httpError(409, blocked.reason ? `The centre closed this slot — ${blocked.reason}` : 'The centre closed this slot. Pick another time.');
        e.code = 'SLOT_BLOCKED';
        throw e;
      }
      const conflicts = all(
        `SELECT b.id FROM bookings b WHERE b.centre_id=? AND b.date=? AND b.status IN ('pending_payment','confirmed','in_progress')
         AND b.slot_start < ? AND b.slot_end > ?`, centre.id, date, end, start);
      if (conflicts.length >= centre.capacity) {
        const e = httpError(409, 'That slot just got booked. Pick another time.');
        e.code = 'SLOT_TAKEN';
        throw e;
      }
      run(`INSERT INTO bookings (id, code, user_id, centre_id, vehicle_id, service_id, date, slot_start, slot_end, status, stage, amount, notes, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,'pending_payment','queued',?,?,?)`,
        bookingId, code, u.id, centre.id, vehicle.id, svc.id, date, start, end, svc.price, String(b.notes || '').slice(0, 300), now());
    });
  } catch (e) {
    if (e.code === 'SLOT_TAKEN') {
      sse.broadcast({ event: 'centre:update', data: { centre_id: centre.id, date } });
    }
    throw e;
  }
  const order = P.createOrder(bookingId, u.id);
  sse.broadcast({ event: 'centre:update', data: { centre_id: centre.id, date } });
  return { booking: getBookingShape(bookingId), payment_order: order };
});

route('GET', '/api/bookings', async (req) => {
  const u = requireAuth(req);
  const filter = req.query.filter || 'upcoming';
  const today = dateStr();
  let sql = `SELECT b.*, v.reg_no, v.make, v.model, v.type AS vehicle_type, c.name AS centre_name, c.address AS centre_address,
             s.name AS service_name, s.category AS service_category, s.duration_min
             FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centres c ON c.id=b.centre_id
             JOIN centre_services s ON s.id=b.service_id WHERE b.user_id=?`;
  if (filter === 'upcoming') sql += ` AND (b.date>=? OR b.status IN ('in_progress')) AND b.status NOT IN ('cancelled','completed','payment_failed')`;
  else if (filter === 'past') sql += ` AND (b.date<? OR b.status IN ('completed','cancelled','payment_failed'))`;
  const rows = filter === 'upcoming' ? all(sql + ' ORDER BY b.date ASC, b.slot_start ASC', u.id, today) : all(sql + ' ORDER BY b.date DESC, b.slot_start DESC', u.id, today);
  return { bookings: rows.map(bookingRowShape) };
});

route('GET', '/api/bookings/:id', async (req, res, p) => {
  const u = requireAuth(req);
  const b = get('SELECT * FROM bookings WHERE id=? AND user_id=?', p.id, u.id);
  if (!b) throw httpError(404, 'Booking not found');
  return { booking: getBookingShape(b.id), track: trackShape(b) };
});

route('GET', '/api/bookings/:id/track', async (req, res, p) => {
  const u = requireAuth(req);
  const b = get('SELECT * FROM bookings WHERE id=? AND user_id=?', p.id, u.id);
  if (!b) throw httpError(404, 'Booking not found');
  return trackShape(b);
});

route('POST', '/api/bookings/:id/cancel', async (req, res, p) => {
  const u = requireAuth(req);
  const b = get('SELECT * FROM bookings WHERE id=? AND user_id=?', p.id, u.id);
  if (!b) throw httpError(404, 'Booking not found');
  if (['cancelled', 'completed'].includes(b.status)) throw httpError(400, 'This booking cannot be cancelled');
  const { reason } = await readBody(req);
  const refund = P.computeRefund(b);
  tx(() => {
    run("UPDATE bookings SET status='cancelled', cancel_reason=? WHERE id=?", String(reason || 'Cancelled by customer').slice(0, 200), b.id);
    run("UPDATE payments SET status='failed', failure_reason='Booking cancelled' WHERE booking_id=? AND status='created'", b.id);
  });
  const refundRow = b.status === 'pending_approval'
    ? P.refundFull(b.id, 'Cancelled before the centre accepted — full refund')
    : P.refundBooking(b.id, u.id);
  P.refreshQueue(b.centre_id, b.date);
  sse.broadcast({ event: 'centre:update', data: { centre_id: b.centre_id, date: b.date } });
  notifyCentre(b.centre_id, 'booking', 'Booking cancelled', `${b.code} was cancelled by the customer.`, { booking_id: b.id });
  return { ok: true, refund: { amount: refundRow?.refund_amount ?? 0, reason: refund.reason }, booking: getBookingShape(b.id) };
});

function bookingRowShape(r) {
  return {
    id: r.id, code: r.code, date: r.date, slot_start: r.slot_start, slot_end: r.slot_end,
    status: r.status, stage: r.stage, amount: r.amount, queue_pos: r.queue_pos, eta_at: r.eta_at,
    started_at: r.started_at, completed_at: r.completed_at, cancel_reason: r.cancel_reason,
    created_at: r.created_at, reviewed: !!r.reviewed, notes: r.notes,
    vehicle: { id: r.vehicle_id, reg_no: r.reg_no, make: r.make, model: r.model, type: r.vehicle_type },
    centre: { id: r.centre_id, name: r.centre_name, address: r.centre_address },
    service: { id: r.service_id, name: r.service_name, category: r.service_category, duration_min: r.duration_min },
    // present only where the caller's SQL joins users (admin views)
    customer: r.customer_name ? { name: r.customer_name, phone: r.customer_phone || '' } : undefined,
  };
}
function getBookingShape(bookingId) {
  const r = get(`SELECT b.*, v.reg_no, v.make, v.model, v.type AS vehicle_type, c.name AS centre_name, c.address AS centre_address, c.phone AS centre_phone,
     s.name AS service_name, s.category AS service_category, s.duration_min
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centres c ON c.id=b.centre_id
     JOIN centre_services s ON s.id=b.service_id WHERE b.id=?`, bookingId);
  const pay = get('SELECT * FROM payments WHERE booking_id=? ORDER BY created_at DESC LIMIT 1', bookingId);
  return {
    ...bookingRowShape(r),
    centre_phone: r.centre_phone,
    payment: pay ? { status: pay.status, method: pay.method, amount: pay.amount, payment_id: pay.payment_id, refund_amount: pay.refund_amount, refund_reason: pay.refund_reason } : null,
  };
}
const STAGES = [
  { key: 'queued', label: 'Waiting in queue' },
  { key: 'exterior', label: 'Exterior washing' },
  { key: 'interior', label: 'Interior cleaning' },
  { key: 'drying', label: 'Drying & finishing' },
  { key: 'completed', label: 'Wash completed' },
];
const STAGE_PERCENT = { queued: 5, exterior: 40, interior: 70, drying: 90, completed: 100 };
function trackShape(b) {
  const idx = STAGES.findIndex(s => s.key === b.stage);
  const percent = b.status === 'completed' ? 100 : b.status === 'pending_approval' ? 0 : (STAGE_PERCENT[b.stage] ?? 0);
  const remaining = b.eta_at ? Math.max(0, Math.round((b.eta_at - now()) / 60000)) : null;
  return {
    booking_id: b.id, code: b.code, status: b.status, stage: b.stage, stage_index: idx, stages: STAGES,
    queue_pos: b.queue_pos, eta_at: b.eta_at, started_at: b.started_at, completed_at: b.completed_at,
    worker_name: b.worker_id ? (get('SELECT name FROM centre_workers WHERE id=?', b.worker_id) || {}).name || null : null,
    progress: {
      percent,
      remaining_min: remaining,
      label: b.status === 'pending_approval' ? 'Waiting for the centre'
        : b.status === 'completed' ? 'Wash complete'
        : b.stage === 'queued' ? `In queue${b.queue_pos ? ' · #' + b.queue_pos : ''}`
        : b.stage === 'exterior' ? 'Exterior washing'
        : b.stage === 'interior' ? 'Interior cleaning'
        : b.stage === 'drying' ? 'Drying & finishing' : 'Completed',
    },
    updated_at: now(),
  };
}

/* ---------- PAYMENTS ---------- */
route('POST', '/api/payments/order', async (req) => {
  const u = requireAuth(req);
  const { booking_id } = await readBody(req);
  return P.createOrder(booking_id, u.id);
});
route('POST', '/api/payments/checkout', async (req) => {
  const u = requireAuth(req);
  const { order_id, method, ...rest } = await readBody(req);
  const pay = get('SELECT * FROM payments WHERE order_id=?', order_id);
  if (!pay) throw httpError(404, 'Payment order not found');
  const booking = get('SELECT * FROM bookings WHERE id=? AND user_id=?', pay.booking_id, u.id);
  if (!booking) throw httpError(403, 'Not your payment');
  // pay-at-centre orders are simply reserved — no charge to simulate
  if (pay.provider === 'cash') {
    const res = P.settleCash(order_id, u.id);
    emailBookingConfirmation(pay.booking_id);
    return { status: 'success', pay_at_centre: true, booking: getBookingShape(pay.booking_id), booking_status: res.status };
  }
  if (P.LIVE) throw httpError(400, 'Live Razorpay checkout is used when keys are configured');
  if (payMode() === 'upi') throw httpError(400, 'Pay to the centre\'s UPI QR and submit the reference number');
  if (payMode() === 'cash') throw httpError(400, 'This centre collects payment at the counter');
  const result = P.sandboxCharge(order_id, method, rest);
  if (result.status === 'success') {
    P.verifyPayment({ order_id, payment_id: result.payment_id, signature: result.signature });
    emailBookingConfirmation(pay.booking_id);
    return { status: 'success', booking: getBookingShape(pay.booking_id) };
  }
  return { status: 'failed', reason: result.reason, payment_id: result.payment_id };
});
route('POST', '/api/payments/verify', async (req) => {
  const u = requireAuth(req);
  const body = await readBody(req);
  const pay = get('SELECT * FROM payments WHERE order_id=?', body.order_id);
  if (!pay || get('SELECT user_id FROM bookings WHERE id=?', pay.booking_id).user_id !== u.id) throw httpError(404, 'Payment not found');
  const receipt = P.verifyPayment(body);
  emailBookingConfirmation(pay.booking_id);
  return { receipt };
});
route('GET', '/api/payments', async (req) => {
  const u = requireAuth(req);
  const rows = all(
    `SELECT p.*, b.code, b.date, b.slot_start, c.name AS centre_name FROM payments p
     JOIN bookings b ON b.id=p.booking_id JOIN centres c ON c.id=b.centre_id
     WHERE b.user_id=? AND p.status IN ('paid','refunded','pay_at_centre') ORDER BY p.created_at DESC`, u.id);
  return { payments: rows };
});
route('GET', '/api/payments/:id/receipt', async (req, res, p) => {
  const u = requireAuth(req);
  const pay = get('SELECT * FROM payments WHERE id=?', p.id);
  if (!pay) throw httpError(404, 'Payment not found');
  const booking = get('SELECT * FROM bookings WHERE id=? AND user_id=?', pay.booking_id, u.id);
  if (!booking) throw httpError(403, 'Not your receipt');
  return { receipt: P.getReceipt(pay.booking_id) };
});

/* ---------- NOTIFICATIONS ---------- */
route('GET', '/api/notifications', async (req) => {
  const u = requireAuth(req);
  const rows = all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 60', u.id);
  const unread = get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0', u.id).n;
  return { notifications: rows.map(n => ({ ...n, data: JSON.parse(n.data) })), unread };
});
route('POST', '/api/notifications/read', async (req) => {
  const u = requireAuth(req);
  const { ids } = await readBody(req);
  if (Array.isArray(ids) && ids.length) {
    for (const nid of ids) run('UPDATE notifications SET read=1 WHERE id=? AND user_id=?', nid, u.id);
  } else {
    run('UPDATE notifications SET read=1 WHERE user_id=?', u.id);
  }
  return { ok: true };
});

/* ---------- COMPLAINTS ---------- */
route('GET', '/api/complaints', async (req) => {
  const u = requireAuth(req);
  return { complaints: all('SELECT * FROM complaints WHERE user_id=? ORDER BY created_at DESC', u.id) };
});
route('POST', '/api/complaints', async (req) => {
  const u = requireAuth(req);
  const { subject, body, booking_id } = await readBody(req);
  if (!String(subject || '').trim()) throw httpError(400, 'Add a subject');
  const cid = id('cmp');
  const code = 'CMP' + crypto.randomBytes(3).toString('hex').toUpperCase();
  run('INSERT INTO complaints (id, code, user_id, booking_id, subject, body, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
    cid, code, u.id, booking_id || null, String(subject).trim().slice(0, 150), String(body || '').slice(0, 1000), now(), now());
  return { complaint: get('SELECT * FROM complaints WHERE id=?', cid) };
});

/* ===================== CENTRE STAFF ===================== */
route('GET', '/api/staff/overview', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  if (!centreId) throw httpError(400, 'No centre linked to this account');
  const today = dateStr();
  const rows = all(
    `SELECT b.*, v.reg_no, v.make, v.model, v.type AS vehicle_type, s.name AS service_name, s.category, s.duration_min,
     us.name AS customer_name, us.phone AS customer_phone
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centre_services s ON s.id=b.service_id
     JOIN users us ON us.id=b.user_id WHERE b.centre_id=? AND b.date=? AND b.status IN ('confirmed','in_progress','completed','no_show')
     ORDER BY b.slot_start ASC`, centreId, today);
  const inQueue = rows.filter(b => b.status === 'confirmed' && b.stage === 'queued');
  const inProgress = rows.filter(b => b.status === 'in_progress');
  const done = rows.filter(b => b.status === 'completed');
  const revenue = get(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN bookings b ON b.id=p.booking_id
    WHERE b.centre_id=? AND p.status='paid' AND date(p.paid_at/1000,'unixepoch')=?`, centreId, today).s;
  // paid bookings waiting for the owner to accept (approval mode)
  const pending = all(
    `SELECT b.*, v.reg_no, v.make, v.model, v.type AS vehicle_type, s.name AS service_name, s.category, s.duration_min,
     us.name AS customer_name, us.phone AS customer_phone
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centre_services s ON s.id=b.service_id
     JOIN users us ON us.id=b.user_id
     WHERE b.centre_id=? AND b.status='pending_approval' AND b.date>=? ORDER BY b.date ASC, b.slot_start ASC`, centreId, today);
  return {
    centre: centreShape(get('SELECT * FROM centres WHERE id=?', centreId)),
    today: { total: rows.length, in_queue: inQueue.length, in_progress: inProgress.length, completed: done.length, revenue,
             pending_approval: pending.length },
    bookings: rows.map(staffBookingShape),
    pending_approvals: pending.map(staffBookingShape),
  };
});
function staffBookingShape(b) {
  return {
    id: b.id, code: b.code, date: b.date, slot_start: b.slot_start, slot_end: b.slot_end, status: b.status,
    stage: b.stage, queue_pos: b.queue_pos, eta_at: b.eta_at, amount: b.amount, started_at: b.started_at,
    completed_at: b.completed_at, notes: b.notes,
    vehicle: { reg_no: b.reg_no, make: b.make, model: b.model, type: b.vehicle_type },
    service: { name: b.service_name, category: b.category, duration_min: b.duration_min },
    customer: { name: b.customer_name, phone: b.customer_phone },
    worker: b.worker_id ? (() => { const w = get('SELECT id, name, role FROM centre_workers WHERE id=?', b.worker_id); return w || null; })() : null,
  };
}
route('GET', '/api/staff/bookings', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const date = String(req.query.date || dateStr());
  const rows = all(
    `SELECT b.*, v.reg_no, v.make, v.model, v.type AS vehicle_type, s.name AS service_name, s.category, s.duration_min,
     us.name AS customer_name, us.phone AS customer_phone
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centre_services s ON s.id=b.service_id
     JOIN users us ON us.id=b.user_id WHERE b.centre_id=? AND b.date=? AND b.status IN ('confirmed','in_progress','completed','no_show','pending_approval')
     ORDER BY b.slot_start ASC`, centreId, date);
  return { date, centre_id: centreId, bookings: rows.map(staffBookingShape) };
});
/* Booking emails: confirmation to the customer, alert to the centre's owner. */
async function emailBookingConfirmation(bookingId) {
  try {
    const mail = require('./mail');
    const b = get('SELECT * FROM bookings WHERE id=?', bookingId);
    if (!b) return;
    const centre = get('SELECT name FROM centres WHERE id=?', b.centre_id);
    const svc = get('SELECT name FROM centre_services WHERE id=?', b.service_id);
    const veh = get('SELECT reg_no, make, model FROM vehicles WHERE id=?', b.vehicle_id);
    const cust = get('SELECT name, email, phone FROM users WHERE id=?', b.user_id);
    const amount = '₹' + Number(b.amount).toLocaleString('en-IN');
    const data = {
      code: b.code, centre: centre ? centre.name : 'Washivo',
      service: svc ? svc.name : 'Car wash',
      date: b.date, slot: b.slot_start, amount,
      car: veh ? `${veh.reg_no} · ${veh.make} ${veh.model}` : '',
    };
    if (cust && cust.email) await mail.send({ to: cust.email, template: 'booking_confirmed', data, userId: b.user_id });
    const owners = all('SELECT u.email, u.id FROM centre_staff cs JOIN users u ON u.id=cs.user_id WHERE cs.centre_id=? AND cs.staff_role IN (\'owner\',\'manager\')', b.centre_id);
    for (const o of owners) {
      if (o.email) await mail.send({ to: o.email, template: 'owner_new_booking', data: { ...data, customer: cust ? cust.name : '' }, userId: o.id });
    }
  } catch (e) { /* email must never break a booking */ }
}

route('POST', '/api/staff/bookings/:id/stage', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!b) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && b.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  const { stage } = await readBody(req);
  const order = ['queued', 'exterior', 'interior', 'drying', 'completed'];
  if (!order.includes(stage)) throw httpError(400, 'Invalid stage');
  if (b.status !== 'confirmed' && b.status !== 'in_progress') throw httpError(400, `Cannot update a ${b.status} booking`);
  const startedAt = b.started_at || (stage !== 'queued' ? now() : null);
  run('UPDATE bookings SET stage=?, status=?, started_at=?, completed_at=? WHERE id=?',
    stage, stage === 'completed' ? 'completed' : 'in_progress', startedAt, stage === 'completed' ? now() : null, b.id);
  P.refreshQueue(b.centre_id, b.date);
  const fresh = get('SELECT * FROM bookings WHERE id=?', b.id);
  const labels = { queued: 'Back in the queue', exterior: 'Exterior washing started', interior: 'Interior cleaning started', drying: 'Drying & finishing', completed: 'Wash completed 🚗' };
  notify(b.user_id, 'wash', labels[stage], `${fresh.code} · ${b.date} — status updated by the centre.`, { booking_id: b.id });
  sse.push(b.user_id, { event: 'booking:update', data: trackShape(fresh) });
  try {
    const cust = get('SELECT email FROM users WHERE id=?', b.user_id);
    if (cust && cust.email) {
      const centreName = (get('SELECT name FROM centres WHERE id=?', b.centre_id) || {}).name || 'Your centre';
      require('./mail').send({ to: cust.email, template: 'stage_update', data: { code: fresh.code, stage: labels[stage], centre: centreName }, userId: b.user_id }).catch(() => {});
    }
  } catch {}
  sse.broadcast({ event: 'centre:update', data: { centre_id: b.centre_id, date: b.date } });
  return { booking: staffBookingShape(fresh), track: trackShape(fresh) };
});
route('POST', '/api/staff/bookings/:id/no-show', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!b) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && b.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  run("UPDATE bookings SET status='no_show' WHERE id=?", b.id);
  P.refreshQueue(b.centre_id, b.date);
  notify(b.user_id, 'booking', 'Marked as no-show', `Your booking ${b.code} was marked no-show by the centre. Contact the centre if this is wrong.`, { booking_id: b.id });
  sse.broadcast({ event: 'centre:update', data: { centre_id: b.centre_id, date: b.date } });
  return { ok: true };
});
/* ---------- owner accepts or rejects a paid request (approval mode) ---------- */
route('POST', '/api/staff/bookings/:id/accept', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!b) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && b.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  if (b.status !== 'pending_approval') throw httpError(400, 'This booking is not awaiting approval');
  run("UPDATE bookings SET status='confirmed', stage='queued' WHERE id=?", b.id);
  P.refreshQueue(b.centre_id, b.date);
  const fresh = get('SELECT * FROM bookings WHERE id=?', b.id);
  notify(b.user_id, 'booking', 'Booking accepted ✅',
    `${b.code} is confirmed by the centre — ${b.date} at ${b.slot_start}.`, { booking_id: b.id });
  sse.push(b.user_id, { event: 'booking:update', data: trackShape(fresh) });
  sse.broadcast({ event: 'centre:update', data: { centre_id: b.centre_id, date: b.date } });
  return { ok: true, status: 'confirmed', booking_code: b.code };
});

route('POST', '/api/staff/bookings/:id/decline', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!b) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && b.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  if (b.status !== 'pending_approval') throw httpError(400, 'This booking is not awaiting approval');
  const body = await readBody(req);
  const reason = String(body.reason || '').trim().slice(0, 200) || 'The centre could not take this booking';
  run("UPDATE bookings SET status='declined', cancel_reason=? WHERE id=?", reason, b.id);
  const refund = P.refundFull(b.id, 'Booking declined by the centre — full refund');
  P.refreshQueue(b.centre_id, b.date);
  notify(b.user_id, 'booking', 'Booking could not be accepted',
    `${b.code} was declined by the centre.${refund ? ` ₹${refund.refund_amount} is refunded in full (3–5 working days).` : ''} You can pick another slot.`,
    { booking_id: b.id });
  const fresh = get('SELECT * FROM bookings WHERE id=?', b.id);
  sse.push(b.user_id, { event: 'booking:update', data: trackShape(fresh) });
  sse.broadcast({ event: 'centre:update', data: { centre_id: b.centre_id, date: b.date } });
  return { ok: true, status: 'declined', refunded: refund ? refund.refund_amount : 0, reason };
});

/* ---------- owner publishes their own shop (goes live for customers immediately) ---------- */
route('GET', '/api/staff/readiness', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const c = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!c) throw httpError(404, 'Centre not found');
  const services = get('SELECT COUNT(*) n FROM centre_services WHERE centre_id=? AND active=1', centreId).n;
  const photos = safeJson(c.photos, []).length;
  const checks = {
    services: { ok: services > 0, label: `At least one service with a price (${services})` },
    photos: { ok: photos >= 2, label: `At least 2 shop photos (${photos})` },
    address: { ok: String(c.address || '').trim().length >= 6, label: 'Full address written' },
    phone: { ok: String(c.phone || '').replace(/\D/g, '').length === 10, label: 'Contact number' },
    hours: { ok: Boolean(c.hours_open && c.hours_close), label: 'Opening and closing time' },
  };
  return {
    status: c.status, verified: !!c.verified,
    ready: Object.values(checks).every((x) => x.ok),
    checks: Object.entries(checks).map(([k, v]) => ({ key: k, ...v })),
  };
});

route('POST', '/api/staff/centre/publish', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u);
  const c = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!c) throw httpError(404, 'Centre not found');
  const services = get('SELECT COUNT(*) n FROM centre_services WHERE centre_id=? AND active=1', centreId).n;
  const photos = safeJson(c.photos, []).length;
  if (!services) throw httpError(400, 'Add at least one service with a price first');
  if (photos < 2) throw httpError(400, `Add at least 2 shop photos first (you have ${photos})`);
  if (String(c.address || '').trim().length < 6) throw httpError(400, 'Add the full address first');
  run("UPDATE centres SET status='active' WHERE id=?", centreId);
  sse.broadcast({ event: 'centre:update', data: { centre_id: centreId } });
  notifyCentre(centreId, 'centre', 'Your shop is live 🎉',
    `${c.name} is now visible to customers in Kalol. Bookings can come in immediately.`, {});
  return { ok: true, status: 'active', centre: centreShape(get('SELECT * FROM centres WHERE id=?', centreId)) };
});

route('GET', '/api/staff/centre', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const c = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!c) throw httpError(404, 'Centre not found');
  const services = all('SELECT * FROM centre_services WHERE centre_id=? ORDER BY sort ASC, price ASC', c.id);
  const reviews = all(`SELECT r.*, us.name AS user_name FROM reviews r JOIN users us ON us.id=r.user_id WHERE r.centre_id=? ORDER BY r.created_at DESC LIMIT 30`, c.id);
  const earnings = get(`SELECT COALESCE(SUM(p.amount),0) s FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE b.centre_id=? AND p.status='paid'`, centreId).s;
  return { centre: { ...centreShape(c), verified: !!c.verified }, services: services.map(serviceShape), reviews, lifetime_earnings: earnings };
});
route('PUT', '/api/staff/centre', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const centreId = requireStaffCentre(u) || String(b.centre_id || '');
  const c = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!c) throw httpError(404, 'Centre not found');
  run(`UPDATE centres SET name=?, tagline=?, address=?, phone=?, hours_open=?, hours_close=?, weekly_off=?, capacity=? WHERE id=?`,
    String(b.name ?? c.name).trim() || c.name, String(b.tagline ?? c.tagline), String(b.address ?? c.address).trim(),
    String(b.phone ?? c.phone), /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hours_open ?? '') ? b.hours_open : c.hours_open,
    /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hours_close ?? '') ? b.hours_close : c.hours_close,
    String(b.weekly_off ?? c.weekly_off), Math.max(1, Math.min(20, Number(b.capacity) || c.capacity)), centreId);
  if (b.approval_mode !== undefined) {
    run('UPDATE centres SET approval_mode=? WHERE id=?', Number(b.approval_mode) ? 1 : 0, centreId);
  }
  sse.broadcast({ event: 'centre:update', data: { centre_id: centreId } });
  return { centre: centreShape(get('SELECT * FROM centres WHERE id=?', centreId)) };
});
route('POST', '/api/staff/services', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const centreId = requireStaffCentre(u) || String(b.centre_id || '');
  const cats = ['exterior', 'interior', 'full'];
  if (!b.name || !cats.includes(b.category)) throw httpError(400, 'Name and valid category are required');
  const price = Number(b.price), dur = Number(b.duration_min);
  if (!(price > 0)) throw httpError(400, 'Price must be greater than 0');
  if (!(dur >= 10 && dur <= 240)) throw httpError(400, 'Duration must be 10–240 minutes');
  const sid = id('svc');
  run('INSERT INTO centre_services (id, centre_id, name, category, description, price, duration_min, active) VALUES (?,?,?,?,?,?,?,1)',
    sid, centreId, String(b.name).trim(), b.category, String(b.description || ''), price, dur);
  return { service: serviceShape(get('SELECT * FROM centre_services WHERE id=?', sid)) };
});
route('PATCH', '/api/staff/services/:id', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const s = get('SELECT * FROM centre_services WHERE id=?', p.id);
  if (!s) throw httpError(404, 'Service not found');
  const centreId = requireStaffCentre(u);
  if (centreId && s.centre_id !== centreId) throw httpError(403, 'Not your service');
  const b = await readBody(req);
  run('UPDATE centre_services SET name=?, category=?, description=?, price=?, duration_min=?, active=? WHERE id=?',
    String(b.name ?? s.name), ['exterior', 'interior', 'full'].includes(b.category) ? b.category : s.category,
    String(b.description ?? s.description), Number(b.price) > 0 ? Number(b.price) : s.price,
    Number(b.duration_min) >= 10 ? Number(b.duration_min) : s.duration_min,
    b.active === undefined ? s.active : (b.active ? 1 : 0), s.id);
  return { service: serviceShape(get('SELECT * FROM centre_services WHERE id=?', s.id)) };
});
route('DELETE', '/api/staff/services/:id', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const s = get('SELECT * FROM centre_services WHERE id=?', p.id);
  if (!s) throw httpError(404, 'Service not found');
  const centreId = requireStaffCentre(u);
  if (centreId && s.centre_id !== centreId) throw httpError(403, 'Not your service');
  const future = get(`SELECT id FROM bookings WHERE service_id=? AND date>=? AND status IN ('pending_payment','confirmed','in_progress')`, s.id, dateStr());
  if (future) { run('UPDATE centre_services SET active=0 WHERE id=?', s.id); return { ok: true, archived: true }; }
  run('DELETE FROM centre_services WHERE id=?', s.id);
  return { ok: true, archived: false };
});
route('GET', '/api/staff/earnings', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = dateStr(new Date(Date.now() - i * DAY_MS));
    const rev = get(`SELECT COALESCE(SUM(p.amount),0) s, COUNT(*) n FROM payments p JOIN bookings b ON b.id=p.booking_id
      WHERE b.centre_id=? AND p.status='paid' AND date(p.paid_at/1000,'unixepoch')=?`, centreId, d);
    days.push({ date: d, revenue: rev.s, payments: rev.n });
  }
  return { days };
});

/* ===================== ADMIN ===================== */
route('GET', '/api/admin/overview', async (req) => {
  requireAuth(req, ['admin']);
  const today = dateStr();
  const kpis = {
    centres: get("SELECT COUNT(*) n FROM centres WHERE status='active'").n,
    pending_centres: get("SELECT COUNT(*) n FROM centres WHERE status='pending'").n,
    customers: get("SELECT COUNT(*) n FROM users WHERE role='customer'").n,
    bookings_today: get('SELECT COUNT(*) n FROM bookings WHERE date=?', today).n,
    bookings_total: get('SELECT COUNT(*) n FROM bookings').n,
    revenue_today: get(`SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='paid' AND date(paid_at/1000,'unixepoch')=?`, today).s,
    revenue_total: get("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='paid'").s,
    refunds_total: get('SELECT COALESCE(SUM(refund_amount),0) s FROM payments WHERE status=\'refunded\'').s,
    open_complaints: get("SELECT COUNT(*) n FROM complaints WHERE status='open'").n,
    live_now: get("SELECT COUNT(*) n FROM bookings WHERE status='in_progress'").n,
  };
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = dateStr(new Date(Date.now() - i * DAY_MS));
    const row = get(`SELECT COALESCE(SUM(p.amount),0) s, COUNT(p.id) n FROM payments p WHERE p.status='paid' AND date(p.paid_at/1000,'unixepoch')=?`, d);
    const bk = get('SELECT COUNT(*) n FROM bookings WHERE date=?', d).n;
    days.push({ date: d, revenue: row.s, payments: row.n, bookings: bk });
  }
  const recent = all(
    `SELECT b.*, v.reg_no, us.name AS customer_name, c.name AS centre_name, s.name AS service_name
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN users us ON us.id=b.user_id
     JOIN centres c ON c.id=b.centre_id JOIN centre_services s ON s.id=b.service_id
     ORDER BY b.created_at DESC LIMIT 12`);
  return { kpis, days, recent: recent.map(r => ({ id: r.id, code: r.code, date: r.date, slot_start: r.slot_start, status: r.status, amount: r.amount, reg_no: r.reg_no, customer_name: r.customer_name, centre_name: r.centre_name, service_name: r.service_name })) };
});
/* ---------- SMS / OTP settings (admin) ---------- */
function saveSetting(key, value) {
  run('INSERT INTO app_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
    key, String(value ?? ''), now());
}

route('GET', '/api/admin/sms', async (req) => {
  requireAuth(req, ['admin']);
  return { status: SMS.status(), recent: SMS.recent(25) };
});

route('PUT', '/api/admin/sms', async (req) => {
  requireAuth(req, ['admin']);
  const b = await readBody(req);
  const allowed = ['provider', 'fast2sms_api_key', 'msg91_authkey', 'msg91_template_id', 'msg91_sender_id',
    'twilio_sid', 'twilio_token', 'twilio_from', 'textbelt_key', 'sender_name',
    'whatsapp_mode', 'whatsapp_bridge', 'whatsapp_token', 'whatsapp_phone_id'];
  let saved = 0;
  for (const k of allowed) {
    if (b[k] === undefined) continue;
    // an empty string clears the value; a masked value ("••") is ignored so the UI can round-trip
    if (String(b[k]).includes('•')) continue;
    SMS.saveSetting(k, String(b[k]).trim());   // provider credentials are sealed at rest
    saved++;
  }
  return { ok: true, saved, status: SMS.status() };
});

route('POST', '/api/admin/sms/test', async (req) => {
  requireAuth(req, ['admin']);
  const b = await readBody(req);
  const phone = normalisePhone(b.phone);
  if (!PHONE_RX.test(phone)) throw httpError(400, 'Enter a valid 10-digit number to test');
  if (!SMS.activeProvider()) {
    return { ok: false, configured: false, channel: 'none', message: 'No SMS provider configured yet — add a key below.' };
  }
  const r = await SMS.sendTest(phone);
  return { ok: r.channel === 'sms', channel: r.channel, provider: r.provider, error: r.error || null, to: '+91 ' + phone.slice(0, 2) + '•••••' + phone.slice(-3) };
});

route('GET', '/api/admin/centres', async (req) => {
  requireAuth(req, ['admin']);
  const status = req.query.status;
  const rows = status ? all('SELECT * FROM centres WHERE status=? ORDER BY created_at DESC', status) : all('SELECT * FROM centres ORDER BY created_at DESC');
  return {
    centres: rows.map(c => ({
      ...centreShape(c),
      staff: all(`SELECT u.id, u.name, u.phone FROM centre_staff cs JOIN users u ON u.id=cs.user_id WHERE cs.centre_id=?`, c.id),
      bookings_total: get('SELECT COUNT(*) n FROM bookings WHERE centre_id=?', c.id).n,
    })),
  };
});
route('POST', '/api/admin/centres', async (req) => {
  requireAuth(req, ['admin']);
  const b = await readBody(req);
  if (!b.name || !b.address) throw httpError(400, 'Name and address are required');
  const cid = id('ctr');
  run(`INSERT INTO centres (id, name, tagline, address, area, lat, lng, phone, hours_open, hours_close, weekly_off, capacity, status, verified, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    cid, String(b.name).trim(), String(b.tagline || ''), String(b.address).trim(), String(b.area || 'Kalol'),
    Number(b.lat) || 23.2409, Number(b.lng) || 72.4982, String(b.phone || ''), b.hours_open || '08:00', b.hours_close || '21:00',
    String(b.weekly_off || ''), Math.max(1, Number(b.capacity) || 2), 'pending', 0, now());
  const services = Array.isArray(b.services) ? b.services : [];
  services.forEach((s, i) => {
    run('INSERT INTO centre_services (id, centre_id, name, category, description, price, duration_min, sort) VALUES (?,?,?,?,?,?,?,?)',
      id('svc'), cid, String(s.name), s.category, String(s.description || ''), Number(s.price) || 300, Number(s.duration_min) || 30, i);
  });
  return { centre: centreShape(get('SELECT * FROM centres WHERE id=?', cid)) };
});
route('PATCH', '/api/admin/centres/:id', async (req, res, p) => {
  const admin = requireAuth(req, ['admin']);
  const c = get('SELECT * FROM centres WHERE id=?', p.id);
  if (!c) throw httpError(404, 'Centre not found');
  const b = await readBody(req);
  if (b.verified !== undefined) {
    if (b.verified) {
      // a centre can only go live when it is actually usable for customers
      const svcCount = get('SELECT COUNT(*) n FROM centre_services WHERE centre_id=? AND active=1', c.id).n;
      const photos = safeJson(c.photos, []).length;
      if (!svcCount) throw httpError(400, 'Add at least one service with a price before verifying this centre');
      if (photos < 2) throw httpError(400, `Add at least 2 photos before verifying this centre (has ${photos})`);
      if (!String(c.address || '').trim()) throw httpError(400, 'The centre needs an address before it can go live');
    }
    run('UPDATE centres SET verified=?, status=? WHERE id=?', b.verified ? 1 : 0, b.verified ? 'active' : c.status, c.id);
    run('INSERT INTO audit (id, actor_id, action, entity, entity_id, meta, created_at) VALUES (?,?,?,?,?,?,?)',
      id('aud'), admin.id, b.verified ? 'centre.verify' : 'centre.unverify', 'centre', c.id, '{}', now());
    notifyCentre(c.id, 'centre', b.verified ? 'Your centre is verified ✅' : 'Verification removed',
      b.verified ? 'Washivo has verified your centre. Customers can now book slots with you.' : 'Contact Washivo support for details.', {});
  }
  if (b.status && ['pending', 'active', 'suspended'].includes(b.status)) {
    run('UPDATE centres SET status=? WHERE id=?', b.status, c.id);
    notifyCentre(c.id, 'centre', `Centre ${b.status}`, `Washivo admin set your centre status to ${b.status}.`, {});
  }
  if (b.staff_phone) {
    const staffUser = get('SELECT * FROM users WHERE phone=?', b.staff_phone);
    if (!staffUser) throw httpError(404, 'No Washivo account with that mobile number. Ask the staff member to sign up first.');
    if (!get('SELECT id FROM centre_staff WHERE user_id=?', staffUser.id)) {
      run('INSERT INTO centre_staff (id, user_id, centre_id, staff_role, created_at) VALUES (?,?,?,?,?)',
        id('stf'), staffUser.id, c.id, String(b.staff_role || 'manager'), now());
      run("UPDATE users SET role='staff' WHERE id=?", staffUser.id);
      notify(staffUser.id, 'centre', `You were added to ${c.name}`, 'Sign in to the centre dashboard to manage bookings and the wash queue.', { centre_id: c.id });
      return { ok: true, staff_added: publicUser(staffUser) };
    }
    throw httpError(409, 'That user is already staff somewhere');
  }
  if (b.name) run('UPDATE centres SET name=?, address=?, phone=?, capacity=?, hours_open=?, hours_close=? WHERE id=?',
    String(b.name), String(b.address ?? c.address), String(b.phone ?? c.phone), Number(b.capacity) || c.capacity,
    b.hours_open || c.hours_open, b.hours_close || c.hours_close, c.id);
  return { centre: centreShape(get('SELECT * FROM centres WHERE id=?', c.id)) };
});
route('GET', '/api/admin/users', async (req) => {
  requireAuth(req, ['admin']);
  const q = String(req.query.q || '').trim();
  const role = req.query.role;
  let rows;
  if (q) rows = all('SELECT * FROM users WHERE name LIKE ? OR phone LIKE ? ORDER BY created_at DESC LIMIT 100', `%${q}%`, `%${q}%`);
  else if (role) rows = all('SELECT * FROM users WHERE role=? ORDER BY created_at DESC LIMIT 200', role);
  else rows = all('SELECT * FROM users ORDER BY created_at DESC LIMIT 200');
  return { users: rows.map(u => ({ ...publicUser(u), bookings: get('SELECT COUNT(*) n FROM bookings WHERE user_id=?', u.id).n })) };
});
route('PATCH', '/api/admin/users/:id', async (req, res, p) => {
  requireAuth(req, ['admin']);
  const u = get('SELECT * FROM users WHERE id=?', p.id);
  if (!u) throw httpError(404, 'User not found');
  const b = await readBody(req);
  if (b.status && ['active', 'suspended'].includes(b.status)) run('UPDATE users SET status=? WHERE id=?', b.status, u.id);
  if (b.role && ['customer', 'staff', 'admin'].includes(b.role)) run('UPDATE users SET role=? WHERE id=?', b.role, u.id);
  return { user: publicUser(get('SELECT * FROM users WHERE id=?', u.id)) };
});
route('GET', '/api/admin/bookings', async (req) => {
  requireAuth(req, ['admin']);
  const rows = all(
    `SELECT b.*, v.reg_no, v.make, v.model, us.name AS customer_name, us.phone AS customer_phone, c.name AS centre_name, s.name AS service_name
     FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN users us ON us.id=b.user_id
     JOIN centres c ON c.id=b.centre_id JOIN centre_services s ON s.id=b.service_id
     ORDER BY b.created_at DESC LIMIT 200`);
  return { bookings: rows.map(bookingRowShape) };
});
route('GET', '/api/admin/payments', async (req) => {
  requireAuth(req, ['admin']);
  const rows = all(
    `SELECT p.*, b.code, b.date, b.slot_start, c.name AS centre_name, us.name AS customer_name, us.phone AS customer_phone
     FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN centres c ON c.id=b.centre_id JOIN users us ON us.id=b.user_id
     WHERE p.status IN ('paid','refunded','failed') ORDER BY p.created_at DESC LIMIT 200`);
  return { payments: rows };
});
route('POST', '/api/admin/payments/:id/refund', async (req, res, p) => {
  requireAuth(req, ['admin']);
  const pay = get('SELECT * FROM payments WHERE id=?', p.id);
  if (!pay) throw httpError(404, 'Payment not found');
  if (pay.status !== 'paid') throw httpError(400, 'Only paid transactions can be refunded');
  const booking = get('SELECT * FROM bookings WHERE id=?', pay.booking_id);
  const body = await readBody(req);
  const forceFull = body.full === true;
  if (forceFull) {
    run(`UPDATE payments SET status='refunded', refund_amount=?, refund_reason='Full refund processed by Washivo admin', refunded_at=? WHERE id=?`,
      pay.amount, now(), pay.id);
    notify(booking.user_id, 'refund', `Refund of ₹${pay.amount} processed`, 'Washivo support processed a full refund to your original payment method (3–5 working days).', { booking_id: booking.id });
  } else {
    P.refundBooking(pay.booking_id, null, true);
  }
  return { payment: get('SELECT * FROM payments WHERE id=?', pay.id) };
});
route('GET', '/api/admin/complaints', async (req) => {
  requireAuth(req, ['admin']);
  const rows = all(
    `SELECT c.*, u.name AS user_name, u.phone AS user_phone FROM complaints c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC`);
  return { complaints: rows };
});
route('PATCH', '/api/admin/complaints/:id', async (req, res, p) => {
  requireAuth(req, ['admin']);
  const c = get('SELECT * FROM complaints WHERE id=?', p.id);
  if (!c) throw httpError(404, 'Complaint not found');
  const b = await readBody(req);
  const status = ['open', 'in_progress', 'resolved'].includes(b.status) ? b.status : c.status;
  run('UPDATE complaints SET status=?, reply=?, updated_at=? WHERE id=?', status, String(b.reply ?? c.reply), now(), c.id);
  if (b.reply) notify(c.user_id, 'support', `Update on ${c.code}`, String(b.reply).slice(0, 300), { complaint_id: c.id });
  return { complaint: get('SELECT * FROM complaints WHERE id=?', c.id) };
});

/* ===================== SSE ===================== */
route('GET', '/api/stream', async (req, res) => {
  const u = auth(req);
  if (!u) throw httpError(401, 'Unauthorised stream');
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'X-Accel-Buffering': 'no',
  });
  res.write(`event: ready\ndata: ${JSON.stringify({ user_id: u.id, role: u.role })}\n\n`);
  sse.add(u.id, res);
  const beat = setInterval(() => { try { res.write(': ping\n\n'); } catch { } }, 20000);
  req.on('close', () => { clearInterval(beat); sse.remove(u.id, res); });
  return new Promise(() => { }); // keep open
});

/* ===================== dispatch ===================== */
async function handle(req, res, url) {
  req.query = Object.fromEntries(url.searchParams.entries());
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = url.pathname.match(r.rx);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
    try {
      const out = await r.handler(req, res, params);
      if (out !== undefined && !res.writableEnded) json2(res, 200, out);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error('[api]', req.method, url.pathname, e);
      json2(res, status, { error: e.message || 'Something went wrong', code: e.code });
    }
    return true;
  }
  return false;
}
function json2(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}


/* ============================================================
   SHOP OWNER: self-registration, photos, reschedule, slot board
   ============================================================ */

/* owner signs up their own centre (phone verified by OTP) */
route('POST', '/api/owner/apply', async (req) => {
  const b = await readBody(req);
  const phone = normalisePhone(b.phone);
  if (!PHONE_RX.test(phone)) throw httpError(400, 'Enter a valid 10-digit mobile number');
  if (String(b.password || '').length < 6) throw httpError(400, 'Password must be at least 6 characters');
  const check = checkOtp(phone, String(b.code || '').trim());
  if (!check.ok) throw httpError(400, check.error || 'Verify the mobile number first');
  if (get('SELECT id FROM users WHERE phone=?', phone)) throw httpError(409, 'This number already has an account. Sign in instead.');

  const c = b.centre || {};
  const centreName = String(c.name || '').trim();
  const address = String(c.address || '').trim();
  if (centreName.length < 3) throw httpError(400, 'Enter your centre name');
  if (address.length < 6) throw httpError(400, 'Enter the full address');
  const open = /^([01]\d|2[0-3]):[0-5]\d$/.test(c.hours_open || '') ? c.hours_open : '08:00';
  const close = /^([01]\d|2[0-3]):[0-5]\d$/.test(c.hours_close || '') ? c.hours_close : '21:00';
  const capacity = Math.max(1, Math.min(20, Number(c.capacity) || 2));
  const ownerName = String(b.name || '').trim() || centreName;
  const services = (Array.isArray(c.services) && c.services.length ? c.services : [
    { name: 'Exterior wash', category: 'exterior', price: 150, duration_min: 25 },
    { name: 'Interior cleaning', category: 'interior', price: 250, duration_min: 35 },
    { name: 'Complete car wash', category: 'full', price: 350, duration_min: 50 },
  ]).slice(0, 8);

  const userId = id('usr');
  const centreId = id('cen');
  tx(() => {
    run('INSERT INTO users (id, phone, name, email, password_hash, role, avatar_seed, created_at) VALUES (?,?,?,?,?,?,?,?)',
      userId, phone, ownerName, String(b.email || ''), hashPassword(b.password), 'staff', phone.slice(-4), now());
    run(`INSERT INTO centres (id, name, tagline, address, area, city, state, pincode, lat, lng, phone, hours_open, hours_close,
         weekly_off, capacity, status, verified, rating, review_count, approval_mode, photos, owner_name, email, about, slot_minutes, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      centreId, centreName, String(c.tagline || '').slice(0, 120), address, String(c.area || '').slice(0, 60), 'Kalol', 'Gujarat',
      String(c.pincode || '382721'), KALOL.lat + (Math.random() - 0.5) * 0.02, KALOL.lng + (Math.random() - 0.5) * 0.02,
      String(c.phone || phone), open, close, String(c.weekly_off || ''), capacity, 'pending', 0, 0, 0, 0, '[]',
      String(c.owner_name || ownerName).slice(0, 80), String(b.email || ''), String(c.about || '').slice(0, 400), 30, now());
    run('INSERT INTO centre_staff (id, user_id, centre_id, staff_role, created_at) VALUES (?,?,?,?,?)',
      id('stf'), userId, centreId, 'owner', now());
    services.forEach((s, i) => {
      const cat = ['exterior', 'interior', 'full'].includes(s.category) ? s.category : 'full';
      run('INSERT INTO centre_services (id, centre_id, name, category, description, price, duration_min, active, sort) VALUES (?,?,?,?,?,?,?,1,?)',
        id('svc'), centreId, String(s.name || 'Wash').slice(0, 60), cat, String(s.description || '').slice(0, 160),
        Math.max(1, Number(s.price) || 150), Math.max(10, Math.min(240, Number(s.duration_min) || 30)), i);
    });
  });

  all("SELECT id FROM users WHERE role='admin'").forEach((a) =>
    notify(a.id, 'admin', 'New centre awaiting verification', `${centreName} (${address}) signed up. Review it in the admin console.`, { centre_id: centreId }));

  const user = get('SELECT * FROM users WHERE id=?', userId);
  return { token: signToken({ sub: userId, role: 'staff' }), user: publicUser(user), centre: centreShape(get('SELECT * FROM centres WHERE id=?', centreId)) };
});

/* ---------- centre photos (base64 upload, saved to /uploads) ---------- */
const UPLOAD_DIR = path.join(__dirname, '..', 'public', 'uploads', 'centres');

route('POST', '/api/staff/photos', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const centreId = requireStaffCentre(u) || String(b.centre_id || '');
  const centre = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!centre) throw httpError(404, 'Centre not found');
  const data = String(b.data || '');
  const m = data.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/);
  if (!m) throw httpError(400, 'Upload a JPG, PNG or WebP photo');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length < 2000) throw httpError(400, 'That image looks empty');
  if (buf.length > 2.5 * 1024 * 1024) throw httpError(400, 'Photo too large — keep it under 2.5 MB');
  const photos = safeJson(centre.photos, []);
  if (photos.length >= 8) throw httpError(400, 'Maximum 8 photos — delete one first');
  fs.mkdirSync(path.join(UPLOAD_DIR, centreId), { recursive: true });
  const file = `p_${Date.now()}.${m[1] === 'jpg' ? 'jpeg' : m[1]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, centreId, file), buf);
  const url = `/uploads/centres/${centreId}/${file}`;
  photos.push(url);
  run('UPDATE centres SET photos=? WHERE id=?', JSON.stringify(photos), centreId);
  sse.broadcast({ event: 'centre:update', data: { centre_id: centreId } });
  return { photos };
});

route('DELETE', '/api/staff/photos', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u);
  const b = await readBody(req);
  const centre = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!centre) throw httpError(404, 'Centre not found');
  const photos = safeJson(centre.photos, []).filter((p) => p !== String(b.url || ''));
  run('UPDATE centres SET photos=? WHERE id=?', JSON.stringify(photos), centreId);
  const rel = String(b.url || '').replace(/^\/uploads\//, '');
  if (rel) { try { fs.unlinkSync(path.join(__dirname, '..', 'public', 'uploads', rel)); } catch {} }
  return { photos };
});

/* ---------- owner moves a booking to another slot / day (postpone) ---------- */
route('POST', '/api/staff/bookings/:id/reschedule', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const booking = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!booking) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && booking.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  if (!['confirmed', 'in_progress', 'pending_approval'].includes(booking.status))
    throw httpError(400, `A ${booking.status} booking cannot be moved`);
  const centre = get('SELECT * FROM centres WHERE id=?', booking.centre_id);
  const svc = get('SELECT * FROM centre_services WHERE id=?', booking.service_id);
  const date = String(b.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Pick a valid date');
  if (date < dateStr()) throw httpError(400, 'Cannot move a booking into the past');
  if (!isOpenOn(centre, date)) throw httpError(400, 'The centre is closed on that day');
  const start = String(b.slot_start || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) throw httpError(400, 'Pick a valid time');
  const end = hhmm(minutesOf(start) + (svc ? svc.duration_min : 30));
  if (minutesOf(start) < minutesOf(centre.hours_open) || minutesOf(end) > minutesOf(centre.hours_close))
    throw httpError(400, 'That time is outside the centre’s hours');
  const conflicts = all(
    `SELECT id FROM bookings WHERE centre_id=? AND date=? AND id<>? AND status IN ('pending_payment','confirmed','in_progress','pending_approval')
     AND slot_start < ? AND slot_end > ?`, booking.centre_id, date, booking.id, end, start);
  if (conflicts.length >= centre.capacity) throw httpError(409, 'That slot is full — pick another time');

  const reason = String(b.reason || '').slice(0, 200);
  run('UPDATE bookings SET date=?, slot_start=?, slot_end=?, queue_pos=NULL, eta_at=NULL WHERE id=?', date, start, end, booking.id);
  P.refreshQueue(booking.centre_id, booking.date);
  P.refreshQueue(booking.centre_id, date);
  const fresh = get('SELECT * FROM bookings WHERE id=?', booking.id);
  notify(booking.user_id, 'booking', 'Your wash was moved',
    `${booking.code} is now ${date} at ${start}${reason ? ` — ${reason}` : ''}. Not happy with the new time? Cancel from the booking for a refund.`,
    { booking_id: booking.id });
  sse.push(booking.user_id, { event: 'booking:update', data: trackShape(fresh) });
  sse.broadcast({ event: 'centre:update', data: { centre_id: booking.centre_id, date } });
  return { booking: staffBookingShape(fresh), track: trackShape(fresh) };
});

/* ---------- which slots are booked / free on a day ---------- */
route('GET', '/api/staff/slots', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const centre = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!centre) throw httpError(404, 'Centre not found');
  const date = String(req.query.date || dateStr());
  if (!isOpenOn(centre, date)) return { date, closed: true, slots: [], capacity: centre.capacity };
  const step = centre.slot_minutes || 30;
  const rows = all(`SELECT b.*, v.reg_no, v.make, v.model, s.name AS service_name, us.name AS customer_name, us.phone AS customer_phone
    FROM bookings b JOIN vehicles v ON v.id=b.vehicle_id JOIN centre_services s ON s.id=b.service_id JOIN users us ON us.id=b.user_id
    WHERE b.centre_id=? AND b.date=? AND b.status IN ('confirmed','in_progress','pending_approval')`, centreId, date);
  const blocks = all('SELECT * FROM slot_blocks WHERE centre_id=? AND date=? ORDER BY start_time ASC', centreId, date);
  const slots = [];
  for (let m = minutesOf(centre.hours_open); m + step <= minutesOf(centre.hours_close); m += step) {
    const start = hhmm(m), end = hhmm(m + step);
    const block = blocks.find((x) => x.start_time < end && x.end_time > start);
    const entries = rows.filter((b) => b.slot_start < end && b.slot_end > start).map((b) => ({
      id: b.id, code: b.code, reg_no: b.reg_no, model: `${b.make} ${b.model}`, service: b.service_name,
      customer: b.customer_name, phone: b.customer_phone, status: b.status, stage: b.stage, from: b.slot_start, to: b.slot_end,
    }));
    slots.push({ start, end, capacity: centre.capacity, booked: entries.length,
      free: block ? 0 : Math.max(0, centre.capacity - entries.length), entries,
      blocked: !!block, block_id: block ? block.id : null, block_reason: block ? block.reason : '' });
  }
  return { date, closed: false, capacity: centre.capacity, slots, blocks,
           totals: { slots: slots.length, full: slots.filter((s) => s.free === 0).length,
                     free: slots.filter((s) => s.free > 0 && !s.blocked).length,
                     blocked: slots.filter((s) => s.blocked).length } };
});

/* ---------- the team: who actually washes the car ---------- */
route('GET', '/api/staff/workers', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const centreId = requireStaffCentre(u) || String(req.query.centre_id || '');
  const rows = all('SELECT * FROM centre_workers WHERE centre_id=? ORDER BY active DESC, created_at ASC', centreId);
  return { workers: rows.map((w) => ({ id: w.id, name: w.name, phone: w.phone, role: w.role, active: !!w.active })) };
});

route('POST', '/api/staff/workers', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const centreId = requireStaffCentre(u) || String(b.centre_id || '');
  const name = String(b.name || '').trim().slice(0, 60);
  if (name.length < 2) throw httpError(400, 'Enter the worker’s name');
  const role = ['washer', 'detailer', 'manager'].includes(b.role) ? b.role : 'washer';
  const wid = id('wrk');
  run('INSERT INTO centre_workers (id, centre_id, name, phone, role, active, created_at) VALUES (?,?,?,?,?,1,?)',
    wid, centreId, name, String(b.phone || '').replace(/\D/g, '').slice(0, 10), role, now());
  sse.broadcast({ event: 'centre:update', data: { centre_id: centreId } });
  return { worker: get('SELECT id, name, phone, role, active FROM centre_workers WHERE id=?', wid) };
});

route('DELETE', '/api/staff/workers/:id', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const w = get('SELECT * FROM centre_workers WHERE id=?', p.id);
  if (!w) throw httpError(404, 'Worker not found');
  const centreId = requireStaffCentre(u);
  if (centreId && w.centre_id !== centreId) throw httpError(403, 'Not your centre');
  run('UPDATE centre_workers SET active=0 WHERE id=?', w.id); // keep history on bookings
  sse.broadcast({ event: 'centre:update', data: { centre_id: w.centre_id } });
  return { ok: true };
});

route('POST', '/api/staff/bookings/:id/worker', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const booking = get('SELECT * FROM bookings WHERE id=?', p.id);
  if (!booking) throw httpError(404, 'Booking not found');
  const centreId = requireStaffCentre(u);
  if (centreId && booking.centre_id !== centreId) throw httpError(403, 'Not your centre’s booking');
  let workerId = b.worker_id ? String(b.worker_id) : null;
  if (workerId) {
    const w = get('SELECT * FROM centre_workers WHERE id=? AND centre_id=? AND active=1', workerId, booking.centre_id);
    if (!w) throw httpError(400, 'Pick a worker from your team');
  }
  run('UPDATE bookings SET worker_id=? WHERE id=?', workerId, booking.id);
  const fresh = get('SELECT * FROM bookings WHERE id=?', booking.id);
  const who = workerId ? get('SELECT name FROM centre_workers WHERE id=?', workerId).name : null;
  if (who) notify(booking.user_id, 'wash', 'Your washer is ' + who,
    `${who} will wash ${booking.code}. You can follow every stage live in the app.`, { booking_id: booking.id });
  sse.push(booking.user_id, { event: 'booking:update', data: trackShape(fresh) });
  sse.broadcast({ event: 'centre:update', data: { centre_id: booking.centre_id, date: booking.date } });
  return { ok: true, worker: who };
});

/* ---------- owner closes / reopens slots (customer sees it instantly) ---------- */
route('POST', '/api/staff/slots/block', async (req) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const b = await readBody(req);
  const centreId = requireStaffCentre(u) || String(b.centre_id || '');
  const centre = get('SELECT * FROM centres WHERE id=?', centreId);
  if (!centre) throw httpError(404, 'Centre not found');
  const date = String(b.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw httpError(400, 'Pick a valid date');
  const start = String(b.start_time || '');
  const end = String(b.end_time || '');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end))
    throw httpError(400, 'Pick a valid start and end time');
  if (minutesOf(end) <= minutesOf(start)) throw httpError(400, 'End time must be after the start');
  const booked = all(`SELECT id, code FROM bookings WHERE centre_id=? AND date=? AND status IN ('confirmed','in_progress','pending_approval')
    AND slot_start < ? AND slot_end > ?`, centreId, date, end, start);
  if (booked.length) throw httpError(409, `${booked.length} booking(s) already sit in that time — move them first.`);
  const blockId = id('blk');
  run('INSERT INTO slot_blocks (id, centre_id, date, start_time, end_time, reason, created_at) VALUES (?,?,?,?,?,?,?)',
    blockId, centreId, date, start, end, String(b.reason || '').slice(0, 120), now());
  sse.broadcast({ event: 'centre:update', data: { centre_id: centreId, date } });
  return { block: get('SELECT * FROM slot_blocks WHERE id=?', blockId) };
});

route('DELETE', '/api/staff/slots/block/:id', async (req, res, p) => {
  const u = requireAuth(req, ['staff', 'admin']);
  const block = get('SELECT * FROM slot_blocks WHERE id=?', p.id);
  if (!block) throw httpError(404, 'Block not found');
  const centreId = requireStaffCentre(u);
  if (centreId && block.centre_id !== centreId) throw httpError(403, 'Not your centre');
  run('DELETE FROM slot_blocks WHERE id=?', block.id);
  sse.broadcast({ event: 'centre:update', data: { centre_id: block.centre_id, date: block.date } });
  return { ok: true };
});

/* ---------- AI assistant (grounded on live data) ---------- */
route('POST', '/api/assistant', async (req) => {
  let user = null;
  try { user = auth(req); } catch { /* anonymous is fine */ }
  const b = await readBody(req);
  const q = String(b.message || b.question || '').trim();
  if (!q) throw httpError(400, 'Ask a question');
  const out = await Assistant.answer(q, user);
  return { ...out, data_summary: (() => { const d = Assistant.liveData(user); return { centres: d.centres.length, my_bookings: d.bookings.length }; })() };
});

module.exports = { handle, expireStaleBookings };
