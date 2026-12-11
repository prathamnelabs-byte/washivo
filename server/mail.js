'use strict';
/* Real email: SMTP delivery, DB-first configuration, delivery log, retries.
   Config lives in app_settings so it can be set from the admin console — no restart.
   When no SMTP host is configured the transport falls back to "stream" (captured, not sent),
   which keeps OTP flows testable and is reported honestly as channel 'captured'. */
const nodemailer = require('nodemailer');
const { get, all, run, now, id } = require('./db');
const { db } = require('./db');
const { sse } = require('./lib');
const { seal, open } = require('./secret');

db.exec(`CREATE TABLE IF NOT EXISTS mail_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  template TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued',
  channel TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_mail_created ON mail_log(created_at DESC)');

const KEYS = ['host', 'port', 'secure', 'user', 'pass', 'from_name', 'from_email', 'enabled'];

function readConfig() {
  const out = {};
  for (const k of KEYS) {
    const row = get('SELECT value FROM app_settings WHERE key=?', 'mail_' + k);
    out[k] = row ? row.value : '';
  }
  return {
    host: out.host || process.env.WASHIVO_SMTP_HOST || '',
    port: Number(out.port || process.env.WASHIVO_SMTP_PORT || 587),
    secure: (out.secure || process.env.WASHIVO_SMTP_SECURE || '') === 'true',
    user: out.user || process.env.WASHIVO_SMTP_USER || '',
    pass: open(out.pass) || process.env.WASHIVO_SMTP_PASS || '',   // decrypted from rest
    fromName: out.from_name || 'Washivo',
    fromEmail: out.from_email || process.env.WASHIVO_SMTP_FROM || (out.user || ''),
    enabled: (out.enabled || 'true') !== 'false',
  };
}

function saveConfig(patch) {
  const map = {
    host: 'host', port: 'port', secure: 'secure', user: 'user', pass: 'pass',
    from_name: 'from_name', from_email: 'from_email', enabled: 'enabled',
    fromName: 'from_name', fromEmail: 'from_email',
  };
  for (const [k, v] of Object.entries(patch || {})) {
    const key = map[k];
    if (!key) continue;
    if (k === 'pass') {
      if (v == null || v === '') continue;              // blank = keep the saved one
      if (String(v) === '__clear__') {                  // explicit wipe
        run("DELETE FROM app_settings WHERE key='mail_pass'");
        continue;
      }
    }
    // credentials are sealed with AES-256-GCM before they touch the database
    const stored = key === 'pass' ? seal(String(v)) : String(v);
    run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
      'mail_' + key, stored, now());
  }
  return readConfig();
}

let cached = null;
let cachedKey = '';
function transport() {
  const c = readConfig();
  const key = JSON.stringify([c.host, c.port, c.secure, c.user, c.pass]);
  if (cached && cachedKey === key) return { t: cached, mode: c.host ? 'smtp' : 'stream', cfg: c };
  const usable = c.host && (!c.user || c.pass);   // a login without a password is unusable
  if (usable) {
    cached = nodemailer.createTransport({
      host: c.host, port: c.port, secure: c.secure,
      auth: c.user ? { user: c.user, pass: c.pass } : undefined,
      pool: true, maxConnections: 2, connectionTimeout: 12000, greetingTimeout: 10000, socketTimeout: 20000,
    });
    cachedKey = key;
    return { t: cached, mode: 'smtp', cfg: c };
  }
  cached = nodemailer.createTransport({ streamTransport: true, newline: 'unix', buffer: true });
  cachedKey = key;
  return { t: cached, mode: 'stream', cfg: c };
}

/* ---------------- templates ---------------- */
const shell = (title, inner) => `<!DOCTYPE html><html><body style="margin:0;background:#F4F9FF;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0A1626">
<div style="max-width:520px;margin:0 auto;padding:28px 18px">
  <div style="display:flex;align-items:center;gap:10px;margin-bottom:18px">
    <div style="width:38px;height:38px;border-radius:50%;background:linear-gradient(150deg,#4FC3F0,#1890F0 52%,#00549C);color:#fff;font-weight:800;display:grid;place-items:center">W</div>
    <div style="font-size:19px;font-weight:800;letter-spacing:-.4px">wash<span style="color:#1890F0">ivo</span></div>
  </div>
  <div style="background:#fff;border:1px solid #DCEBFA;border-radius:16px;padding:22px">
    <h1 style="margin:0 0 10px;font-size:19px">${title}</h1>
    ${inner}
  </div>
  <p style="font-size:12px;color:#8FA4B8;margin:16px 2px">Washivo · Kalol, Gujarat · this is an automated message.</p>
</div></body></html>`;

const TEMPLATES = {
  otp: ({ code, minutes, purpose }) => ({
    subject: `Your Washivo code: ${code}`,
    html: shell('Your sign-in code', `
      <p style="margin:0 0 14px;font-size:14.5px;line-height:1.6;color:#33465E">Use this code to ${purpose || 'sign in to Washivo'}. It expires in ${minutes || 5} minutes.</p>
      <div style="font-size:34px;font-weight:800;letter-spacing:8px;color:#0B66B4;background:#EAF5FE;border-radius:12px;padding:16px;text-align:center">${code}</div>
      <p style="margin:14px 0 0;font-size:13px;color:#7A90A8">If you did not ask for this, ignore this email — nobody can sign in without the code.</p>`),
    text: `Your Washivo code is ${code}. It expires in ${minutes || 5} minutes.`,
  }),
  welcome: ({ name }) => ({
    subject: 'Welcome to Washivo',
    html: shell(`Welcome${name ? ', ' + name : ''}!`, `
      <p style="margin:0 0 12px;font-size:14.5px;line-height:1.6;color:#33465E">Your account is ready. Find a wash centre near you in Kalol, pick a slot that is actually free, pay online and track your car through the wash.</p>`),
    text: 'Welcome to Washivo — find a car wash in Kalol and book a slot.',
  }),
  booking_confirmed: ({ code, centre, service, date, slot, amount, car }) => ({
    subject: `Booking confirmed · ${code}`,
    html: shell('Your wash is booked', `
      <p style="margin:0 0 12px;font-size:14.5px;color:#33465E">${centre} · ${service}</p>
      <table style="width:100%;font-size:14px;border-collapse:collapse">
        <tr><td style="padding:6px 0;color:#7A90A8">Booking</td><td style="text-align:right;font-weight:700">${code}</td></tr>
        <tr><td style="padding:6px 0;color:#7A90A8">When</td><td style="text-align:right;font-weight:700">${date} · ${slot}</td></tr>
        <tr><td style="padding:6px 0;color:#7A90A8">Car</td><td style="text-align:right;font-weight:700">${car || '—'}</td></tr>
        <tr><td style="padding:6px 0;color:#7A90A8">Paid</td><td style="text-align:right;font-weight:700">${amount || ''}</td></tr>
      </table>
      <p style="margin:14px 0 0;font-size:13px;color:#7A90A8">Track the wash live in the app — we will tell you when your car is ready.</p>`),
    text: `Booking ${code} confirmed at ${centre} on ${date} ${slot}.`,
  }),
  stage_update: ({ code, stage, centre }) => ({
    subject: `Your car is at: ${stage}`,
    html: shell(`Now: ${stage}`, `
      <p style="margin:0 0 10px;font-size:14.5px;color:#33465E">${centre} has moved booking <b>${code}</b> to <b>${stage}</b>.</p>
      <p style="margin:0;font-size:13px;color:#7A90A8">Open the app for the live progress bar and time left.</p>`),
    text: `Booking ${code} is now at ${stage}.`,
  }),
  owner_new_booking: ({ code, customer, service, date, slot, amount }) => ({
    subject: `New booking · ${code}`,
    html: shell('A car is booked with you', `
      <p style="margin:0 0 12px;font-size:14.5px;color:#33465E">${customer || 'A customer'} booked ${service}.</p>
      <table style="width:100%;font-size:14px">
        <tr><td style="padding:6px 0;color:#7A90A8">Booking</td><td style="text-align:right;font-weight:700">${code}</td></tr>
        <tr><td style="padding:6px 0;color:#7A90A8">When</td><td style="text-align:right;font-weight:700">${date} · ${slot}</td></tr>
        <tr><td style="padding:6px 0;color:#7A90A8">Amount</td><td style="text-align:right;font-weight:700">${amount || ''}</td></tr>
      </table>`),
    text: `New booking ${code} on ${date} ${slot}.`,
  }),
  test: ({ }) => ({
    subject: 'Washivo email test',
    html: shell('Email is working', `<p style="margin:0;font-size:14.5px;color:#33465E">This message travelled through your configured SMTP server. Every OTP, booking and wash update will be delivered the same way.</p>`),
    text: 'Washivo email test — delivery works.',
  }),
};

/* ---------------- sending ---------------- */
function queueRow({ to, subject, template, userId }) {
  const mid = id('mail');
  run('INSERT INTO mail_log (id,user_id,to_addr,subject,template,status,channel,created_at) VALUES (?,?,?,?,?,?,?,?)',
    mid, userId || null, to, subject, template || '', 'queued', '', now());
  return mid;
}

function broadcast(row) {
  try { sse.broadcast({ event: 'mail:update', data: row }); } catch {}
}

async function deliver(mid, { to, subject, html, text }, tries = 3) {
  const { t, mode, cfg } = transport();
  const from = cfg.fromEmail ? `"${cfg.fromName}" <${cfg.fromEmail}>` : 'Washivo <no-reply@washivo.local>';
  let lastErr = '';
  for (let attempt = 1; attempt <= tries; attempt++) {
    run('UPDATE mail_log SET attempts=?, channel=? WHERE id=?', attempt, mode === 'smtp' ? 'smtp' : 'captured', mid);
    try {
      const info = await t.sendMail({ from, to, subject, html, text: text || undefined });
      run("UPDATE mail_log SET status=?, sent_at=?, error='' WHERE id=?", mode === 'smtp' ? 'sent' : 'captured', now(), mid);
      broadcast({ id: mid, to, subject, status: mode === 'smtp' ? 'sent' : 'captured', channel: mode, messageId: info.messageId });
      return { ok: true, mode, messageId: info.messageId, captured: mode === 'stream' };
    } catch (e) {
      lastErr = (e && (e.response || e.message)) + '';
      run("UPDATE mail_log SET status='failed', error=? WHERE id=?", lastErr.slice(0, 400), mid);
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  broadcast({ id: mid, to, subject, status: 'failed', channel: mode, error: lastErr });
  return { ok: false, mode, error: lastErr };
}

async function send({ to, template = 'test', data = {}, subject, html, text, userId }) {
  const addr = String(to || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) return { ok: false, error: 'invalid-address' };
  const cfg = readConfig();
  if (!cfg.enabled) return { ok: false, error: 'disabled' };

  let content;
  if (html || subject) content = { subject: subject || 'Washivo', html: html || '', text: text || '' };
  else {
    const tpl = TEMPLATES[template] || TEMPLATES.test;
    content = tpl(data);
  }
  const mid = queueRow({ to: addr, subject: content.subject, template, userId });
  const res = await deliver(mid, { to: addr, ...content });
  return { ...res, id: mid, subject: content.subject };
}

async function verify() {
  const cfg = readConfig();
  if (!cfg.host) return { ok: false, mode: 'stream', message: 'No SMTP host configured — emails are captured, not sent.' };
  if (!cfg.pass) return { ok: false, mode: 'smtp', message: 'No SMTP key/password saved — the provider will reject mail.' };
  const { t } = transport();
  try { await t.verify(); return { ok: true, mode: 'smtp', message: `Connected to ${cfg.host}:${cfg.port}` }; }
  catch (e) { return { ok: false, mode: 'smtp', message: (e && e.message) || 'connection failed' }; }
}

function status() {
  const cfg = readConfig();
  const counts = {
    total: get('SELECT COUNT(*) n FROM mail_log').n,
    sent: get("SELECT COUNT(*) n FROM mail_log WHERE status='sent'").n,
    captured: get("SELECT COUNT(*) n FROM mail_log WHERE status='captured'").n,
    failed: get("SELECT COUNT(*) n FROM mail_log WHERE status='failed'").n,
  };
  return {
    // every provider we support requires a key/password before it will relay mail
    configured: Boolean(cfg.host) && Boolean(cfg.pass),
    needs_password: Boolean(cfg.host) && !cfg.pass,
    mode: (cfg.host && cfg.pass) ? 'smtp' : 'captured',
    enabled: cfg.enabled,
    host: cfg.host, port: cfg.port, secure: cfg.secure,
    user: cfg.user,
    from_name: cfg.fromName,
    from_email: cfg.fromEmail,
    has_password: Boolean(cfg.pass),
    user_set: cfg.user,
    counts,
  };
}

function recent(limit = 40) {
  return all('SELECT id,to_addr,subject,template,status,channel,attempts,error,created_at,sent_at FROM mail_log ORDER BY created_at DESC LIMIT ?', limit);
}

module.exports = { send, verify, status, recent, readConfig, saveConfig, templates: Object.keys(TEMPLATES) };
