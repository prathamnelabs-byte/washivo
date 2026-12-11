
const { id, get, all, run, now } = require('./db');
const centres = all("SELECT id, name FROM centres WHERE status='active'");
const users = all("SELECT id, name FROM users WHERE role='customer' LIMIT 5");
let made = 0;
for (const c of centres) {
  if (get('SELECT id FROM reviews WHERE centre_id=? LIMIT 1', c.id)) continue;
  const u = users[made % Math.max(1, users.length)];
  if (!u) break;
  run("INSERT INTO reviews (id, centre_id, user_id, booking_id, rating, comment, created_at) VALUES (?,?,?,NULL,?,?,?)",
    id('rev'), c.id, u.id, 5, 'Clean finish and friendly staff.', now() - 86400000 * (1 + (made % 5)));
  run('UPDATE centres SET rating=(SELECT ROUND(AVG(rating),1) FROM reviews WHERE centre_id=?), review_count=(SELECT COUNT(*) FROM reviews WHERE centre_id=?) WHERE id=?', c.id, c.id, c.id);
  made++;
}
console.log('reviews added:', made);
