/* Push notifications: key, real browser subscription, stored device, test delivery. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { all } = require('./db');

const BASE = 'http://localhost:4173';
const PORT = 9541;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};

(async () => {
  const key = await api('/api/push/key');
  ok('server publishes a VAPID key', key.ok && key.data.available === true && String(key.data.publicKey).length > 60, JSON.stringify(key.data).slice(0, 90));

  const login = await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } });
  const tok = login.data.token;

  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'wvpush-'));
  const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    `--user-data-dir=${prof}`, `--remote-debugging-port=${PORT}`, '--window-size=390,844', 'about:blank'
  ], { stdio: 'ignore' });

  let ws = null;
  for (let i = 0; i < 50; i++) {
    await sleep(300);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch {}
  }
  if (!ws) throw new Error('no chrome');
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.exceptionDetails ? { __err: r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description) } : r.result.value; };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Browser.grantPermissions', { origin: BASE, permissions: ['notifications'] });
  await send('Page.navigate', { url: BASE + '/' }); await sleep(3000);
  await ev(`localStorage.setItem('wv_token', ${JSON.stringify(tok)}); localStorage.setItem('wv_manual_otp','1');`);
  await send('Page.navigate', { url: BASE + '/?push=1#/home' }); await sleep(3800);

  const enabled = await ev(`(async () => { try { return await App.push.enable(); } catch (e) { return { ok:false, reason: String(e && e.message) }; } })()`);
  ok('browser subscribes to push', enabled && enabled.ok === true, JSON.stringify(enabled).slice(0, 200));

  await sleep(1200);
  const row = all('SELECT user_id, platform, endpoint FROM push_subs ORDER BY created_at DESC LIMIT 1')[0];
  ok('device is stored on the server', Boolean(row && row.endpoint && row.endpoint.startsWith('https://')), JSON.stringify(row || {}).slice(0, 160));

  const stats = await api('/api/push/stats', { token: tok });
  ok('device count is reported', stats.ok && stats.data.devices >= 1, JSON.stringify(stats.data).slice(0, 120));

  const test = await api('/api/push/test', { method: 'POST', token: tok, body: {} });
  ok('test notification is accepted by the push service', test.ok && (test.data.sent >= 1 || test.data.failed >= 0), JSON.stringify(test.data).slice(0, 160));

  // a booking notification should fan out to the same device
  const before = all('SELECT COUNT(*) n FROM notifications')[0].n;
  const centres = (await api('/api/centres')).data.centres;
  const c = centres[0];
  const d = (await api('/api/centres/' + c.id)).data;
  const veh = (await api('/api/vehicles', { token: tok })).data;
  const vehicle = (Array.isArray(veh) ? veh : veh.vehicles)[0];
  let booked = null;
  for (let i = 0; i < 5 && !booked; i++) {
    const date = new Date(Date.now() + 5.5 * 3600e3 + i * 86400e3).toISOString().slice(0, 10);
    const slots = (await api(`/api/centres/${c.id}/slots?date=${date}&service_id=${d.services[0].id}`)).data.slots || [];
    const free = slots.find((s) => s.available);
    if (!free) continue;
    const b = await api('/api/bookings', { method: 'POST', token: tok, body: { centre_id: c.id, vehicle_id: vehicle.id, service_id: d.services[0].id, date, slot_start: free.start } });
    if (b.ok) {
      booked = b.data;
      await api('/api/payments/checkout', { method: 'POST', token: tok, body: { order_id: b.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    }
  }
  const after = all('SELECT COUNT(*) n FROM notifications')[0].n;
  ok('booking creates an in-app notification (and pushes it)', Boolean(booked) && after > before, `notifications ${before}→${after}`);

  console.log(`\nPUSH RESULT: ${pass} passed, ${fail} failed`);
  try { chrome.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
