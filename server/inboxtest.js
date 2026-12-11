/* Device inbox: the OTP lands in the app's notification bell on the sign-in screen. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const PORT = 9461, BASE = 'http://localhost:4173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 200)}`); };
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';

(async () => {
  const prof = path.join(os.tmpdir(), 'wv-inbox-' + Date.now());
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
  const goto = async (u, s = 2500) => { await send('Page.navigate', { url: u }); await sleep(s); };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('•', n); };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

  await goto(BASE + '/', 2400);
  await ev(`localStorage.setItem('wv_onboarded','1'); localStorage.removeItem('wv_device_notifs'); sessionStorage.setItem('wv_otp_manual','1');`);
  await goto(BASE + '/#/login', 2400);

  const bell = await ev(`({exists: !!document.querySelector('.auth-bell'), badge: document.querySelector('[data-device-badge]')?.textContent || ''})`);
  ok('sign-in screen has a notification bell', bell.exists, JSON.stringify(bell));

  const phone = '98' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  await ev(`document.getElementById('in-phone').value='${phone}'; sendOtp();`);
  await sleep(3200);

  const after = await ev(`({badge: document.querySelector('[data-device-badge]')?.textContent || '', hash: location.hash})`);
  ok('OTP adds an unread notification badge', Number(after.badge) >= 1, JSON.stringify(after));

  await ev(`openDeviceInbox()`);
  await sleep(900);
  const sheet = await ev(`({rows: document.querySelectorAll('.dn-row').length, text: document.querySelector('.dn-row')?.innerText || '', useBtn: !!document.querySelector('.dn-row .btn')})`);
  ok('inbox lists the verification code', sheet.rows >= 1 && /verification|code/i.test(sheet.text), JSON.stringify(sheet).slice(0, 160));
  const code = (String(sheet.text).match(/\d{6}/) || [])[0];
  ok('the code itself is in the notification', !!code, sheet.text.slice(0, 80));
  await shot('sms-3-device-inbox.png');

  await ev(`useOtpCode('${code || '000000'}')`);
  await sleep(700);
  const filled = await ev(`[...document.querySelectorAll('.otp-box')].map(b=>b.value).join('')`);
  ok('“Use code” fills the OTP boxes', filled === code, filled);

  console.log(`\nINBOX RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
