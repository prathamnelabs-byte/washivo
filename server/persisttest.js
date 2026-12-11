/* Returning users: accounts + their data live in the database and come back on every login. */
const BASE = 'http://localhost:4173';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? '✓' : '✗'} ${n} ${c ? '' : String(x).slice(0, 220)}`); };
const api = async (p, { method = 'GET', token, body } = {}) => {
  const r = await fetch(BASE + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch {}
  return { ok: r.ok, status: r.status, data: j };
};
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

(async () => {
  const phone = '96' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  const signup = await api('/api/auth/signup', { method: 'POST', body: { name: 'Persistence Test', phone, email: 'p@test.in', password: 'test@1234' } });
  ok('account created and stored', signup.ok && signup.data.token, JSON.stringify(signup.data).slice(0, 140));
  const tok1 = signup.data.token;

  // user adds a car
  const veh = await api('/api/vehicles', { method: 'POST', token: tok1, body: { reg_no: 'GJ18XY' + phone.slice(-4), make: 'Tata', model: 'Nexon', type: 'suv', fuel: 'Petrol' } });
  ok('vehicle saved to the account', veh.ok && veh.data.reg_no, JSON.stringify(veh.data).slice(0, 120));

  // user books + pays
  const centre = (await api('/api/centres?sort=distance')).data.centres[0];
  const det = (await api('/api/centres/' + centre.id)).data;
  let booking = null;
  for (const d of [today(), new Date(Date.now() + 86400e3).toISOString().slice(0, 10)]) {
    const slots = (await api(`/api/centres/${centre.id}/slots?date=${d}&service_id=${det.services[0].id}`)).data.slots || [];
    const free = slots.find((s) => s.available);
    if (!free) continue;
    const bk = await api('/api/bookings', { method: 'POST', token: tok1, body: { centre_id: centre.id, vehicle_id: veh.data.id, service_id: det.services[0].id, date: d, slot_start: free.start } });
    if (!bk.ok) continue;
    await api('/api/payments/checkout', { method: 'POST', token: tok1, body: { order_id: bk.data.payment_order.order_id, method: 'upi', vpa: 'pratham@okaxis' } });
    booking = bk.data.booking; break;
  }
  ok('booking created and paid', !!booking, booking && booking.code);

  // ---- "close the app", come back later ----
  const login = await api('/api/auth/login', { method: 'POST', body: { phone, password: 'test@1234' } });
  ok('same number + password signs back in', login.ok && login.data.user.name === 'Persistence Test', JSON.stringify(login.data).slice(0, 120));
  const tok2 = login.data.token;

  const cars = await api('/api/vehicles', { token: tok2 });
  const carsArr = Array.isArray(cars.data) ? cars.data : cars.data.vehicles;
  ok('vehicle is back after re-login', (carsArr || []).some((v) => v.make === 'Tata'), JSON.stringify(carsArr).slice(0, 140));

  const bks = await api('/api/bookings?filter=upcoming', { token: tok2 });
  ok('booking is back after re-login', (bks.data.bookings || []).some((b) => b.code === booking.code), (bks.data.bookings || []).length);

  const notifs = await api('/api/notifications', { token: tok2 });
  const list = Array.isArray(notifs.data) ? notifs.data : notifs.data.notifications;
  ok('notifications restored', list.length >= 2, list.length);

  const me = await api('/api/me', { token: tok2 });
  ok('profile comes back intact', me.ok && me.data.phone === phone && me.data.email === 'p@test.in', JSON.stringify(me.data));

  // wrong password must not open the account
  const bad = await api('/api/auth/login', { method: 'POST', body: { phone, password: 'wrong-pass' } });
  ok('wrong password is rejected', bad.status === 401 || bad.status === 400, bad.status);

  console.log(`\nPERSIST RESULT: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('RUN FAILED', e); process.exit(1); });
