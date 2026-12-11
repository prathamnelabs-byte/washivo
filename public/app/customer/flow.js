/* ============================================================
   WASHIVO customer app — booking flow, payments, tracking,
   vehicles, profile, receipts
   ============================================================ */
'use strict';

/* ---------------- shared booking state ---------------- */
const Flow = {
  centreId: null, centre: null, serviceId: null, service: null,
  vehicleId: null, date: null, slot: null, notes: '',

  reset(centreId) {
    if (this.centreId !== centreId) {
      this.centreId = centreId; this.serviceId = null; this.slot = null;
      this.date = null;
    }
    if (!this.vehicleId) {
      // remember last used vehicle
      this.vehicleId = localStorage.getItem('wv_lastveh') || null;
    }
  },
  stepsDone() {
    return [!!this.serviceId, !!this.vehicleId && !!this.date && !!this.slot].filter(Boolean).length;
  },
};

const VEH_TYPES = [
  ['hatchback', 'Hatchback', 'Swift, i20, Polo'],
  ['sedan', 'Sedan', 'City, Verna, Amaze'],
  ['suv', 'SUV', 'Creta, Nexon, Venue'],
  ['mpv', 'MPV / Van', 'Ertiga, Carens, Innova'],
  ['luxury', 'Luxury', 'Audi, BMW, Mercedes'],
  ['suv_luxury', 'Luxury SUV', 'Q7, GLC, X5'],
];

/* ============================================================
   STEP 0 — CHOOSE CENTRE
   ============================================================ */
Router.register('/book', async (el, p) => {
  el.innerHTML = hdrBack('Book a wash') + `
    <div class="page">
      <div class="search-box" style="margin-bottom:16px">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="bk-search" placeholder="Search centres…" oninput="BookPick.filter(this.value)">
      </div>
      <div class="stack-12" id="bk-list">${skeleton(140)}</div>
    </div>`;
  hdrShadow();
  try {
    const r = await App.api('/api/centres?sort=availability&' + locQuery());
    BookPick.centres = r.centres.filter(c => c.open_now || true);
    BookPick.paint();
  } catch {
    document.getElementById('bk-list').innerHTML = `<div class="empty"><h3>Could not load</h3><p>Check your connection.</p></div>`;
  }
});
const BookPick = {
  centres: [],
  filter: debounce(function (q) { BookPick.paint(q); }, 250),
  paint(q = '') {
    const host = document.getElementById('bk-list');
    if (!host) return;
    const list = this.centres.filter(c => !q || c.name.toLowerCase().includes(q.toLowerCase()) || (c.area || '').toLowerCase().includes(q.toLowerCase()));
    if (!list.length) { host.innerHTML = `<div class="empty"><h3>No matches</h3><p>Try another name or area.</p></div>`; return; }
    host.innerHTML = list.map((c, i) => `
      <div class="centre-card" onclick="Flow.reset('${c.id}');Router.go('/book/${c.id}')">
        <div class="cc-top">
          <div class="cc-logo alt-${i % 4}">${initials(c.name)}</div>
          <div class="grow">
            <div class="cc-name">${escapeHtml(c.name)}</div>
            <div class="cc-addr">${escapeHtml(c.area || c.address.slice(0, 50))}</div>
          </div>
          ${c.open_now ? '<span class="badge success"><span class="dot"></span>Open</span>' : '<span class="badge neutral">Closed</span>'}
        </div>
        <div class="cc-bottom">
          <div class="cc-price">from ${inr(c.min_price)}</div>
          <span class="meta-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 3 4 7v6c0 5 3.4 7.7 8 8.5 4.6-.8 8-3.5 8-8.5V7l-8-4z"/></svg>${c.capacity} bays</span>
        </div>
      </div>`).join('');
  },
};

/* ============================================================
   BOOKING FLOW — service → vehicle → date/slot → pay
   ============================================================ */
Router.register('/book/:id', async (el, p, query) => {
  if (!App.user) { sessionStorage.setItem('wv_after', '/book/' + p.id); Router.go('/login'); return; }
  Flow.reset(p.id);
  el.innerHTML = hdrBack('Book a wash') + `<div class="page"><div id="flow-root">${skeleton(340)}</div></div>`;
  hdrShadow();
  try {
    Flow.centre = await App.api(`/api/centres/${p.id}?${locQuery()}`);
    // deep link with ?svc=
    const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
    if (qs.get('svc')) Flow.serviceId = qs.get('svc');
    if (!Flow.serviceId) Flow.serviceId = Flow.centre.services[0]?.id;
    Flow.renderSteps(el);
  } catch (e) {
    document.getElementById('flow-root').innerHTML = `<div class="empty"><h3>Cannot book here</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
});

Flow.renderSteps = function (el) {
  const c = this.centre;
  const svc = c.services.find(s => s.id === this.serviceId);
  this.service = svc;
  const host = document.getElementById('flow-root');
  host.innerHTML = `
    <div class="steps">
      <div class="step-dot on"></div><div class="step-dot ${this.vehicleId ? 'on' : ''}"></div><div class="step-dot ${this.slot ? 'on' : ''}"></div>
    </div>
    <div class="step-label">Step 1 of 3 · Pick your service</div>

    <div class="row gap-10" style="margin:14px 0 16px;align-items:flex-start">
      <div class="cc-logo" style="width:46px;height:46px;font-size:16px">${initials(c.name)}</div>
      <div class="grow"><div class="bold" style="font-size:15.5px">${escapeHtml(c.name)}</div>
      <div class="xsmall muted">${escapeHtml(c.area || c.address.slice(0, 55))} · ${c.distance_km != null ? c.distance_km + ' km' : ''} · ${fmtTime(c.hours_open)}–${fmtTime(c.hours_close)}</div></div>
      ${openState(c.open_now)}
    </div>

    <div class="stack-10">
      ${c.services.map(s => `
        <div class="svc-row ${s.id === this.serviceId ? 'selected' : ''}" onclick="Flow.pickService('${s.id}')">
          <div class="svc-ico">${svcIcon(s.category)}</div>
          <div class="grow">
            <div class="svc-name">${escapeHtml(s.name)}</div>
            <div class="svc-desc">${escapeHtml(s.description || '')}</div>
            <div class="xsmall muted" style="margin-top:4px">⏱ ~${s.duration_min} min · ${s.category === 'exterior' ? 'Outside wash' : s.category === 'interior' ? 'Inside clean' : 'Complete care'}</div>
          </div>
          <div class="svc-price">${inr(s.price)}</div>
        </div>`).join('')}
    </div>

    <div style="margin-top:22px" id="flow-step2"></div>`;

  // step 2: vehicle + date + slot always visible (progressive form)
  this.renderStep2();
};

Flow.pickService = function (id) {
  this.serviceId = id;
  this.slot = null; // service change → duration change → slots refresh
  this.renderSteps(document.querySelector('.screen'));
};

Flow.renderStep2 = function () {
  const host = document.getElementById('flow-step2');
  if (!host) return;
  host.innerHTML = `
    <div class="step-label" style="padding-left:0">Step 2 of 3 · Vehicle &amp; timing</div>
    <div id="veh-pick" style="margin-top:12px">${skeleton(76)}</div>
    <div id="date-pick" style="margin-top:18px"></div>
    <div id="slot-pick" style="margin-top:18px"></div>
    <div class="field" style="margin-top:18px">
      <label>Notes for the centre <span class="muted" style="font-weight:500">(optional)</span></label>
      <textarea class="textarea" id="bk-notes" placeholder="e.g. please clean the boot too, child seat inside" oninput="Flow.notes=this.value">${escapeHtml(this.notes)}</textarea>
    </div>
    <div id="flow-cta" style="margin-top:6px"></div>`;
  this.renderVehicles();
  this.renderDates();
  if (this.date) this.renderSlots();
  else document.getElementById('slot-pick').innerHTML = `<div class="info-banner"><span>📅</span><div>Pick a date to see live slot availability.</div></div>`;
  this.renderCta();
};

Flow.renderVehicles = function () {
  const host = document.getElementById('veh-pick');
  if (!host) return;
  App.api('/api/vehicles').then(r => {
    this.vehicles = r;
    if (this.vehicleId && !r.find(v => v.id === this.vehicleId)) this.vehicleId = null;
    if (!this.vehicleId && r.length) this.vehicleId = r[0].id;
    if (!r.length) {
      host.innerHTML = `<div class="card" style="text-align:center;padding:22px">
        <div class="bold" style="margin-bottom:6px">No vehicles yet</div>
        <p class="small muted" style="margin-bottom:14px">Add your car once — booking takes seconds after that.</p>
        <button class="btn btn-primary btn-sm" onclick="openVehicleSheet(()=>{Flow.renderVehicles();Flow.renderCta()})">+ Add your first vehicle</button>
      </div>`;
      return;
    }
    host.innerHTML = `<div class="stack-10">${r.map(v => `
      <div class="veh-card ${v.id === this.vehicleId ? 'selected' : ''}" onclick="Flow.pickVehicle('${v.id}')">
        <div class="veh-ico">${vehSilhouette()}</div>
        <div class="grow">
          <div class="veh-reg">${escapeHtml(v.reg_no)}</div>
          <div class="veh-model">${escapeHtml(v.make)} ${escapeHtml(v.model)} · ${v.type.replace('_', ' ')}</div>
        </div>
        <div class="veh-radio"></div>
      </div>`).join('')}
      <button class="btn btn-ghost btn-sm" onclick="openVehicleSheet(()=>{Flow.renderVehicles();Flow.renderCta()})">+ Add another vehicle</button>
    </div>`;
  }).catch(() => { host.innerHTML = ''; });
};
Flow.pickVehicle = function (id) {
  this.vehicleId = id;
  localStorage.setItem('wv_lastveh', id);
  this.renderVehicles(); this.renderCta();
};

Flow.renderDates = function () {
  const host = document.getElementById('date-pick');
  if (!host) return;
  const days = [];
  for (let i = 0; i < 10; i++) {
    const d = new Date(Date.now() + i * 86400000);
    days.push({
      ds: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
      dow: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      dnum: d.getDate(),
      mon: d.toLocaleDateString('en-IN', { month: 'short' }),
      off: this.centre.weekly_off?.split(',').map(s => s.trim()).includes(d.toLocaleDateString('en-IN', { weekday: 'short' })) && i === 0 ? false : false,
    });
  }
  // mark closed days
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  days.forEach(d => {
    const dn = dayNames[new Date(d.ds + 'T12:00:00+05:30').getDay()];
    d.off = (this.centre.weekly_off || '').split(',').map(s => s.trim()).includes(dn);
  });
  if (!this.date || days.find(d => d.ds === this.date)?.off) this.date = days.find(d => !d.off)?.ds;
  host.innerHTML = `
    <div class="step-label" style="padding-left:0">Date</div>
    <div class="date-strip" style="margin-top:10px;padding-left:0;padding-right:0">
      ${days.map(d => `
        <div class="date-cell ${d.ds === this.date ? 'active' : ''} ${d.off ? 'off' : ''}" onclick="Flow.pickDate('${d.ds}')">
          <div class="dow">${d.dow}</div><div class="dnum">${d.dnum}</div><div class="mon">${d.off ? 'Closed' : d.mon}</div>
        </div>`).join('')}
    </div>`;
};
Flow.pickDate = function (ds) {
  this.date = ds; this.slot = null;
  this.renderDates(); this.renderSlots(); this.renderCta();
};

Flow.renderSlots = async function () {
  const host = document.getElementById('slot-pick');
  if (!host) return;
  host.innerHTML = `
    <div class="step-label" style="padding-left:0">Available slots</div>
    <div class="slot-grid" style="margin-top:10px" id="slot-grid">
      ${[...Array(9)].map(() => `<div class="skeleton" style="height:56px"></div>`).join('')}
    </div>`;
  try {
    const r = await App.api(`/api/centres/${this.centreId}/slots?date=${this.date}&service_id=${this.serviceId}`);
    if (this.date !== r.date) return; // stale
    if (!r.open_today) {
      host.innerHTML = `<div class="step-label" style="padding-left:0">Available slots</div>
        <div class="info-banner" style="margin-top:10px"><span>🔒</span><div>The centre is closed on this day. Pick another date.</div></div>`;
      return;
    }
    if (!r.available_count) {
      host.innerHTML = `<div class="step-label" style="padding-left:0">Available slots</div>
        <div class="error-banner" style="margin-top:10px"><span>✕</span><div>Fully booked on ${fmtDate(r.date)} — every slot is taken. Try another date.</div></div>`;
      return;
    }
    host.innerHTML = `
      <div class="row-between" style="margin-top:2px">
        <div class="step-label" style="padding-left:0">Available slots</div>
        <span class="xsmall muted bold">${r.available_count} free · ${r.capacity} bay${r.capacity > 1 ? 's' : ''} · ${r.duration_min} min each</span>
      </div>
      <div class="slot-grid" style="margin-top:10px" id="slot-grid">
        ${r.slots.map(s => {
          if (s.past) return `<div class="slot off">${fmtTime(s.start)}<span class="s-sub">past</span></div>`;
          if (s.blocked) return `<div class="slot blocked" title="${escapeHtml(s.block_reason || 'Closed by the centre')}">${fmtTime(s.start)}<span class="s-sub">closed</span></div>`;
          if (!s.available) return `<div class="slot busy">${fmtTime(s.start)}<span class="s-sub">full</span></div>`;
          return `<div class="slot ${this.slot === s.start ? 'active' : ''}" onclick="Flow.pickSlot('${s.start}')">${fmtTime(s.start)}<span class="s-sub">${s.remaining} bay${s.remaining > 1 ? 's' : ''} free</span></div>`;
        }).join('')}
      </div>
      <div class="hint" style="margin-top:10px">Slots update live — if a bay fills up while you decide, we'll tell you before payment.</div>`;
  } catch (e) {
    host.innerHTML = `<div class="error-banner" style="margin-top:10px"><span>✕</span><div>${escapeHtml(e.message || 'Could not load slots')}</div></div>`;
  }
};
Flow.pickSlot = function (start) {
  this.slot = start;
  document.querySelectorAll('.slot').forEach(s => s.classList.remove('active'));
  this.renderSlots(); // re-render paints the active state + bay counts
  this.renderCta();
};

Flow.renderCta = function () {
  const host = document.getElementById('flow-cta');
  if (!host) return;
  const ready = this.serviceId && this.vehicleId && this.date && this.slot;
  const svc = this.service;
  host.innerHTML = `
    ${ready ? `
    <div class="summary-card" style="margin-top:18px">
      <div class="bold" style="font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6;position:relative;z-index:2">Your booking</div>
      <div class="summary-row"><span class="k">Service</span><span class="v">${escapeHtml(svc.name)}</span></div>
      <div class="summary-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${escapeHtml((this.vehicles || []).find(v => v.id === this.vehicleId)?.reg_no || '—')}</span></div>
      <div class="summary-row"><span class="k">Date</span><span class="v">${fmtDate(this.date, { full: true })}</span></div>
      <div class="summary-row"><span class="k">Time slot</span><span class="v">${fmtTime(this.slot)} – ${fmtTime(addMin(this.slot, svc.duration_min))}</span></div>
      <div class="summary-row"><span class="k">Duration</span><span class="v">~${svc.duration_min} min</span></div>
      <div class="summary-total"><span>Total</span><span>${inr(svc.price)}</span></div>
    </div>
    <button class="btn btn-grad btn-block btn-lg" style="margin-top:16px" onclick="Flow.review()">Continue to payment →</button>`
      : `
    <div class="info-banner" style="margin-top:18px"><span>👆</span><div>${
      !this.serviceId ? 'Pick a service package to continue.'
        : !this.vehicleId ? 'Select or add a vehicle to continue.'
          : !this.date ? 'Pick a date.' : 'Pick an available time slot.'
    }</div></div>
    <button class="btn btn-primary btn-block btn-lg" style="margin-top:14px;opacity:.55" disabled>Continue to payment</button>`}`;
};
function addMin(hhmmStr, mins) {
  const [h, m] = hhmmStr.split(':').map(Number);
  const t = h * 60 + m + mins;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/* ---------- review & create booking ---------- */
Flow.review = async function () {
  const veh = (this.vehicles || []).find(v => v.id === this.vehicleId);
  await openSheet(`
    <div class="row-between" style="margin-bottom:6px"><h2>Review &amp; confirm</h2>
      <button class="modal-x" onclick="closeSheet()">✕</button></div>
    <p class="small muted" style="margin-bottom:16px">Your slot is held for 12 minutes while you complete the payment.</p>
    <div class="summary-card">
      <div class="summary-row"><span class="k">Centre</span><span class="v">${escapeHtml(this.centre.name)}</span></div>
      <div class="summary-row"><span class="k">Service</span><span class="v">${escapeHtml(this.service.name)}</span></div>
      <div class="summary-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${escapeHtml(veh.reg_no)} · ${escapeHtml(veh.make)} ${escapeHtml(veh.model)}</span></div>
      <div class="summary-row"><span class="k">When</span><span class="v">${fmtDate(this.date, { full: true })}, ${fmtTime(this.slot)}</span></div>
      <div class="summary-total"><span>Pay now</span><span>${inr(this.service.price)}</span></div>
    </div>
    <div class="info-banner" style="margin-top:14px"><span>🔒</span><div><b>Online payment required.</b> Your booking is confirmed instantly after successful payment.</div></div>
    <button class="btn btn-grad btn-block btn-lg" style="margin-top:16px" id="sheet-book-btn" onclick="Flow.create()">Proceed to payment</button>
  `);
};

Flow.create = async function () {
  const btn = document.getElementById('sheet-book-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Holding your slot…';
  try {
    const r = await App.api('/api/bookings', {
      method: 'POST',
      body: {
        centre_id: this.centreId, vehicle_id: this.vehicleId, service_id: this.serviceId,
        date: this.date, slot_start: this.slot, notes: this.notes,
      },
    });
    closeSheet();
    Pay.start(r.booking, r.payment_order);
  } catch (e) {
    closeSheet();
    if (e.code === 'SLOT_TAKEN') {
      this.slot = null;
      Toast.show('Slot just got taken', 'Pick another time — refreshing availability.', 'error');
      this.renderSlots(); this.renderCta();
    }
  }
};

/* ============================================================
   PAYMENT
   ============================================================ */
const Pay = {
  booking: null, order: null, method: 'upi',

  start(booking, order) {
    this.booking = booking; this.order = order; this.method = 'upi';
    Router.go('/pay');
  },
};
Router.register('/pay', async (el) => {
  if (!Pay.order || !Pay.booking) { Router.go('/bookings', true); return; }
  const b = Pay.booking, o = Pay.order;

  // ---- pay at the centre: reserve now, settle at the counter ----
  if (o.provider === 'cash' || o.pay_at_centre) { return renderCashPay(el, b, o); }

  // ---- direct UPI mode: the shop's own permanent QR, no gateway ----
  try {
    const cfg = await App.api('/api/pay/config', { silent: true });
    if (cfg && cfg.mode === 'upi' && cfg.vpa) { return renderUpiPay(el, b, o, cfg); }
  } catch {}
  const remainMin = Math.max(0, Math.ceil((o.expires_at - Date.now()) / 60000));
  el.innerHTML = hdrBack('Payment') + `
  <div class="page">
    <div class="summary-card">
      <div class="bold" style="font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6;position:relative;z-index:2">Payable now</div>
      <div style="font-size:36px;font-weight:800;letter-spacing:-.04em;margin:6px 0 14px;position:relative;z-index:2">${inr(o.amount)}</div>
      <div class="summary-row"><span class="k">Booking</span><span class="v" style="font-family:monospace">${b.code}</span></div>
      <div class="summary-row"><span class="k">Centre</span><span class="v">${escapeHtml(b.centre.name)}</span></div>
      <div class="summary-row"><span class="k">Service</span><span class="v">${escapeHtml(b.service.name)}</span></div>
      <div class="summary-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${b.vehicle.reg_no}</span></div>
      <div class="summary-row"><span class="k">When</span><span class="v">${fmtDate(b.date, { full: true })}, ${fmtTime(b.slot_start)}</span></div>
      <div class="summary-total"><span>Total</span><span>${inr(o.amount)}</span></div>
    </div>

    <div class="row-between" style="margin:22px 0 12px">
      <h3>Payment method</h3>
      <span class="badge success">🔒 Secure · Online only</span>
    </div>
    <div class="pay-methods" id="pay-methods">
      ${payMethod('upi', 'UPI', 'GPay, PhonePe, Paytm, BHIM', `<path d="M4 4h7l-4.5 7H12l-3 9-4.5-7H4V4Z"/><path d="M13 4h7l-4 6h6l-7 10 2.5-7H13l2-9h-2Z" opacity=".55"/>`)}
      ${payMethod('card', 'Credit / Debit card', 'Visa, Mastercard, RuPay, Amex', `<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/>`)}
      ${payMethod('netbanking', 'Net banking', 'All major Indian banks', `<path d="m3 10 9-6 9 6"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>`)}
    </div>

    <div id="pay-form" style="margin-top:18px"></div>

    <div class="hint" style="margin-top:14px;text-align:center">Sandbox gateway — no real money moves. Set <b>RAZORPAY_KEY_ID/SECRET</b> to go live.</div>
    <div id="pay-countdown" class="row-between" style="margin-top:14px;padding:13px 16px;background:var(--warn-bg);border:1px solid #F5DFAE;border-radius:14px;color:#9A6700;font-weight:700;font-size:13.5px">
      <span>⏱ Slot held for <b id="hold-min">${remainMin} min</b></span>
      <span class="xsmall">Order ${o.order_id.slice(0, 14)}…</span>
    </div>
  </div>`;
  hdrShadow();
  Pay.pickMethod('upi');
  clearInterval(Pay._t);
  Pay._t = setInterval(() => {
    const el2 = document.getElementById('hold-min');
    if (!el2) { clearInterval(Pay._t); return; }
    const m = Math.max(0, Math.ceil((o.expires_at - Date.now()) / 60000));
    el2.textContent = m + ' min';
    if (m === 0) {
      clearInterval(this._t);
      Toast.show('Hold expired', 'The slot hold expired. Please start a new booking.', 'error');
    }
  }, 5000);
});
function payMethod(id, name, desc, path) {
  return `<div class="pay-method ${Pay.method === id ? 'selected' : ''}" data-m="${id}" onclick="Pay.pickMethod('${id}')">
    <div class="pay-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${path}</svg></div>
    <div><div class="pay-name">${name}</div><div class="pay-desc">${desc}</div></div>
    <div class="pay-radio"></div>
  </div>`;
}
Pay.pickMethod = function (m) {
  this.method = m;
  document.querySelectorAll('.pay-method').forEach(el => el.classList.toggle('selected', el.dataset.m === m));
  const form = document.getElementById('pay-form');
  if (m === 'upi') {
    form.innerHTML = `<div class="field"><label>UPI ID</label>
      <input class="input" id="pay-vpa" placeholder="yourname@okhdfcbank" value="pratham@okaxis">
      <div class="hint">You'll approve the request in your UPI app. Try <b>fail@upi</b> to see a declined payment.</div></div>
      <button class="btn btn-grad btn-block btn-lg" id="pay-go" onclick="Pay.run()">Pay ${inr(Pay.order.amount)} via UPI</button>`;
  } else if (m === 'card') {
    form.innerHTML = `<div class="field"><label>Card number</label>
        <input class="input" id="pay-card" inputmode="numeric" placeholder="4111 1111 1111 1111" maxlength="19" oninput="this.value=this.value.replace(/[^\\d ]/g,'')"></div>
      <div class="form-row">
        <div class="field"><label>Expiry</label><input class="input" id="pay-exp" placeholder="MM/YY" maxlength="5"></div>
        <div class="field"><label>CVV</label><input class="input" id="pay-cvv" type="password" inputmode="numeric" maxlength="3" placeholder="•••"></div>
      </div>
      <div class="hint" style="margin-top:-6px">Demo rule: card numbers ending in an <b>even</b> digit decline. Try 4111 1111 1111 1111.</div>
      <button class="btn btn-grad btn-block btn-lg" style="margin-top:12px" id="pay-go" onclick="Pay.run()">Pay ${inr(Pay.order.amount)}</button>`;
  } else {
    form.innerHTML = `<div class="field"><label>Choose your bank</label>
      <select class="select" id="pay-bank">
        <option value="HDFC Bank">HDFC Bank</option><option value="ICICI Bank">ICICI Bank</option>
        <option value="State Bank of India">State Bank of India</option><option value="Axis Bank">Axis Bank</option>
        <option value="Kotak Mahindra">Kotak Mahindra</option>
      </select></div>
      <button class="btn btn-grad btn-block btn-lg" id="pay-go" onclick="Pay.run()">Pay ${inr(Pay.order.amount)}</button>`;
  }
};

Pay.run = async function () {
  const btn = document.getElementById('pay-go');
  const m = this.method;
  const payload = { order_id: this.order.order_id, method: m };
  if (m === 'upi') {
    payload.vpa = document.getElementById('pay-vpa').value.trim();
    if (!payload.vpa) return Toast.show('UPI ID needed', 'Enter your UPI ID', 'error');
  } else if (m === 'card') {
    payload.card_number = document.getElementById('pay-card').value.replace(/\s/g, '');
    payload.card_cvv = document.getElementById('pay-cvv').value;
    payload.simulate_decline = parseInt(payload.card_number.slice(-1)) % 2 === 0;
    if (payload.card_number.length < 13 || payload.card_cvv.length !== 3)
      return Toast.show('Check card details', 'Enter a valid card number and CVV', 'error');
  } else {
    payload.bank = document.getElementById('pay-bank').value;
  }

  const overlay = document.createElement('div');
  overlay.className = 'pay-overlay';
  overlay.innerHTML = `<div class="ring"></div>
    <h2>${m === 'upi' ? 'Approve in your UPI app' : m === 'card' ? 'Contacting your bank…' : 'Redirecting to your bank…'}</h2>
    <p>${m === 'upi' ? `A request for ${inr(this.order.amount)} was sent to <b style="color:#fff">${escapeHtml(payload.vpa)}</b>` : `Securely processing ${inr(this.order.amount)} · do not close this screen`}</p>`;
  document.querySelector('.app').appendChild(overlay);

  btn.disabled = true;
  await new Promise(r => setTimeout(r, 1600)); // simulate PSP round trip

  try {
    const r = await App.api('/api/payments/checkout', { method: 'POST', body: payload, silent: true });
    if (r.status === 'success') {
      Pay.awaitingApproval = r.booking && r.booking.status === 'pending_approval';
      overlay.querySelector('.ring').outerHTML = `<div class="success-badge" style="margin-bottom:20px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>`;
      overlay.querySelector('h2').textContent = 'Payment successful';
      overlay.querySelector('p').textContent = Pay.awaitingApproval
        ? 'Sent to the centre for confirmation…'
        : 'Your booking is confirmed. Sending you to the receipt…';
      await new Promise(r => setTimeout(r, 1300));
      overlay.remove();
      Pay.booking = null; Pay.order = null;
      clearInterval(Pay._t);
      const code = r.booking.code;
      const id = r.booking.id;
      Flow.notes = '';
      Toast.show(Pay.awaitingApproval ? 'Request sent to the centre' : 'Booking confirmed!',
        Pay.awaitingApproval ? `${code} · waiting for the centre to accept` : `${code} · see you at the centre`, 'success');
      Router.go('/success/' + id);
    } else {
      overlay.remove();
      btn.disabled = false;
      await openSheet(`
        <div class="row-between" style="margin-bottom:8px"><h2 style="color:var(--danger)">Payment failed</h2>
          <button class="modal-x" onclick="closeSheet()">✕</button></div>
        <div class="error-banner"><span>✕</span><div>${escapeHtml(r.reason || 'The transaction was declined.')}<br><span style="font-weight:500">No money was deducted. Your slot is still held — try again.</span></div></div>
        <div class="stack-10" style="margin-top:16px">
          <button class="btn btn-primary btn-block btn-lg" onclick="closeSheet()">Try again</button>
          <button class="btn btn-outline btn-block" onclick="closeSheet();Pay.pickMethod(Pay.method==='upi'?'card':'upi')">Switch payment method</button>
        </div>`);
    }
  } catch (e) {
    overlay.remove();
    if (btn) btn.disabled = false;
    if (e.status === 409) {
      Toast.show('Slot unavailable', e.message, 'error');
      Pay.booking = null; Pay.order = null;
      Router.go('/bookings');
    }
  }
};

/* ============================================================
   SUCCESS
   ============================================================ */
Router.register('/success/:id', async (el, p) => {
  /* Pay.awaitingApproval is set by the verify response when the centre uses approval mode */
  let data;
  try {
    data = await App.api(`/api/bookings/${p.id}`);
  } catch {
    Router.go('/bookings', true); return;
  }
  const b = data.booking;
  const waiting = b.status === 'pending_approval';
  confettiBurst();
  el.innerHTML = `
  <div class="success-screen">
    <div class="success-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
    <h1>${waiting ? 'Request sent!' : 'Booking confirmed!'}</h1>
    <p class="sub">${waiting
      ? `Payment received. <b>${escapeHtml(b.centre.name)}</b> will accept your request shortly — you'll get a notification the moment they do. If they can't take it, you're refunded in full automatically.`
      : `Your slot at <b>${escapeHtml(b.centre.name)}</b> is locked. We've sent the details to your notifications.`}</p>
    <div class="ticket">
      <div class="ticket-code">${b.code}</div>
      <div class="rct-row"><span class="k">Centre</span><span class="v">${escapeHtml(b.centre.name)}</span></div>
      <div class="rct-row"><span class="k">Service</span><span class="v">${escapeHtml(b.service.name)}</span></div>
      <div class="rct-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${b.vehicle.reg_no}</span></div>
      <div class="rct-row"><span class="k">Date</span><span class="v">${fmtDate(b.date, { full: true })}</span></div>
      <div class="rct-row"><span class="k">Time</span><span class="v">${fmtTime(b.slot_start)} – ${fmtTime(b.slot_end)}</span></div>
      <div class="rct-row"><span class="k">Paid</span><span class="v" style="color:var(--success)">${inr(b.amount)} ✓</span></div>
    </div>
    <div class="stack-10" style="width:100%;margin-top:24px">
      <button class="btn btn-grad btn-block btn-lg" onclick="Router.go('/track/${b.id}')">Track my car live</button>
      <button class="btn btn-outline btn-block" onclick="Router.go('/bookings')">View all bookings</button>
    </div>
  </div>`;
});

/* ============================================================
   BOOKINGS LIST
   ============================================================ */
let bkFilter = 'upcoming';
Router.register('/bookings', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = `
    <div class="hdr"><div class="hdr-row"><h1>My bookings</h1>
      <button class="icon-btn" onclick="openNotifications()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><i class="ping hide"></i></button>
    </div>
    <div class="seg" style="margin-top:14px">
      <button class="${bkFilter === 'upcoming' ? 'active' : ''}" onclick="setBkFilter('upcoming')">Upcoming</button>
      <button class="${bkFilter === 'past' ? 'active' : ''}" onclick="setBkFilter('past')">Past</button>
    </div></div>
    <div class="page" style="padding-top:16px"><div id="bk-list-host" class="stack-14">${skeleton(150) + skeleton(150)}</div></div>`;
  hdrShadow();
  updateNotifDot();
  loadBookings();
});
function setBkFilter(f) { bkFilter = f; Router.render(); }
async function loadBookings() {
  const host = document.getElementById('bk-list-host');
  if (!host) return;
  try {
    const r = await App.api('/api/bookings?filter=' + bkFilter);
    if (!r.bookings.length) {
      host.innerHTML = `<div class="empty">
        <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg></div>
        <h3>${bkFilter === 'upcoming' ? 'No upcoming washes' : 'No past washes'}</h3>
        <p>${bkFilter === 'upcoming' ? 'Book a slot and skip the queue entirely.' : 'Your completed and cancelled bookings will appear here.'}</p>
        ${bkFilter === 'upcoming' ? '<button class="btn btn-primary" onclick="Router.go(/book)">Book a wash</button>' : ''}
      </div>`.replace(/onclick="Router.go\(\/book\)"/, `onclick="Router.go('/book')"`);
      return;
    }
    host.innerHTML = r.bookings.map(b => bookingCard(b)).join('');
  } catch (e) {
    host.innerHTML = `<div class="empty"><h3>Could not load bookings</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
}
function bookingCard(b) {
  const live = b.status === 'confirmed' || b.status === 'in_progress';
  const stageLabels = { queued: 'Waiting in queue', exterior: 'Exterior washing', interior: 'Interior cleaning', drying: 'Drying & finishing', completed: 'Completed' };
  const stripe = { confirmed: 'stripe-brand', in_progress: 'stripe-warn', completed: 'stripe-success', cancelled: 'stripe-muted', payment_failed: 'stripe-danger', no_show: 'stripe-danger', pending_approval: 'stripe-warn', declined: 'stripe-danger' }[b.status] || 'stripe-muted';
  return `
  <div class="bk-card ${stripe}" onclick="${live ? `Router.go('/track/${b.id}')` : `Router.go('/booking/${b.id}')`}">
    <div class="bk-head">
      <div>
        <div class="bk-code">${b.code}</div>
        <div class="bk-centre" style="margin-top:4px">${escapeHtml(b.centre.name)}</div>
        <div class="bk-veh">${b.vehicle.reg_no} · ${escapeHtml(b.vehicle.make)} ${escapeHtml(b.vehicle.model)}</div>
      </div>
      ${stageBadge(b.status)}
    </div>
    <div class="row gap-16 wrap">
      <div class="bk-when"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>${fmtDate(b.date)} · ${fmtTime(b.slot_start)}</div>
      <div class="bk-when"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3 4 7v6c0 5 3.4 7.7 8 8.5 4.6-.8 8-3.5 8-8.5V7l-8-4z"/></svg>${escapeHtml(b.service.name)}</div>
      <div class="bk-when" style="margin-left:auto">${inr(b.amount)}</div>
    </div>
    ${live ? `<div class="live-strip"><span class="dot"></span>${b.status === 'in_progress' ? 'Live now: ' + (stageLabels[b.stage] || 'In progress') : b.queue_pos ? 'Your car is #' + b.queue_pos + ' in the queue' : 'Confirmed — tap to track live'} <span style="margin-left:auto">→</span></div>` : ''}
  </div>`;
}

/* ---------- single booking detail ---------- */
Router.register('/booking/:id', async (el, p) => {
  el.innerHTML = `<div class="page" style="padding-top:18px">${skeleton(120) + skeleton(240)}</div>`;
  let d;
  try { d = await App.api('/api/bookings/' + p.id); }
  catch (e) { el.innerHTML = hdrBack('Booking') + `<div class="page"><div class="empty"><h3>Not found</h3><p>${escapeHtml(e.message || '')}</p></div></div>`; return; }
  const b = d.booking;
  el.innerHTML = hdrBack('Booking details') + `
  <div class="page">
    <div class="detail-title-card">
      <div class="row-between">
        <div class="bold" style="font-family:monospace;letter-spacing:.06em;color:var(--muted);font-size:13px">${b.code}</div>
        ${stageBadge(b.status)}
      </div>
      <div style="font-size:19px;font-weight:800;margin-top:8px">${escapeHtml(b.centre.name)}</div>
      <div class="small muted">${escapeHtml(b.centre.address || '')}</div>
      <hr class="divider" style="margin:14px 0">
      <div class="rct-row"><span class="k">Service</span><span class="v">${escapeHtml(b.service.name)} · ${b.service.duration_min} min</span></div>
      <div class="rct-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${b.vehicle.reg_no} · ${escapeHtml(b.vehicle.make)} ${escapeHtml(b.vehicle.model)}</span></div>
      <div class="rct-row"><span class="k">Date</span><span class="v">${fmtDate(b.date, { full: true })}</span></div>
      <div class="rct-row"><span class="k">Time</span><span class="v">${fmtTime(b.slot_start)} – ${fmtTime(b.slot_end)}</span></div>
      ${b.notes ? `<div class="rct-row"><span class="k">Notes</span><span class="v">${escapeHtml(b.notes)}</span></div>` : ''}
      ${b.cancel_reason ? `<div class="rct-row"><span class="k">Cancelled</span><span class="v" style="color:var(--danger)">${escapeHtml(b.cancel_reason)}</span></div>` : ''}
      <div class="rct-row total"><span>Paid</span><span>${inr(b.amount)}</span></div>
    </div>

    ${b.payment && b.payment.status === 'paid' ? `
      <div class="card" style="margin-top:16px">
        <div class="row-between"><h3>Payment</h3><span class="badge success">Paid ✓</span></div>
        <div class="rct-row" style="margin-top:10px"><span class="k">Method</span><span class="v">${(b.payment.method || '').toUpperCase()}</span></div>
        <div class="rct-row"><span class="k">Transaction ID</span><span class="v" style="font-family:monospace;font-size:12.5px">${b.payment.payment_id}</span></div>
      </div>` : ''}
    ${b.payment && b.payment.refund_amount > 0 ? `
      <div class="card" style="margin-top:16px"><div class="row-between"><h3>Refund</h3><span class="badge warn">${inr(b.payment.refund_amount)}</span></div>
      <p class="small muted" style="margin-top:8px">${escapeHtml(b.payment.refund_reason || '')} · 3–5 working days to your original payment method.</p></div>` : ''}

    ${['confirmed', 'in_progress'].includes(b.status) ? `
      <button class="btn btn-grad btn-block btn-lg" style="margin-top:18px" onclick="Router.go('/track/${b.id}')">Track live status</button>
      <button class="btn btn-soft-danger btn-block" style="margin-top:10px" onclick="cancelBooking('${b.id}')">Cancel booking</button>` : ''}
    ${b.status === 'completed' && !b.reviewed ? `
      <button class="btn btn-primary btn-block btn-lg" style="margin-top:18px" onclick="openReview('${b.id}','${b.centre.id}')">★ Rate your wash</button>` : ''}
    ${b.status === 'payment_failed' || b.status === 'cancelled' ? `
      <button class="btn btn-primary btn-block btn-lg" style="margin-top:18px" onclick="Router.go('/book/${b.centre.id}')">Book again</button>` : ''}
  </div>`;
  hdrShadow();
});

async function cancelBooking(id) {
  await openSheet(`
    <h2 style="margin-bottom:8px">Cancel booking?</h2>
    <p class="small muted" style="margin-bottom:16px">Refund depends on how close we are to your slot:</p>
    <div class="card" style="padding:14px;margin-bottom:16px">
      <div class="rct-row"><span class="k">More than 4 hours away</span><span class="v" style="color:var(--success)">100% refund</span></div>
      <div class="rct-row"><span class="k">Within 4 hours</span><span class="v" style="color:var(--warn)">50% refund</span></div>
      <div class="rct-row"><span class="k">Slot already passed</span><span class="v">No refund</span></div>
    </div>
    <div class="field"><label>Reason <span class="muted" style="font-weight:500">(optional)</span></label>
      <input class="input" id="cx-reason" placeholder="e.g. plans changed"></div>
    <div class="stack-10">
      <button class="btn btn-danger btn-block" id="cx-btn" onclick="doCancel('${id}')">Yes, cancel &amp; refund</button>
      <button class="btn btn-outline btn-block" onclick="closeSheet()">Keep my booking</button>
    </div>`);
}
async function doCancel(id) {
  const btn = document.getElementById('cx-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Cancelling…';
  try {
    const r = await App.api(`/api/bookings/${id}/cancel`, { method: 'POST', body: { reason: document.getElementById('cx-reason').value } });
    closeSheet();
    const amt = r.refund.amount;
    Toast.show('Booking cancelled', amt > 0 ? `Refund of ${inr(amt)} initiated — ${r.refund.reason.toLowerCase()}` : r.refund.reason, amt > 0 ? 'success' : '');
    Router.go('/booking/' + id);
  } catch { closeSheet(); }
}

/* ---------- review sheet ---------- */
async function openReview(bookingId, centreId) {
  let picked = 5;
  await openSheet(`
    <div class="row-between" style="margin-bottom:10px"><h2>Rate your wash</h2><button class="modal-x" onclick="closeSheet()">✕</button></div>
    <div id="star-pick" style="display:flex;gap:10px;justify-content:center;margin:18px 0">
      ${[1, 2, 3, 4, 5].map(i => `<button data-s="${i}" onclick="starPick(${i})" style="background:none">
        <svg width="38" height="38" viewBox="0 0 24 24" fill="#F7B500" stroke="#F7B500" stroke-width="1.5" stroke-linejoin="round"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg></button>`).join('')}
    </div>
    <div class="field"><label>Comment</label>
      <textarea class="textarea" id="rv-comment" placeholder="How was the wash? Clean, on time, friendly staff?"></textarea></div>
    <button class="btn btn-primary btn-block btn-lg" id="rv-btn" onclick="submitReview('${bookingId}','${centreId}')">Submit review</button>`);
  window._star = 5;
}
function starPick(n) {
  window._star = n;
  document.querySelectorAll('#star-pick button').forEach(b => {
    b.querySelector('path').setAttribute('fill', +b.dataset.s <= n ? '#F7B500' : 'none');
  });
}
async function submitReview(bookingId, centreId) {
  const btn = document.getElementById('rv-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Sending…';
  try {
    const r = await App.api(`/api/centres/${centreId}/reviews`, {
      method: 'POST', body: { rating: window._star, comment: document.getElementById('rv-comment').value, booking_id: bookingId },
    });
    closeSheet();
    Toast.show('Thanks for the review!', `Centre rating is now ★ ${r.rating}`, 'success');
    Router.render();
  } catch { btn.disabled = false; btn.textContent = 'Submit review'; }
}

/* ============================================================
   LIVE TRACKING
   ============================================================ */
Router.register('/track/:id', async (el, p) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = `<div class="track-hero" style="min-height:200px"></div><div class="page" style="margin-top:-50px">${skeleton(280)}</div>`;
  let d;
  try { d = await App.api('/api/bookings/' + p.id); }
  catch (e) { el.innerHTML = hdrBack('Tracking') + `<div class="page"><div class="empty"><h3>Cannot track</h3><p>${escapeHtml(e.message || '')}</p></div></div>`; return; }

  const paint = async () => {
    let track;
    try { track = await App.api(`/api/bookings/${p.id}/track`, { silent: true }); }
    catch { return; }
    const host = document.getElementById('track-live');
    if (!host) return;
    const done = track.status === 'completed';
    const started = track.started_at || Date.now();
    host.innerHTML = `
      <div class="queue-grid">
        <div class="queue-tile"><div class="q-v">${track.queue_pos ? '#' + track.queue_pos : (done ? '✓' : '—')}</div><div class="q-l">Queue position</div></div>
        <div class="queue-tile"><div class="q-v ${track.queue_pos ? 'dark' : ''}">${track.progress && track.progress.remaining_min != null ? track.progress.remaining_min + 'm' : (track.queue_pos ? Math.max(1, Math.round((track.eta_at - Date.now()) / 60000)) + 'm' : (done ? 'Done' : '—'))}</div><div class="q-l">${done ? 'Finished' : track.progress && track.progress.remaining_min != null ? 'Time left' : 'Est. wait'}</div></div>
        <div class="queue-tile"><div class="q-v dark" style="font-size:17px;padding-top:5px">${done ? 'Finished' : etaText(track.eta_at)}</div><div class="q-l">${done ? 'Completed' : 'Expected finish'}</div></div>
      </div>

      <div class="row-between" style="margin:24px 0 14px">
        <h3>Wash progress</h3>
        <span class="badge ${done ? 'success' : 'warn'}"><span class="dot" style="animation:blink 1.4s infinite"></span>${done ? 'All done' : 'Updating live'}</span>
      </div>
      <div class="card">
        <div class="stage-rail">
          ${track.stages.map((s, i) => {
            const state = i < track.stage_index ? 'done' : i === track.stage_index ? 'now' : '';
            const icons = {
              queued: '<path d="M12 6v6l4 2"/><circle cx="12" cy="12" r="9"/>',
              exterior: '<path d="M12 3 4 7v6c0 5 3.4 7.7 8 8.5 4.6-.8 8-3.5 8-8.5V7l-8-4z"/>',
              interior: '<path d="M4 18v-6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6"/><path d="M7 9V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3"/>',
              drying: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
              completed: '<path d="M20 6 9 17l-5-5"/>',
            };
            return `<div class="stage-node ${state}">
              <div class="stage-ball"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${icons[s.key]}</svg></div>
              <div class="stage-info">
                <div class="stage-label">${s.label}</div>
                <div class="stage-sub">${state === 'done' ? 'Completed' : state === 'now' ? (s.key === 'queued' ? 'Your car is in line — position updates live' : 'Happening now at the centre') : 'Waiting its turn'}</div>
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>

      ${track.progress && track.status !== 'pending_approval' ? `
      <div class="wash-progress" aria-label="Wash progress">
        <div class="wp-head"><span>${escapeHtml(track.progress.label)}</span><b>${track.progress.percent}%</b></div>
        <div class="wp-bar"><i style="width:${track.progress.percent}%"></i></div>
      </div>` : ''}
      ${track.status === 'pending_approval' ? `
      <div class="info-banner" style="margin-top:16px;border-color:var(--brand-100);background:var(--brand-50)">
        <span>⏳</span><div><b>Waiting for the centre to accept.</b> Your payment is held safely. You'll be notified as soon as ${escapeHtml(b.centre.name)} confirms — usually within a few minutes. If they decline, you get a full refund automatically.</div>
      </div>` : ''}
      ${track.status === 'confirmed' && track.stage === 'queued' ? `
      <div class="info-banner" style="margin-top:16px"><span>💡</span><div>Arrive within <b>15 minutes</b> of your slot (${fmtTime(d.booking.slot_start)}). Your position updates automatically as the centre washes cars ahead of yours.</div></div>` : ''}
      ${done ? `
      <div class="card" style="margin-top:16px;text-align:center">
        <div class="success-badge" style="width:76px;height:76px;margin:0 auto 14px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" style="width:36px;height:36px"><path d="M20 6 9 17l-5-5"/></svg></div>
        <h3>${d.booking.vehicle.reg_no} is ready 🚗</h3>
        <p class="small muted" style="margin-top:5px">Wash completed ${d.booking.completed_at ? relTime(d.booking.completed_at) : ''}. Drive safe!</p>
        <button class="btn btn-primary btn-block" style="margin-top:16px" onclick="openReview('${d.booking.id}','${d.booking.centre.id || ''}')">★ Rate your wash</button>
      </div>` : ''}`;
  };

  const b = d.booking, t = d.track;
  el.innerHTML = `
  <div class="track-hero">
    <div class="hdr-row" style="position:relative;z-index:2">
      <button class="icon-btn" onclick="history.length>1?history.back():Router.go('/bookings')" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
      <span class="bold" style="font-size:15px;position:relative;z-index:2">Live tracking</span>
      <button class="icon-btn" onclick="Router.render()" style="background:rgba(255,255,255,.16);border-color:rgba(255,255,255,.3);color:#fff">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg></button>
    </div>
    <div class="track-car" style="margin-top:16px">
      <div class="veh-ico" style="background:rgba(255,255,255,.16);color:#fff;width:58px;height:58px">${vehSilhouette()}</div>
      <div class="grow">
        <div class="track-reg">${b.vehicle.reg_no}</div>
        <div class="track-model">${escapeHtml(b.vehicle.make)} ${escapeHtml(b.vehicle.model)} · ${escapeHtml(b.service.name)}</div>
        ${t.worker_name ? `<div class="track-worker"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="8" r="3.4"/><path d="M4.6 20c0-3.6 3.3-5.6 7.4-5.6s7.4 2 7.4 5.6"/></svg>${escapeHtml(t.worker_name)} is washing your car</div>` : ''}
      </div>
      <div style="text-align:right">
        <div class="xsmall" style="opacity:.65;font-weight:700">${b.code}</div>
        <div class="bold" style="font-size:13.5px">${fmtTime(b.slot_start)}</div>
      </div>
    </div>
    <div class="row gap-8" style="margin-top:12px;position:relative;z-index:2">
      <span class="badge" style="background:rgba(255,255,255,.16);color:#fff">${escapeHtml(b.centre.name)}</span>
      ${stageBadge(b.status)}
    </div>
  </div>
  <div class="page" style="margin-top:-52px;position:relative;z-index:3">
    <div id="track-live">${skeleton(300)}</div>
    <div class="card" style="margin-top:16px">
      <div class="row-between">
        <div><div class="xsmall muted bold" style="text-transform:uppercase;letter-spacing:.07em">Centre</div>
        <div class="bold" style="margin-top:2px">${escapeHtml(b.centre.name)}</div></div>
        <a class="btn btn-ghost btn-sm" href="tel:${b.centre_phone || ''}">Call centre</a>
      </div>
    </div>
    <div class="row gap-10" style="margin-top:14px">
      <button class="btn btn-outline btn-block" onclick="Router.go('/booking/${b.id}')">Booking details</button>
      ${['confirmed', 'pending_approval'].includes(b.status) ? `<button class="btn btn-soft-danger btn-block" onclick="cancelBooking('${b.id}')">${b.status === 'pending_approval' ? 'Cancel request (full refund)' : 'Cancel'}</button>` : ''}
    </div>
  </div>`;
  await paint();
  // live refresh via SSE + fallback poll
  if (window._trackTimer) clearInterval(window._trackTimer);
  Live.on('booking:update', (data) => { if (data.booking_id === p.id) paint(); });
  window._trackTimer = setInterval(() => { if (!document.getElementById('track-live')) { clearInterval(window._trackTimer); return; } paint(); }, 5000);
  hdrShadow();
});

function detailFav(id) {
  const on = Favs.toggle(id);
  const b = document.getElementById('detail-fav');
  if (b) b.classList.toggle('on', on);
  Toast.show(on ? 'Saved' : 'Removed', on ? 'Added to your saved centres' : 'Removed from saved', on ? 'success' : '');
}
async function shareCentre(name, lat, lng) {
  const url = location.origin + '/';
  const text = `${name} on Washivo — book a car wash in Kalol without waiting.`;
  try {
    if (navigator.share) { await navigator.share({ title: 'Washivo', text, url }); return; }
    await navigator.clipboard.writeText(`${text} ${url}`);
    Toast.show('Link copied', 'Share it with your friends', 'success');
  } catch { }
}

/* ============================================================
   VEHICLES
   ============================================================ */
Router.register('/vehicles', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = `
    <div class="hdr"><div class="hdr-row"><h1>My vehicles</h1>
      <button class="icon-btn" onclick="openVehicleSheet(()=>Router.render())"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
    </div>
    <div class="small muted" style="margin-top:4px">Add every car you drive — book any of them in seconds.</div></div>
    <div class="page" style="padding-top:16px"><div id="veh-host" class="stack-12">${skeleton(90) + skeleton(90)}</div></div>`;
  hdrShadow();
  loadVehicles();
});
async function loadVehicles() {
  const host = document.getElementById('veh-host');
  if (!host) return;
  try {
    const r = await App.api('/api/vehicles');
    if (!r.length) {
      host.innerHTML = `<div class="empty">
        <div class="empty-icon">${vehSilhouette()}</div>
        <h3>No vehicles yet</h3><p>Add your car's registration number, make and model to start booking.</p>
        <button class="btn btn-primary" onclick="openVehicleSheet(()=>Router.render())">+ Add vehicle</button></div>`;
      return;
    }
    host.innerHTML = r.map(v => `
      <div class="veh-card" style="cursor:default">
        <div class="veh-ico">${vehSilhouette()}</div>
        <div class="grow">
          <div class="veh-reg">${escapeHtml(v.reg_no)}</div>
          <div class="veh-model">${escapeHtml(v.make)} ${escapeHtml(v.model)} · ${v.type.replace('_', ' ')} · ${escapeHtml(v.fuel)}</div>
        </div>
        <button class="icon-btn" onclick="openVehicleSheet(()=>Router.render(),'${v.id}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg></button>
        <button class="icon-btn" onclick="deleteVehicle('${v.id}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg></button>
      </div>`).join('');
  } catch (e) {
    host.innerHTML = `<div class="empty"><h3>Could not load</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
}
async function deleteVehicle(id) {
  await openSheet(`<h2 style="margin-bottom:8px">Remove vehicle?</h2>
    <p class="small muted" style="margin-bottom:18px">Upcoming bookings for this vehicle must be cancelled first.</p>
    <div class="stack-10">
      <button class="btn btn-danger btn-block" onclick="doDeleteVehicle('${id}')">Remove vehicle</button>
      <button class="btn btn-outline btn-block" onclick="closeSheet()">Keep it</button></div>`);
}
async function doDeleteVehicle(id) {
  try {
    await App.api('/api/vehicles/' + id, { method: 'DELETE' });
    closeSheet(); Toast.show('Vehicle removed', '', 'success'); Router.render();
  } catch { closeSheet(); }
}

async function openVehicleSheet(after, editId) {
  let v = null;
  if (editId) { try { v = (await App.api('/api/vehicles')).find(x => x.id === editId); } catch { } }
  await openSheet(`
    <div class="row-between" style="margin-bottom:16px"><h2>${editId ? 'Edit vehicle' : 'Add vehicle'}</h2>
      <button class="modal-x" onclick="closeSheet()">✕</button></div>
    <div class="field"><label>Registration number</label>
      <input class="input" id="v-reg" placeholder="GJ01AB1234" style="text-transform:uppercase;font-family:monospace;font-weight:700;letter-spacing:.05em" value="${escapeHtml(v?.reg_no || '')}" oninput="this.value=this.value.toUpperCase()">
      <div class="hint">As printed on the number plate.</div></div>
    <div class="form-row">
      <div class="field"><label>Make</label><input class="input" id="v-make" placeholder="Maruti Suzuki" value="${escapeHtml(v?.make || '')}"></div>
      <div class="field"><label>Model</label><input class="input" id="v-model" placeholder="Swift VXI" value="${escapeHtml(v?.model || '')}"></div>
    </div>
    <div class="form-row">
      <div class="field"><label>Vehicle type</label>
        <select class="select" id="v-type">
          ${VEH_TYPES.map(([k, n, e]) => `<option value="${k}" ${v?.type === k ? 'selected' : ''}>${n} — ${e}</option>`).join('')}
        </select></div>
      <div class="field"><label>Fuel</label>
        <select class="select" id="v-fuel">
          ${['Petrol', 'Diesel', 'CNG', 'Electric', 'Hybrid'].map(f => `<option ${v?.fuel === f ? 'selected' : ''}>${f}</option>`).join('')}
        </select></div>
    </div>
    <button class="btn btn-primary btn-block btn-lg" id="v-btn" onclick="saveVehicle('${editId || ''}', ()=>{closeSheet();(${String(after)})()})">${editId ? 'Save changes' : 'Add vehicle'}</button>`);
  setTimeout(() => document.getElementById('v-reg')?.focus(), 300);
}
async function saveVehicle(editId, after) {
  const body = {
    reg_no: document.getElementById('v-reg').value.trim(),
    make: document.getElementById('v-make').value.trim(),
    model: document.getElementById('v-model').value.trim(),
    type: document.getElementById('v-type').value,
    fuel: document.getElementById('v-fuel').value,
  };
  if (body.reg_no.length < 6) return Toast.show('Check the plate', 'Enter a valid registration number', 'error');
  if (!body.make || !body.model) return Toast.show('Missing details', 'Make and model are required', 'error');
  const btn = document.getElementById('v-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Saving…';
  try {
    if (editId) await App.api('/api/vehicles/' + editId, { method: 'PATCH', body });
    else {
      const created = await App.api('/api/vehicles', { method: 'POST', body });
      localStorage.setItem('wv_lastveh', created.id);
      if (Flow.vehicles) Flow.vehicles.push(created);
    }
    Toast.show(editId ? 'Vehicle updated' : 'Vehicle added', body.reg_no, 'success');
    after();
  } catch { btn.disabled = false; btn.textContent = editId ? 'Save changes' : 'Add vehicle'; }
}

/* ============================================================
   PROFILE
   ============================================================ */
Router.register('/profile', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  const u = App.user;
  el.innerHTML = `
  <div class="profile-hero">
    <div class="row-between" style="position:relative;z-index:2">
      <div class="profile-av">${escapeHtml((u.name || 'U')[0].toUpperCase())}</div>
      <button class="icon-btn" style="background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.32);color:#fff" onclick="Router.go('/notifications')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg></button>
    </div>
    <div style="margin-top:16px;position:relative;z-index:2">
      <div style="font-size:23px;font-weight:800;letter-spacing:-.03em">${escapeHtml(u.name)}</div>
      <div style="opacity:.75;font-weight:600;font-size:14px">+91 ${escapeHtml(u.phone)}${u.email ? ' · ' + escapeHtml(u.email) : ''}</div>
      <div style="margin-top:10px"><span class="badge" style="background:rgba(255,255,255,.2);color:#fff">Member since ${new Date(u.created_at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</span></div>
    </div>
  </div>
  <div class="page" style="margin-top:-36px;position:relative;z-index:3">
    <div class="stat-grid" style="margin-top:0">
      <div class="stat-tile" style="background:var(--surface);box-shadow:var(--shadow)"><div class="v" id="st-bk">…</div><div class="l">Bookings</div></div>
      <div class="stat-tile" style="background:var(--surface);box-shadow:var(--shadow)"><div class="v" id="st-v">…</div><div class="l">Vehicles</div></div>
      <div class="stat-tile" style="background:var(--surface);box-shadow:var(--shadow)"><div class="v" id="st-p">…</div><div class="l">Payments</div></div>
    </div>

    <div class="menu-card" style="margin-top:18px">
      ${menuItem('/notifications', '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>', 'Notifications', 'Confirmations, reminders, wash updates')}
      ${menuItem('/payments', '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/>', 'Payment history', 'Receipts, transactions & refunds')}
      ${menuItem('/vehicles', '<path d="M5 17h14M6 17v2M18 17v2M4 17v-5l2-5h12l2 5v5"/>', 'My vehicles', 'Manage registered cars')}
      ${menuItem('/edit-profile', '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6"/>', 'Edit profile', 'Name, email & password')}
      ${menuItem('/assistant', '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/>', 'Ask Washivo', 'Prices, timings, your car — instant answers')}
      ${menuItem('/complaints', '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><path d="M12 17h.01"/>', 'Help & complaints', 'Raise an issue with a wash or centre')}
    </div>

    <div class="menu-card" style="margin-top:16px">
      <button class="menu-item" onclick="location.href='/owner'">
        <div class="menu-ico blue"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9h16v11H4z"/><path d="M3 9l1.6-4h14.8L21 9"/><path d="M9.5 20v-6h5v6"/></svg></div>
        <div><div class="menu-label">Centre owner console</div><div class="menu-sub">Run your wash centre on Washivo</div></div>
      </button>
    </div>

    <div class="menu-card" style="margin-top:16px">
      <button class="menu-item" onclick="logout()">
        <div class="menu-ico red"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg></div>
        <div><div class="menu-label" style="color:var(--danger)">Sign out</div><div class="menu-sub">You can sign back in anytime</div></div>
      </button>
    </div>
    <div class="hint" style="text-align:center;margin-top:20px">Washivo · Kalol, Gujarat · v1.0</div>
  </div>`;
  hdrShadow();
  App.api('/api/bookings?filter=past', { silent: true }).then(r => { const e = document.getElementById('st-bk'); if (e) e.textContent = r.bookings.length; }).catch(() => { });
  App.api('/api/vehicles', { silent: true }).then(r => { const e = document.getElementById('st-v'); if (e) e.textContent = r.length; }).catch(() => { });
  App.api('/api/payments', { silent: true }).then(r => { const e = document.getElementById('st-p'); if (e) e.textContent = r.payments.length; }).catch(() => { });
});
function menuItem(href, path, label, sub) {
  return `<button class="menu-item" onclick="Router.go('${href}')">
    <div class="menu-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></div>
    <div><div class="menu-label">${label}</div><div class="menu-sub">${sub}</div></div>
    <span class="menu-arrow"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></span>
  </button>`;
}
async function logout() {
  await openSheet(`<h2 style="margin-bottom:8px">Sign out?</h2>
    <p class="small muted" style="margin-bottom:18px">Your bookings and vehicles stay safe on your account.</p>
    <div class="stack-10">
      <button class="btn btn-danger btn-block" onclick="doLogout()">Sign out</button>
      <button class="btn btn-outline btn-block" onclick="closeSheet()">Stay signed in</button></div>`);
}
function doLogout() {
  App.clearSession();
  Live.disconnect();
  clearInterval(window._trackTimer);
  closeSheet();
  Toast.show('Signed out', 'See you soon!', '');
  Router.go('/login');
}

/* notifications route -> sheet page */
Router.register('/notifications', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = hdrBack('Notifications', `<button class="chip" style="height:34px" onclick="markAllReadPage()">Mark all read</button>`) +
    `<div class="page">
      <div id="ntf-perm" class="info-banner" style="margin-bottom:14px;display:none"><span>🔔</span>
        <div class="grow">Get wash updates as OS notifications even when the tab is in the background.
          <button class="btn btn-ghost btn-sm" style="margin-top:8px" onclick="enableOsNotif()">Enable notifications</button></div></div>
      <div id="ntf-page" class="stack-10">${skeleton(76) + skeleton(76)}</div></div>`;
  hdrShadow();
  try {
    if ('Notification' in window && Notification.permission === 'default') {
      document.getElementById('ntf-perm').style.display = 'flex';
    }
  } catch { }
  paintNotifPage();
});
async function enableOsNotif() {
  const r = await askNotifyPermission();
  const banner = document.getElementById('ntf-perm');
  if (r === 'granted') {
    if (banner) banner.style.display = 'none';
    Toast.show('Notifications enabled', 'You’ll get wash and payment alerts on this device', 'success');
    nativeNotify('Washivo notifications enabled', 'You’ll get wash and payment alerts on this device');
  } else if (r === 'denied') {
    if (banner) banner.style.display = 'none';
    Toast.show('Blocked by the browser', 'Allow notifications in your browser site settings to enable them.', 'error');
  }
}
async function paintNotifPage() {
  const host = document.getElementById('ntf-page');
  if (!host) return;
  try {
    const r = await App.api('/api/notifications');
    if (!r.notifications.length) {
      host.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg></div><h3>All caught up</h3><p>Booking confirmations, reminders and wash updates appear here.</p></div>`;
      return;
    }
    host.innerHTML = r.notifications.map(n => `
      <div class="ntf-item ${n.read ? '' : 'unread'}">
        <div class="ntf-ico ${n.type === 'payment' ? 'success' : n.type === 'refund' ? 'warn' : ''}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l2.5 2.5"/></svg></div>
        <div class="grow">
          <div class="ntf-title">${escapeHtml(n.title)}</div>
          <div class="ntf-body">${escapeHtml(n.body)}</div>
          <div class="ntf-time">${relTime(n.created_at)}</div>
        </div>
      </div>`).join('');
  } catch (e) {
    host.innerHTML = `<div class="empty"><h3>Could not load</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
}
async function markAllReadPage() {
  try { await App.api('/api/notifications/read', { method: 'POST', body: {} }); paintNotifPage(); updateNotifDot(); } catch { }
}

/* ---------- edit profile ---------- */
Router.register('/edit-profile', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  const u = App.user;
  el.innerHTML = hdrBack('Edit profile') + `
  <div class="page">
    <div class="card card-pad">
      <div class="field"><label>Full name</label><input class="input" id="ep-name" value="${escapeHtml(u.name)}"></div>
      <div class="field"><label>Email</label><input class="input" id="ep-email" type="email" value="${escapeHtml(u.email || '')}" placeholder="you@example.com"></div>
      <div class="field"><label>Mobile number</label>
        <input class="input" value="+91 ${escapeHtml(u.phone)}" disabled style="background:var(--surface-2);color:var(--muted)">
        <div class="hint">Mobile number is verified and cannot be changed.</div></div>
      <button class="btn btn-primary btn-block" id="ep-btn" onclick="saveProfile()">Save changes</button>
    </div>

    <h3 style="margin:24px 0 12px">Change password</h3>
    <div class="card card-pad">
      <div class="field"><label>Current password</label><input class="input" id="pw-old" type="password" placeholder="••••••••"></div>
      <div class="field"><label>New password</label><input class="input" id="pw-new" type="password" placeholder="Minimum 6 characters"></div>
      <button class="btn btn-outline btn-block" id="pw-btn" onclick="savePassword()">Update password</button>
    </div>
  </div>`;
  hdrShadow();
});
async function saveProfile() {
  const btn = document.getElementById('ep-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Saving…';
  try {
    const r = await App.api('/api/me', { method: 'PATCH', body: { name: document.getElementById('ep-name').value, email: document.getElementById('ep-email').value } });
    App.setSession(App.token, r);
    Toast.show('Profile updated', '', 'success');
    Router.go('/profile');
  } catch { btn.disabled = false; btn.textContent = 'Save changes'; }
}
async function savePassword() {
  const oldPw = document.getElementById('pw-old').value, newPw = document.getElementById('pw-new').value;
  if (!oldPw || newPw.length < 6) return Toast.show('Check the fields', 'Current password and a 6+ character new password are required', 'error');
  const btn = document.getElementById('pw-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Updating…';
  try {
    await App.api('/api/me/password', { method: 'POST', body: { old_password: oldPw, new_password: newPw } });
    Toast.show('Password changed', 'Use it next time you sign in', 'success');
    document.getElementById('pw-old').value = ''; document.getElementById('pw-new').value = '';
  } catch { }
  btn.disabled = false; btn.textContent = 'Update password';
}

/* ---------- payment history ---------- */
/* ============================================================
   ASK WASHIVO — assistant grounded on live centre + booking data
   ============================================================ */
const Asst = {
  msgs: JSON.parse(localStorage.getItem('wv_asst') || '[]'),
  save() { localStorage.setItem('wv_asst', JSON.stringify(this.msgs.slice(-24))); },
};

const ASST_SUGGESTIONS = [
  'સેવાના ભાવ કેટલા છે?',
  'Which centre is open now?',
  'Where is my car?',
  'How do I cancel and get a refund?',
];

Router.register('/assistant', async (el) => {
  const bubbles = () => Asst.msgs.length
    ? Asst.msgs.map((m) => `<div class="msg ${m.role}">${m.role === 'assistant' ? '<span class="msg-av"><img src="/assets/washivo-mark.png" alt=""></span>' : ''}<div class="msg-b">${escapeHtml(m.content)}</div></div>`).join('')
    : `<div class="asst-hello">
        <span class="msg-av big"><img src="/assets/washivo-mark.png" alt=""></span>
        <h3>Ask me anything about your wash</h3>
        <p>Prices, timings, which centre is open, where your car is, cancelling — answered from the live Washivo data.</p>
        <div class="asst-chips">${ASST_SUGGESTIONS.map((s) => `<button class="asst-chip" onclick="askWashivo('${s.replace(/'/g, "\\'")}')">${escapeHtml(s)}</button>`).join('')}</div>
      </div>`;

  el.innerHTML = `
  <div class="asst-screen">
    <div class="asst-head">
      <button class="icon-btn" style="background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.32);color:#fff" onclick="history.length>1?history.back():Router.go('/home')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
      <div class="grow"><div style="font-weight:800;font-size:16px">Ask Washivo</div>
        <div style="font-size:11.5px;opacity:.8">Live centre data · Gujarati, Hindi or English</div></div>
      <button class="icon-btn" style="background:rgba(255,255,255,.18);border-color:rgba(255,255,255,.32);color:#fff" onclick="Asst.msgs=[];Asst.save();Router.render()" title="New chat">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
    </div>
    <div class="asst-body" id="asst-body">${bubbles()}</div>
    <div class="asst-input">
      <input id="asst-in" class="input" placeholder="Ask about prices, timings, your car…" autocomplete="off"
        onkeydown="if(event.key==='Enter'){event.preventDefault();askWashivo();}">
      <button class="asst-send" id="asst-send" onclick="askWashivo()" aria-label="Send">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4z"/></svg>
      </button>
    </div>
  </div>`;
  const body = document.getElementById('asst-body');
  if (body) body.scrollTop = body.scrollHeight;
});

async function askWashivo(text) {
  const input = document.getElementById('asst-in');
  const q = String(text || (input && input.value) || '').trim();
  if (!q) return;
  if (input) input.value = '';
  Asst.msgs.push({ role: 'user', content: q });
  Asst.save();
  Router.render();
  const body = document.getElementById('asst-body');
  if (body) {
    body.insertAdjacentHTML('beforeend', `<div class="msg assistant typing" id="asst-typing"><span class="msg-av"><img src="/assets/washivo-mark.png" alt=""></span><div class="msg-b"><i></i><i></i><i></i></div></div>`);
    body.scrollTop = body.scrollHeight;
  }
  try {
    const r = await App.api('/api/assistant', { method: 'POST', body: { message: q }, silent: true });
    Asst.msgs.push({ role: 'assistant', content: r.reply });
  } catch (e) {
    Asst.msgs.push({ role: 'assistant', content: 'Sorry — I could not reach Washivo just now. Please try again, or open a centre page for prices and timings.' });
  }
  Asst.save();
  Router.render();
  const b2 = document.getElementById('asst-body');
  if (b2) b2.scrollTop = b2.scrollHeight;
}

Router.register('/payments', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = hdrBack('Payment history') + `<div class="page"><div id="pay-host" class="stack-12">${skeleton(90) + skeleton(90)}</div></div>`;
  hdrShadow();
  try {
    const r = await App.api('/api/payments');
    const host = document.getElementById('pay-host');
    if (!r.payments.length) {
      host.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/></svg></div><h3>No payments yet</h3><p>Your receipts and refunds show up here after your first booking.</p></div>`;
      return;
    }
    host.innerHTML = r.payments.map(p => `
      <div class="card clickable" onclick="showReceipt('${p.id}')">
        <div class="row-between">
          <div>
            <div class="bold" style="font-size:15px">${escapeHtml(p.centre_name)}</div>
            <div class="small muted" style="margin-top:2px">${escapeHtml(p.code)} · ${fmtDate(p.date)} ${fmtTime(p.slot_start)}</div>
            <div class="xsmall muted" style="margin-top:5px;font-family:monospace">${p.payment_id}</div>
          </div>
          <div style="text-align:right">
            <div style="font-size:17px;font-weight:800">${inr(p.amount)}</div>
            <div style="margin-top:5px">${p.status === 'refunded'
              ? `<span class="badge warn">Refunded ${inr(p.refund_amount)}</span>`
              : `<span class="badge success">${(p.method || 'paid').toUpperCase()} ✓</span>`}</div>
          </div>
        </div>
      </div>`).join('');
  } catch (e) {
    document.getElementById('pay-host').innerHTML = `<div class="empty"><h3>Could not load</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
});
async function showReceipt(paymentId) {
  let rec;
  try { rec = (await App.api(`/api/payments/${paymentId}/receipt`)).receipt; }
  catch (e) { return Toast.show('Receipt unavailable', e.message, 'error'); }
  const p = rec.payment || {};
  await openSheet(`
    <div class="row-between" style="margin-bottom:14px"><h2>Receipt</h2><button class="modal-x" onclick="closeSheet()">✕</button></div>
    <div class="card" style="border-style:dashed">
      <div class="row-between" style="margin-bottom:14px">
        <div class="wordmark"><span class="mark"><img src="/assets/washivo-mark.png"></span>wash<b class="accent">ivo</b></div>
        <span class="badge ${p.status === 'refunded' ? 'warn' : 'success'}">${p.status === 'refunded' ? 'Refunded' : 'Paid'}</span>
      </div>
      <div class="rct-row"><span class="k">Receipt no.</span><span class="v" style="font-family:monospace">${rec.code}</span></div>
      <div class="rct-row"><span class="k">Date</span><span class="v">${new Date(p.paid_at || rec.issued_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></div>
      <hr class="divider" style="margin:12px 0">
      <div class="rct-row"><span class="k">Centre</span><span class="v">${escapeHtml(rec.centre.name)}</span></div>
      <div class="rct-row"><span class="k">GSTIN</span><span class="v" style="font-size:12.5px">${rec.centre.gst}</span></div>
      <div class="rct-row"><span class="k">Service</span><span class="v">${escapeHtml(rec.service.name)}</span></div>
      <div class="rct-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${rec.vehicle.reg_no}</span></div>
      <div class="rct-row"><span class="k">Slot</span><span class="v">${fmtDate(rec.date, { full: true })}, ${fmtTime(rec.slot_start)}</span></div>
      <div class="rct-row"><span class="k">Customer</span><span class="v">${escapeHtml(rec.customer.name)} · ${rec.customer.phone}</span></div>
      <hr class="divider" style="margin:12px 0">
      <div class="rct-row"><span class="k">Method</span><span class="v">${(p.method || '—').toUpperCase()}</span></div>
      <div class="rct-row"><span class="k">Transaction</span><span class="v" style="font-family:monospace;font-size:12px">${p.payment_id || '—'}</span></div>
      ${p.refund_amount > 0 ? `<div class="rct-row"><span class="k">Refunded</span><span class="v" style="color:var(--warn)">${inr(p.refund_amount)}</span></div>` : ''}
      <div class="rct-row total"><span>Amount paid</span><span>${inr(p.amount)}</span></div>
    </div>
    <p class="hint" style="text-align:center;margin-top:12px">Computer-generated receipt · Washivo Technologies, Kalol</p>
    <div class="stack-10" style="margin-top:14px">
      <button class="btn btn-outline btn-block" onclick="window.print()">Print / save as PDF</button>
      <button class="btn btn-ghost btn-block" onclick="closeSheet()">Close</button>
    </div>`);
}

/* ---------- complaints ---------- */
Router.register('/complaints', async (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  el.innerHTML = hdrBack('Help & complaints') + `
  <div class="page">
    <div class="card card-pad">
      <h3>Raise an issue</h3>
      <p class="small muted" style="margin:5px 0 16px">Something wrong with a wash, a payment or a centre? We respond within 24 hours.</p>
      <div class="field"><label>Subject</label><input class="input" id="cp-sub" placeholder="e.g. Car not cleaned properly"></div>
      <div class="field"><label>What happened?</label><textarea class="textarea" id="cp-body" placeholder="Describe the issue — include your booking code if it relates to one."></textarea></div>
      <button class="btn btn-primary btn-block" id="cp-btn" onclick="submitComplaint()">Submit complaint</button>
    </div>
    <h3 style="margin:24px 0 12px">Your complaints</h3>
    <div id="cp-list" class="stack-10">${skeleton(80)}</div>
  </div>`;
  hdrShadow();
  loadComplaints();
});
async function loadComplaints() {
  const host = document.getElementById('cp-list');
  if (!host) return;
  try {
    const r = await App.api('/api/complaints');
    if (!r.complaints.length) {
      host.innerHTML = `<div class="empty" style="padding:26px"><p>No complaints — everything's been smooth so far. 🎉</p></div>`;
      return;
    }
    host.innerHTML = r.complaints.map(c => `
      <div class="card">
        <div class="row-between"><div class="bold">${escapeHtml(c.subject)}</div>
          ${c.status === 'resolved' ? '<span class="badge success">Resolved</span>' : c.status === 'in_progress' ? '<span class="badge warn">In progress</span>' : '<span class="badge">Open</span>'}</div>
        <div class="xsmall muted" style="margin-top:4px;font-family:monospace">${c.code} · ${relTime(c.created_at)}</div>
        <div class="small" style="margin-top:8px;color:var(--ink-2)">${escapeHtml(c.body)}</div>
        ${c.reply ? `<div class="info-banner" style="margin-top:10px"><span>💬</span><div><b>Washivo reply:</b> ${escapeHtml(c.reply)}</div></div>` : ''}
      </div>`).join('');
  } catch (e) {
    host.innerHTML = `<div class="empty"><p>${escapeHtml(e.message || '')}</p></div>`;
  }
}
async function submitComplaint() {
  const subject = document.getElementById('cp-sub').value.trim();
  const body = document.getElementById('cp-body').value.trim();
  if (!subject) return Toast.show('Subject needed', 'Add a short subject', 'error');
  const btn = document.getElementById('cp-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Submitting…';
  try {
    await App.api('/api/complaints', { method: 'POST', body: { subject, body } });
    Toast.show('Complaint submitted', 'Our team will get back to you', 'success');
    document.getElementById('cp-sub').value = ''; document.getElementById('cp-body').value = '';
    loadComplaints();
  } catch { }
  btn.disabled = false; btn.textContent = 'Submit complaint';
}

/* ---------------- direct UPI payment (permanent shop QR) ---------------- */
Pay.submitUtr = async function () {
  const input = document.getElementById('utr-in');
  const utr = (input && input.value || '').replace(/\D/g, '');
  if (utr.length !== 12) return Toast.show('Check the reference', 'The UTR is the 12-digit number in your UPI app\'s payment details.', 'error');
  const btn = document.getElementById('utr-go');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Sending…'; }
  try {
    const r = await App.api('/api/payments/upi/submit', { method: 'POST', body: { order_id: Pay.order.order_id, utr } });
    Toast.show('Payment sent for verification', `Booking ${r.booking_code} — the centre will confirm in a moment.`, 'success');
    Router.go('/booking/' + Pay.booking.id);
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = 'I have paid — verify'; }
  }
};

Pay.copyUpi = function (vpa) {
  try { navigator.clipboard.writeText(vpa); Toast.show('UPI ID copied', vpa, 'success'); } catch { Toast.show('UPI ID', vpa, 'success'); }
};

function renderUpiPay(el, b, o, cfg) {
  const amount = inr(o.amount);
  const remainMin = Math.max(0, Math.ceil((o.expires_at - Date.now()) / 60000));
  const qr = cfg.qr && cfg.qr.url ? cfg.qr.url : '/api/pay/qr.png';
  const payee = cfg.payee || 'Washivo';
  el.innerHTML = hdrBack('Payment') + `
  <div class="page">
    <div class="summary-card">
      <div class="bold" style="font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6;position:relative;z-index:2">Pay this amount</div>
      <div style="font-size:36px;font-weight:800;letter-spacing:-.04em;margin:6px 0 14px;position:relative;z-index:2">${amount}</div>
      <div class="summary-row"><span class="k">Pay to</span><span class="v" style="font-family:monospace">${escapeHtml(payee)}</span></div>
      <div class="summary-row"><span class="k">UPI ID</span><span class="v" style="font-family:monospace">${escapeHtml(cfg.vpa)}</span></div>
      <div class="summary-row"><span class="k">Booking</span><span class="v" style="font-family:monospace">${b.code}</span></div>
      <div class="summary-row"><span class="k">Centre</span><span class="v">${escapeHtml(b.centre.name)}</span></div>
      <div class="summary-row"><span class="k">Service</span><span class="v">${escapeHtml(b.service.name)}</span></div>
      <div class="summary-total"><span>Total</span><span>${amount}</span></div>
    </div>

    <div class="qr-card">
      <div class="qr-head">
        <div>
          <div class="qr-title">Scan &amp; pay</div>
          <div class="qr-sub">GPay · PhonePe · Paytm · any UPI app</div>
        </div>
        <span class="badge success">🔒 UPI</span>
      </div>
      <div class="qr-frame"><img src="${qr}" alt="UPI QR for ${escapeHtml(payee)}" width="232" height="232"></div>
      <div class="qr-amount">Enter <b>${amount}</b> in your UPI app</div>
      <button class="btn btn-outline btn-block" type="button" onclick="Pay.copyUpi('${escapeHtml(cfg.vpa)}')">Copy UPI ID · ${escapeHtml(cfg.vpa)}</button>
      <div class="qr-apps">
        <a class="qr-app" href="${o.upi_intent_gpay || o.upi_intent}">GPay</a>
        <a class="qr-app" href="${o.upi_intent_phonepe || o.upi_intent}">PhonePe</a>
        <a class="qr-app" href="${o.upi_intent}">Any UPI</a>
      </div>
    </div>

    <div class="card card-pad" style="margin-top:18px;background:#fff">
      <div class="bold" style="font-size:15px;margin-bottom:4px">Already paid?</div>
      <div class="hint" style="margin:0 0 12px">Paste the 12-digit UTR / reference number from your UPI app so the centre can match it.</div>
      <div class="field">
        <label>UTR / reference number</label>
        <input class="input" id="utr-in" inputmode="numeric" maxlength="12" placeholder="12-digit number"
          oninput="this.value=this.value.replace(/\\D/g,'')">
      </div>
      <button class="btn btn-grad btn-block btn-lg" id="utr-go" type="button" onclick="Pay.submitUtr()">I have paid — verify</button>
      <div class="hint" style="text-align:center;margin-top:10px">Your slot is held while the centre checks the payment.</div>
    </div>

    <div class="row-between" style="margin-top:14px;padding:13px 16px;background:var(--warn-bg);border:1px solid #F5DFAE;border-radius:14px;color:#9A6700;font-weight:700;font-size:13.5px">
      <span>⏱ Slot held for <b>${remainMin} min</b></span>
      <span class="xsmall">${o.order_id.slice(0, 14)}…</span>
    </div>
  </div>`;
  hdrShadow();
}

/* ---------------- pay at the centre ---------------- */
Pay.reserveSlot = async function () {
  const btn = document.getElementById('cash-go');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Reserving…'; }
  try {
    const r = await App.api('/api/payments/cash/confirm', { method: 'POST', body: { order_id: Pay.order.order_id } });
    Toast.show('Slot reserved', `Booking ${r.booking_code} — pay at the counter.`, 'success');
    Router.go('/booking/' + Pay.booking.id);
  } catch (e) {
    if (btn) { btn.disabled = false; btn.textContent = 'Reserve my slot'; }
  }
};

function renderCashPay(el, b, o) {
  el.innerHTML = hdrBack('Confirm booking') + `
  <div class="page">
    <div class="summary-card">
      <div class="bold" style="font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6;position:relative;z-index:2">Pay at the centre</div>
      <div style="font-size:36px;font-weight:800;letter-spacing:-.04em;margin:6px 0 14px;position:relative;z-index:2">${inr(o.amount)}</div>
      <div class="summary-row"><span class="k">Booking</span><span class="v" style="font-family:monospace">${b.code}</span></div>
      <div class="summary-row"><span class="k">Centre</span><span class="v">${escapeHtml(b.centre.name)}</span></div>
      <div class="summary-row"><span class="k">Service</span><span class="v">${escapeHtml(b.service.name)}</span></div>
      <div class="summary-row"><span class="k">Vehicle</span><span class="v" style="font-family:monospace">${b.vehicle.reg_no}</span></div>
      <div class="summary-row"><span class="k">When</span><span class="v">${fmtDate(b.date, { full: true })}, ${fmtTime(b.slot_start)}</span></div>
      <div class="summary-total"><span>Pay at the counter</span><span>${inr(o.amount)}</span></div>
    </div>

    <div class="card card-pad" style="margin-top:18px">
      <div class="bold" style="font-size:15px;margin-bottom:6px">How this works</div>
      <div class="hint" style="line-height:1.7;margin:0">
        Your slot is held for you right now. Pay <b>${inr(o.amount)}</b> at ${escapeHtml(b.centre.name)} when you arrive —
        cash or UPI, whichever the centre accepts. Nothing is charged online.
      </div>
    </div>

    <button class="btn btn-grad btn-block btn-lg" id="cash-go" type="button" style="margin-top:18px" onclick="Pay.reserveSlot()">Reserve my slot</button>
    <div class="hint" style="text-align:center;margin-top:10px">You can cancel free of charge up to 4 hours before the slot.</div>
  </div>`;
  hdrShadow();
}
