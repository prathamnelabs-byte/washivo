'use strict';
/* One place for the app's cryptographic secret.
 *
 * A hardcoded default would let anyone who has read the source forge a token for any
 * user, so the secret is generated on first run and kept outside the repository, in
 * server/data (already excluded from version control and from every bundle we ship).
 * WASHIVO_SECRET overrides it for hosted deployments.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'secret.key');

function load() {
  const fromEnv = (process.env.WASHIVO_SECRET || '').trim();
  if (fromEnv.length >= 32) return ifromString(fromEnv);
  try {
    const saved = fs.readFileSync(FILE, 'utf8').trim();
    if (saved.length >= 32) return ifromString(saved);
  } catch {}
  const fresh = crypto.randomBytes(48).toString('base64url');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, fresh, { mode: 0o600 });
  } catch (e) {
    console.error('[secret] could not persist the secret:', e.message);
  }
  return ifromString(fresh);
}

function ifromString(s) { return s; }

const SECRET = load();

/* derive purpose-specific keys so one leaked key cannot be replayed for another use */
function derive(purpose) {
  return crypto.scryptSync(SECRET, 'washivo:' + purpose, 32, { N: 16384, r: 8, p: 1 });
}

/* AES-256-GCM at rest, for stored credentials such as an SMTP key */
function seal(plain) {
  if (plain == null || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', derive('at-rest'), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['enc1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

function open(blob) {
  if (!blob) return '';
  if (!String(blob).startsWith('enc1:')) return String(blob);   // legacy plaintext value
  const [, ivB, tagB, ctB] = String(blob).split(':');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', derive('at-rest'), Buffer.from(ivB, 'base64'));
    d.setAuthTag(Buffer.from(tagB, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ctB, 'base64')), d.final()]).toString('utf8');
  } catch { return ''; }
}

module.exports = { SECRET, derive, seal, open, file: FILE };
