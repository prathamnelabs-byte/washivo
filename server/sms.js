'use strict';
/**
 * OTP delivery — real SMS when a provider is configured, on-screen code otherwise.
 *
 * Configuration comes from the database first (set it in the admin console → SMS),
 * then from environment variables. Nothing here throws into the request path: an SMS
 * outage must never block sign-in.
 *
 * Providers: fast2sms | msg91 | twilio | textbelt
 *   fast2sms : FAST2SMS_API_KEY
 *   msg91    : MSG91_AUTHKEY + MSG91_TEMPLATE_ID (+ MSG91_SENDER_ID)
 *   twilio   : TWILIO_SID + TWILIO_TOKEN + TWILIO_FROM
 *   textbelt : TEXTBELT_KEY
 *   ALLOW_ONSCREEN_OTP=0  → never show the code on screen (production hardening)
 */
const { id, now, get, run, all } = require('./db');

const TIMEOUT_MS = 9000;
const RETRIES = 2;

/* ---------------- config (db overrides env) ---------------- */
const { seal, open } = require('./secret');
const SECRET_KEYS = new Set(['fast2sms_api_key', 'msg91_authkey', 'twilio_token', 'textbelt_key', 'whatsapp_token']);

function setting(key) {
  try {
    const row = get('SELECT value FROM app_settings WHERE key=?', 'sms_' + key);
    if (!row || row.value == null || row.value === '') return '';
    const raw = String(row.value);
    return SECRET_KEYS.has(key) ? open(raw) : raw;   // provider credentials are sealed at rest
  } catch { return ''; }
}

function saveSetting(key, value) {
  const stored = SECRET_KEYS.has(key) ? seal(String(value || '')) : String(value || '');
  run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', 'sms_' + key, stored, now());
}

function cfg() {
  const pick = (name) => setting(name) || String(process.env[name.toUpperCase()] || '');
  return {
    provider: (setting('provider') || String(process.env.SMS_PROVIDER || '')).toLowerCase(),
    fast2sms_key: pick('fast2sms_api_key') || String(process.env.FAST2SMS_API_KEY || ''),
    msg91_authkey: pick('msg91_authkey') || String(process.env.MSG91_AUTHKEY || ''),
    msg91_template: pick('msg91_template_id') || String(process.env.MSG91_TEMPLATE_ID || ''),
    msg91_sender: pick('msg91_sender_id') || String(process.env.MSG91_SENDER_ID || ''),
    twilio_sid: pick('twilio_sid') || String(process.env.TWILIO_SID || ''),
    twilio_token: pick('twilio_token') || String(process.env.TWILIO_TOKEN || ''),
    twilio_from: pick('twilio_from') || String(process.env.TWILIO_FROM || ''),
    textbelt_key: pick('textbelt_key') || String(process.env.TEXTBELT_KEY || ''),
    sender_name: setting('sender_name') || 'WASHIVO',
    wa_bridge: pick('whatsapp_bridge') || String(process.env.WHATSAPP_BRIDGE || ''),
    wa_mode: (setting('whatsapp_mode') || String(process.env.WHATSAPP_MODE || 'bridge')).toLowerCase(),
    wa_token: pick('whatsapp_token') || String(process.env.WHATSAPP_TOKEN || ''),
    wa_phone_id: pick('whatsapp_phone_id') || String(process.env.WHATSAPP_PHONE_ID || ''),
  };
}

function providerReady(c, name) {
  switch (name) {
    case 'fast2sms': return Boolean(c.fast2sms_key);
    case 'msg91': return Boolean(c.msg91_authkey && c.msg91_template);
    case 'twilio': return Boolean(c.twilio_sid && c.twilio_token && c.twilio_from);
    case 'textbelt': return Boolean(c.textbelt_key);
    case 'whatsapp': return c.wa_mode === 'cloud' ? Boolean(c.wa_token && c.wa_phone_id) : Boolean(c.wa_bridge);
    default: return false;
  }
}

/** the provider that will actually be used (explicit choice, else first configured) */
function activeProvider(c = cfg()) {
  if (c.provider && providerReady(c, c.provider)) return c.provider;
  for (const p of ['fast2sms', 'msg91', 'twilio', 'textbelt', 'whatsapp']) if (providerReady(c, p)) return p;
  return '';
}

function status() {
  const c = cfg();
  const provider = activeProvider(c);
  const key = provider === 'fast2sms' ? c.fast2sms_key
    : provider === 'msg91' ? c.msg91_authkey
    : provider === 'twilio' ? c.twilio_token
    : provider === 'textbelt' ? c.textbelt_key
    : provider === 'whatsapp' ? (c.wa_mode === 'cloud' ? c.wa_token : c.wa_bridge) : '';
  return {
    configured: Boolean(provider),
    provider: provider || null,
    sender_name: c.sender_name,
    key_hint: key ? key.slice(0, 3) + '••••' + key.slice(-2) : '',
    onscreen_allowed: onscreenAllowed(),
    channels: ['fast2sms', 'msg91', 'twilio', 'textbelt', 'whatsapp'],
    whatsapp_mode: c.wa_mode,
    whatsapp_bridge: c.wa_bridge,
  };
}

/* ---------------- http ---------------- */
async function post(url, { headers = {}, body, form = false } = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: form ? { 'content-type': 'application/x-www-form-urlencoded', ...headers } : { 'content-type': 'application/json', ...headers },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* raw kept */ }
  return { ok: res.ok, status: res.status, json, text };
}

const SENDERS = {
  async fast2sms(phone, code, c) {
    const r = await post('https://www.fast2sms.com/dev/bulkV2', {
      headers: { authorization: c.fast2sms_key },
      body: { route: 'otp', variables_values: code, numbers: phone, flash: 0, sender_id: c.sender_name },
    });
    const ok = r.ok && r.json && (r.json.return === true || r.json.status === 'success');
    return { ok, id: r.json && (r.json.request_id || r.json.message_id), detail: ok ? 'sent' : (r.json && (r.json.message || JSON.stringify(r.json).slice(0, 160))) || r.text.slice(0, 160) };
  },

  async msg91(phone, code, c) {
    const q = new URLSearchParams({ template_id: c.msg91_template, mobile: '91' + phone, otp: code });
    if (c.msg91_sender) q.set('sender', c.msg91_sender);
    const r = await post('https://control.msg91.com/api/v5/otp?' + q.toString(), {
      headers: { authkey: c.msg91_authkey }, body: {},
    });
    const ok = r.ok && r.json && String(r.json.type || '').toLowerCase() !== 'error';
    return { ok, id: r.json && r.json.request_id, detail: ok ? 'sent' : (r.json && (r.json.message || r.json.error)) || r.text.slice(0, 160) };
  },

  async twilio(phone, code, c) {
    const auth = Buffer.from(c.twilio_sid + ':' + c.twilio_token).toString('base64');
    const r = await post(`https://api.twilio.com/2010-04-01/Accounts/${c.twilio_sid}/Messages.json`, {
      headers: { authorization: 'Basic ' + auth }, form: true,
      body: { To: '+91' + phone, From: c.twilio_from, Body: `${code} is your Washivo verification code. Valid for 5 minutes.` },
    });
    const ok = r.ok && r.json && r.json.sid;
    return { ok: Boolean(ok), id: r.json && r.json.sid, detail: ok ? 'sent' : (r.json && (r.json.message || r.json.code)) || r.text.slice(0, 160) };
  },

  /* WhatsApp: your own Baileys bridge (default) or Meta Cloud API */
  async whatsapp(phone, code, c) {
    const text = `${code} is your Washivo verification code. Valid for 5 minutes.`;
    if (c.wa_mode === 'cloud') {
      const r = await post(`https://graph.facebook.com/v20.0/${c.wa_phone_id}/messages`, {
        headers: { authorization: 'Bearer ' + c.wa_token },
        body: { messaging_product: 'whatsapp', to: '91' + phone, type: 'text', text: { body: text } },
      });
      const ok = r.ok && r.json && r.json.messages && r.json.messages[0];
      return { ok: Boolean(ok), id: ok ? r.json.messages[0].id : '', detail: ok ? 'sent' : (r.json && r.json.error && r.json.error.message) || r.text.slice(0, 160) };
    }
    const url = String(c.wa_bridge || 'http://127.0.0.1:8899').replace(/\/+$/, '') + '/send'; // default only used when explicitly sending
    const r = await post(url, { body: { to: '91' + phone, text } });
    const ok = r.ok && r.json && r.json.ok;
    return { ok: Boolean(ok), id: (r.json && r.json.id) || '', detail: ok ? 'sent' : (r.json && r.json.error) || `bridge ${r.status}` };
  },

  async textbelt(phone, code, c) {
    const r = await post('https://textbelt.com/text', {
      form: true,
      body: { phone: '+91' + phone, message: `${code} is your Washivo verification code. Valid for 5 minutes.`, key: c.textbelt_key || 'textbelt' },
    });
    const ok = r.ok && r.json && r.json.success === true;
    return { ok, id: r.json && r.json.textId, detail: ok ? 'sent' : (r.json && r.json.error) || r.text.slice(0, 160) };
  },
};

function onscreenAllowed() {
  return String(process.env.ALLOW_ONSCREEN_OTP ?? '1') !== '0';
}

function logDelivery(phone, provider, channel, statusText, detail, messageId) {
  try {
    run('INSERT INTO otp_deliveries (id, phone, provider, channel, status, detail, message_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
      id('otd'), phone, provider || '', channel, statusText, String(detail || '').slice(0, 300), messageId || '', now());
  } catch (e) { /* logging must never break sending */ }
}

/** Deliver a code. Never throws. */
async function deliverOtp(phone, code) {
  const c = cfg();
  const provider = activeProvider(c);
  if (provider) {
    for (let attempt = 1; attempt <= RETRIES; attempt++) {
      try {
        const r = await SENDERS[provider](phone, code, c);
        if (r.ok) {
          logDelivery(phone, provider, 'sms', 'sent', r.detail, r.id);
          return { channel: 'sms', provider, attempt };
        }
        logDelivery(phone, provider, 'sms', attempt === RETRIES ? 'failed' : 'retrying', r.detail, r.id);
        if (attempt === RETRIES) {
          if (!onscreenAllowed()) return { channel: 'failed', provider, error: r.detail };
          logDelivery(phone, provider, 'onscreen', 'fallback', r.detail);
          return { channel: 'onscreen', provider, error: r.detail };
        }
      } catch (e) {
        logDelivery(phone, provider, 'sms', attempt === RETRIES ? 'failed' : 'retrying', e.message);
        if (attempt === RETRIES) {
          if (!onscreenAllowed()) return { channel: 'failed', provider, error: e.message };
          logDelivery(phone, provider, 'onscreen', 'fallback', e.message);
          return { channel: 'onscreen', provider, error: e.message };
        }
      }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  if (!onscreenAllowed()) {
    logDelivery(phone, '', 'none', 'failed', 'SMS is not configured');
    return { channel: 'failed', provider: null, error: 'SMS is not configured on the server' };
  }
  logDelivery(phone, '', 'onscreen', 'sandbox', 'No provider configured');
  return { channel: 'onscreen', provider: null };
}

/** Send a live test message to one number (admin action). */
async function sendTest(phone) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const res = await deliverOtp(phone, code);
  return { ...res, code: res.channel === 'onscreen' ? code : undefined };
}

function recent(limit = 25) {
  return all('SELECT phone, provider, channel, status, detail, created_at FROM otp_deliveries ORDER BY created_at DESC LIMIT ?', limit)
    .map((r) => ({ ...r, phone: r.phone ? r.phone.slice(0, 2) + '•••••' + r.phone.slice(-3) : '' }));
}

module.exports = { saveSetting, deliverOtp, sendTest, status, recent, activeProvider, onscreenAllowed, cfg };
