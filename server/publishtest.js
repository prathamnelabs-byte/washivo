/* New centre → publish → appears for customers. Proves the visibility rule end to end. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const BASE = 'http://localhost:4173';
const OUT = 'C:\\Users\\Pratham Ramnani\\Downloads\\washivo\\screenshots';
const PORT = 9511;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};

(async () => {
  // 1) a brand-new centre signs up
  const phone = '91' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const otp = await api('/api/auth/send-otp', { method: 'POST', body: { phone } });
  const apply = await api('/api/owner/apply', { method: 'POST', body: {
    name: 'Nikhil Shah', phone, code: otp.data.dev_otp, password: 'new@12345',
    centre: { name: 'Nikhil Auto Shine', address: 'Nr. GIDC Cross Road, Kalol', area: 'GIDC', capacity: 2 },
  } });
  ok('new centre registered', apply.ok && apply.data.centre.status === 'pending', JSON.stringify(apply.data).slice(0, 140));
  const staff = apply.data.token, centreId = apply.data.centre.id;

  const before = await api('/api/centres');
  ok('pending centre is hidden from customers', !(before.data.centres || []).some((c) => c.id === centreId));

  const rd0 = await api('/api/staff/readiness', { token: staff });
  ok('readiness lists what is missing', rd0.ok && rd0.data.ready === false && rd0.data.checks.some((c) => !c.ok), JSON.stringify(rd0.data.checks).slice(0, 160));

  const pubFail = await api('/api/staff/centre/publish', { method: 'POST', token: staff, body: {} });
  ok('publishing is blocked until usable', !pubFail.ok && /photos|service/i.test(pubFail.data.error || ''), JSON.stringify(pubFail.data).slice(0, 140));

  // 2) owner adds the photos customers need
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAWklEQVR42u3OMQEAAAgDoC251a3gLwSgOXLVkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkqRPCzZ4AAFXH0eKAAAAAElFTkSuQmCC'.repeat(40);
  for (let i = 0; i < 2; i++) await api('/api/staff/photos', { method: 'POST', token: staff, body: { data: 'data:image/png;base64,' + png } });

  const rd1 = await api('/api/staff/readiness', { token: staff });
  ok('readiness turns green with services + photos', rd1.data.ready === true, JSON.stringify(rd1.data.checks).slice(0, 180));

  // 3) publish → live immediately
  const pub = await api('/api/staff/centre/publish', { method: 'POST', token: staff, body: {} });
  ok('owner publishes the shop', pub.ok && pub.data.status === 'active', JSON.stringify(pub.data).slice(0, 120));

  const after = await api('/api/centres');
  ok('published centre shows up for customers at once', (after.data.centres || []).some((c) => c.id === centreId));

  const detail = await api('/api/centres/' + centreId);
  ok('customer page has photos, owner and team data', detail.ok && (detail.data.photos || []).length >= 2 && detail.data.owner_name === 'Nikhil Shah', JSON.stringify({ p: (detail.data.photos || []).length, o: detail.data.owner_name }));

  // 4) screenshot the console banner state for a not-yet-published shop
  const pendingPhone = '90' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const otp2 = await api('/api/auth/send-otp', { method: 'POST', body: { phone: pendingPhone } });
  const apply2 = await api('/api/owner/apply', { method: 'POST', body: {
    name: 'Pending Owner', phone: pendingPhone, code: otp2.data.dev_otp, password: 'pend@1234',
    centre: { name: 'Pending Wash Point', address: 'Station Road, Kalol', area: 'Station', capacity: 2 },
  } });
  const staff2 = apply2.data.token;

  const prof = path.join(os.tmpdir(), 'wv-pub-' + Date.now());
  const proc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + prof, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { await sleep(300); try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} }
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p(m.result); } });
  const send = (m, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result ? r.result.value : null; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await send('Page.navigate', { url: BASE + '/centre' }); await sleep(2400);
  await ev(`localStorage.setItem('wv_centre_token', ${JSON.stringify(staff2)}); localStorage.setItem('wv_centre_user', JSON.stringify({name:'Pending Owner'}));`);
  await send('Page.navigate', { url: BASE + '/centre?pub=1#/shop' }); await sleep(3600);
  const banner = await ev(`({card: !!document.querySelector('.publish-card'), disabled: document.querySelector('.pub-btn')?.disabled, text: document.querySelector('.pub-title')?.innerText || ''})`);
  ok('console shows the publish banner to a new centre', banner.card === true && banner.disabled === true, JSON.stringify(banner));
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, 'publish-1-banner.png'), Buffer.from(r.data, 'base64'));
  console.log('• publish-1-banner.png');

  // leave the database as we found it
  const { run } = require('./db');
  for (const cid of [centreId, apply2.data.centre.id]) {
    run('DELETE FROM centre_services WHERE centre_id=?', cid);
    run('DELETE FROM centres WHERE id=?', cid);
  }
  console.log('cleaned up test centres');

  console.log(`\nPUBLISH RESULT: ${pass} passed, ${fail} failed`);
  try { proc.kill(); } catch {}
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
