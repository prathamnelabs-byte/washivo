/* OTP auto-fill: the code fills itself and the app opens straight into the account. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const PORT = 9471, BASE = 'http://localhost:4173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 200)}`); };
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';

(async () => {
  const prof = path.join(os.tmpdir(), 'wv-login-' + Date.now());
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p(m.result); } });
  const send = (m, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value; };
  const goto = async (u, s = 2400) => { await send('Page.navigate', { url: u }); await sleep(s); };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('•', n); };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

  await goto(BASE + '/', 2400);
  await ev(`localStorage.setItem('wv_onboarded','1'); localStorage.removeItem('wv_device_notifs');`);
  await goto(BASE + '/#/login', 2400);

  const phone = '95' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  await ev(`document.getElementById('in-phone').value='${phone}'; sendOtp();`);
  await sleep(1200);
  const mid = await ev(`({hash: location.hash, filled: [...document.querySelectorAll('.otp-box')].map(b=>b.value).join(''), auto: !document.getElementById('otp-auto')?.classList.contains('hide')})`);
  ok('code fills itself into the boxes (then auto-verifies)', mid.filled.length === 6 || mid.hash.includes('/home'), JSON.stringify(mid));
  ok('auto-fill status is visible', mid.auto === true, JSON.stringify(mid));
  await shot('login-1-autofill.png');

  // it should verify on its own and land in the app
  let landed = null;
  for (let i = 0; i < 12; i++) {
    await sleep(700);
    landed = await ev(`({hash: location.hash, user: App.user ? App.user.name : '', token: !!App.token})`);
    if (landed && landed.hash.includes('/home')) break;
  }
  ok('signs in automatically, no typing', !!(landed && landed.hash.includes('/home') && landed.token), JSON.stringify(landed));
  await shot('login-2-home.png');

  // reopening the app keeps the session (data comes back from the database)
  await goto(BASE + '/?again=1', 3200);
  const reopened = await ev(`({hash: location.hash, user: App.user ? App.user.name : '', centres: document.querySelectorAll('.centre-card').length})`);
  ok('reopening goes straight to the account (no login wall)', reopened.hash.includes('/home') || reopened.hash === '', JSON.stringify(reopened));
  ok('account data loads on reopen', reopened.centres >= 1, JSON.stringify(reopened));

  console.log(`\nLOGIN FLOW RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
