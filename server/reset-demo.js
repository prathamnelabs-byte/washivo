'use strict';
/**
 * Washivo data reset.
 *
 *   node server/reset-demo.js --test   clear bookings/payments/notifications/slot-blocks
 *                                      (keeps users, centres, services, photos) — used before a
 *                                      test run so the demo centre always has free slots
 *
 *   node server/reset-demo.js --full   wipe everything except the admin account — launch day
 *                                      (asks for confirmation unless --yes)
 */
const { db, get, all, run } = require('./db');
const readline = require('node:readline');

const mode = process.argv.includes('--full') ? 'full' : 'test';
const yes = process.argv.includes('--yes');

function count() {
  const t = (q) => { try { return db.prepare(q).get().n; } catch { return 0; } };
  return {
    bookings: t('SELECT COUNT(*) n FROM bookings'),
    payments: t('SELECT COUNT(*) n FROM payments'),
    notifications: t('SELECT COUNT(*) n FROM notifications'),
    centres: t('SELECT COUNT(*) n FROM centres'),
    users: t('SELECT COUNT(*) n FROM users'),
  };
}

function wipeTest() {
  const tables = ['payments', 'bookings', 'notifications', 'slot_blocks', 'reviews', 'complaints', 'otp_deliveries'];
  for (const tb of tables) {
    try { db.exec(`DELETE FROM ${tb}`); } catch (e) { console.log('skip', tb, e.message); }
  }
  try { db.exec('UPDATE centres SET approval_mode = 0'); } catch {}
  console.log('cleared transactional data (bookings, payments, notifications, blocks, reviews, complaints, OTP log)');
  console.log('centres reset to instant-confirm bookings');
}

function wipeFull() {
  wipeTest();
  try { db.exec("DELETE FROM centre_services"); } catch {}
  try { db.exec("DELETE FROM centre_staff"); } catch {}
  try { db.exec("DELETE FROM centre_workers"); } catch {}
  try { db.exec("DELETE FROM vehicles"); } catch {}
  try { db.exec("DELETE FROM centres"); } catch {}
  try { db.exec("DELETE FROM users WHERE role <> 'admin'"); } catch {}
  try { db.exec("DELETE FROM app_settings WHERE key LIKE 'sms_%'"); } catch {}
  console.log('wiped centres, services, staff links, workers, vehicles, customers, SMS keys (admin kept)');
}

(async () => {
  const before = count();
  console.log('before:', JSON.stringify(before));

  if (mode === 'full' && !yes) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((res) => rl.question('This deletes every centre, customer and booking. Type DELETE to continue: ', res));
    rl.close();
    if (String(answer).trim().toUpperCase() !== 'DELETE') { console.log('aborted — nothing changed'); process.exit(1); }
  }

  db.exec('PRAGMA foreign_keys = OFF');
  if (mode === 'full') wipeFull(); else wipeTest();
  db.exec('PRAGMA foreign_keys = ON');

  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  console.log('after :', JSON.stringify(count()));
  console.log(mode === 'full'
    ? 'Ready for launch: sign in as admin, then onboard real centres from /join.'
    : 'Transactional data cleared — the demo centres have all their slots free again.');
  process.exit(0);
})();
