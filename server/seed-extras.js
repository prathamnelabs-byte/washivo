'use strict';
/* Deterministic demo history: one completed wash WITH a review (so the centre page shows
   reviews) and one completed wash WITHOUT a review (so "rate your wash" has a target).
   Safe to run repeatedly — it rebuilds only the demo customer's completed history. */
const { id, now, get, all, run } = require('./db');

const user = get("SELECT * FROM users WHERE phone='9876543210'");
if (!user) { console.log('demo customer missing'); process.exit(0); }
const centre = get("SELECT * FROM centres WHERE status='active' ORDER BY rating DESC LIMIT 1");
const svc = centre && get('SELECT * FROM centre_services WHERE centre_id=? AND active=1 ORDER BY price ASC LIMIT 1', centre.id);
if (!centre || !svc) { console.log('no active centre with services'); process.exit(0); }

let veh = get('SELECT * FROM vehicles WHERE user_id=? LIMIT 1', user.id);
if (!veh) {
  const vid = id('veh');
  run('INSERT INTO vehicles (id, user_id, reg_no, make, model, type, fuel, color, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    vid, user.id, 'GJ18AB1234', 'Maruti', 'Swift', 'hatchback', 'Petrol', 'White', now());
  veh = get('SELECT * FROM vehicles WHERE id=?', vid);
}

const demoBookings = all("SELECT id FROM bookings WHERE user_id=? AND status='completed'", user.id);
for (const b of demoBookings) {
  run('DELETE FROM reviews WHERE booking_id=?', b.id);
  run('DELETE FROM payments WHERE booking_id=?', b.id);
  run('DELETE FROM bookings WHERE id=?', b.id);
}

function makeCompleted(daysAgo, slot) {
  const ts = Date.now() - daysAgo * 86400000;
  const day = new Date(ts + 5.5 * 3600e3).toISOString().slice(0, 10);
  const bid = id('bkg');
  const code = 'WSH' + Math.random().toString(36).slice(2, 10).toUpperCase();
  run(`INSERT INTO bookings (id, code, user_id, centre_id, vehicle_id, service_id, date, slot_start, slot_end, status, stage,
       amount, notes, created_at, started_at, completed_at)
       VALUES (?,?,?,?,?,?,?,?,?,'completed','completed',?,'',?,?,?)`,
    bid, code, user.id, centre.id, veh.id, svc.id, day, slot, '10:40', svc.price, ts, ts, ts + 2400000);
  run(`INSERT INTO payments (id, booking_id, order_id, provider, method, amount, status, created_at, paid_at)
       VALUES (?,?,?,'washivopay','upi',?,'paid',?,?)`,
    id('pay'), bid, 'order_' + bid, svc.price, ts, ts);
  return { bid, code };
}

const reviewed = makeCompleted(9, '10:00');
run("INSERT INTO reviews (id, centre_id, user_id, booking_id, rating, comment, created_at) VALUES (?,?,?,?,?,?,?)",
  id('rev'), centre.id, user.id, reviewed.bid, 5, 'Spotless finish, car looked new.', Date.now() - 8 * 86400000);
run('UPDATE bookings SET reviewed=1 WHERE id=?', reviewed.bid);
const fresh = makeCompleted(3, '11:00');

run(`UPDATE centres SET rating = (SELECT ROUND(AVG(rating),1) FROM reviews WHERE centre_id=?), review_count = (SELECT COUNT(*) FROM reviews WHERE centre_id=?) WHERE id=?`,
  centre.id, centre.id, centre.id);

console.log(`seeded: reviewed ${reviewed.code}, awaiting review ${fresh.code}, centre ${centre.name}`);
process.exit(0);
