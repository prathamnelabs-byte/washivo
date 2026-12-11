'use strict';
const { get, run, id, now } = require('./db');
const { hashPassword, dateStr } = require('./lib');

const CENTRES = [
  {
    key: 'express',
    name: 'Washivo Express Car Care',
    tagline: 'Fastest wash on the Kalol highway',
    address: 'Shop 4–5, Ground Floor, Nr. Sardar Patel Circle, Ahmedabad–Mehsana Highway, Kalol',
    area: 'Highway Circle', lat: 23.2452, lng: 72.4951, phone: '9825012345',
    hours_open: '08:00', hours_close: '21:00', weekly_off: '', capacity: 3, rating: 4.7,
    services: [
      ['Quick Exterior Wash', 'exterior', 'Foam wash, chassis rinse & tyre black', 250, 20],
      ['Interior Vacuum & Wipe', 'interior', 'Vacuum seats & mats, dashboard wipe, glass clean', 300, 25],
      ['Complete Wash', 'full', 'Exterior foam wash + full interior vacuum & wipe', 450, 40],
      ['Premium Detail', 'full', 'Complete wash + wax polish, door jams, dashboard polish', 750, 60],
    ],
  },
  {
    key: 'shineon',
    name: 'ShineOn Car Wash — Sector 21',
    tagline: 'Family favourite since 2016',
    address: 'Nr. Primary School, Sector 21, Kalol, Gandhinagar',
    area: 'Sector 21', lat: 23.2361, lng: 72.5041, phone: '9724567890',
    hours_open: '09:00', hours_close: '20:00', weekly_off: 'Wed', capacity: 2, rating: 4.5,
    services: [
      ['Exterior Wash', 'exterior', 'Touchless foam wash & rinse', 220, 20],
      ['Interior Cleaning', 'interior', 'Vacuum, dash polish, door panels', 280, 25],
      ['Complete Wash', 'full', 'Exterior + interior, mat cleaning', 420, 40],
      ['AC Vent & Sanitisation', 'interior', 'AC vent cleaning + cabin sanitiser spray', 200, 15],
    ],
  },
  {
    key: 'aquaspa',
    name: 'AquaSpa Auto Detailers',
    tagline: 'Ceramic-coating specialists',
    address: 'Nr. Vavol Chowkdi, Vavol Road, Kalol',
    area: 'Vavol', lat: 23.2298, lng: 72.4933, phone: '9909123456',
    hours_open: '08:30', hours_close: '20:30', weekly_off: '', capacity: 2, rating: 4.8,
    services: [
      ['Exterior Wash', 'exterior', 'pH-neutral foam & microfiber dry', 300, 25],
      ['Interior Detail', 'interior', 'Deep vacuum, leather conditioning', 450, 35],
      ['Complete Wash', 'full', 'Exterior + interior + tyre dressing', 550, 45],
      ['Teflon Polish', 'full', 'Machine polish + Teflon protection coat', 1200, 90],
    ],
  },
  {
    key: 'station',
    name: 'Kalol Car Care Centre',
    tagline: 'Walk-ins welcome, station road',
    address: 'Nr. Kalol Railway Station, Station Road, Kalol',
    area: 'Station Road', lat: 23.2478, lng: 72.5012, phone: '9558765432',
    hours_open: '07:30', hours_close: '21:00', weekly_off: '', capacity: 4, rating: 4.3,
    services: [
      ['Exterior Wash', 'exterior', 'High-pressure wash & rinse', 200, 15],
      ['Interior Cleaning', 'interior', 'Vacuum & wipe-down', 250, 20],
      ['Complete Wash', 'full', 'Full wash package for sedans & hatchbacks', 400, 35],
      ['SUV Supplement', 'full', 'Add-on for SUVs & large vehicles', 150, 15],
    ],
  },
  {
    key: 'freshwash',
    name: 'FreshWash Premium Studio',
    tagline: 'Dahegam road, open till 10 pm',
    address: 'Opp. Petrol Pump, Dahegam Road, Kalol',
    area: 'Dahegam Road', lat: 23.2501, lng: 72.4887, phone: '9033456789',
    hours_open: '09:00', hours_close: '22:00', weekly_off: '', capacity: 2, rating: 4.4,
    services: [
      ['Exterior Wash', 'exterior', 'Foam wash with wax rinse aid', 270, 20],
      ['Interior Cleaning', 'interior', 'Vacuum, glass & dashboard finish', 320, 25],
      ['Complete Wash', 'full', 'Exterior + interior premium package', 490, 40],
    ],
  },
  {
    key: 'quickshine',
    name: 'QuickShine Wash Studio — GIDC',
    tagline: 'Serving GIDC & industrial area',
    address: 'Plot 22, Phase 1, Kalol GIDC, Kalol',
    area: 'GIDC', lat: 23.2327, lng: 72.4819, phone: '9712345678',
    hours_open: '08:00', hours_close: '19:30', weekly_off: 'Sun', capacity: 3, rating: 4.2,
    services: [
      ['Exterior Wash', 'exterior', 'Dust & mud removal wash', 230, 20],
      ['Interior Cleaning', 'interior', 'Basic vacuum & wipe', 260, 20],
      ['Complete Wash', 'full', 'Exterior + interior combo', 430, 35],
    ],
  },
];

function ensureSeed() {
  if (get('SELECT id FROM centres LIMIT 1')) return;
  console.log('[seed] First run — seeding Kalol centres & demo accounts…');

  const mk = (phone, name, role, pw) => {
    const uid = id('usr');
    run('INSERT INTO users (id, phone, name, email, password_hash, role, avatar_seed, created_at) VALUES (?,?,?,?,?,?,?,?)',
      uid, phone, name, '', pw ? hashPassword(pw) : '', role, phone.slice(-4), now());
    return uid;
  };
  const adminId = mk('9999999999', 'Washivo Admin', 'admin', 'admin@123');
  const demoId = mk('9876543210', 'Pratham Ramnani', 'customer', 'demo@123');
  mk('9123456780', 'Riya Patel', 'customer', 'demo@123');

  for (const c of CENTRES) {
    const cid = id('ctr');
    run(`INSERT INTO centres (id, name, tagline, address, area, lat, lng, phone, hours_open, hours_close, weekly_off, capacity, status, verified, rating, review_count, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`,
      cid, c.name, c.tagline, c.address, c.area, c.lat, c.lng, c.phone, c.hours_open, c.hours_close, c.weekly_off,
      c.capacity, 'active', 1, c.rating, now());
    c.services.forEach((s, i) => {
      run('INSERT INTO centre_services (id, centre_id, name, category, description, price, duration_min, sort) VALUES (?,?,?,?,?,?,?,?)',
        id('svc'), cid, s[0], s[1], s[2], s[3], s[4], i);
    });
    // staff account per centre
    const staffPhone = '9' + String(700000000 + CENTRES.indexOf(c) * 11111111).slice(0, 9);
    const staffId = mk(staffPhone, c.name.split('—')[0].split(' ').slice(0, 2).join(' ') + ' Manager', 'staff', 'centre@123');
    run('INSERT INTO centre_staff (id, user_id, centre_id, staff_role, created_at) VALUES (?,?,?,?,?)',
      id('stf'), staffId, cid, 'manager', now());
    // seed reviews so ratings look lived-in
    const reviewers = [
      ['Nirav Shah', 5, 'Quick and careful work. My SUV was spotless in 30 minutes.'],
      ['Krupa Joshi', 4, 'Good value for money. Interior was done nicely.'],
      ['Manish Trivedi', 5, 'Booked on Washivo, no queue at all. Very convenient.'],
      ['Hetal Patel', 4, 'Polish finish was excellent. Slight wait on Sunday evening.'],
    ];
    for (let i = 0; i < Math.min(4, Math.round(c.rating - 3.4) + 2); i++) {
      const [nm, rt, cm] = reviewers[(i + CENTRES.indexOf(c)) % reviewers.length];
      const rid = mk('9' + String(800000000 + i * 1234567 + CENTRES.indexOf(c) * 100).slice(0, 9), nm, 'customer', null);
      run('INSERT INTO reviews (id, centre_id, user_id, rating, comment, created_at) VALUES (?,?,?,?,?,?)',
        id('rev'), cid, rid, rt, cm, now() - (i + 1) * 86400000);
    }
    const agg = get('SELECT AVG(rating) a, COUNT(*) n FROM reviews WHERE centre_id=?', cid);
    run('UPDATE centres SET rating=?, review_count=? WHERE id=?', Number(agg.a).toFixed(2), agg.n, cid);
  }

  // A completed past booking for the demo customer (receipt history)
  const centre = get("SELECT * FROM centres WHERE name LIKE 'Washivo Express%'");
  const svc = get('SELECT * FROM centre_services WHERE centre_id=? AND category=\'full\' ORDER BY price ASC LIMIT 1', centre.id);
  const vehId = id('veh');
  run('INSERT INTO vehicles (id, user_id, reg_no, make, model, type, fuel, color, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    vehId, demoId, 'GJ01AB1234', 'Maruti Suzuki', 'Swift VXI', 'hatchback', 'Petrol', 'Pearl Arctic White', now() - 600000);
  run('INSERT INTO vehicles (id, user_id, reg_no, make, model, type, fuel, color, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    id('veh'), demoId, 'GJ18CT5678', 'Hyundai', 'Creta SX', 'suv', 'Petrol', 'Abyss Black', now() - 300000);
  const y = new Date(Date.now() - 6 * 86400000);
  const bId = id('bkg');
  run(`INSERT INTO bookings (id, code, user_id, centre_id, vehicle_id, service_id, date, slot_start, slot_end, status, stage, amount, started_at, completed_at, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,'completed','completed',?,?,?,?)`,
    bId, 'WSHSEED01', demoId, centre.id, vehId, svc.id, dateStr(y), '10:30', '11:10', svc.price,
    now() - 6 * 86400000 + 1200000, now() - 6 * 86400000 + 3600000, now() - 7 * 86400000);
  run(`INSERT INTO payments (id, booking_id, order_id, payment_id, provider, method, amount, status, signature, paid_at, created_at)
       VALUES (?,?,?,?,'washivopay','upi',?,'paid',?,?,?)`,
    id('pay'), bId, 'order_wv_seed0001', 'pay_wv_seed0001', svc.price, 'seed', now() - 6 * 86400000 + 600000, now() - 7 * 86400000);
  console.log('[seed] Done.');
  console.log('[seed] Admin login   : 9999999999 / admin@123');
  console.log('[seed] Customer demo : 9876543210 / demo@123');
  console.log('[seed] Centre staff  : staff phone from admin panel / centre@123');
}

module.exports = { ensureSeed };
