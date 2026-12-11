/* Verifies reminder + delay notifications produced by the server's minute sweep. */
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const BASE = 'http://localhost:4173';
const DB = path.join(__dirname, 'data', 'washivo.db');
const ISTfmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const ist = (t) => ISTfmt.format(new Date(t)).replace(' ', 'T'); // YYYY-MM-DDTHH:MM IST
const istParts = (t) => { const s = ist(t); return { date: s.slice(0, 10), time: s.slice(11, 16) }; };

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? (pass++, console.log('  ✓ ' + n)) : (fail++, console.log('  ✗ ' + n + ' ' + x)); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(path, opts = {}) {
  const r = await fetch(BASE + path, { method: opts.method || 'GET', headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: 'Bearer ' + opts.token } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

(async () => {
  console.log('\n== Reminders & delay notices ==');
  const db = new DatabaseSync(DB);
  db.exec('PRAGMA journal_mode = WAL');

  const user = db.prepare("SELECT * FROM users WHERE phone='9876543210'").get();
  const centre = db.prepare("SELECT * FROM centres WHERE status='active' ORDER BY capacity DESC LIMIT 1").get();
  const svc = db.prepare('SELECT * FROM centre_services WHERE centre_id=? LIMIT 1').get(centre.id);
  const veh = db.prepare('SELECT * FROM vehicles WHERE user_id=? LIMIT 1').get(user.id);

  // clean any previous test rows
  db.prepare("DELETE FROM bookings WHERE code IN ('WSHTESTR1','WSHTESTD1')").run();
  db.prepare("DELETE FROM notifications WHERE user_id=? AND (title='Wash in 1 hour' OR title='Running late')").run(user.id);

  const now = Date.now();
  const in30 = istParts(now + 30 * 60000);      // slot starts in 30 min → reminder window
  const ago25 = istParts(now - 25 * 60000);     // slot started 25 min ago, still queued → delay

  const mk = (code, p, amount) => {
    db.prepare(`INSERT INTO bookings (id, code, user_id, centre_id, vehicle_id, service_id, date, slot_start, slot_end, status, stage, amount, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,'confirmed','queued',?,?)`)
      .run('bkg_' + code.toLowerCase(), code, user.id, centre.id, veh.id, svc.id, p.date, p.time,
        (() => { const [h, m] = p.time.split(':').map(Number); const t = h * 60 + m + svc.duration_min; return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; })(),
        amount, now - 1000);
  };
  mk('WSHTESTR1', in30, svc.price);
  mk('WSHTESTD1', ago25, svc.price);
  db.close();

  console.log(`   seeded: reminder slot ${in30.date} ${in30.time} IST · delay slot ${ago25.date} ${ago25.time} IST (now ${ist(now).slice(11)} IST)`);
  console.log('   waiting up to 75s for the server minute-sweep…');

  let notified = null;
  for (let i = 0; i < 8; i++) {
    await sleep(10000);
    const r = await api('/api/notifications', { token: (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token });
    const titles = r.data.notifications?.map(n => n.title) || [];
    if (titles.includes('Wash in 1 hour') && titles.includes('Running late')) { notified = titles; break; }
    notified = titles;
  }

  ok('1-hour-before reminder sent', (notified || []).includes('Wash in 1 hour'), JSON.stringify(notified));
  ok('delay notice sent for overdue queued car', (notified || []).includes('Running late'), JSON.stringify(notified));

  // dedupe: reminder must not repeat (unique tag in payload)
  const tok = (await api('/api/auth/login', { method: 'POST', body: { phone: '9876543210', password: 'demo@123' } })).data.token;
  const before = (await api('/api/notifications', { token: tok })).data.notifications.filter(n => n.title === 'Wash in 1 hour').length;
  await sleep(65000);
  const after = (await api('/api/notifications', { token: tok })).data.notifications.filter(n => n.title === 'Wash in 1 hour').length;
  ok('reminder sent exactly once (deduped across sweeps)', after === before, `before=${before} after=${after}`);

  // cleanup
  const db2 = new DatabaseSync(DB);
  db2.prepare("DELETE FROM bookings WHERE code IN ('WSHTESTR1','WSHTESTD1')").run();
  db2.prepare("DELETE FROM notifications WHERE user_id=? AND (title='Wash in 1 hour' OR title='Running late')").run(user.id);
  db2.close();

  console.log(`\nREMINDER RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(2); });
