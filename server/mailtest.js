/* Email system: config, OTP by email, booking + stage emails, delivery log. */
const { all } = require('./db');

const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 240)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const codeFromMailFor = (addr) => {
  const row = all("SELECT subject FROM mail_log WHERE template='otp' AND to_addr=? ORDER BY created_at DESC LIMIT 1", addr)[0];
  const m = row ? String(row.subject).match(/(\d{6})/) : null;
  return m ? m[1] : '';
};
const todayStr = (off = 0) => new Date(Date.now() + 5.5 * 3600e3 + off * 86400e3).toISOString().slice(0, 10);

(async () => {
  const adminTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9999999999', password: 'admin@123' } })).data.token;

  /* 1. default state is honest about not sending */
  const s0 = await api('/api/admin/mail', { token: adminTok });
  const live = s0.data.status || {};
  const liveCfg = { host: live.host || '', port: live.port || 587, secure: !!(live.secure), user: live.user_set || live.user || '', from_email: live.from_email || '', from_name: live.from_name || 'Washivo' };
  ok('admin sees email status + log', s0.ok && typeof s0.data.status.mode === 'string' && Array.isArray(s0.data.recent), JSON.stringify(s0.data.status).slice(0, 140));
  ok('without a usable login the mode is "captured", not a fake "sent"', s0.data.status.mode === 'captured' || s0.data.status.configured === true, JSON.stringify(s0.data.status).slice(0, 140));

  /* 2. give the demo customer an email address */
  const custLogin = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  const custTok = custLogin.data.token;
  const email = 'pratham.test+' + Date.now() + '@example.com';
  const patch = await api('/api/me', { method: 'PATCH', token: custTok, body: { name: custLogin.data.user.name, email } });
  ok('customer can store an email address', patch.ok && patch.data.email === email, JSON.stringify(patch.data).slice(0, 120));

  /* 3. OTP goes to email, app is told in real time (fresh number: the OTP cap is per number) */
  const before = all('SELECT COUNT(*) n FROM mail_log')[0].n;
  const otpPhone = '9' + String(Math.floor(Math.random() * 9e8) + 1e8);
  const first = await api('/api/auth/send-otp', { method: 'POST', body: { phone: otpPhone, email } });
  await new Promise((r) => setTimeout(r, 700));
  // with SMTP live the code is in the mailbox, not the API — read it from the delivery log
  const firstCode = first.data.dev_otp || codeFromMailFor(email);
  await api('/api/auth/verify-otp', { method: 'POST', body: { phone: otpPhone, code: firstCode } }); // create the account
  const otp = await api('/api/auth/send-otp', { method: 'POST', body: { phone: otpPhone, email } });          // now it has a user row
  ok('OTP mail is built for the address given', otp.ok && ['stream', 'smtp'].includes(otp.data.email_mode), JSON.stringify(otp.data).slice(0, 160));
  ok('channel reports captured vs sent honestly', ['sent', 'captured', 'failed', 'none', 'onscreen'].includes(otp.data.channels && otp.data.channels.email), JSON.stringify(otp.data.channels));
  const mailRow = all("SELECT * FROM mail_log WHERE template='otp' ORDER BY created_at DESC LIMIT 1")[0];
  ok('the OTP mail is logged with its template', Boolean(mailRow) && mailRow.template === 'otp' && mailRow.to_addr === email, JSON.stringify(mailRow || {}).slice(0, 160));
  const ntf = all("SELECT * FROM notifications WHERE user_id=(SELECT id FROM users WHERE phone=?) ORDER BY created_at DESC LIMIT 1", otpPhone)[0];
  ok('an in-app notification is created for the code', Boolean(ntf) && /code/i.test(ntf.title), JSON.stringify(ntf || {}).slice(0, 120));

  /* 4. booking confirmation mails the customer and the centre */
  const centres = (await api('/api/centres')).data.centres;
  const c = centres[0];
  const detail = (await api('/api/centres/' + c.id)).data;
  const veh = (await api('/api/vehicles', { token: custTok })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  let booked = null, date = null, slot = null;
  for (let i = 0; i < 6 && !booked; i++) {
    const d = todayStr(i);
    const slots = (await api(`/api/centres/${c.id}/slots?date=${d}&service_id=${detail.services[0].id}`)).data.slots || [];
    const free = slots.find((s) => s.available);
    if (!free) continue;
    const b = await api('/api/bookings', { method: 'POST', token: custTok, body: { centre_id: c.id, vehicle_id: vehicle.id, service_id: detail.services[0].id, date: d, slot_start: free.start } });
    if (b.ok) { booked = b.data; date = d; slot = free.start; }
  }
  ok('a booking was created for the mail test', Boolean(booked), `date=${date} slot=${slot}`);
  const paid = await api('/api/payments/checkout', { method: 'POST', token: custTok, body: { order_id: booked.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
  ok('payment settles', paid.ok && paid.data.status === 'success', JSON.stringify(paid.data).slice(0, 120));
  await new Promise((r) => setTimeout(r, 900));
  const confirmMail = all("SELECT * FROM mail_log WHERE template='booking_confirmed' ORDER BY created_at DESC LIMIT 1")[0];
  ok('booking confirmation email is queued for the customer', Boolean(confirmMail) && confirmMail.to_addr === email, JSON.stringify(confirmMail || {}).slice(0, 150));

  /* 5. stage change emails the customer */
  const staffTok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9700000000', password: 'centre@123' } })).data.token;
  await api('/api/staff/bookings/' + booked.booking.id + '/stage', { method: 'POST', token: staffTok, body: { stage: 'exterior' } });
  await new Promise((r) => setTimeout(r, 900));
  const stageMail = all("SELECT * FROM mail_log WHERE template='stage_update' ORDER BY created_at DESC LIMIT 1")[0];
  ok('wash-stage update email goes out', Boolean(stageMail), JSON.stringify(stageMail || {}).slice(0, 140));

  /* 6. every message is countable, and the log is complete */
  const after = all('SELECT COUNT(*) n FROM mail_log')[0].n;
  ok('every send is recorded in the log', after > before, `${before} → ${after}`);
  const statuses = all('SELECT status, COUNT(*) n FROM mail_log GROUP BY status');
  ok('statuses are meaningful (sent / captured / failed, no silent drops)', statuses.every((r) => ['sent', 'captured', 'failed', 'queued'].includes(r.status)), JSON.stringify(statuses));

  /* 7. bad SMTP config fails loudly, not silently */
  // a broken host, but never a fake password: overwriting the key would break the real config
  const badCfg = await api('/api/admin/mail', { method: 'POST', token: adminTok, body: { host: '127.0.0.1', port: 1, from_email: 'no-reply@washivo.test', from_name: 'Washivo', enabled: true } });
  ok('a broken SMTP server is reported, not hidden', badCfg.ok && badCfg.data.verify && badCfg.data.verify.ok === false, JSON.stringify(badCfg.data && badCfg.data.verify).slice(0, 160));

  const failedSend = await api('/api/admin/mail/test', { method: 'POST', token: adminTok, body: { to: email } });
  ok('a failed send returns failure and is logged', failedSend.ok && failedSend.data.ok === false, JSON.stringify(failedSend.data).slice(0, 160));
  const failedRow = all("SELECT * FROM mail_log WHERE status='failed' ORDER BY created_at DESC LIMIT 1")[0];
  ok('failure is visible in the log with an error', Boolean(failedRow) && failedRow.error.length > 3, JSON.stringify(failedRow || {}).slice(0, 160));

  /* 8. put the real configuration back exactly as it was found (never leave the app broken) */
  const reset = await api('/api/admin/mail', { method: 'POST', token: adminTok, body: { ...liveCfg, enabled: true } });
  const back = reset.data && reset.data.status ? reset.data.status : {};
  ok('the live mail configuration is restored after the test', (back.host || '') === (liveCfg.host || ''), `${back.host || '(none)'} vs ${liveCfg.host || '(none)'}`);
  ok('the saved key survived the test', liveCfg.host ? back.has_password === true : true, JSON.stringify({ has_password: back.has_password }).slice(0, 80));

  console.log(`\nMAIL RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message, e.stack && e.stack.split('\n')[1]); process.exit(1); });
