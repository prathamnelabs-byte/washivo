'use strict';
/* Nightly backup + restore for the washivo database.
   Usage:  node server/backup.js            take a backup now
           node server/backup.js --list     list existing backups
           node server/backup.js --restore <file>   restore one (stops nothing; app must be restarted after)
   Backups land in backups/ as washivo-YYYY-MM-DD-HHmm.db, newest 30 kept. */
const fs = require('node:fs');
const path = require('node:path');
const { db, DB_PATH } = require('./db');

const ROOT = path.join(__dirname, '..');
const DIR = path.join(ROOT, 'backups');
const KEEP = 30;

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function backup() {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `washivo-${stamp()}.db`);
  // VACUUM INTO writes a consistent snapshot even while the app is running
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const size = fs.statSync(file).size;
  const all = fs.readdirSync(DIR).filter((f) => /^washivo-.*\.db$/.test(f)).sort();
  const removed = all.slice(0, Math.max(0, all.length - KEEP));
  for (const f of removed) { try { fs.unlinkSync(path.join(DIR, f)); } catch {} }
  // integrity check on the snapshot
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(file);
  const okRow = copy.prepare('PRAGMA integrity_check').get();
  const tables = copy.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table'").get();
  copy.close();
  const integrity = Object.values(okRow || {})[0];
  console.log(`backup: ${path.basename(file)} · ${(size / 1024).toFixed(0)} KB · integrity ${integrity} · ${tables.n} tables · kept ${Math.min(all.length, KEEP)}`);
  return { file, size, integrity, tables: tables.n, removed: removed.length };
}

function list() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => /^washivo-.*\.db$/.test(f)).sort().reverse()
    .map((f) => ({ file: f, kb: Math.round(fs.statSync(path.join(DIR, f)).size / 1024) }));
}

function restore(name) {
  const file = path.join(DIR, path.basename(name));
  if (!fs.existsSync(file)) throw new Error('no such backup: ' + file);
  // keep a safety copy of the current database first
  const safety = path.join(DIR, `before-restore-${stamp()}.db`);
  db.exec(`VACUUM INTO '${safety.replace(/'/g, "''")}'`);
  db.close();
  fs.copyFileSync(file, DB_PATH);
  for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(DB_PATH + ext); } catch {} }
  console.log('restored', path.basename(file), '→ safety copy:', path.basename(safety));
  return { restored: file, safety };
}

if (require.main === module) {
const a = process.argv.slice(2);
try {
  if (a[0] === '--list') {
    const rows = list();
    if (!rows.length) console.log('no backups yet');
    for (const r of rows) console.log(`${r.file}  ${r.kb} KB`);
  } else if (a[0] === '--restore') {
    restore(a[1]);
  } else {
    backup();
  }
} catch (e) {
  console.error('backup failed:', e.message);
  process.exit(1);
}
}

module.exports = { backup, list, restore, DIR };
