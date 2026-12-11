/* SMS/OTP: status, saving a provider key, sending a test, delivery log, sandbox fallback. */
const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};

(async () => {
  const admin = (await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } })).data.token;
  ok('admin login', !!admin);

  // start from a clean slate (earlier runs may have left keys behind)
  await api('/api/admin/sms', { method: 'PUT', token: admin, body: {
    provider: '', fast2sms_api_key: '', whatsapp_bridge: '', whatsapp_token: '', whatsapp_phone_id: '', textbelt_key: '',
  } });

  const s0 = await api('/api/admin/sms', { token: admin });
  ok('status endpoint responds', s0.ok && s0.data.status, JSON.stringify(s0.data.status));
  ok('starts in sandbox (no key)', s0.data.status.configured === false, JSON.stringify(s0.data.status));

  // save a key (deliberately invalid — the point is the pipeline, not the vendor)
  const saved = await api('/api/admin/sms', {
    method: 'PUT', token: admin,
    body: { provider: 'fast2sms', fast2sms_api_key: 'test_key_1234567890', sender_name: 'WASHIVO' },
  });
  ok('provider key saved', saved.ok && saved.data.status.configured === true, JSON.stringify(saved.data).slice(0, 160));
  ok('key is returned masked, never raw', /••/.test(saved.data.status.key_hint) && !JSON.stringify(saved.data).includes('test_key_1234567890'), saved.data.status.key_hint);

  // sending with a bad key must fail cleanly and be logged, not crash
  const test = await api('/api/admin/sms/test', { method: 'POST', token: admin, body: { phone: '9876501234' } });
  ok('test send reports a failure honestly', test.ok && test.data.ok === false, JSON.stringify(test.data).slice(0, 180));
  ok('failure explains itself', /fast2sms|authoriz|invalid|fail|denied|error|network|fetch/i.test(String(test.data.error || '')), test.data.error);

  const log = await api('/api/admin/sms', { token: admin });
  const entries = log.data.recent || [];
  ok('delivery log records the attempt', entries.length >= 1, entries.length);
  ok('log masks the phone number', entries.every((e) => !/^\+?\d{10}$/.test(e.phone)), JSON.stringify(entries[0] || {}));

  // sandbox still works for real users while the provider is broken
  const fallbackPhone = '97' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const otp = await api('/api/auth/send-otp', { method: 'POST', body: { phone: fallbackPhone } });
  ok('OTP still reaches the user when SMS fails (on-screen fallback)', otp.ok && otp.data.channel === 'onscreen' && !!otp.data.dev_otp, JSON.stringify(otp.data).slice(0, 140));

  // ---- WhatsApp channel (bridge mode) ----
  const wa = await api('/api/admin/sms', { method: 'PUT', token: admin, body: { provider: 'whatsapp', whatsapp_mode: 'bridge', whatsapp_bridge: 'http://127.0.0.1:8899' } });
  ok('whatsapp provider can be selected', wa.ok && wa.data.status.provider === 'whatsapp', JSON.stringify(wa.data.status).slice(0, 160));
  const waTest = await api('/api/admin/sms/test', { method: 'POST', token: admin, body: { phone: '9876501234' } });
  ok('whatsapp test reports the bridge state honestly', waTest.ok && (waTest.data.ok === true || /connect|bridge|refused/i.test(String(waTest.data.error || ''))), JSON.stringify(waTest.data).slice(0, 180));
  const waLog = await api('/api/admin/sms', { token: admin });
  ok('whatsapp attempt is logged', (waLog.data.recent || []).some((e) => e.provider === 'whatsapp'), JSON.stringify((waLog.data.recent || [])[0] || {}));

  // clear everything → back to sandbox
  const cleared = await api('/api/admin/sms', { method: 'PUT', token: admin, body: {
    provider: '', fast2sms_api_key: '', whatsapp_bridge: '', whatsapp_token: '', whatsapp_phone_id: '', textbelt_key: '',
  } });
  ok('provider can be cleared back to sandbox', cleared.ok && cleared.data.status.configured === false, JSON.stringify(cleared.data.status));

  console.log(`\nSMS RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('RUN FAILED', e); process.exit(1); });
