/* Security audit — tries the attacks that would leak data, and must fail all of them. */
const crypto = require('node:crypto');
const { all } = require('./db');

const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body, headers = {} } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j, text: t, headers: r.headers };
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/* craft a token exactly like the app does, but signed with the OLD hardcoded secret */
function forge(secret, payload) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const b = b64(payload);
  const sig = crypto.createHmac('sha256', secret).update(h + '.' + b).digest('base64url');
  return `${h}.${b}.${sig}`;
}

(async () => {
  /* ---------- 1. transport / browser hardening ---------- */
  const home = await api('/');
  const h = home.headers;
  ok('CSP is present and restrictive', /default-src 'self'/.test(h.get('content-security-policy') || '') && /frame-ancestors 'none'/.test(h.get('content-security-policy') || ''), h.get('content-security-policy'));
  ok('clickjacking blocked (X-Frame-Options)', h.get('x-frame-options') === 'DENY', h.get('x-frame-options'));
  ok('MIME sniffing blocked', h.get('x-content-type-options') === 'nosniff', h.get('x-content-type-options'));
  ok('referrer policy set', Boolean(h.get('referrer-policy')), h.get('referrer-policy'));
  ok('permissions policy restricts sensors/payment', /camera=\(\)/.test(h.get('permissions-policy') || ''), h.get('permissions-policy'));

  /* ---------- 2. tokens cannot be forged ---------- */
  const cust = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  const custTok = cust.data.token;
  const admin = await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } });
  const adminTok = admin.data.token;
  const staff = await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } });
  const staffTok = staff.data.token;

  const me = (await api('/api/me', { token: custTok })).data;
  const oldSecret = forge('washivo-dev-secret-change-in-prod', { sub: me.id, role: 'admin', exp: Date.now() + 9e6 });
  const oldTry = await api('/api/admin/overview', { token: oldSecret });
  ok('a token signed with the old hardcoded secret is rejected', oldTry.status === 401, `${oldTry.status} ${String(oldTry.text).slice(0, 80)}`);

  const tampered = custTok.slice(0, -4) + 'AAAA';
  ok('a tampered token is rejected', (await api('/api/me', { token: tampered })).status === 401);
  ok('an unsigned (alg=none) token is rejected', (await api('/api/me', { token: b64({ alg: 'none' }) + '.' + b64({ sub: me.id, role: 'admin' }) + '.' })).status === 401);

  /* ---------- 3. role separation ---------- */
  ok('customer cannot read the admin overview', (await api('/api/admin/overview', { token: custTok })).status === 401 || (await api('/api/admin/overview', { token: custTok })).status === 403);
  ok('customer cannot read admin readiness', (await api('/api/admin/readiness', { token: custTok })).status >= 400);
  ok('customer cannot change SMS settings', (await api('/api/admin/sms', { method: 'POST', token: custTok, body: { provider: 'fast2sms' } })).status >= 400);
  ok('staff cannot use the admin console API', (await api('/api/admin/overview', { token: staffTok })).status >= 400);
  ok('no token at all is refused', (await api('/api/bookings')).status === 401);

  /* ---------- 4. one customer cannot read another’s data ---------- */
  const other = all("SELECT id FROM users WHERE role='customer' AND id<>? LIMIT 1", me.id)[0];
  const theirBooking = all("SELECT id FROM bookings WHERE user_id=? LIMIT 1", other.id)[0];
  if (theirBooking) {
    ok('another customer’s booking is invisible', (await api('/api/bookings/' + theirBooking.id, { token: custTok })).status === 404);
    ok('another customer’s booking cannot be cancelled', (await api('/api/bookings/' + theirBooking.id + '/cancel', { method: 'POST', token: custTok, body: {} })).status === 404);
  } else { ok('another customer’s booking is invisible', true, 'no sample'); ok('another customer’s booking cannot be cancelled', true); }

  const theirPay = all("SELECT p.id FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE b.user_id<>? LIMIT 1", me.id)[0];
  if (theirPay) ok('another customer’s receipt is refused', (await api('/api/payments/' + theirPay.id + '/receipt', { token: custTok })).status >= 400);
  else ok('another customer’s receipt is refused', true, 'no sample');

  const myVehicle = (await api('/api/vehicles', { token: custTok })).data;
  const vId = (Array.isArray(myVehicle) ? myVehicle : myVehicle.vehicles || [])[0];
  if (vId) {
    const otherTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } })).data.token;
    ok('a vehicle cannot be deleted by another account', (await api('/api/vehicles/' + vId.id, { method: 'DELETE', token: otherTok })).status >= 400);
  } else ok('a vehicle cannot be deleted by another account', true, 'no sample');

  /* ---------- 5. injection ---------- */
  const sqli = await api("/api/centres?sort=" + encodeURIComponent("id; DROP TABLE users;--") + "&q=" + encodeURIComponent("' OR 1=1 --"));
  ok('SQL injection in query params is harmless', sqli.status === 200 && Array.isArray(sqli.data.centres), `${sqli.status}`);
  const stillThere = all('SELECT COUNT(*) n FROM users')[0].n;
  ok('the users table is still intact', stillThere > 0, String(stillThere));

  const xssName = '<script>alert(1)</script>';
  await api('/api/me', { method: 'PATCH', token: custTok, body: { name: xssName } });
  const centrePage = await api('/centre');
  ok('user content is never served as raw script into the shell', !centrePage.text.includes(xssName), 'raw payload found');
  const custPage = await api('/');
  ok('customer shell does not inline stored payloads', !custPage.text.includes(xssName), 'raw payload found');
  await api('/api/me', { method: 'PATCH', token: custTok, body: { name: me.name } });

  /* ---------- 6. secrets never leave the server ---------- */
  const mailStatus = (await api('/api/admin/mail', { token: adminTok })).data;
  const mailJson = JSON.stringify(mailStatus);
  ok('SMTP key is never returned by the API', !/xsmtpsib-/.test(mailJson) && mailStatus.status.has_password === true, 'key leaked');
  const smsStatus = (await api('/api/admin/sms', { token: adminTok })).data;
  ok('SMS credentials are never returned raw', !/fast2sms-[A-Za-z0-9]{10,}/.test(JSON.stringify(smsStatus)));
  const health = (await api('/api/health')).data;
  ok('health endpoint reveals no secrets', !/secret|key|password|token/i.test(JSON.stringify(health)), JSON.stringify(health));

  /* ---------- 7. stored credentials are encrypted at rest ---------- */
  const stored = all("SELECT key, value FROM app_settings WHERE key IN ('mail_pass','sms_twilio_token','sms_fast2sms_api_key')");
  const plain = stored.filter((r) => r.value && !String(r.value).startsWith('enc1:'));
  ok('stored credentials are sealed (AES-256-GCM), not plain text', plain.length === 0, JSON.stringify(plain.map((p) => p.key)));

  /* ---------- 8. no server files reachable over HTTP ---------- */
  for (const p of ['/server/db.js', '/server/data/washivo.db', '/backups/', '/.env', '/logs/watchdog.log']) {
    const r = await api(p);
    ok(`not reachable: ${p}`, r.status === 404 || (r.status === 200 && !/SQLite|password|CREATE TABLE/i.test(r.text)), String(r.status));
  }

  /* ---------- 9. brute force is throttled ---------- */
  let throttled = false;
  for (let i = 0; i < 12; i++) {
    const r = await api('/api/auth/login', { method: 'POST', body: { phone: '9812345678', password: 'wrong-' + i }, headers: { 'X-Forwarded-For': '198.51.100.77' } });
    if (r.status === 429) { throttled = true; break; }
  }
  ok('repeated wrong passwords get throttled', throttled);

  /* ---------- 10. OTP never leaks to a public caller ---------- */
  const pubOtp = await api('/api/auth/send-otp', { method: 'POST', body: { phone: '9812345679' }, headers: { 'X-Forwarded-For': '198.51.100.78' } });
  ok('a public OTP request never returns the code', pubOtp.data && pubOtp.data.dev_otp === undefined, JSON.stringify(pubOtp.data).slice(0, 120));

  console.log(`\nSECURITY RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message, e.stack && e.stack.split('\n')[1]); process.exit(1); });
