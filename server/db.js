'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

const DATA_DIR = process.env.WASHIVO_DATA || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'washivo.db');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');
db.exec('DROP INDEX IF EXISTS uq_booking_slot'); // legacy: capacity allows multiple cars per start slot

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer',
  status TEXT NOT NULL DEFAULT 'active',
  city TEXT NOT NULL DEFAULT 'Kalol',
  avatar_seed TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS otps (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'login',
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reg_no TEXT NOT NULL,
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  type TEXT NOT NULL,
  fuel TEXT NOT NULL DEFAULT 'Petrol',
  color TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS centres (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT 'Kalol',
  state TEXT NOT NULL DEFAULT 'Gujarat',
  pincode TEXT NOT NULL DEFAULT '382721',
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  hours_open TEXT NOT NULL DEFAULT '08:00',
  hours_close TEXT NOT NULL DEFAULT '21:00',
  weekly_off TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'pending',
  verified INTEGER NOT NULL DEFAULT 0,
  rating REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS centre_services (
  id TEXT PRIMARY KEY,
  centre_id TEXT NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 30,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  centre_id TEXT NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id TEXT,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  centre_id TEXT NOT NULL REFERENCES centres(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  service_id TEXT NOT NULL REFERENCES centre_services(id),
  date TEXT NOT NULL,
  slot_start TEXT NOT NULL,
  slot_end TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_payment',
  stage TEXT NOT NULL DEFAULT 'queued',
  amount INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  queue_pos INTEGER,
  eta_at INTEGER,
  started_at INTEGER,
  completed_at INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  reviewed INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_slot
  ON bookings(centre_id, date, slot_start);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id, date);
CREATE INDEX IF NOT EXISTS idx_bookings_centre ON bookings(centre_id, date, status);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  order_id TEXT UNIQUE NOT NULL,
  payment_id TEXT UNIQUE,
  provider TEXT NOT NULL DEFAULT 'washivopay',
  method TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'created',
  signature TEXT NOT NULL DEFAULT '',
  failure_reason TEXT NOT NULL DEFAULT '',
  refund_amount INTEGER NOT NULL DEFAULT 0,
  refund_reason TEXT NOT NULL DEFAULT '',
  paid_at INTEGER,
  refunded_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments(booking_id);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL DEFAULT '{}',
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, created_at);
CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id TEXT,
  subject TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  reply TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS centre_staff (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  centre_id TEXT NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  staff_role TEXT NOT NULL DEFAULT 'attendant',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
`);

function id(prefix) {
  return prefix + '_' + require('node:crypto').randomBytes(9).toString('hex');
}
function now() { return Date.now(); }
function get(sql, ...args) { return db.prepare(sql).get(...args); }
function all(sql, ...args) { return db.prepare(sql).all(...args); }
function run(sql, ...args) { return db.prepare(sql).run(...args); }
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// --- migrations -----------------------------------------------------------
db.exec(`CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS otp_deliveries (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  message_id TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS centre_workers (
  id TEXT PRIMARY KEY,
  centre_id TEXT NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'washer',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
)`);
{
  const cols = db.prepare('PRAGMA table_info(bookings)').all().map((c) => c.name);
  if (!cols.includes('worker_id')) db.exec('ALTER TABLE bookings ADD COLUMN worker_id TEXT');
}
db.exec(`CREATE TABLE IF NOT EXISTS slot_blocks (
  id TEXT PRIMARY KEY,
  centre_id TEXT NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
)`);
{
  const cols = db.prepare('PRAGMA table_info(centres)').all().map((c) => c.name);
  if (!cols.includes('approval_mode')) {
    db.exec('ALTER TABLE centres ADD COLUMN approval_mode INTEGER NOT NULL DEFAULT 0');
  }
  if (!cols.includes('photos')) {
    db.exec("ALTER TABLE centres ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'");
  }
  if (!cols.includes('owner_name')) {
    db.exec("ALTER TABLE centres ADD COLUMN owner_name TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('email')) {
    db.exec("ALTER TABLE centres ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('about')) {
    db.exec("ALTER TABLE centres ADD COLUMN about TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('slot_minutes')) {
    db.exec("ALTER TABLE centres ADD COLUMN slot_minutes INTEGER NOT NULL DEFAULT 30");
  }
  {
    const otpCols = db.prepare('PRAGMA table_info(otps)').all().map((c) => c.name);
    if (!otpCols.includes('email')) db.exec("ALTER TABLE otps ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('upi_vpa')) {
    // the shop's own UPI ID — direct settlement, no gateway, no fee
    db.exec("ALTER TABLE centres ADD COLUMN upi_vpa TEXT NOT NULL DEFAULT ''");
  }
  if (!cols.includes('upi_name')) {
    db.exec("ALTER TABLE centres ADD COLUMN upi_name TEXT NOT NULL DEFAULT ''");
  }
}

module.exports = { db, id, now, get, all, run, tx, DB_PATH };
