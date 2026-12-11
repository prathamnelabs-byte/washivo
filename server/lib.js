'use strict';
const crypto = require('node:crypto');
const { id, now, run, get, all } = require('./db');

// a generated, persisted secret — never a value that lives in the source tree
const { SECRET: JWT_SECRET } = require('./secret');
const JWT_ISS = 'washivo';

/* ---------- password hashing (scrypt) ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return 'scrypt$' + salt + '$' + hash;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [, salt, hash] = stored.split('$');
  const test = crypto.scryptSync(pw, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(test, 'hex'));
}

/* ---------- JWT (HS256) ---------- */
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function signToken(payload, ttlMs = 30 * 24 * 3600 * 1000) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, iss: JWT_ISS, iat: now(), exp: now() + ttlMs }));
  const sig = b64url(crypto.createHmac('sha256', JWT_SECRET).update(header + '.' + body).digest());
  return header + '.' + body + '.' + sig;
}
function verifyToken(token) {
  try {
    const [h, b, s] = token.split('.');
    const expect = b64url(crypto.createHmac('sha256', JWT_SECRET).update(h + '.' + b).digest());
    if (!crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(b.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
    if (payload.exp < now() || payload.iss !== JWT_ISS) return null;
    return payload;
  } catch { return null; }
}

/* ---------- OTP ---------- */
function hashCode(code) {
  return crypto.createHmac('sha256', JWT_SECRET).update('otp:' + code).digest('hex');
}
function issueOtp(phone, purpose = 'login', email = '') {
  // invalidate any code still outstanding for this number: a fresh request must kill the old one
  run("UPDATE otps SET consumed=1 WHERE phone=? AND consumed=0", phone);
  const code = String(crypto.randomInt(100000, 999999));
  run('INSERT INTO otps (id, phone, code_hash, purpose, email, expires_at, created_at) VALUES (?,?,?,?,?,?,?)',
    id('otp'), phone, hashCode(code), purpose, String(email || ''), now() + 5 * 60 * 1000, now());
  return code;
}
function checkOtp(phone, code) {
  const row = get('SELECT * FROM otps WHERE phone=? AND purpose=? AND consumed=0 ORDER BY created_at DESC LIMIT 1', phone, 'login');
  if (!row) return { ok: false, error: 'No OTP requested. Request a new code.' };
  if (row.expires_at < now()) return { ok: false, error: 'OTP expired. Request a new code.' };
  if (row.attempts >= 5) return { ok: false, error: 'Too many attempts. Request a new code.' };
  run('UPDATE otps SET attempts=attempts+1 WHERE id=?', row.id);
  if (row.code_hash !== hashCode(code)) return { ok: false, error: 'Incorrect OTP. Please try again.' };
  run('UPDATE otps SET consumed=1 WHERE id=?', row.id);
  return { ok: true };
}

/* ---------- geo ---------- */
const KALOL = { lat: 23.2409, lng: 72.4982 };
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* ---------- HTTP helpers ---------- */
function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) { reject(new Error('Payload too large')); req.destroy(); return; }
      data += c;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
function auth(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : (req.query.token || '');
  if (!token) return null;
  const p = verifyToken(token);
  if (!p) return null;
  return get('SELECT id, phone, name, email, role, status, city, created_at FROM users WHERE id=?', p.sub) || null;
}

/* ---------- notifications ---------- */
function notify(userId, type, title, body, data = {}) {
  const nid = id('ntf');
  run('INSERT INTO notifications (id, user_id, type, title, body, data, created_at) VALUES (?,?,?,?,?,?,?)',
    nid, userId, type, title, body, JSON.stringify(data), now());
  sse.push(userId, { event: 'notification', data: { id: nid, type, title, body, data, created_at: now() } });
  try {
    const push = require('./push');
    push.sendToUsers(userId, { title, body, tag: type, data: { ...data, notification_id: nid, type } }).catch(() => {});
  } catch { /* push is optional — never break a booking because a phone is offline */ }
}
function notifyCentre(centreId, type, title, body, data = {}) {
  const staff = all('SELECT user_id FROM centre_staff WHERE centre_id=?', centreId);
  for (const s of staff) notify(s.user_id, type, title, body, { ...data, centre_id: centreId });
}

/* ---------- SSE hub ---------- */
const sse = {
  clients: new Map(), // userId -> Set<res>
  add(userId, res) {
    if (!this.clients.has(userId)) this.clients.set(userId, new Set());
    this.clients.get(userId).add(res);
  },
  remove(userId, res) {
    const set = this.clients.get(userId);
    if (set) { set.delete(res); if (!set.size) this.clients.delete(userId); }
  },
  push(userId, payload) {
    const set = this.clients.get(userId);
    if (!set) return;
    const chunk = `event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`;
    for (const res of set) { try { res.write(chunk); } catch { } }
  },
  broadcast(payload) {
    const chunk = `event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`;
    for (const set of this.clients.values()) for (const res of set) { try { res.write(chunk); } catch { } }
  },
};

/* ---------- misc ---------- */
function bookingCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[crypto.randomInt(0, chars.length)];
  return 'WSH' + s;
}
function pad(n) { return String(n).padStart(2, '0'); }
function dateStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function timeStr(d = new Date()) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function minutesOf(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
function hhmm(mins) { return `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}`; }
function rupees(paiseOrRupees) { return '₹' + Number(paiseOrRupees).toLocaleString('en-IN'); }

module.exports = {
  hashPassword, verifyPassword, signToken, verifyToken,
  issueOtp, checkOtp, haversine, KALOL,
  json, readBody, auth, notify, notifyCentre, sse,
  bookingCode, dateStr, timeStr, minutesOf, hhmm, rupees,
};
