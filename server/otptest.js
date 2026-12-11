/* OTP privacy + real delivery: unique per request, hashed at rest, single use,
   delivered by email, and never exposed to a public caller. */
const { all, get } = require('./db');

const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body, headers = {} } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j, raw: t };
};
const mailLoginOk = (res) => Boolean(res.ok && res.data && res.data.token);
const rnd = () => '9' + String(Math.floor(Math.random() * 9e8) + 1e8);
const codeFromMail = () => {
  const row = all("SELECT subject, to_addr, created_at FROM mail_log WHERE template='otp' ORDER BY created_at DESC LIMIT 1")[0];
  if (!row) return { code: '', row: null };
  const m = String(row.subject).match(/(\d{6})/);
  return { code: m ? m[1] : '', row };
};

(async () => {
  const adminTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } })).data.token;

  /* 0. no SMTP configured → email is captured, which is enough to prove the code path */
  const mailStatus = (await api('/api/admin/mail', { token: adminTok })).data.status;

  /* 1. a code is never returned to a public caller */
  const publicPhone = rnd();
  const pub = await api('/api/auth/send-otp', { method: 'POST', body: { phone: publicPhone }, headers: { 'X-Forwarded-For': '203.0.113.9' } });
  ok('a public caller gets no code back (no leak)', pub.status === 503 || (pub.data && pub.data.dev_otp === undefined), `${pub.status} ${JSON.stringify(pub.data).slice(0, 120)}`);

  /* 2. from this machine the code is available for testing */
  const phone = rnd();
  const first = await api('/api/auth/send-otp', { method: 'POST', body: { phone } });
  ok('loopback testing still gets a code', first.ok && /^\d{6}$/.test(first.data.dev_otp || ''), JSON.stringify(first.data).slice(0, 140));
  const code1 = first.data.dev_otp;

  /* 3. every request produces a different code and kills the previous one */
  const second = await api('/api/auth/send-otp', { method: 'POST', body: { phone } });
  const code2 = second.data.dev_otp;
  ok('a second request yields a different code', code2 && code1 !== code2, `${code1} → ${code2}`);
  const staleTry = await api('/api/auth/verify-otp', { method: 'POST', body: { phone, code: code1 } });
  ok('the previous code stops working', !staleTry.ok, JSON.stringify(staleTry.data).slice(0, 120));

  /* 4. the live code works exactly once */
  const good = await api('/api/auth/verify-otp', { method: 'POST', body: { phone, code: code2 } });
  ok('the current code signs in', good.ok && good.data.token, JSON.stringify(good.data).slice(0, 120));
  const reuse = await api('/api/auth/verify-otp', { method: 'POST', body: { phone, code: code2 } });
  ok('a used code cannot be replayed', !reuse.ok, JSON.stringify(reuse.data).slice(0, 120));

  /* 5. codes are stored hashed, never in plain text */
  const row = all('SELECT code_hash, expires_at, created_at FROM otps ORDER BY created_at DESC LIMIT 1')[0];
  ok('the code is stored hashed, not readable', Boolean(row) && row.code_hash !== code2 && String(row.code_hash).length >= 32, String(row && row.code_hash).slice(0, 24));
  const ttl = row ? Math.round((row.expires_at - row.created_at) / 60000) : 0;
  ok('codes expire in 5 minutes', ttl === 5, String(ttl));

  /* 6. email delivery: the code that arrives by mail is the one that works */
  const emailPhone = rnd();
  // a real provider rejects fake domains, so when SMTP is live send to a real inbox (Gmail +tag)
  const email = mailStatus.mode === 'smtp'
    ? 'prathamramnani255+otp' + Date.now() + '@gmail.com'
    : 'otp.test+' + Date.now() + '@example.com';
  const mailed = await api('/api/auth/send-otp', { method: 'POST', body: { phone: emailPhone, email } });
  await new Promise((r) => setTimeout(r, 600));
  const mail = codeFromMail();
  if (mailStatus.mode === 'smtp') {
    ok('the code is emailed to the address given', mailed.ok && mailed.data.channel === 'email' && mailed.data.channels.email === 'sent', JSON.stringify(mailed.data).slice(0, 200));
    ok('the API does not echo a delivered code', mailed.data.dev_otp === undefined, JSON.stringify(mailed.data).slice(0, 120));
    ok('the received email is the one that works', mailLoginOk(await api('/api/auth/verify-otp', { method: 'POST', body: { phone: emailPhone, code: mail.code } })), JSON.stringify(mail.code));
  } else {
    ok('without SMTP the code is never claimed as emailed', mailed.data.channel !== 'email', JSON.stringify(mailed.data).slice(0, 160));
    ok('the mail is still built and logged, ready for the moment SMTP is on', /^\d{6}$/.test(mail.code), JSON.stringify(mail.row || {}).slice(0, 120));
    const localCode = mailed.data.dev_otp || mail.code;
    const login = await api('/api/auth/verify-otp', { method: 'POST', body: { phone: emailPhone, code: localCode } });
    ok('that code signs in (same path SMTP will use)', login.ok && login.data.token, JSON.stringify(login.data).slice(0, 140));
  }
  ok('the email went to the requested address', mail.row && mail.row.to_addr === email, String(mail.row && mail.row.to_addr));

  /* 7. two different people get different codes */
  const p1 = rnd(), p2 = rnd();
  const a = await api('/api/auth/send-otp', { method: 'POST', body: { phone: p1 } });
  const b = await api('/api/auth/send-otp', { method: 'POST', body: { phone: p2 } });
  ok('two numbers never share a code', a.data.dev_otp !== b.data.dev_otp, `${a.data.dev_otp} vs ${b.data.dev_otp}`);
  ok('one number’s code does not open another number', !(await api('/api/auth/verify-otp', { method: 'POST', body: { phone: p2, code: a.data.dev_otp } })).ok);

  /* 8. in-app notification is raised for a known user, without the code */
  const nPhone = rnd();
  const nFirst = await api('/api/auth/send-otp', { method: 'POST', body: { phone: nPhone } });
  await api('/api/auth/verify-otp', { method: 'POST', body: { phone: nPhone, code: nFirst.data.dev_otp } });
  const n = await api('/api/auth/send-otp', { method: 'POST', body: { phone: nPhone } });
  await new Promise((r) => setTimeout(r, 400));
  const ntf = all("SELECT title, body FROM notifications WHERE user_id=(SELECT id FROM users WHERE phone=?) ORDER BY created_at DESC LIMIT 1", nPhone)[0];
  ok('the app is told a code was sent', Boolean(ntf) && /code/i.test(ntf.title), JSON.stringify(ntf || {}).slice(0, 120));
  ok('the notification never contains the code itself', !(ntf && /\d{6}/.test(ntf.body)), JSON.stringify(ntf || {}).slice(0, 120));

  console.log(`\nOTP RESULT: ${pass} passed, ${fail} failed  (mail mode: ${mailStatus.mode})`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message, e.stack && e.stack.split('\n')[1]); process.exit(1); });
