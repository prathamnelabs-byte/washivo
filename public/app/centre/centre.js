/* ============================================================
   WASHIVO centre staff console — desktop operator dashboard
   Real backend only (no mock data). Depends on /assets/common.js
   ============================================================ */
'use strict';

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const h = escapeHtml;

const I = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.6"/><rect x="14" y="3" width="7" height="5" rx="1.6"/><rect x="14" y="12" width="7" height="9" rx="1.6"/><rect x="3" y="16" width="7" height="5" rx="1.6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  spin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 3v3M12 18v3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M3 12h3M18 12h3M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.4 12.4 2.4 2.4 4.8-5.4"/></svg>',
  rupee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 8h12m-12 5 8.5 8M6 13h3a6 6 0 0 0 0-12"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 6h12M8.5 12h12M8.5 18h12M3.6 6h.01M3.6 12h.01M3.6 18h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20.5c.9-3.6 4-5.5 7.5-5.5s6.6 1.9 7.5 5.5"/></svg>',
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3h3l1.5 4-2 1.4a12 12 0 0 0 5.6 5.6L16 12l4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 3.5 5.2 2 2 0 0 1 5.5 3z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>',
  cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="17" rx="2.4"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5h14v11l-4 4H5z"/><path d="M15 20v-4h4M8.5 9h7M8.5 13h5"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4.5 19 12 6 19.5z"/></svg>',
  tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.2h.01"/></svg>',
  chevL: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 6-6 6 6 6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6 6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5.5v13M5.5 12h13"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L20 8l-4-4L4 16z"/><path d="m14.5 5.5 4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16M9.5 6.5V4.2h5v2.3M6.5 6.5 7.5 20h9l1-13.5M10.5 10v6M13.5 10v6"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 13.5h5l1.5 3h4l1.5-3h5"/><path d="M5.5 5h13l2 8.5v4a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 3.5 17.5v-4z"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5.5c0 4.4-3 8.1-7 9.5-4-1.4-7-5.1-7-9.5V6z"/><path d="m9 12 2 2 4-4.5"/></svg>',
};

/* ---------------- api ---------------- */
async function api(path, { method = 'GET', body, silent = false, sessionless = false } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(App.token ? { Authorization: 'Bearer ' + App.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    if (!silent) Toast.show('You appear to be offline', 'Check your internet connection and try again.', 'error');
    throw { status: 0, message: 'Network error' };
  }
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const msg = data.error || 'Something went wrong';
    if (res.status === 401 && !sessionless) {
      // a 401 while signed in means the session expired — bounce to the sign-in screen
      if (App.token) {
        App.clearSession();
        showAuth('Your session ended. Please sign in again.');
      }
      throw { status: 401, message: msg };
    }
    if (!silent) Toast.show('Washivo', msg, 'error');
    throw { status: res.status, message: msg };
  }
  return data;
}

/* ---------------- state ---------------- */
const State = {
  view: 'shop',
  date: todayStr(),
  token: 0,
  updatedAt: 0,
  centre: null,        // centre shape (open_now, rating…)
  centreData: null,    // {centre, services, reviews, lifetime_earnings}
  earnings: null,      // {days:[…]}
};

const STAGES = [
  { key: 'queued', label: 'Queued' },
  { key: 'exterior', label: 'Exterior' },
  { key: 'interior', label: 'Interior' },
  { key: 'drying', label: 'Drying' },
  { key: 'completed', label: 'Done' },
];
const NEXT_STAGE = {
  queued: { stage: 'exterior', label: 'Start exterior wash' },
  exterior: { stage: 'interior', label: 'Start interior cleaning' },
  interior: { stage: 'drying', label: 'Start drying' },
  drying: { stage: 'completed', label: 'Mark completed' },
};
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function shiftDate(ds, delta) {
  const d = new Date(ds + 'T00:00:00');
  d.setDate(d.getDate() + delta);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------------- modal (keyboard accessible) ---------------- */
const Modal = {
  lastFocus: null,
  keyHandler: null,
  open(html, { wide = false, onOpen } = {}) {
    this.close(true);
    this.lastFocus = document.activeElement;
    const host = $('#modal-host');
    host.innerHTML =
      `<div class="modal-backdrop" id="modal-bd"><div class="modal${wide ? ' modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-heading">${html}</div></div>`;
    document.body.style.overflow = 'hidden';
    const bd = $('#modal-bd');
    bd.addEventListener('mousedown', (e) => { if (e.target === bd) Modal.close(); });
    $$('[data-close]', host).forEach((b) => b.addEventListener('click', () => Modal.close()));
    const focusables = () =>
      $$('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])', host)
        .filter((el) => !el.disabled && el.offsetParent !== null);
    this.keyHandler = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); Modal.close(); return; }
      if (e.key !== 'Tab') return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', this.keyHandler);
    setTimeout(() => {
      const f = focusables();
      const target = host.querySelector('[data-autofocus]') || f[0];
      if (target) target.focus();
    }, 40);
    if (onOpen) onOpen(host);
  },
  close(silent) {
    const host = $('#modal-host');
    if (!host || !host.innerHTML) return;
    host.innerHTML = '';
    document.body.style.overflow = '';
    if (this.keyHandler) document.removeEventListener('keydown', this.keyHandler);
    this.keyHandler = null;
    if (!silent && this.lastFocus && document.contains(this.lastFocus)) this.lastFocus.focus();
  },
};

function confirmDialog({ title, body, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    Modal.open(
      `<div class="modal-title"><h3 id="modal-heading">${h(title)}</h3>
         <button class="modal-x" data-close type="button" aria-label="Close">${I.x}</button></div>
       <p class="confirm-body">${body}</p>
       <div class="modal-actions">
         <button class="btn btn-outline" data-close type="button">Cancel</button>
         <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cf-ok" data-autofocus type="button">${h(confirmLabel)}</button>
       </div>`,
      {
        onOpen(host) {
          $$('[data-close]', host).forEach((b) => b.addEventListener('click', () => done(false), { once: true }));
          $('#cf-ok').addEventListener('click', () => { Modal.close(); done(true); }, { once: true });
        },
      },
    );
    // backdrop / Esc dismissal resolves false
    const iv = setInterval(() => {
      if (!$('#modal-host').innerHTML) { clearInterval(iv); done(false); }
    }, 250);
  });
}

/* ---------------- shared paint helpers ---------------- */
function skeletonFor(view) {
  const row = `<div class="sk-row"><div class="skeleton" style="height:54px;border-radius:12px"></div>
    <div class="sk-stack"><div class="skeleton sk-b w40"></div><div class="skeleton sk-b w80"></div><div class="skeleton sk-b w25"></div></div></div>`;
  if (view === 'today' || view === 'bookings') {
    return `<div class="kpis">${'<div class="skeleton sk-kpi"></div>'.repeat(5)}</div><div class="queue">${row.repeat(4)}</div>`;
  }
  if (view === 'services') {
    const tr = '<tr><td><div class="skeleton sk-b w60"></div></td><td><div class="skeleton sk-b w40"></div></td><td><div class="skeleton sk-b w40"></div></td><td><div class="skeleton sk-b w40"></div></td><td><div class="skeleton sk-b w40"></div></td></tr>';
    return `<div class="section-head"><div class="skeleton sk-b" style="height:22px;width:200px"></div></div>
      <div class="table-wrap" style="padding:4px 0"><table class="tbl"><tbody>${tr.repeat(5)}</tbody></table></div>`;
  }
  if (view === 'earnings') {
    return `<div class="kpis">${'<div class="skeleton sk-kpi"></div>'.repeat(4)}</div>
      <div class="card" style="height:300px"><div class="skeleton" style="height:100%"></div></div>`;
  }
  return `<div class="split">
    <div class="card"><div class="sk-stack">${'<div class="skeleton sk-b w60"></div>'.repeat(6)}</div></div>
    <div class="card"><div class="sk-stack">${'<div class="skeleton sk-b w80"></div>'.repeat(5)}</div></div></div>`;
}

function errorState(e) {
  const notLinked = e.status === 403;
  return `<div class="empty">
    <div class="empty-icon">${I.alert}</div>
    <h3>Couldn’t load this page</h3>
    <p>${h(e.message || 'Unexpected error')} ${e.status ? `(HTTP ${e.status})` : ''}</p>
    <div class="row gap-10" style="justify-content:center">
      <button class="btn btn-primary btn-sm" data-act="retry" type="button">Try again</button>
      ${notLinked ? '<button class="btn btn-outline btn-sm" data-act="logout" type="button">Sign out</button>' : ''}
    </div>
  </div>`;
}

function emptyState(icon, title, body, action = '') {
  return `<div class="empty">
    <div class="empty-icon">${icon}</div>
    <h3>${h(title)}</h3><p>${body}</p>${action}
  </div>`;
}

function kpiCard({ label, value, sub, icon, acc = 'brand', sm }) {
  return `<div class="kpi acc-${acc}">
    <div class="kpi-top"><span class="kpi-label">${h(label)}</span><span class="stat-ico">${icon}</span></div>
    <div class="kpi-val${sm ? ' sm' : ''}">${value}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
  </div>`;
}

function stageChip(b) {
  if (b.status === 'completed') return '<span class="badge success">Completed</span>';
  if (b.status === 'no_show') return '<span class="badge danger">No-show</span>';
  if (b.status === 'cancelled') return '<span class="badge neutral">Cancelled</span>';
  if (b.status === 'in_progress') {
    const label = (STAGES.find((s) => s.key === b.stage) || { label: 'In progress' }).label;
    return `<span class="badge warn"><span class="dot"></span>${h(label)}${b.stage !== 'queued' ? ' in progress' : ''}</span>`;
  }
  return stageBadge(b.status); // confirmed / pending_payment …
}

function railHtml(b) {
  if (b.status === 'no_show' || b.status === 'cancelled') return '';
  let cur = STAGES.findIndex((s) => s.key === b.stage);
  if (cur < 0) cur = 0;
  const aria = STAGES.map((s, i) => (i < cur ? 'done' : i === cur ? 'current ' + s.label : 'pending')).join(', ');
  const parts = STAGES.map((s, i) => {
    const cls = i < cur ? 'done' : i === cur ? (s.key === 'completed' ? 'done final' : 'now') : '';
    const sep = i ? '<span class="rail-line"></span>' : '';
    return `${sep}<span class="rail-step ${cls}"><i></i><span>${s.label}</span></span>`;
  }).join('');
  return `<div class="rail" role="img" aria-label="Wash progress — ${aria}">${parts}</div>`;
}

function sortQueue(list) {
  const rank = (b) => (b.status === 'in_progress' ? 0 : b.status === 'confirmed' ? 1 : 2);
  return [...list].sort((a, b) =>
    rank(a) - rank(b)
    || String(a.slot_start).localeCompare(String(b.slot_start))
    || (a.queue_pos || 99) - (b.queue_pos || 99));
}

function requestCard(b) {
  return `<article class="req-card" data-id="${b.id}">
    <div class="req-top">
      <span class="badge warn"><span class="dot"></span>Awaiting your approval</span>
      <span class="req-when">${h(fmtDate(b.date, { full: false }) || b.date)} · ${h(b.slot_start)}</span>
      <span class="req-code">${h(b.code)}</span>
    </div>
    <div class="req-main">
      <div class="req-veh"><b>${h(b.vehicle.reg_no)}</b><span>${h(b.vehicle.make)} ${h(b.vehicle.model)}</span></div>
      <div class="req-meta">${h(b.service.name)} · ${inr(b.amount)} · ${h(b.customer.name)} · ${h(b.customer.phone)}</div>
    </div>
    <div class="req-actions">
      <button class="btn btn-grad btn-sm" type="button" data-act="accept-req" data-id="${b.id}">${I.check}Accept</button>
      <button class="btn btn-outline btn-sm" type="button" data-act="decline-req" data-id="${b.id}">Decline</button>
    </div>
  </article>`;
}

function bookingCard(b) {
  const live = b.status === 'confirmed' || b.status === 'in_progress';
  const veh = [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || b.vehicle.type || '';
  const nx = NEXT_STAGE[b.stage] || NEXT_STAGE.queued;
  let actions = '';
  if (live) {
    actions += `<button class="btn btn-primary btn-sm" data-act="advance" data-id="${h(b.id)}" data-stage="${nx.stage}" type="button">
      ${nx.stage === 'completed' ? I.tick : I.play}${nx.label}</button>`;
    const team = (State.workers || []).filter((w) => w.active);
    actions += `<label class="worker-pick" title="Who is washing this car?">
      ${I.user}
      <select class="worker-select" data-id="${h(b.id)}" aria-label="Assign a washer">
        <option value="">Washer…</option>
        ${team.map((w) => `<option value="${h(w.id)}"${b.worker && b.worker.id === w.id ? ' selected' : ''}>${h(w.name)}</option>`).join('')}
      </select></label>`;
    actions += `<button class="btn btn-outline btn-sm" data-act="move" data-id="${h(b.id)}" type="button">${I.clock}Move / postpone</button>`;
    actions += `<button class="btn btn-soft-danger btn-sm" data-act="noshow" data-id="${h(b.id)}" type="button">Mark no-show</button>`;
  }
  actions += `<span class="spacer"></span>
    <button class="btn btn-outline btn-sm" data-act="detail" data-id="${h(b.id)}" type="button">Details</button>`;

  const pos = b.queue_pos && b.status !== 'completed'
    ? `<span class="bkg-pos${b.status === 'in_progress' ? '' : ' ghost'}">#${b.queue_pos} in queue</span>` : '';

  return `<article class="bkg${b.status === 'completed' ? ' done' : ''}${b.status === 'no_show' ? ' muted-row' : ''}" data-bkg="${h(b.id)}">
    <div class="bkg-time">
      <b>${fmtTime(b.slot_start)}</b>
      <small>to ${fmtTime(b.slot_end)}</small>
      ${pos}
    </div>
    <div class="bkg-body">
      <div class="bkg-head">
        <span class="bkg-id">${h(b.vehicle.reg_no || '—')}</span>
        <span class="bkg-veh">${h(veh)}</span>
        <span class="spacer"></span>
        ${stageChip(b)}
        <span class="bkg-code">${h(b.code)}</span>
      </div>
      ${railHtml(b)}
      <div class="bkg-meta">
        <span class="m">${I.user}<b>${h(b.customer.name)}</b>
          <a href="tel:${h(b.customer.phone)}" aria-label="Call ${h(b.customer.name)}">${h(b.customer.phone)}</a></span>
        <span class="m">${svcIcon(b.service.category)}${h(b.service.name)} · ${b.service.duration_min} min</span>
        <span class="m">${I.clock}${b.status === 'completed' ? (b.completed_at ? 'Finished ' + relTime(b.completed_at) : 'Finished') : 'ETA ' + etaText(b.eta_at)}</span>
        <span class="m bkg-amt">${inr(b.amount)}</span>
      </div>
      ${b.notes ? `<div class="bkg-notes">${h(b.notes)}</div>` : ''}
      <div class="bkg-actions">${actions}</div>
    </div>
  </article>`;
}

/* ---------------- loaders ---------------- */
async function loadOverview(silent) {
  const d = await api('/api/staff/overview', { silent });
  State.centre = d.centre;
  return d;
}

async function loadCentre(force, silent) {
  if (State.centreData && !force) return State.centreData;
  const d = await api('/api/staff/centre', { silent });
  State.centreData = d;
  State.centre = d.centre;
  syncCentreChrome();
  return d;
}

async function loadEarningsData(force, silent) {
  if (State.earnings && !force) return State.earnings;
  const d = await api('/api/staff/earnings', { silent });
  State.earnings = d;
  return d;
}

async function loadDay(silent) {
  if (State.date === todayStr()) {
    const ov = await loadOverview(silent);
    State.lastDay = { date: State.date, bookings: ov.bookings };
    return { kpis: ov.today, bookings: ov.bookings, isToday: true, revenue: ov.today.revenue,
             pending: ov.pending_approvals || [] };
  }
  const [bk, earn] = await Promise.all([
    api('/api/staff/bookings?date=' + State.date, { silent }),
    loadEarningsData(false, silent),
  ]);
  const bookings = bk.bookings;
  State.lastDay = { date: State.date, bookings };
  const day = (earn.days || []).find((d) => d.date === State.date);
  const kpis = {
    total: bookings.length,
    in_queue: bookings.filter((b) => b.status === 'confirmed' && b.stage === 'queued').length,
    in_progress: bookings.filter((b) => b.status === 'in_progress').length,
    completed: bookings.filter((b) => b.status === 'completed').length,
    revenue: day ? day.revenue : null,
  };
  return { kpis, bookings, isToday: false, revenue: kpis.revenue, dayFound: !!day };
}

/* ---------------- views ---------------- */
async function loadToday(silent) {
  const data = await loadDay(silent);
  try { State.workers = (await api('/api/staff/workers', { silent })).workers || []; } catch { State.workers = State.workers || []; }
  syncCentreChrome();
  return data;
}

function paintToday(d) {
  const r = d.revenue;
  const hasRev = r !== null && r !== undefined;
  const revenueTxt = hasRev ? inr(r) : '—';
  const revSub = !hasRev
    ? 'outside the 14-day window'
    : d.isToday ? 'collected today' : 'collected on this date';
  const kpis = `<div class="kpis">
    ${kpiCard({ label: 'Total today', value: d.kpis.total, sub: d.isToday ? 'bookings on the board' : fmtDate(State.date, { full: true }), icon: I.list, acc: 'brand' })}
    ${kpiCard({ label: 'In queue', value: d.kpis.in_queue, sub: 'waiting their turn', icon: I.clock, acc: 'ink' })}
    ${kpiCard({ label: 'In progress', value: d.kpis.in_progress, sub: 'on the bay right now', icon: I.spin, acc: 'warn' })}
    ${kpiCard({ label: 'Completed', value: d.kpis.completed, sub: 'washes delivered', icon: I.check, acc: 'success' })}
    ${kpiCard({ label: d.isToday ? 'Revenue today' : 'Revenue', value: revenueTxt, sub: revSub, icon: I.rupee, acc: 'deep', sm: String(revenueTxt).length > 7 })}
  </div>`;

  const list = sortQueue(d.bookings || []);
  const counts = {
    queue: d.bookings.filter((b) => b.status === 'confirmed' && b.stage === 'queued').length,
    prog: d.bookings.filter((b) => b.status === 'in_progress').length,
    done: d.bookings.filter((b) => b.status === 'completed').length,
    ns: d.bookings.filter((b) => b.status === 'no_show').length,
  };
  const chips = `<div class="chips">
    <span class="chip-count"><b>${counts.queue}</b> queued</span>
    <span class="chip-count"><b>${counts.prog}</b> washing</span>
    <span class="chip-count"><b>${counts.done}</b> done</span>
    ${counts.ns ? `<span class="chip-count"><b>${counts.ns}</b> no-show</span>` : ''}
  </div>`;
  const pending = d.pending || [];
  const reqBlock = pending.length ? `
    <div class="section-head reqs-head">
      <div><h2>Requests waiting for you</h2>
        <div class="sub">Paid online. Accept to put the car in your queue — or decline and the customer is refunded in full, automatically.</div></div>
      <span class="chip-count"><b>${pending.length}</b> new</span>
    </div>
    <div class="req-list">${pending.map(requestCard).join('')}</div>` : '';

  const queue = list.length
    ? `<div class="queue">${list.map(bookingCard).join('')}</div>`
    : emptyState(I.inbox, 'Nothing on the board',
        `No bookings for ${h(fmtDate(State.date, { full: true }))}. New bookings appear here the moment a customer pays online.`,
        d.isToday ? '' : '<button class="btn btn-outline btn-sm" data-act="jump-today" type="button">Back to today</button>');

  return `${kpis}
    ${reqBlock}
    <div class="section-head">
      <div><h2>Wash queue</h2><div class="sub">${list.length} booking${list.length === 1 ? '' : 's'} · ${fmtDate(State.date, { full: true })}${d.isToday ? ' · sorted by stage, then slot' : ''}</div></div>
      ${chips}
    </div>
    ${queue}`;
}

async function loadBookings(silent) {
  const [bk, earn] = await Promise.all([
    api('/api/staff/bookings?date=' + State.date, { silent }),
    loadEarningsData(false, silent),
  ]);
  const day = (earn.days || []).find((x) => x.date === State.date);
  State.lastDay = { date: State.date, bookings: bk.bookings };
  return { bookings: bk.bookings, date: State.date, revenue: day ? day.revenue : null };
}

function paintBookings(d) {
  const list = sortQueue(d.bookings);
  const statusCount = (fn) => d.bookings.filter(fn).length;
  const chips = `<div class="chips">
    <span class="chip-count"><b>${d.bookings.length}</b> total</span>
    <span class="chip-count"><b>${statusCount((b) => b.status === 'confirmed')}</b> confirmed</span>
    <span class="chip-count"><b>${statusCount((b) => b.status === 'in_progress')}</b> in progress</span>
    <span class="chip-count"><b>${statusCount((b) => b.status === 'completed')}</b> completed</span>
    <span class="chip-count"><b>${statusCount((b) => b.status === 'no_show')}</b> no-show</span>
  </div>`;
  const body = list.length
    ? `<div class="queue">${list.map(bookingCard).join('')}</div>`
    : emptyState(I.cal, 'No bookings on this date',
        `Nothing booked for ${h(fmtDate(d.date, { full: true }))}. Use the date picker to browse another day.`);
  return `<div class="section-head">
      <div><h2>${fmtDate(d.date, { full: true })}</h2>
      <div class="sub">${d.revenue === null ? 'Revenue unavailable outside the 14-day window' : inr(d.revenue) + ' collected on this date'}</div></div>
      ${chips}
    </div>${body}`;
}

/* ============================================================
   SHOP MODE — the screen a washer actually uses on a phone:
   today's cars, one big button each, requests at the top.
   ============================================================ */
async function injectPublishBanner(host) {
  if (!host || host.querySelector('.publish-card')) return;
  let rd;
  try { rd = await api('/api/staff/readiness', { silent: true }); } catch { return; }
  const items = (rd.checks || []).map((c) => `<li class="${c.ok ? 'ok' : 'todo'}">${c.ok ? '✓' : '•'} ${h(c.label)}</li>`).join('');
  const card = document.createElement('div');
  card.className = 'publish-card';
  card.innerHTML = `
    <div class="pub-copy">
      <div class="pub-title">${rd.ready ? 'Your shop is ready — publish it' : 'Customers can’t see your shop yet'}</div>
      <div class="pub-sub">${rd.ready
        ? 'Publish now and your centre appears in the customer app immediately, with your photos, prices and slots.'
        : 'Finish these, then publish. Takes a minute.'}</div>
      <ul class="pub-list">${items}</ul>
    </div>
    <button class="btn btn-primary pub-btn" type="button" data-act="publish" ${rd.ready ? '' : 'disabled'}>
      ${rd.ready ? 'Publish my shop' : 'Not ready yet'}
    </button>`;
  host.prepend(card);
}

async function payDecision(paymentId, confirm) {
  const verb = confirm ? 'Money received' : 'Not received';
  if (!confirm) {
    const why = prompt('Why is this payment not accepted?', 'Payment not received');
    if (why === null) return;
    try {
      await api('/api/staff/payments/' + paymentId + '/reject', { method: 'POST', body: { reason: why } });
      Toast.show('Marked as not received', 'The customer has been told to book again.', 'success');
      await refreshView();
    } catch (e) { Toast.show('Could not update', e.message || 'Try again', 'error'); }
    return;
  }
  try {
    await api('/api/staff/payments/' + paymentId + '/confirm', { method: 'POST', body: {} });
    Toast.show('Payment confirmed', 'The booking is confirmed and the customer notified.', 'success');
    await refreshView();
  } catch (e) { Toast.show(verb + ' failed', e.message || 'Try again', 'error'); }
}

async function publishShop(btn) {
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Publishing…';
  try {
    const r = await api('/api/staff/centre/publish', { method: 'POST', body: {} });
    State.centre = r.centre;
    Toast.show('You are live 🎉', 'Customers can now find and book your centre.', 'success');
    await refreshView();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Publish my shop';
    Toast.show('Not published', (e && e.message) || 'Check the list and try again', 'error');
  }
}

async function loadShop(silent) {
  const [ov, sl, wk, pay] = await Promise.all([
    api('/api/staff/overview', { silent }),
    api('/api/staff/slots?date=' + todayStr(), { silent }).catch(() => ({ slots: [], totals: {} })),
    api('/api/staff/workers', { silent }).catch(() => ({ workers: [] })),
    api('/api/staff/payments/pending', { silent }).catch(() => ({ pending: [] })),
  ]);
  State.centre = ov.centre;
  State.workers = wk.workers || [];
  syncCentreChrome();
  return { ov, sl, pay };
}

function paintShopPayments(pay) {
  const rows = (pay && pay.pending) || [];
  if (!rows.length) return '';
  return `
    <section class="shop-sec">
      <div class="shop-sec-h"><h2>Payments to verify</h2><span class="pill">${rows.length}</span></div>
      <div class="shop-reqs">
        ${rows.map((p) => `
          <div class="shop-req">
            <div class="sr-head"><b>${h(p.code)}</b><span>₹${Number(p.amount).toLocaleString('en-IN')}</span></div>
            <div class="sr-sub">${h(p.customer || 'Customer')} · ${h(p.date)} ${h(p.slot_start)} · UTR <b>${h(p.utr || '')}</b></div>
            <div class="sr-actions">
              <button class="btn btn-primary" type="button" data-act="pay-confirm" data-id="${h(p.id)}">Money received</button>
              <button class="btn btn-outline" type="button" data-act="pay-reject" data-id="${h(p.id)}">Not received</button>
            </div>
          </div>`).join('')}
      </div>
    </section>`;
}

function paintShop(d) {
  const ov = d.ov || {};
  const centre = ov.centre || State.centre || {};
  const bookings = ov.bookings || [];
  const pending = ov.pending_approvals || [];
  const inBay = bookings.filter((b) => b.status === 'in_progress');
  const waiting = bookings.filter((b) => b.status === 'confirmed' && b.stage === 'queued');
  const done = bookings.filter((b) => b.status === 'completed');
  const freeSlots = ((d.sl && d.sl.slots) || []).filter((s) => s.free > 0 && !s.blocked).slice(0, 4);

  const stageWord = { queued: 'waiting', exterior: 'exterior wash', interior: 'interior clean', drying: 'drying', completed: 'done' };
  const nextWord = { queued: 'Start wash', exterior: 'Start interior', interior: 'Start drying', drying: 'Finish wash', completed: 'Done' };
  const nextStage = { queued: 'exterior', exterior: 'interior', interior: 'drying', drying: 'completed' };

  const carCard = (b, mode) => {
    const nx = nextStage[b.stage] || 'completed';
    const label = nextWord[b.stage] || 'Next';
    const big = mode === 'bay';
    return `<article class="shop-car${big ? ' bay' : ''}">
      <div class="sc-top">
        <div class="sc-reg">${h(b.vehicle.reg_no)}</div>
        <span class="sc-time">${fmtTime(b.slot_start)}</span>
        <span class="sc-stage">${stageWord[b.stage] || b.stage}</span>
      </div>
      <div class="sc-sub">${h(b.vehicle.make)} ${h(b.vehicle.model)} · ${h(b.service.name)} · ${h(b.customer.name)}</div>
      <div class="sc-who">${b.worker ? `<b>${h(b.worker.name)}</b> is washing` : `<select class="worker-select" data-id="${h(b.id)}" aria-label="Who is washing">
          <option value="">Who is washing?</option>
          ${(State.workers || []).filter((w) => w.active).map((w) => `<option value="${h(w.id)}"${b.worker && b.worker.id === w.id ? ' selected' : ''}>${h(w.name)}</option>`).join('')}
        </select>`}</div>
      <button class="btn btn-grad btn-block shop-next" type="button" data-act="advance" data-id="${h(b.id)}" data-stage="${nx}">
        ${nx === 'completed' ? I.tick : I.play}${label}
      </button>
    </article>`;
  };

  const requestCard = (b) => `<article class="shop-req">
      <div class="sr-head"><b>${h(b.vehicle.reg_no)}</b><span>${fmtTime(b.slot_start)}</span></div>
      <div class="sr-sub">${h(b.service.name)} · ${inr(b.amount)} · ${h(b.customer.name)}</div>
      <div class="sr-actions">
        <button class="btn btn-grad" type="button" data-act="accept-req" data-id="${h(b.id)}">Accept</button>
        <button class="btn btn-outline" type="button" data-act="decline-req" data-id="${h(b.id)}">Decline</button>
      </div>
    </article>`;

  const paySection = paintShopPayments(d.pay);

  return `
  <div class="shop-hero">
    <div class="sh-top">
      <div>
        <div class="sh-name">${h(centre.name || 'Your centre')}</div>
        <div class="sh-sub">${centre.open_now ? 'Open now' : 'Closed'} · ${bookings.length} car${bookings.length === 1 ? '' : 's'} today</div>
      </div>
      <span class="sh-badge${centre.open_now ? ' on' : ''}">${centre.open_now ? 'OPEN' : 'CLOSED'}</span>
    </div>
    <div class="sh-stats">
      <div><b>${waiting.length}</b><span>waiting</span></div>
      <div><b>${inBay.length}</b><span>in the bay</span></div>
      <div><b>${done.length}</b><span>done</span></div>
    </div>
  </div>

  ${paySection}

  ${pending.length ? `<div class="shop-sec"><div class="shop-sec-h"><h2>New requests</h2><span class="pill">${pending.length}</span></div>
    <div class="shop-reqs">${pending.map(requestCard).join('')}</div></div>` : ''}

  <div class="shop-sec">
    <div class="shop-sec-h"><h2>Washing now</h2></div>
    ${inBay.length ? `<div class="shop-cars">${inBay.map((b) => carCard(b, 'bay')).join('')}</div>`
      : '<div class="shop-empty">No car in the bay right now.</div>'}
  </div>

  <div class="shop-sec">
    <div class="shop-sec-h"><h2>Waiting for a bay</h2><span class="pill soft">${waiting.length}</span></div>
    ${waiting.length ? `<div class="shop-cars">${waiting.map((b) => carCard(b, 'wait')).join('')}</div>`
      : '<div class="shop-empty">Nothing waiting — the queue is clear.</div>'}
  </div>

  <div class="shop-sec">
    <div class="shop-sec-h"><h2>Free slots today</h2><button class="btn btn-ghost btn-sm" type="button" data-act="goto-slots">Open slot board</button></div>
    <div class="shop-slots">${freeSlots.length
      ? freeSlots.map((s) => `<span class="shop-slot">${fmtTime(s.start)}<i>${s.free} free</i></span>`).join('')
      : '<span class="shop-empty">No free slots left today.</span>'}</div>
  </div>

  ${done.length ? `<div class="shop-sec"><div class="shop-sec-h"><h2>Finished today</h2><span class="pill ok">${done.length}</span></div>
    <div class="shop-done">${done.slice(0, 6).map((b) => `<span>${h(b.vehicle.reg_no)}</span>`).join('')}</div></div>` : ''}`;
}

async function loadTeam(silent) {
  const d = await api('/api/staff/workers', { silent });
  return d;
}

function paintTeam(d) {
  const workers = d.workers || [];
  const roleLabel = { washer: 'Washer', detailer: 'Detailer', manager: 'Manager' };
  const cards = workers.length ? workers.map((w) => `
    <div class="team-card${w.active ? '' : ' inactive'}">
      <div class="team-av">${h((w.name || 'W')[0].toUpperCase())}</div>
      <div class="team-main">
        <b>${h(w.name)}</b>
        <small>${roleLabel[w.role] || w.role}${w.phone ? ' · ' + h(w.phone) : ''}</small>
      </div>
      ${w.active ? `<button class="btn btn-ghost btn-sm" type="button" data-act="team-del" data-id="${h(w.id)}">Remove</button>`
        : '<span class="badge neutral">Inactive</span>'}
    </div>`).join('') : emptyState(I.user, 'No one on the team yet',
      'Add the names of the people who wash cars here. Customers see who is handling their car.');

  return `
  <div class="split">
    <div class="card card-pad">
      <div class="card-title"><div><h2>Your team</h2><p>Customers see these names — the washer assigned to a booking is shown on their tracking screen.</p></div>
        <span class="chip-count"><b>${workers.filter((w) => w.active).length}</b> active</span></div>
      <div class="team-list">${cards}</div>
    </div>
    <div class="card card-pad">
      <div class="card-title"><div><h2>Add a worker</h2><p>Name is enough; the phone number is optional and never shown to customers.</p></div></div>
      <form id="team-form" novalidate>
        <div class="field"><label for="w-name">Name</label>
          <input class="input" id="w-name" maxlength="50" placeholder="e.g. Ramesh" required></div>
        <div class="form-row">
          <div class="field"><label for="w-role">Role</label>
            <select class="select" id="w-role">
              <option value="washer">Washer</option>
              <option value="detailer">Detailer</option>
              <option value="manager">Manager</option>
            </select></div>
          <div class="field"><label for="w-phone">Phone (optional)</label>
            <input class="input" id="w-phone" inputmode="numeric" maxlength="10" placeholder="98765 43210"></div>
        </div>
        <div class="field-err hide" id="w-err"></div>
        <button class="btn btn-primary btn-block" id="w-save" type="submit">${I.plus || '+'}Add to team</button>
      </form>
      <div class="hint" style="margin-top:12px">On any live booking you can pick who is washing the car — the customer gets a notification with that name.</div>
    </div>
  </div>`;
}

async function loadSlots(silent) {
  return api('/api/staff/slots?date=' + State.date, { silent });
}

function paintSlots(d) {
  const step = (d.slots && d.slots[0]) ? d.slots[0].start : '—';
  const totals = d.totals || { slots: 0, free: 0, full: 0 };
  const kpis = `<div class="kpis">
    ${kpiCard({ label: 'Slots today', value: totals.slots, sub: 'across the day', icon: I.list, acc: 'brand' })}
    ${kpiCard({ label: 'Open to book', value: totals.free, sub: 'at least one bay free', icon: I.check, acc: 'success' })}
    ${kpiCard({ label: 'Fully booked', value: totals.full, sub: 'no bay left', icon: I.clock, acc: 'warn' })}
    ${kpiCard({ label: 'Bays', value: d.capacity, sub: 'washing capacity', icon: I.spin, acc: 'deep' })}
  </div>`;

  if (d.closed) {
    return `${kpis}<div class="card card-pad" style="margin-top:18px">${emptyState(I.inbox, 'Closed on this day',
      'This date is a weekly off for your centre, so no slots are offered. Change it in Centre profile if that is wrong.')}</div>`;
  }

  const rows = (d.slots || []).map((s) => {
    const pct = Math.round((s.booked / Math.max(1, s.capacity)) * 100);
    const state = s.blocked ? 'blocked' : s.free === 0 ? 'full' : s.booked > 0 ? 'part' : 'open';
    const names = s.entries.map((e) => `${h(e.reg_no)} · ${h(e.customer)}`).join('<br>');
    const badge = s.blocked
      ? `<span class="badge neutral"><span class="dot"></span>Closed</span>`
      : s.free === 0
        ? '<span class="badge danger"><span class="dot"></span>Full</span>'
        : s.booked > 0
          ? `<span class="badge warn"><span class="dot"></span>${s.free} bay free</span>`
          : '<span class="badge success"><span class="dot"></span>Open</span>';
    const toggle = s.blocked
      ? `<button class="btn btn-outline btn-sm" type="button" data-act="unblock" data-id="${h(s.block_id)}">Reopen</button>`
      : `<button class="btn btn-ghost btn-sm" type="button" data-act="block" data-start="${s.start}" data-end="${s.end}">Close slot</button>`;
    return `<div class="slot-row ${state}">
      <div class="slot-time"><b>${fmtTime(s.start)}</b><small>${fmtTime(s.end)}</small></div>
      <div class="slot-bar"><i style="width:${Math.min(100, pct)}%"></i></div>
      <div class="slot-count"><b>${s.booked}/${s.capacity}</b><small>${s.blocked ? 'closed' : s.free === 0 ? 'full' : s.free + ' free'}</small></div>
      <div class="slot-who">${names || (s.blocked ? `<span class="muted">${h(s.block_reason || 'closed by you')}</span>` : '<span class="muted">— open —</span>')}</div>
      <div class="slot-act">${badge}<div style="margin-top:6px">${toggle}</div></div>
    </div>`;
  }).join('');

  return `${kpis}
    <div class="section-head">
      <div><h2>${fmtDate(State.date, { full: true })}</h2>
        <div class="sub">${totals.slots} slots · ${totals.free} open · ${totals.full} full · slots run every ${step ? '30' : '30'} min</div></div>
    </div>
    <div class="slot-board">${rows}</div>
    <div class="hint" style="margin-top:12px">Customers see this same grid as available or blocked when they book — capacity is respected across bays.</div>`;
}

async function loadServices(silent) {
  return loadCentre(false, silent);
}

function paintServices(d) {
  const svcs = d.services || [];
  const head = `<div class="section-head">
    <div><h2>Services &amp; prices</h2><div class="sub">${svcs.length} service${svcs.length === 1 ? '' : 's'} · customers see these prices before they book</div></div>
    <button class="btn btn-primary btn-sm" data-act="svc-add" type="button">${I.plus}Add service</button>
  </div>`;
  if (!svcs.length) {
    return head + emptyState(I.inbox, 'No services yet',
      'Add your first wash service — name, category, price and duration — so customers can start booking.',
      '<button class="btn btn-primary btn-sm" data-act="svc-add" type="button">Add service</button>');
  }
  const catBadge = { exterior: '<span class="badge">Exterior</span>', interior: '<span class="badge neutral">Interior</span>', full: '<span class="badge success">Full wash</span>' };
  const rows = svcs.map((s) => `<tr data-svc="${h(s.id)}">
      <td><div class="svc-name">${h(s.name)}</div>${s.description ? `<div class="svc-desc">${h(s.description)}</div>` : ''}</td>
      <td>${catBadge[s.category] || `<span class="badge neutral">${h(s.category)}</span>`}</td>
      <td class="num">${s.duration_min} min</td>
      <td><span class="price">${inr(s.price)}</span></td>
      <td>
        <button class="switch" role="switch" aria-checked="${s.active}" aria-label="${h(s.name)} active" data-act="svc-toggle" data-id="${h(s.id)}" type="button"></button>
        <div class="xsmall muted" style="margin-top:3px">${s.active ? 'Listed' : 'Hidden'}</div>
      </td>
      <td class="actions"><span class="row-btns">
        <button class="mini-btn" data-act="svc-edit" data-id="${h(s.id)}" aria-label="Edit ${h(s.name)}" type="button">${I.pencil}</button>
        <button class="mini-btn danger" data-act="svc-del" data-id="${h(s.id)}" aria-label="Delete ${h(s.name)}" type="button">${I.trash}</button>
      </span></td>
    </tr>`).join('');
  return `${head}
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>Service</th><th>Category</th><th>Duration</th><th>Price</th><th>Visible</th><th style="text-align:right">Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="hint" style="margin-top:12px">Turning a service off hides it from new bookings — existing bookings are unaffected. Deleting a service with future bookings archives it instead.</p>`;
}

async function loadProfile(silent) {
  return loadCentre(false, silent);
}

function paintProfile(d) {
  const c = d.centre;
  const off = String(c.weekly_off || '').split(',').map((s) => s.trim()).filter(Boolean);
  const days = DAYS.map((dn) => `<button class="day-btn" type="button" data-act="day" data-day="${dn}" aria-pressed="${off.includes(dn)}">${dn}</button>`).join('');
  return `<div class="split">
    <form class="card card-pad" id="centre-form" novalidate>
      <div class="card-title"><div><h2>Centre details</h2><p>Shown to every customer in the app and on their receipts.</p></div>
        ${c.verified ? `<span class="verified-badge">${I.shield}Verified</span>` : '<span class="verified-badge pending">Unverified</span>'}</div>

      <div class="form-row">
        <div class="field"><label for="c-name">Centre name</label>
          <input class="input" id="c-name" name="name" value="${h(c.name)}" maxlength="80" required></div>
        <div class="field"><label for="c-phone">Phone</label>
          <input class="input" id="c-phone" name="phone" type="tel" maxlength="15" value="${h(c.phone || '')}" placeholder="Contact number"></div>
      </div>

      <div class="field"><label for="c-tagline">Tagline</label>
        <input class="input" id="c-tagline" name="tagline" maxlength="120" value="${h(c.tagline || '')}" placeholder="One line customers see on your card">
        <div class="hint">Keep it short — it appears under your name in search results.</div></div>

      <div class="field"><label for="c-address">Address</label>
        <textarea class="textarea" id="c-address" name="address" rows="2" maxlength="240">${h(c.address || '')}</textarea></div>

      <div class="form-row">
        <div class="field"><label for="c-open">Opens at</label>
          <input class="input" id="c-open" name="hours_open" type="time" value="${h(c.hours_open)}" required></div>
        <div class="field"><label for="c-close">Closes at</label>
          <input class="input" id="c-close" name="hours_close" type="time" value="${h(c.hours_close)}" required></div>
      </div>

      <div class="field"><label>Weekly off days</label>
        <div class="days" id="off-days">${days}</div>
        <div class="hint">Selected days are marked closed — bookings are blocked automatically.</div></div>

      <div class="field"><label for="c-cap">Washing bays (capacity)</label>
        <div class="bays">
          <button class="step" type="button" data-act="bay" data-delta="-1" aria-label="Decrease capacity">−</button>
          <input class="input num" id="c-cap" name="capacity" type="number" min="1" max="20" value="${c.capacity}">
          <button class="step" type="button" data-act="bay" data-delta="1" aria-label="Increase capacity">+</button>
          <span class="hint" style="margin:0">1–20 bays</span>
        </div></div>

      <div class="field">
        <label>Centre photos</label>
        <div class="photo-grid" id="photo-grid">
          ${(d.centre.photos || []).map((p, i) => `
            <div class="photo-tile${i === 0 ? ' cover' : ''}" data-url="${h(p)}">
              <img src="${h(p)}" alt="Centre photo ${i + 1}" loading="lazy">
              ${i === 0 ? '<span class="photo-tag">Cover</span>' : ''}
              <button class="photo-del" type="button" data-act="photo-del" data-url="${h(p)}" aria-label="Remove photo">✕</button>
            </div>`).join('')}
          ${(d.centre.photos || []).length < 8 ? `
          <label class="photo-tile add" title="Add a photo">
            <input type="file" accept="image/*" multiple id="photo-input" style="display:none">
            <span class="ph-plus">+</span><span class="ph-lbl">Add photo</span>
          </label>` : ''}
        </div>
        <div class="hint">${(d.centre.photos || []).length < 2
          ? '<b style="color:var(--warn)">Add at least 2 photos</b> — customers use them to recognise the shop and find the entrance.'
          : 'The first photo is the cover customers see; the rest appear as a strip on your shop page.'}</div>
      </div>

      <div class="field approval-field">
        <label class="switch-row" for="c-approval">
          <span class="switch">
            <input type="checkbox" id="c-approval" ${c.approval_mode ? 'checked' : ''}>
            <i></i>
          </span>
          <span class="switch-copy">
            <b>Ask me before accepting each booking</b>
            <em>${c.approval_mode ? 'On — paid requests wait in your inbox until you accept.' : 'Off — paid bookings are confirmed instantly and land in your queue.'}</em>
          </span>
        </label>
        <div class="hint">Turn this on when your bays fill unpredictably. You can decline a request and the customer gets a full refund automatically.</div>
      </div>

      <div class="field-err hide" id="c-err" role="alert"></div>
      <div class="modal-actions" style="margin-top:8px">
        <button class="btn btn-primary" id="c-save" type="submit">${I.tick}Save changes</button>
      </div>
    </form>

    <div class="stack-16">
      <div class="card card-pad">
        <div class="card-title"><div><h2>Public listing</h2><p>Live state of your centre page.</p></div>
          ${c.open_now ? '<span class="badge success"><span class="dot"></span>Open now</span>' : '<span class="badge neutral"><span class="dot"></span>Closed</span>'}</div>
        <div class="info-list">
          <div class="info-row"><span class="k">Rating</span><span class="v">${stars(c.rating)} ${h(String(c.rating))} <span class="muted">(${c.review_count})</span></span></div>
          <div class="info-row"><span class="k">Hours</span><span class="v">${fmtTime(c.hours_open)} – ${fmtTime(c.hours_close)}</span></div>
          <div class="info-row"><span class="k">Weekly off</span><span class="v">${off.length ? h(off.join(', ')) : 'Open all days'}</span></div>
          <div class="info-row"><span class="k">Capacity</span><span class="v">${c.capacity} bay${c.capacity === 1 ? '' : 's'}</span></div>
          <div class="info-row"><span class="k">Starting price</span><span class="v">${inr(c.min_price)}</span></div>
          <div class="info-row"><span class="k">Phone</span><span class="v">${h(c.phone || '—')}</span></div>
          <div class="info-row"><span class="k">Status</span><span class="v" style="text-transform:capitalize">${h(c.status)}</span></div>
        </div>
      </div>
      <div class="card card-pad">
        <div class="card-title"><div><h2>Address</h2><p>Where customers are sent for pickup.</p></div></div>
        <div class="row gap-10" style="align-items:flex-start;color:var(--ink-2);font-size:14px;line-height:1.6">
          <span class="stat-ico">${I.pin}</span><span>${h(c.address)}${c.area ? `<br><span class="muted small">${h([c.area, c.city, c.pincode].filter(Boolean).join(' · '))}</span>` : ''}</span>
        </div>
      </div>
    </div>
  </div>`;
}

async function loadReviews(silent) {
  return loadCentre(false, silent);
}

function paintReviews(d) {
  const reviews = d.reviews || [];
  const dist = [5, 4, 3, 2, 1].map((n) => ({ n, c: reviews.filter((r) => Number(r.rating) === n).length }));
  const total = reviews.length || 1;
  const summary = `<div class="card card-pad" style="margin-bottom:18px">
    <div class="rev-summary">
      <div class="rev-big">
        <div class="num-big">${h(String(d.centre.rating))}</div>
        <div>${stars(d.centre.rating, 17)}</div>
        <div class="muted">${d.centre.review_count} review${d.centre.review_count === 1 ? '' : 's'} lifetime</div>
      </div>
      <div class="rev-bars">${dist.map((x) => `<div class="rev-bar">
        <span class="t">${x.n} star</span>
        <span class="progress-track"><span class="progress-fill" style="width:${Math.round((x.c / total) * 100)}%"></span></span>
        <span class="c">${x.c}</span></div>`).join('')}</div>
    </div>
  </div>`;

  if (!reviews.length) {
    return summary + emptyState(I.inbox, 'No reviews yet',
      'Reviews appear here after customers finish a wash and rate it in the app.');
  }
  const cards = reviews.map((r) => `<article class="review">
    <div class="review-head">
      <span class="avatar">${h(String(r.user_name || '?').trim().charAt(0).toUpperCase())}</span>
      <span><span class="rn">${h(r.user_name || 'Customer')}</span><br><span class="rt">${relTime(r.created_at)}</span></span>
      <span class="spacer"></span>${stars(r.rating)}
    </div>
    ${r.comment ? `<p>${h(r.comment)}</p>` : '<p class="muted">No comment left.</p>'}
  </article>`).join('');
  return `${summary}<div class="stack-12">${cards}</div>`;
}

async function loadEarningsPage(silent) {
  const [earn, centre] = await Promise.all([loadEarningsData(false, silent), loadCentre(false, silent)]);
  return { earn, centre };
}

function shortInr(n) {
  const v = Number(n || 0);
  if (v >= 1000) return '₹' + (v / 1000).toFixed(v % 1000 === 0 ? 0 : 1) + 'k';
  return '₹' + v;
}

function paintEarnings(p) {
  const days = p.earn.days || [];
  const total14 = days.reduce((s, d) => s + Number(d.revenue || 0), 0);
  const payCount = days.reduce((s, d) => s + Number(d.payments || 0), 0);
  const todayRev = (days.find((d) => d.date === todayStr()) || {}).revenue || 0;
  const best = days.reduce((b, d) => (Number(d.revenue) > Number(b.revenue) ? d : b), days[0] || { revenue: 0 });
  const max = Math.max(1, ...days.map((d) => Number(d.revenue || 0)));

  const cols = days.map((d) => {
    const val = Number(d.revenue || 0);
    const pct = val > 0 ? Math.max(5, Math.round((val / max) * 100)) : 3;
    const isToday = d.date === todayStr();
    const dd = d.date.slice(8);
    const mm = d.date.slice(5, 7);
    return `<div class="bar-col${isToday ? ' hi' : ''}" title="${h(fmtDate(d.date, { full: true }))} — ${inr(val)} from ${d.payments} payment${d.payments === 1 ? '' : 's'}">
      <div class="bar-val">${val ? shortInr(val) : '–'}</div>
      <div class="bar${val ? '' : ' zero'}" style="height:${pct}%"></div>
    </div>`;
  }).join('');
  const labels = days.map((d) => `<span class="${d.date === todayStr() ? 'today' : ''}">${d.date.slice(8)}<i>${d.date.slice(5, 7)}</i></span>`).join('');

  const rows = [...days].reverse().map((d) => `<tr>
      <td class="num">${fmtDate(d.date, { full: true })}</td>
      <td class="num">${inr(d.revenue)}</td>
      <td class="num">${d.payments}</td>
    </tr>`).join('');

  return `<div class="kpis">
    ${kpiCard({ label: 'Lifetime earnings', value: inr(p.centre.lifetime_earnings), sub: 'all paid bookings', icon: I.rupee, acc: 'deep', sm: true })}
    ${kpiCard({ label: 'Last 14 days', value: inr(total14), sub: `${payCount} payment${payCount === 1 ? '' : 's'}`, icon: I.today, acc: 'brand', sm: true })}
    ${kpiCard({ label: 'Today', value: inr(todayRev), sub: 'collected so far', icon: I.check, acc: 'success', sm: true })}
    ${kpiCard({ label: 'Best day', value: best && best.revenue ? inr(best.revenue) : '₹0', sub: best && best.date ? fmtDate(best.date) : '—', icon: I.spin, acc: 'warn', sm: true })}
  </div>

  <div class="card chart-card">
    <div class="card-title"><div><h2>Daily revenue</h2><p>Last 14 days · paid bookings only · ${inr(total14)} total</p></div>
      <span class="badge">${days.length} days</span></div>
    <div class="chart" role="img" aria-label="Bar chart of daily revenue for the last 14 days">${cols}</div>
    <div class="chart-x">${labels}</div>
  </div>

  <div class="section-head" style="margin-top:24px"><div><h2>Day by day</h2><div class="sub">Every rupee, dated</div></div></div>
  <div class="table-wrap"><table class="tbl">
    <thead><tr><th>Date</th><th>Revenue</th><th>Payments</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

const VIEWS = {
  shop: { title: 'Shop', withDate: false, load: loadShop, paint: paintShop },
  today: { title: 'Today', withDate: true, load: loadToday, paint: paintToday },
  bookings: { title: 'Bookings', withDate: true, load: loadBookings, paint: paintBookings },
  slots: { title: 'Slot board', withDate: true, load: loadSlots, paint: paintSlots },
  services: { title: 'Services & prices', withDate: false, load: loadServices, paint: paintServices },
  profile: { title: 'Centre profile', withDate: false, load: loadProfile, paint: paintProfile },
  team: { title: 'Team', withDate: false, load: loadTeam, paint: paintTeam },
  reviews: { title: 'Reviews', withDate: false, load: loadReviews, paint: paintReviews },
  earnings: { title: 'Earnings', withDate: false, load: loadEarningsPage, paint: paintEarnings },
};

/* ---------------- router / chrome ---------------- */
async function renderView({ refresh = false } = {}) {
  const view = VIEWS[State.view];
  if (!view) return;
  const tok = ++State.token;
  const host = $('#view');
  if (!refresh) host.innerHTML = skeletonFor(State.view);
  try {
    // loads run silent: initial failures paint an inline error state, refreshes raise one toast
    const data = await view.load(true);
    if (tok !== State.token) return;
    host.innerHTML = view.paint(data);
    State.updatedAt = Date.now();
    updateChrome();
    if (State.centre && State.centre.status !== 'active') injectPublishBanner(host);
  } catch (e) {
    if (tok !== State.token || (e && e.status === 401)) return;
    if (!refresh) host.innerHTML = errorState(e || { message: 'Unexpected error' });
    else Toast.show('Refresh failed', (e && e.message) || 'Could not reload data', 'error');
  }
}

function updateChrome() {
  const v = VIEWS[State.view];
  $('#page-title').textContent = v.title;
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.route === State.view));
  const sub = [];
  if (v.withDate) sub.push(fmtDate(State.date, { full: true }) + (State.date === todayStr() ? ' (today)' : ''));
  if (State.updatedAt) sub.push('updated ' + relTime(State.updatedAt));
  $('#page-sub').textContent = sub.join(' · ');
  renderTopActions(v);
}

function renderTopActions(v) {
  const host = $('#top-actions');
  if (!v.withDate) { host.innerHTML = ''; host.dataset.bound = ''; return; }
  const key = State.view + '|' + State.date;
  if (host.dataset.mode === 'date' && host.dataset.bound === key) {
    const inp = $('#date-input', host);
    if (inp && inp.value !== State.date) inp.value = State.date;
    return;
  }
  host.dataset.mode = 'date';
  host.dataset.bound = key;
  host.innerHTML = `<span class="date-nav">
      <button type="button" data-act="date" data-delta="-1" aria-label="Previous day">${I.chevL}</button>
      <button type="button" data-act="date" data-delta="1" aria-label="Next day">${I.chevR}</button>
    </span>
    <label class="date-pill">${I.cal}<input type="date" id="date-input" value="${State.date}" aria-label="Pick a date"></label>
    ${State.date !== todayStr() ? '<button class="btn btn-ghost btn-sm" data-act="jump-today" type="button">Today</button>' : ''}`;
}

function syncCentreChrome() {
  if (!State.centre) return;
  $('#centre-state').innerHTML = State.centre.open_now
    ? '<span class="badge success"><span class="dot"></span>Open</span>'
    : '<span class="badge neutral"><span class="dot"></span>Closed</span>';
  $('#side-centre').textContent = State.centre.name;
}

function route(opts = {}) {
  if (!App.user) return;
  const key = (location.hash.replace(/^#\/?/, '') || 'shop').split('?')[0];
  State.view = VIEWS[key] ? key : 'shop';
  if (location.hash !== '#/' + State.view) history.replaceState(null, '', '#/' + State.view);
  renderView(opts);
  closeSidebar();
}

function refreshView() { return renderView({ refresh: true }); }

/* ---------------- actions ---------------- */
async function advanceStage(id, stage, btn) {
  const card = btn ? btn.closest('.bkg') : null;
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Updating…'; }
  if (card) card.style.pointerEvents = 'none';
  try {
    const r = await api(`/api/staff/bookings/${id}/stage`, { method: 'POST', body: { stage } });
    const labels = {
      exterior: 'Exterior wash started', interior: 'Interior cleaning started',
      drying: 'Drying & finishing started', completed: 'Wash completed',
    };
    Toast.show('Stage updated', `${r.booking.code} — ${labels[stage] || stage}`, 'success');
    Modal.close();
    await refreshView();
  } catch {
    if (card) card.style.pointerEvents = '';
    await renderView({ refresh: true });
  }
}

async function markNoShow(id) {
  const ok = await confirmDialog({
    title: 'Mark as no-show?',
    body: 'The customer will be notified and this slot will be released from the queue. This cannot be undone from this console.',
    confirmLabel: 'Mark no-show',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/api/staff/bookings/${id}/no-show`, { method: 'POST' });
    Toast.show('Marked no-show', 'The booking has been pulled out of the queue.', 'success');
    Modal.close();
    await refreshView();
  } catch { /* toast handled by api() */ }
}

function findBooking(id) {
  const ov = State.lastDay;
  if (ov) {
    const hit = ov.bookings.find((b) => b.id === id);
    if (hit) return hit;
  }
  return null;
}

function detailModal(id) {
  const b = findBooking(id);
  if (!b) { Toast.show('Booking', 'Refresh the page to view this booking.', 'error'); return; }
  const live = b.status === 'confirmed' || b.status === 'in_progress';
  const nx = NEXT_STAGE[b.stage] || NEXT_STAGE.queued;
  const veh = [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ');
  const tl = [
    { cls: 'ok', t: 'Booked slot', s: `${fmtDate(b.date, { full: true })} · ${fmtTime(b.slot_start)} – ${fmtTime(b.slot_end)}` },
    b.queue_pos
      ? { cls: b.stage === 'queued' && b.status !== 'in_progress' ? 'on' : 'ok', t: `Queue position #${b.queue_pos}`, s: b.eta_at ? `Estimated finish ${etaText(b.eta_at)}` : 'In the queue' }
      : { cls: '', t: 'Not in an active queue', s: b.status === 'no_show' ? 'Customer did not arrive' : 'No queue position assigned' },
    b.started_at
      ? { cls: 'ok', t: 'Wash started', s: relTime(b.started_at) }
      : { cls: '', t: 'Wash not started', s: 'Press the advance button to begin.' },
    b.completed_at
      ? { cls: 'ok', t: 'Completed', s: relTime(b.completed_at) }
      : { cls: '', t: 'Completion pending', s: b.status === 'no_show' ? '—' : 'Marked when the final stage is done' },
  ];
  const field = (k, v) => `<div class="info-row"><span class="k">${k}</span><span class="v">${v}</span></div>`;

  Modal.open(`
    <div class="modal-title">
      <div><div class="eyebrow">Booking ${h(b.code)}</div>
        <h3 id="modal-heading" style="margin-top:4px">${h(b.vehicle.reg_no || 'Booking')} ${veh ? `· ${h(veh)}` : ''}</h3></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${I.x}</button>
    </div>
    <div class="row gap-8 wrap" style="margin-bottom:14px">${stageChip(b)}${b.queue_pos ? `<span class="badge dark">#${b.queue_pos}</span>` : ''}<span class="badge">${inr(b.amount)}</span></div>
    ${railHtml(b)}
    <hr class="divider">
    <div class="detail-grid">
      <div class="info-list">
        ${field('Customer', `${h(b.customer.name)}`)}
        ${field('Phone', `<a href="tel:${h(b.customer.phone)}">${h(b.customer.phone)}</a>`)}
        ${field('Service', `${h(b.service.name)} · ${b.service.duration_min} min`)}
        ${field('Slot', `${fmtTime(b.slot_start)} – ${fmtTime(b.slot_end)}`)}
      </div>
      <div class="info-list">
        ${field('Status', stageChip(b))}
        ${field('Stage', h((STAGES.find((s) => s.key === b.stage) || { label: '—' }).label))}
        ${field('Amount', inr(b.amount))}
        ${field('ETA', etaText(b.eta_at))}
      </div>
    </div>
    ${b.notes ? `<div class="bkg-notes" style="margin-top:14px">${h(b.notes)}</div>` : ''}
    <hr class="divider">
    <div class="timeline">${tl.map((x) => `<div class="tl-item ${x.cls}"><div class="tl-mark"><span class="tl-dot"></span><span class="tl-line"></span></div>
      <div class="tl-txt"><b>${h(x.t)}</b><small>${h(x.s)}</small></div></div>`).join('')}</div>
    ${live ? `<div class="modal-actions">
        <button class="btn btn-primary" id="d-adv" type="button">${nx.stage === 'completed' ? I.tick : I.play}${nx.label}</button>
        <button class="btn btn-soft-danger" id="d-ns" type="button">No-show</button>
      </div>` : `<div class="modal-actions"><button class="btn btn-outline" data-close type="button">Close</button></div>`}
  `, {
    wide: true,
    onOpen() {
      const adv = $('#d-adv');
      if (adv) adv.addEventListener('click', () => advanceStage(b.id, nx.stage, adv));
      const ns = $('#d-ns');
      if (ns) ns.addEventListener('click', () => markNoShow(b.id));
    },
  });
}

function serviceModal(svc) {
  const editing = !!svc;
  const s = svc || { name: '', category: 'exterior', description: '', price: '', duration_min: 30, active: true };
  Modal.open(`
    <div class="modal-title">
      <div><div class="eyebrow">${editing ? 'Edit service' : 'New service'}</div>
        <h3 id="modal-heading" style="margin-top:4px">${editing ? h(s.name) : 'Add a wash service'}</h3></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${I.x}</button>
    </div>
    <form id="svc-form" novalidate>
      <div class="field"><label for="s-name">Service name</label>
        <input class="input" id="s-name" name="name" value="${h(s.name)}" maxlength="70" placeholder="e.g. Premium Foam Wash" data-autofocus required></div>
      <div class="form-row">
        <div class="field"><label for="s-cat">Category</label>
          <select class="select" id="s-cat" name="category">
            <option value="exterior"${s.category === 'exterior' ? ' selected' : ''}>Exterior</option>
            <option value="interior"${s.category === 'interior' ? ' selected' : ''}>Interior</option>
            <option value="full"${s.category === 'full' ? ' selected' : ''}>Full wash</option>
          </select></div>
        <div class="field"><label for="s-price">Price (₹)</label>
          <input class="input num" id="s-price" name="price" type="number" min="1" max="100000" value="${s.price}" placeholder="450" required></div>
      </div>
      <div class="field"><label for="s-dur">Duration (minutes)</label>
        <input class="input num" id="s-dur" name="duration_min" type="number" min="10" max="240" step="5" value="${s.duration_min}" required>
        <div class="hint">Between 10 and 240 minutes — this drives slot availability.</div></div>
      <div class="field"><label for="s-desc">Description</label>
        <textarea class="textarea" id="s-desc" name="description" rows="2" maxlength="200" placeholder="What’s included?">${h(s.description || '')}</textarea></div>
      <div class="field-err hide" id="s-err" role="alert"></div>
      <div class="modal-actions">
        <button class="btn btn-outline" data-close type="button">Cancel</button>
        <button class="btn btn-primary" id="s-save" type="submit">${editing ? 'Save changes' : 'Add service'}</button>
      </div>
    </form>
  `, {
    onOpen(host) {
      $('#svc-form', host).addEventListener('submit', (e) => { e.preventDefault(); saveService(svc); });
    },
  });
}

function fieldError(sel, msg) {
  const box = $('#s-err');
  box.textContent = msg;
  box.classList.toggle('hide', !msg);
  const inp = $(sel);
  if (inp) inp.classList.toggle('err', !!msg);
}

async function saveService(svc) {
  const name = $('#s-name').value.trim();
  const category = $('#s-cat').value;
  const price = Number($('#s-price').value);
  const duration_min = Number($('#s-dur').value);
  const description = $('#s-desc').value.trim();
  if (!name) return fieldError('#s-name', 'Give the service a name customers will understand.');
  if (!(price > 0)) return fieldError('#s-price', 'Price must be greater than ₹0.');
  if (!(duration_min >= 10 && duration_min <= 240)) return fieldError('#s-dur', 'Duration must be between 10 and 240 minutes.');
  fieldError('#s-name', '');
  const btn = $('#s-save');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner sm"></span> Saving…';
  const payload = { name, category, price, duration_min, description };
  try {
    if (svc) await api('/api/staff/services/' + svc.id, { method: 'PATCH', body: payload });
    else await api('/api/staff/services', { method: 'POST', body: payload });
    Toast.show(svc ? 'Service updated' : 'Service added', `${name} · ${inr(price)}`, 'success');
    Modal.close();
    State.centreData = null;
    await refreshView();
  } catch {
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

async function toggleService(id, btn) {
  const data = State.centreData || { services: [] };
  const svc = (data.services || []).find((x) => x.id === id);
  if (!svc) return;
  const next = !svc.active;
  btn.setAttribute('aria-disabled', 'true');
  try {
    await api('/api/staff/services/' + id, { method: 'PATCH', body: { active: next } });
    Toast.show(next ? 'Service is live' : 'Service hidden', `${svc.name} is now ${next ? 'bookable' : 'hidden from new bookings'}.`, 'success');
    State.centreData = null;
    await refreshView();
  } catch {
    btn.setAttribute('aria-disabled', 'false');
  }
}

async function deleteService(id) {
  const svc = ((State.centreData || {}).services || []).find((x) => x.id === id);
  if (!svc) return;
  const ok = await confirmDialog({
    title: 'Delete this service?',
    body: `Customers will no longer be able to book <b>${h(svc.name)}</b> (${inr(svc.price)}). If future bookings already use it, the service is archived instead so those bookings stay intact.`,
    confirmLabel: 'Delete service',
    danger: true,
  });
  if (!ok) return;
  try {
    const r = await api('/api/staff/services/' + id, { method: 'DELETE' });
    Toast.show(r.archived ? 'Service archived' : 'Service deleted',
      r.archived ? `${svc.name} still has future bookings, so it was hidden instead of deleted.` : `${svc.name} has been removed.`, 'success');
    State.centreData = null;
    await refreshView();
  } catch { /* toast handled */ }
}

async function moveBooking(id) {
  const list = await api('/api/staff/bookings?date=' + State.date, { silent: true });
  const b = (list.bookings || []).find((x) => x.id === id);
  if (!b) return Toast.show('Booking not found', 'Refresh and try again', 'error');

  const renderOptions = (slots, closed) => closed
    ? '<option disabled>Closed that day</option>'
    : (slots || []).map((s) => `<option value="${s.start}" ${s.free === 0 ? 'disabled' : ''}>${fmtTime(s.start)} — ${s.free === 0 ? 'full' : s.free + ' bay free'}</option>`).join('');

  const day = await api('/api/staff/slots?date=' + State.date, { silent: true });

  Modal.open(`
    <div class="modal-title">
      <div><div class="eyebrow">Move / postpone</div>
        <h3 id="modal-heading" style="margin-top:4px">${h(b.code)} · ${h(b.vehicle.reg_no)}</h3></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${I.x}</button>
    </div>
    <p class="small muted" style="margin-bottom:14px">${h(b.customer.name)} · ${h(b.service.name)} — the customer is notified automatically.</p>
    <div class="form-row">
      <div class="field"><label for="mv-date">New date</label>
        <input class="input" type="date" id="mv-date" value="${State.date}" min="${todayStr()}"></div>
      <div class="field"><label for="mv-time">New time</label>
        <select class="select" id="mv-time">${renderOptions(day.slots, day.closed)}</select></div>
    </div>
    <div class="field"><label for="mv-reason">Reason (optional)</label>
      <input class="input" id="mv-reason" maxlength="120" placeholder="e.g. bay under repair, running late"></div>
    <div class="form-err hide" id="mv-err"></div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close type="button">Cancel</button>
      <button class="btn btn-primary" id="mv-save" type="button">${I.tick}Move booking</button>
    </div>`, {
    onOpen: (host) => {
      const dateEl = host.querySelector('#mv-date');
      dateEl.addEventListener('change', async () => {
        const s = await api('/api/staff/slots?date=' + dateEl.value, { silent: true });
        const sel = host.querySelector('#mv-time');
        sel.innerHTML = renderOptions(s.slots, s.closed);
      });
      host.querySelector('#mv-save').addEventListener('click', async () => {
        const date = dateEl.value;
        const slot_start = host.querySelector('#mv-time').value;
        const reason = host.querySelector('#mv-reason').value.trim();
        const err = host.querySelector('#mv-err');
        const btn = host.querySelector('#mv-save');
        err.classList.add('hide');
        if (!slot_start) { err.textContent = 'Pick a time that has a free bay.'; err.classList.remove('hide'); return; }
        btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Moving…';
        try {
          await api(`/api/staff/bookings/${id}/reschedule`, { method: 'POST', body: { date, slot_start, reason } });
          Modal.close();
          Toast.show('Booking moved', `${fmtDate(date, { full: true })} at ${fmtTime(slot_start)} — customer notified.`, 'success');
          await refreshView();
        } catch (e) {
          btn.disabled = false; btn.innerHTML = I.tick + 'Move booking';
          err.textContent = (e && e.message) || 'Could not move the booking';
          err.classList.remove('hide');
        }
      });
    },
  });
}

function blockSlot(start, end) {
  Modal.open(`
    <div class="modal-title">
      <div><div class="eyebrow">Close a slot</div><h3 id="modal-heading" style="margin-top:4px">${fmtTime(start)} – ${fmtTime(end)}</h3></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${I.x}</button>
    </div>
    <p class="small muted" style="margin-bottom:14px">Customers stop seeing this slot as bookable the moment you save.</p>
    <div class="field"><label for="blk-reason">Reason (shown to customers)</label>
      <input class="input" id="blk-reason" maxlength="100" placeholder="e.g. bay under repair, staff shortage"></div>
    <div class="form-err hide" id="blk-err"></div>
    <div class="modal-actions">
      <button class="btn btn-ghost" data-close type="button">Cancel</button>
      <button class="btn btn-primary" id="blk-save" type="button">${I.tick}Close this slot</button>
    </div>`, {
    onOpen: (host) => {
      host.querySelector('#blk-save').addEventListener('click', async () => {
        const reason = host.querySelector('#blk-reason').value.trim();
        const err = host.querySelector('#blk-err');
        const btn = host.querySelector('#blk-save');
        btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Saving…';
        try {
          await api('/api/staff/slots/block', { method: 'POST', body: { date: State.date, start_time: start, end_time: end, reason } });
          Modal.close();
          Toast.show('Slot closed', 'Customers can no longer book that time.', 'success');
          await refreshView();
        } catch (e) {
          btn.disabled = false; btn.innerHTML = I.tick + 'Close this slot';
          err.textContent = (e && e.message) || 'Could not close the slot';
          err.classList.remove('hide');
        }
      });
    },
  });
}

async function unblockSlot(id) {
  try {
    await api('/api/staff/slots/block/' + id, { method: 'DELETE' });
    Toast.show('Slot reopened', 'It is bookable again for customers.', 'success');
    await refreshView();
  } catch (e) {
    Toast.show('Could not reopen', (e && e.message) || 'Try again', 'error');
  }
}

async function addWorker() {
  const name = document.getElementById('w-name').value.trim();
  const phone = document.getElementById('w-phone').value.replace(/\D/g, '');
  const role = document.getElementById('w-role').value;
  const err = document.getElementById('w-err');
  const btn = document.getElementById('w-save');
  err.classList.add('hide');
  if (name.length < 2) { err.textContent = 'Enter the worker’s name.'; err.classList.remove('hide'); return; }
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Adding…';
  try {
    await api('/api/staff/workers', { method: 'POST', body: { name, phone, role } });
    Toast.show('Added to the team', `${name} can now be assigned to bookings.`, 'success');
    await refreshView();
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Add to team';
    err.textContent = (e && e.message) || 'Could not add the worker';
    err.classList.remove('hide');
  }
}

async function removeWorker(id) {
  try {
    await api('/api/staff/workers/' + id, { method: 'DELETE' });
    Toast.show('Removed from the team', 'Past bookings keep their history.', 'success');
    await refreshView();
  } catch (e) {
    Toast.show('Could not remove', (e && e.message) || 'Try again', 'error');
  }
}

async function decideRequest(id, kind, el) {
  const card = el.closest('.req-card');
  let reason = '';
  if (kind === 'decline') {
    reason = (prompt('Why declining? The customer sees this and is refunded in full.') || '').trim();
    if (reason === null) return;
  }
  el.disabled = true;
  el.innerHTML = '<span class="spinner sm"></span>';
  try {
    const r = await api(`/api/staff/bookings/${id}/${kind}`, { method: 'POST', body: kind === 'decline' ? { reason } : {} });
    if (kind === 'accept') {
      Toast.show('Request accepted', 'The car is now in your queue and the customer is notified.', 'success');
    } else {
      Toast.show('Request declined', `Customer notified${r.refunded ? ` · ₹${r.refunded} refunded in full` : ''}.`, 'success');
    }
    await refreshView();
  } catch (e) {
    el.disabled = false;
    el.innerHTML = kind === 'accept' ? I.check + 'Accept' : 'Decline';
    Toast.show('Could not update', (e && e.message) || 'Try again', 'error');
  }
}

async function uploadPhotos(input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  const grid = document.getElementById('photo-grid');
  if (grid) grid.classList.add('busy');
  for (const file of files) {
    try {
      const data = await resizeImage(file, 1400, 0.82);
      await api('/api/staff/photos', { method: 'POST', body: { data } });
      Toast.show('Photo added', 'Customers will see it on your centre page.', 'success');
    } catch (e) {
      Toast.show('Upload failed', (e && e.message) || 'Try a smaller JPG or PNG', 'error');
    }
  }
  State.centreData = null;
  await refreshView();
}

function resizeImage(file, maxSide, quality) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(file.type)) return reject(new Error('That file is not an image'));
    if (file.size > 8 * 1024 * 1024) return reject(new Error('Image is larger than 8 MB'));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image')); };
    img.src = url;
  });
}

async function deletePhoto(btn, url) {
  btn.disabled = true;
  try {
    await api('/api/staff/photos', { method: 'DELETE', body: { url } });
    State.centreData = null;
    await refreshView();
    Toast.show('Photo removed', '', 'success');
  } catch (e) {
    btn.disabled = false;
    Toast.show('Could not remove', (e && e.message) || 'Try again', 'error');
  }
}

async function saveCentre() {
  const err = $('#c-err');
  const show = (m) => { err.textContent = m; err.classList.toggle('hide', !m); };
  // NB: read by id — form.name would return the form's own name attribute, not the input
  const name = $('#c-name').value.trim();
  const phoneDigits = $('#c-phone').value.replace(/\D/g, '');
  const hours_open = $('#c-open').value;
  const hours_close = $('#c-close').value;
  const capacity = Number($('#c-cap').value);
  if (!name) return show('Centre name cannot be empty.');
  if (phoneDigits && !/^[6-9]\d{9}$/.test(phoneDigits)) {
    return show('Enter a valid 10-digit Indian mobile number, or leave the field empty.');
  }
  if (!hours_open || !hours_close) return show('Set both opening and closing hours.');
  if (!(capacity >= 1 && capacity <= 20)) return show('Capacity must be between 1 and 20 bays.');
  show('');
  const off = $$('#off-days .day-btn').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.day);
  const btn = $('#c-save');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner sm"></span> Saving…';
  try {
    const r = await api('/api/staff/centre', {
      method: 'PUT',
      body: {
        name, hours_open, hours_close, capacity,
        phone: phoneDigits || $('#c-phone').value.trim(),
        tagline: $('#c-tagline').value.trim(),
        address: $('#c-address').value.trim(),
        weekly_off: off.join(','),
        approval_mode: $('#c-approval') && $('#c-approval').checked ? 1 : 0,
      },
    });
    State.centre = r.centre;
    if (State.centreData) State.centreData.centre = r.centre;
    syncCentreChrome();
    Toast.show('Centre updated', 'Your listing, hours and booking rules are saved.', 'success');
    await refreshView();
  } catch {
    btn.disabled = false;
    btn.innerHTML = I.tick + 'Save changes';
  }
}

/* ---------------- auth ---------------- */
function showAuth(message) {
  $('#console').classList.add('hide');
  $('#auth').classList.remove('hide');
  Live.disconnect();
  setAuthError(message || '');
  setTimeout(() => { const p = $('#lg-phone'); if (p && !p.value) p.focus(); }, 60);
}

function showConsole() {
  $('#auth').classList.add('hide');
  $('#console').classList.remove('hide');
  const u = App.user || {};
  $('#side-user-name').textContent = u.name || 'Staff';
  $('#side-user-role').textContent = (u.role || 'staff') + (u.phone ? ' · ' + u.phone : '');
  $('#side-avatar').textContent = String(u.name || 'W').trim().charAt(0).toUpperCase();
  Live.connect();
  // phones open on Shop mode (one big button per car); a desk opens on the full board
  if (!location.hash) history.replaceState(null, '', window.innerWidth < 900 ? '#/shop' : '#/today');
  route();
}

function setAuthError(msg) {
  const el = $('#lg-error');
  el.textContent = msg || '';
  el.classList.toggle('hide', !msg);
}

let authMode = 'password';
let otpSent = false;

function setAuthMode(mode) {
  authMode = mode;
  otpSent = false;
  $$('.seg-btn').forEach((b) => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  $('#grp-password').classList.toggle('hide', mode !== 'password');
  $('#grp-otp').classList.toggle('hide', mode !== 'otp');
  $('#lg-send').classList.toggle('hide', mode !== 'otp');
  $('#lg-submit').textContent = mode === 'otp' ? 'Verify & sign in' : 'Sign in';
  $('#lg-code').closest('.field').classList.toggle('hide', !otpSent);
  $('#otp-dev').classList.add('hide');
  setAuthError('');
}

async function handleSession(token, user) {
  if (!user || !['staff', 'admin'].includes(user.role)) {
    App.clearSession();
    setAuthError('That account is not a washing-centre staff account. Sign in with the number linked to your centre.');
    return false;
  }
  App.setSession(token, user);
  showConsole();
  return true;
}

function validPhone() {
  const p = $('#lg-phone').value.trim();
  if (!/^[6-9]\d{9}$/.test(p)) {
    setAuthError('Enter a valid 10-digit Indian mobile number.');
    return null;
  }
  return p;
}

function wireAuth() {
  $$('.seg-btn').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.mode)));
  $('#demo-fill').addEventListener('click', () => {
    setAuthMode('password');
    $('#lg-phone').value = '9700000000';
    $('#lg-pass').value = 'centre@123';
    setAuthError('');
    $('#lg-submit').focus();
  });

  $('#lg-send').addEventListener('click', async () => {
    const phone = validPhone();
    if (!phone) return;
    const btn = $('#lg-send');
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner sm"></span> Sending…';
    try {
      const r = await api('/api/auth/send-otp', { method: 'POST', body: { phone }, sessionless: true });
      otpSent = true;
      $('#grp-otp').classList.remove('hide');
      $('#lg-code').closest('.field').classList.remove('hide');
      if (r.dev_otp) {
        const dev = $('#otp-dev');
        dev.textContent = 'Dev server OTP: ' + r.dev_otp;
        dev.classList.remove('hide');
      }
      setAuthError('');
      $('#lg-code').focus();
      Toast.show('OTP sent', 'Enter the 6-digit code sent to ' + phone + '.', 'success');
    } catch (e) {
      setAuthError(e.message || 'Could not send the OTP.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Send OTP';
    }
  });

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = validPhone();
    if (!phone) return;
    const btn = $('#lg-submit');
    btn.disabled = true;
    const label = btn.textContent;
    btn.innerHTML = '<span class="spinner sm"></span> Signing in…';
    try {
      if (authMode === 'password') {
        const password = $('#lg-pass').value;
        if (!password) { setAuthError('Enter your password.'); return; }
        const r = await api('/api/auth/login', { method: 'POST', body: { phone, password }, silent: true, sessionless: true });
        await handleSession(r.token, r.user);
      } else {
        if (!otpSent) { setAuthError('Request an OTP first.'); return; }
        const code = $('#lg-code').value.trim();
        if (!/^\d{6}$/.test(code)) { setAuthError('Enter the 6-digit OTP.'); return; }
        const r = await api('/api/auth/verify-otp', { method: 'POST', body: { phone, code }, silent: true, sessionless: true });
        await handleSession(r.token, r.user);
      }
    } catch (err) {
      setAuthError(err.message || 'Sign-in failed. Try again.');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
}

/* ---------------- sidebar (mobile) ---------------- */
function openSidebar() {
  $('#side').classList.add('open');
  $('#side-scrim').classList.add('open');
}
function closeSidebar() {
  $('#side').classList.remove('open');
  $('#side-scrim').classList.remove('open');
}

/* ---------------- wiring ---------------- */
function wireShell() {
  $$('.nav-item').forEach((n) => n.addEventListener('click', () => { location.hash = '#/' + n.dataset.route; }));
  $('#menu-btn').addEventListener('click', openSidebar);
  $('#side-scrim').addEventListener('click', closeSidebar);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSidebar(); });

  $('#refresh-btn').addEventListener('click', async () => {
    const btn = $('#refresh-btn');
    btn.disabled = true;
    State.centreData = null;
    State.earnings = null;
    await refreshView();
    btn.disabled = false;
    Toast.show('Refreshed', 'Latest data loaded from the server.', 'success');
  });

  $('#logout').addEventListener('click', () => {
    App.clearSession();
    Live.disconnect();
    State.centreData = null;
    State.earnings = null;
    location.hash = '';
    showAuth('Signed out. Sign in again to open the console.');
    Toast.show('Signed out', 'Your session on this device has ended.', '');
  });

  // top actions (date picker) — outside #view
  $('#top-actions').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    if (btn.dataset.act === 'date') {
      State.date = shiftDate(State.date, Number(btn.dataset.delta));
      renderTopActions(VIEWS[State.view]);
      renderView();
    } else if (btn.dataset.act === 'jump-today') {
      State.date = todayStr();
      renderTopActions(VIEWS[State.view]);
      renderView();
    }
  });
  $('#top-actions').addEventListener('change', (e) => {
    if (e.target.id === 'date-input' && e.target.value) {
      State.date = e.target.value;
      renderTopActions(VIEWS[State.view]);
      renderView();
    }
  });

  // view-level delegation
  const view = $('#view');
  view.addEventListener('change', async (e) => {
    if (e.target && e.target.id === 'photo-input') return uploadPhotos(e.target);
    if (e.target && e.target.classList.contains('worker-select')) {
      const id = e.target.dataset.id;
      const worker_id = e.target.value || null;
      try {
        await api(`/api/staff/bookings/${id}/worker`, { method: 'POST', body: { worker_id } });
        Toast.show(worker_id ? 'Washer assigned' : 'Washer cleared',
          worker_id ? 'The customer is told who is washing their car.' : '', 'success');
      } catch (err) {
        Toast.show('Could not assign', (err && err.message) || 'Try again', 'error');
        await refreshView();
      }
    }
  });
  view.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'team-del') return removeWorker(el.dataset.id);
    if (act === 'publish') return publishShop(el);
    if (act === 'pay-confirm') return payDecision(el.dataset.id, true);
    if (act === 'pay-reject') return payDecision(el.dataset.id, false);
    if (act === 'goto-slots') { location.hash = '#/slots'; return; }
    if (act === 'block') return blockSlot(el.dataset.start, el.dataset.end);
    if (act === 'unblock') return unblockSlot(el.dataset.id);
    if (act === 'photo-del') return deletePhoto(el, el.dataset.url);
    if (act === 'move') return moveBooking(el.dataset.id);
    if (act === 'accept-req') return decideRequest(el.dataset.id, 'accept', el);
    if (act === 'decline-req') return decideRequest(el.dataset.id, 'decline', el);
    if (act === 'advance') return advanceStage(el.dataset.id, el.dataset.stage, el);
    if (act === 'noshow') return markNoShow(el.dataset.id);
    if (act === 'detail') return detailModal(el.dataset.id);
    if (act === 'retry') return renderView();
    if (act === 'logout') { App.clearSession(); Live.disconnect(); location.hash = ''; return showAuth('Signed out.'); }
    if (act === 'jump-today') { State.date = todayStr(); renderTopActions(VIEWS[State.view]); return renderView(); }
    if (act === 'svc-add') return serviceModal(null);
    if (act === 'svc-edit') {
      const svc = ((State.centreData || {}).services || []).find((x) => x.id === el.dataset.id);
      return svc ? serviceModal(svc) : null;
    }
    if (act === 'svc-del') return deleteService(el.dataset.id);
    if (act === 'svc-toggle') return toggleService(el.dataset.id, el);
    if (act === 'day') {
      const on = el.getAttribute('aria-pressed') === 'true';
      el.setAttribute('aria-pressed', String(!on));
      return;
    }
    if (act === 'bay') {
      const inp = $('#c-cap');
      if (!inp) return;
      const next = Math.max(1, Math.min(20, Number(inp.value || 1) + Number(el.dataset.delta)));
      inp.value = next;
      return;
    }
  });
  view.addEventListener('submit', (e) => {
    if (e.target.id === 'centre-form') { e.preventDefault(); saveCentre(); }
    if (e.target.id === 'team-form') { e.preventDefault(); addWorker(); }
  });
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'c-cap') { e.preventDefault(); saveCentre(); }
  });

  window.addEventListener('hashchange', () => route());
}

function wireLive() {
  Live.connect();
  const soft = debounce(() => {
    if (!App.user || document.hidden) return;
    if (!['today', 'bookings', 'reviews', 'slots', 'profile'].includes(State.view)) return;
    renderView({ refresh: true });
  }, 900);
  Live.on('centre:update', soft);
  Live.on('booking:update', soft);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && App.user) renderView({ refresh: true }); });
}

/* ---------------- boot ---------------- */
let _booted = false;
async function boot() {
  if (_booted) return;
  _booted = true;
  wireAuth();
  wireShell();
  wireLive();
  setInterval(() => { if (App.user && State.updatedAt) updateChrome(); }, 60000);

  if (!App.token) return showAuth();

  // verify the session really is a staff account
  try {
    const me = await api('/api/me', { silent: true });
    if (!me || !['staff', 'admin'].includes(me.role)) {
      App.clearSession();
      return showAuth('That account is not a washing-centre staff account.');
    }
    App.setSession(App.token, me);
  } catch (e) {
    if (e && e.status === 401) return; // showAuth already called by api()
    App.clearSession();
    return showAuth('Could not verify your session. Sign in again.');
  }
  showConsole();
}

document.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();
