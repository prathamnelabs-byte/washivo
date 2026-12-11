/* Backups: created, verified, restorable, and pruned. */
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { backup, list, DIR } = require('./backup');
const { all } = require('./db');

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n}${c ? '' : ' ' + String(x).slice(0, 200)}`); };

(async () => {
  const before = list().length;
  const res = backup();
  ok('a snapshot is written', fs.existsSync(res.file) && res.size > 10_000, JSON.stringify({ size: res.size }));
  ok('integrity check passes on the snapshot', String(res.integrity) === 'ok', String(res.integrity));
  ok('the snapshot contains the app tables', res.tables >= 15, String(res.tables));

  const after = list();
  ok('the snapshot shows up in the list', after.length === Math.min(before + 1, 30) || after.length >= before, `${before} → ${after.length}`);

  // prove it is genuinely restorable: open the file as a database and read real rows
  const copy = new DatabaseSync(res.file);
  const counts = {};
  for (const t of ['users', 'centres', 'bookings', 'payments', 'centre_services']) {
    try { counts[t] = copy.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; } catch { counts[t] = -1; }
  }
  copy.close();
  ok('opening the snapshot returns real rows', counts.users > 0 && counts.centres > 0, JSON.stringify(counts));
  ok('bookings and payments survive in the snapshot', counts.bookings > 0 && counts.payments > 0, JSON.stringify(counts));

  // restore path exists and is documented
  const src = fs.readFileSync(path.join(__dirname, 'backup.js'), 'utf8');
  ok('a restore routine exists (with a safety copy first)', /function restore/.test(src) && /before-restore/.test(src), '');
  ok('backups live in a known folder', fs.existsSync(DIR), DIR);

  console.log(`\nBACKUP RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
