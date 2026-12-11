'use strict';
/* Removes centres and accounts created by automated tests.
   Keeps the six demo centres and the demo logins.
   Usage: node server/cleanup-test-data.js [--yes] */
const { all, get, run, tx } = require('./db');

const JUNK_CENTRE_NAMES = ['Demo Shine Wash', 'Patel Car Spa', 'RT Test Wash', 'Nikhil Auto Shine', 'Pending Wash Point', 'Test Wash Point', 'Washivo Test Centre'];
const KEEP_PHONES = new Set(['9876543210', '9700000000', '9999999999']);

const confirm = process.argv.includes('--yes');
const junk = all(
  `SELECT * FROM centres WHERE name IN (${JUNK_CENTRE_NAMES.map(() => '?').join(',')})`,
  ...JUNK_CENTRE_NAMES
);

// staff accounts attached to those centres (never the demo logins)
const staffIds = junk.length
  ? all(`SELECT DISTINCT u.id, u.phone FROM users u JOIN centre_staff cs ON cs.user_id=u.id
         WHERE cs.centre_id IN (${junk.map(() => '?').join(',')})`, ...junk.map(c => c.id))
  : [];
const removableStaff = staffIds.filter(u => !KEEP_PHONES.has(u.phone));

// bookings/payments hanging off those centres
const bookingIds = junk.length
  ? all(`SELECT id FROM bookings WHERE centre_id IN (${junk.map(() => '?').join(',')})`, ...junk.map(c => c.id)).map(b => b.id)
  : [];

console.log(`junk centres : ${junk.length}`);
console.log(`their staff  : ${removableStaff.length}`);
console.log(`their bookings: ${bookingIds.length}`);
if (!confirm) {
  console.log('\nNothing changed. Re-run with --yes to delete.');
  process.exit(0);
}

let removed = { centres: 0, staff: 0, bookings: 0 };
tx(() => {
  for (const id of bookingIds) {
    run('DELETE FROM payments WHERE booking_id=?', id);
    run('DELETE FROM reviews WHERE booking_id=?', id);
    run('DELETE FROM bookings WHERE id=?', id);
  }
  removed.bookings = bookingIds.length;
  for (const u of removableStaff) {
    run('DELETE FROM centre_staff WHERE user_id=?', u.id);
    run('DELETE FROM notifications WHERE user_id=?', u.id);
    run('DELETE FROM push_subs WHERE user_id=?', u.id);
    run('DELETE FROM users WHERE id=?', u.id);
    removed.staff++;
  }
  for (const c of junk) {
    run('DELETE FROM centre_services WHERE centre_id=?', c.id);
    run('DELETE FROM centre_staff WHERE centre_id=?', c.id);
    run('DELETE FROM slot_blocks WHERE centre_id=?', c.id);
    run('DELETE FROM centres WHERE id=?', c.id);
    removed.centres++;
  }
});

const left = {
  centres: get("SELECT COUNT(*) n FROM centres WHERE status='active'").n,
  pending: get("SELECT COUNT(*) n FROM centres WHERE status<>'active'").n,
  customers: get("SELECT COUNT(*) n FROM users WHERE role='customer'").n,
  staff: get("SELECT COUNT(*) n FROM users WHERE role='staff'").n,
  bookings: get('SELECT COUNT(*) n FROM bookings').n,
};
console.log('removed:', removed);
console.log('left   :', left);
