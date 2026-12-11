'use strict';
/* Real OS notifications: Web Push with VAPID.
   Keys are generated once and kept in app_settings, so nothing to configure by hand. */
const { get, all, run, now, id } = require('./db');

let webpush = null;
try { webpush = require('web-push'); } catch { /* optional dependency */ }

const KEY_PUB = 'push_vapid_public';
const KEY_PRV = 'push_vapid_private';

const { db } = require('./db');
db.exec(`CREATE TABLE IF NOT EXISTS push_subs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_ok INTEGER,
  fails INTEGER NOT NULL DEFAULT 0
)`);

function ensureKeys() {
  if (!webpush) return null;
  let pub = (get('SELECT value FROM app_settings WHERE key=?', KEY_PUB) || {}).value;
  let prv = (get('SELECT value FROM app_settings WHERE key=?', KEY_PRV) || {}).value;
  if (!pub || !prv) {
    const k = webpush.generateVAPIDKeys();
    pub = k.publicKey; prv = k.privateKey;
    run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', KEY_PUB, pub, now());
    run('INSERT INTO app_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', KEY_PRV, prv, now());
  }
  webpush.setVapidDetails('mailto:support@washivo.in', pub, prv);
  return { publicKey: pub, privateKey: prv };
}

const keys = ensureKeys();

function available() {
  return Boolean(webpush && keys && keys.publicKey);
}

function save(userId, sub, platform = '') {
  if (!sub || !sub.endpoint || !sub.keys) throw new Error('Bad subscription');
  const existing = get('SELECT id FROM push_subs WHERE endpoint=?', sub.endpoint);
  if (existing) {
    run('UPDATE push_subs SET user_id=?, p256dh=?, auth=?, platform=?, fails=0 WHERE endpoint=?',
      userId, sub.keys.p256dh, sub.keys.auth, platform, sub.endpoint);
    return { ok: true, updated: true };
  }
  run('INSERT INTO push_subs (id,user_id,endpoint,p256dh,auth,platform,created_at) VALUES (?,?,?,?,?,?,?)',
    id('psub'), userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, platform, now());
  return { ok: true, created: true };
}

function remove(endpoint) {
  run('DELETE FROM push_subs WHERE endpoint=?', endpoint);
}

async function sendToUsers(userIds, payload) {
  if (!available() || !userIds || !userIds.length) return { sent: 0, failed: 0, skipped: !available() };
  const list = Array.isArray(userIds) ? userIds : [userIds];
  let sent = 0, failed = 0;
  for (const uid of list) {
    for (const s of all('SELECT * FROM push_subs WHERE user_id=?', uid)) {
      const sub = { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } };
      try {
        await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600, urgency: payload.urgency || 'high' });
        run('UPDATE push_subs SET last_ok=?, fails=0 WHERE id=?', now(), s.id);
        sent++;
      } catch (e) {
        const code = e && (e.statusCode || e.status);
        if (code === 404 || code === 410) { run('DELETE FROM push_subs WHERE id=?', s.id); }
        else { run('UPDATE push_subs SET fails=fails+1 WHERE id=?', s.id); }
        failed++;
      }
    }
  }
  return { sent, failed };
}

function stats() {
  const rows = all('SELECT user_id, COUNT(*) n FROM push_subs GROUP BY user_id');
  return {
    available: available(),
    devices: rows.reduce((a, r) => a + r.n, 0),
    people: rows.length,
    note: available() ? 'ready' : 'web-push package missing (npm install web-push)',
  };
}

module.exports = { available, publicKey: () => (keys ? keys.publicKey : null), save, remove, sendToUsers, stats };
