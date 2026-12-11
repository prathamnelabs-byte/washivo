/* Verify the one-app role switch: tabs, owner login → console, cross links. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://localhost:4173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';
const PORT = 9391;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : x}`); };

(async () => {
  const prof = path.join(os.tmpdir(), 'wv-roles-' + Date.now());
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } });
  const send = (m, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params })); setTimeout(() => { if (pend.has(i)) { pend.delete(i); rej(new Error('timeout ' + m)); } }, 40000); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value; };
  const goto = async (u, s = 2400) => { await send('Page.navigate', { url: u }); await sleep(s); };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('•', n, fs.statSync(path.join(OUT, n)).size); };

  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });

  // customer login shows both options
  await goto(BASE + '/', 2600);
  await ev(`localStorage.setItem('wv_onboarded','1')`);
  await goto(BASE + '/#/login', 2200);
  const tabs = await ev(`({n: document.querySelectorAll('.role-tabs button').length, labels: [...document.querySelectorAll('.role-tabs button')].map(b=>b.textContent.trim())})`);
  ok('login screen offers both roles + centre signup', tabs.n === 3 && /Customer/.test(tabs.labels[0]) && /Owner/.test(tabs.labels[1]) && /New centre/.test(tabs.labels[2]), JSON.stringify(tabs));
  await shot('roles-1-login-options.png');

  // switch to the owner tab
  await ev(`[...document.querySelectorAll('.role-tabs button')][1].click()`);
  await sleep(1800);
  const owner = await ev(`({hash: location.hash, btn: !!document.getElementById('own-btn'), active: document.querySelector('.role-tabs .active')?.textContent.trim()})`);
  ok('switches to centre-owner login in the same app', owner.hash.includes('/owner') && owner.btn && /owner/i.test(owner.active || ''), JSON.stringify(owner));
  const joinTab = await ev(`!![...document.querySelectorAll('.role-tabs button')].find(b=>/New centre/i.test(b.textContent))`);
  ok('a new centre can register from the same screen', joinTab === true, String(joinTab));
  await shot('roles-2-owner-login.png');

  // log in as the centre owner from this screen
  await ev(`document.getElementById('own-phone').value='9700000000'; document.getElementById('own-pw').value='centre@123'; ownerLogin();`);
  await sleep(4500);
  const landed = await ev(`({url: location.pathname, hasConsole: !!document.getElementById('view'), token: !!localStorage.getItem('wv_centre_token')})`).catch(() => null);
  const after = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
  ok('owner login opens the centre console', !!(landed && landed.url === '/centre' && landed.hasConsole && landed.token), JSON.stringify(landed));

  // console has the way back
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await goto(BASE + '/centre', 3200);
  const back = await ev(`({link: !!document.querySelector('a[href="/owner"]'), txt: document.querySelector('a[href="/owner"]')?.textContent.trim() || ''})`);
  ok('console links back to the customer app', back.link, JSON.stringify(back));
  await shot('roles-3-centre-console.png');

  console.log(`\nROLE UI RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
