/* ============================================================
   WASHIVO ADMIN CONSOLE
   Single-page admin app against the real Washivo API.
   Depends on /assets/theme.css + /assets/common.js (App, Toast,
   Live, inr, fmtDate, fmtTime, stageBadge, escapeHtml, relTime).
   ============================================================ */
'use strict';

/* ---------------- tiny helpers ---------------- */
const h = escapeHtml;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const svgI = (paths, sw = 2) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

/* inline icon set (no emoji, stroke=currentColor) */
const I = {
  check: svgI('<path d="M20 6 9 17l-5-5"/>', 2.6),
  x: svgI('<path d="M18 6 6 18M6 6l12 12"/>', 2.4),
  alert: svgI('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  pause: svgI('<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>'),
  play: svgI('<path d="m6 3 14 9-14 9z"/>'),
  edit: svgI('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  userPlus: svgI('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>'),
  phone: svgI('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
  search: svgI('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  plus: svgI('<path d="M12 5v14M5 12h14"/>', 2.4),
  inbox: svgI('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z"/>'),
  building: svgI('<path d="M3 9.5 4.6 4h14.8L21 9.5"/><path d="M4.5 11.5V20a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-8.5"/><path d="M9.5 21.5v-5h5v5"/>'),
  users: svgI('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  calendar: svgI('<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10h18"/>'),
  card: svgI('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19"/>'),
  message: svgI('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  chart: svgI('<path d="M3 3v18h18"/><path d="M7 15v-4M12 17V8M17 17v-6"/>'),
  wallet: svgI('<path d="M20 12V8H6a2 2 0 0 1 0-4h12v4"/><path d="M4 6v12a2 2 0 0 0 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>'),
  rupee: svgI('<path d="M6 3h12M6 8h12M6 13h3a5 5 0 0 0 0-10"/><path d="m9 13 8 8"/>'),
  send: svgI('<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>'),
  refresh: svgI('<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>'),
  shield: svgI('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  star: svgI('<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>'),
  clock: svgI('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  spark: svgI('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>'),
  gauge: svgI('<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M13.4 10.6 19 5"/><path d="M20.7 17A9 9 0 1 0 3.3 17"/>'),
  car: svgI('<path d="M3 17h18M5 17V9l2-4h10l2 4v8"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>'),
  lock: svgI('<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
};

/* ---------------- badges ---------------- */
function centreBadge(status) {
  const map = { pending: ['warn', 'Pending review'], active: ['success', 'Active'], suspended: ['danger', 'Suspended'] };
  const [cls, label] = map[status] || ['neutral', status || '—'];
  return `<span class="badge ${cls}"><span class="dot"></span>${h(label)}</span>`;
}
function payBadge(status) {
  const map = { paid: ['success', 'Paid'], refunded: ['warn', 'Refunded'], failed: ['danger', 'Failed'], created: ['neutral', 'Created'] };
  const [cls, label] = map[status] || ['neutral', status || '—'];
  return `<span class="badge ${cls}">${h(label)}</span>`;
}
function complaintBadge(status) {
  const map = { open: ['danger', 'Open'], in_progress: ['warn', 'In progress'], resolved: ['success', 'Resolved'] };
  const [cls, label] = map[status] || ['neutral', status || '—'];
  return `<span class="badge ${cls}">${h(label)}</span>`;
}
function roleBadge(role) {
  const map = { admin: ['dark', 'Admin'], staff: ['', 'Staff'], customer: ['neutral', 'Customer'] };
  const [cls, label] = map[role] || ['neutral', role || '—'];
  return `<span class="badge ${cls}">${h(label)}</span>`;
}
function userBadge(status) {
  return status === 'active'
    ? '<span class="badge success">Active</span>'
    : '<span class="badge danger">Suspended</span>';
}
function verifiedTag(v) {
  return v
    ? `<span class="verified-tick">${I.check}Verified</span>`
    : `<span class="unverified">${I.x}Unverified</span>`;
}
function methodBadge(m) {
  const label = m ? String(m).toUpperCase() : '—';
  return `<span class="badge neutral">${h(label)}</span>`;
}

/* ---------------- misc formatting ---------------- */
function fmtTs(ts, withTime = true) {
  if (!ts) return '<span class="muted-dash">—</span>';
  const d = new Date(Number(ts));
  const date = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return h(withTime ? `${date} · ${time}` : date);
}
function fmtDayShort(ds) {
  try { return new Date(ds + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); }
  catch { return h(ds); }
}
function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map(p => p.charAt(0).toUpperCase()).join('') || '?';
}
function avatarOf(name, cls = 'avatar avatar-xs') {
  return `<span class="${cls}">${h(initials(name))}</span>`;
}
function slotText(date, slot) {
  if (!date) return '—';
  return `${h(fmtDate(date))} · ${h(fmtTime(slot))}`;
}
function pct(part, whole) { return whole > 0 ? Math.round((part / whole) * 100) : 0; }

/* ---------------- API wrapper ----------------
   Uses the shared App.api() but suppresses its 401 redirect to the
   customer app: the admin console owns its own auth screen. */
async function api(path, opts = {}) {
  const savedUser = App.user;
  if (savedUser) App.user = null; // keeps App.api from force-navigating away on 401
  try {
    return await App.api(path, opts);
  } catch (e) {
    if (e && e.status === 401) {
      try { App.clearSession(); } catch { }
      Live.disconnect();
      showAuth('Your session expired. Please sign in again.');
    }
    throw e;
  } finally {
    if (savedUser && App.token) App.user = savedUser;
  }
}

/* ---------------- states: skeleton / empty / error ---------------- */
function skelTable(cols, rows = 6) {
  const head = cols.map(c => `<th class="${c.num ? 'num' : ''}">${h(c.label)}</th>`).join('');
  const body = Array.from({ length: rows }).map(() =>
    '<tr>' + cols.map(c =>
      `<td class="${c.num ? 'num' : ''}"><div class="skeleton skel-bar ${c.num ? 'w-60' : 'w-80'}"${c.num ? ' style="margin-left:auto"' : ''}></div></td>`
    ).join('') + '</tr>').join('');
  return `<div class="table-wrap"><table class="tbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}
function skelKpis(n = 6) {
  return `<div class="kpi-grid">${Array.from({ length: n }).map(() => '<div class="card skeleton skel-card"></div>').join('')}</div>`;
}
function skelPanel(title, lines = 4) {
  return `<section class="card"><div class="card-head"><div class="skeleton skel-bar w-40" style="width:180px;height:16px"></div></div>
    <div class="stack-12">${Array.from({ length: lines }).map(() => '<div class="skeleton skel-bar" style="height:15px"></div>').join('')}</div></section>`;
}
function emptyState({ icon, title, body, cta = '' }) {
  return `<div class="empty"><div class="empty-icon">${icon || I.inbox}</div>
    <h3>${h(title)}</h3>${body ? `<p>${h(body)}</p>` : ''}${cta}</div>`;
}
function errorState(e, retry = 'Retry') {
  const msg = (e && (e.message || e.error)) || 'Something went wrong while loading data.';
  return `<div class="error-banner">${I.alert}<div>Could not load data — ${h(msg)}</div></div>
    <div style="text-align:center"><button class="btn btn-outline btn-sm" data-act="retry">${h(retry)}</button></div>`;
}

/* ---------------- modal system ---------------- */
function openModal(html, { wide = false, onClose } = {}) {
  const root = document.getElementById('modal-root');
  const back = document.createElement('div');
  back.className = 'modal-backdrop';
  back.innerHTML = `<div class="modal${wide ? ' modal-wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(back);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    back.remove();
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  const x = back.querySelector('.modal-x');
  if (x) x.addEventListener('click', close);
  const first = back.querySelector('input:not([type=hidden]), textarea, select');
  if (first) setTimeout(() => { try { first.focus(); } catch { } }, 60);
  return { el: back, root: back.firstElementChild, close };
}
function modalHead(title, sub = '') {
  return `<div class="modal-title"><div><h3>${h(title)}</h3>${sub ? `<div class="muted xsmall" style="margin-top:3px;font-weight:650">${h(sub)}</div>` : ''}</div>
    <button class="modal-x" type="button" aria-label="Close">${I.x}</button></div>`;
}
function setBusy(btn, busy, label = 'Working…') {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner sm"></span><span>${h(label)}</span>`;
  } else {
    btn.disabled = false;
    if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
  }
}

/* promise-based confirmation dialog for destructive actions */
function confirmDialog({ title, body, confirmText = 'Confirm', danger = false, icon }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => { if (!settled) { settled = true; resolve(val); } };
    const m = openModal(`
      <div class="confirm-ico${danger ? ' danger' : ''}">${icon || I.alert}</div>
      <div class="modal-title" style="margin-bottom:8px"><h3>${h(title)}</h3>
        <button class="modal-x" type="button" aria-label="Close">${I.x}</button></div>
      <p class="muted small" style="line-height:1.65">${body}</p>
      <div class="modal-actions">
        <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm" data-act="ok" type="button">${h(confirmText)}</button>
      </div>`, { onClose: () => done(false) });
    $('[data-act=cancel]', m.root).addEventListener('click', () => { done(false); m.close(); });
    $('[data-act=ok]', m.root).addEventListener('click', () => { done(true); m.close(); });
  });
}

/* ---------------- identity + auth ---------------- */
function fillIdentity() {
  const u = App.user || {};
  const av = document.getElementById('admin-avatar');
  if (av) av.textContent = initials(u.name || 'Admin');
  const nm = document.getElementById('admin-name');
  if (nm) nm.textContent = u.name || 'Admin';
  const sub = document.getElementById('admin-sub');
  if (sub) sub.textContent = u.phone ? `${u.phone} · Admin` : 'Admin';
}
function showAuth(note) {
  document.getElementById('shell').classList.add('hide');
  document.getElementById('auth').classList.remove('hide');
  if (note) document.getElementById('auth-note').textContent = note;
  document.title = 'Washivo — Admin sign in';
}
function enterShell() {
  document.getElementById('auth').classList.add('hide');
  document.getElementById('shell').classList.remove('hide');
  fillIdentity();
  document.title = 'Washivo — Admin Console';
  const d = document.getElementById('top-date');
  if (d) d.textContent = fmtDate(todayStr(), { full: true });
  initLive();
  if (!location.hash || !location.hash.startsWith('#/')) location.hash = '#/overview';
  route();
}
function sessionFromLogin(data) {
  App.setSession(data.token, data.user);
  if (data.user.role !== 'admin') {
    App.clearSession();
    Toast.show('Admin access only', `This account has the “${data.user.role}” role. Use an admin account.`, 'error');
    return false;
  }
  return true;
}

/* ---------------- router ---------------- */
const ROUTES = {
  overview: { title: 'Overview', eyebrow: 'Network at a glance', render: renderOverview },
  centres: { title: 'Washing centres', eyebrow: 'Operations', render: renderCentres },
  customers: { title: 'Customers & staff', eyebrow: 'Operations', render: renderCustomers },
  bookings: { title: 'Bookings', eyebrow: 'Monitor', render: renderBookings },
  transactions: { title: 'Transactions', eyebrow: 'Monitor', render: renderTransactions },
  complaints: { title: 'Complaints', eyebrow: 'Operations', render: renderComplaints },
  performance: { title: 'Business performance', eyebrow: 'Insights', render: renderPerformance },
  sms: { title: 'SMS & OTP', eyebrow: 'Settings', render: renderSms },
  launch: { title: 'Launch readiness', eyebrow: 'Before you go live', render: renderLaunch },
  email: { title: 'Email', eyebrow: 'Settings', render: renderMail },
  payments: { title: 'Payments & QR', eyebrow: 'Money', render: renderPayments },
};
let currentRoute = 'overview';
let renderSeq = 0;

function routeKey() {
  const raw = (location.hash || '').replace(/^#\/?/, '').split('?')[0].split('&')[0];
  return ROUTES[raw] ? raw : 'overview';
}
async function route() {
  const key = routeKey();
  currentRoute = key;
  const cfg = ROUTES[key];
  const title = document.getElementById('page-title');
  const eyebrow = document.getElementById('page-eyebrow');
  if (title) title.textContent = cfg.title;
  if (eyebrow) eyebrow.textContent = cfg.eyebrow;
  $$('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.route === key));
  const seq = ++renderSeq;
  const host = document.getElementById('view');
  try {
    await cfg.render(host, () => seq === renderSeq);
  } catch (e) {
    console.error('render', key, e);
    if (seq === renderSeq) host.innerHTML = errorState(e);
  }
  const retry = $('[data-act=retry]', host);
  if (retry) retry.onclick = () => route();
}
function setNavCount(id, n) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = String(n);
  el.classList.toggle('hide', !(n > 0));
}

/* ---------------- SMS & OTP settings ---------------- */
const _stateMeta = {
  ready: { cls: 'success', label: 'Ready' },
  partial: { cls: 'warn', label: 'Needs attention' },
  blocked: { cls: 'danger', label: 'Blocking launch' },
};

async function renderLaunch(host, alive) {
  const d = await api('/api/admin/readiness');
  if (!alive()) return;
  const meta = _stateMeta[d.overall] || _stateMeta.partial;
  const c = d.counts || {};
  const row = (i) => `
    <div class="launch-row">
      <span class="launch-dot ${i.state}"></span>
      <div class="launch-copy">
        <div class="launch-top"><b>${h(i.title)}</b><span class="badge ${(_stateMeta[i.state] || {}).cls || 'warn'}">${h((_stateMeta[i.state] || {}).label || i.state)}</span></div>
        <div class="launch-detail">${h(i.detail)}</div>
        ${i.fix ? `<div class="launch-fix">→ ${h(i.fix)}</div>` : ''}
      </div>
    </div>`;

  host.innerHTML = `
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="card-title">
        <div><h2>Can this go live today?</h2><p>Everything below is checked against the running system, not a checklist typed by hand.</p></div>
        <span class="badge ${meta.cls}">${meta.label}</span>
      </div>
      <div class="row gap-16 wrap" style="margin-top:6px">
        <div class="meta-pill">Live centres: <b>${c.active_centres || 0}</b></div>
        <div class="meta-pill">Awaiting verification: <b>${c.pending_centres || 0}</b></div>
        <div class="meta-pill">Customers: <b>${c.customers || 0}</b></div>
        <div class="meta-pill">Staff: <b>${c.staff || 0}</b></div>
        <div class="meta-pill">Bookings: <b>${c.bookings || 0}</b></div>
        <div class="meta-pill">Payments mode: <b>${h(d.payments && d.payments.provider || '')}${d.payments && d.payments.live ? ' (live)' : ' (sandbox)'}</b></div>
      </div>
    </div>

    <div class="card card-pad" style="margin-bottom:18px">
      <div class="card-title"><div><h2>Launch blockers</h2><p>Red items stop a real launch. Amber items are worth fixing first.</p></div></div>
      <div class="launch-list">${(d.items || []).map(row).join('')}</div>
    </div>

    <div class="card card-pad">
      <div class="card-title"><div><h2>Housekeeping</h2><p>Reset test data and confirm the numbers before opening to customers.</p></div></div>
      <div class="launch-actions">
        <button class="btn btn-outline" type="button" data-act="readiness-refresh">Re-check now</button>
        <button class="btn btn-outline" type="button" data-act="readiness-backup">Take a backup now</button>
        <button class="btn btn-outline" type="button" data-act="readiness-sms">Open SMS settings</button>
      </div>
      <p class="muted small" style="margin-top:10px">Checked ${h(relTime(d.checked_at))} · backups kept ${d.backups && d.backups.keep || 30} ·
      ${d.backups && d.backups.newest ? 'newest ' + h(d.backups.newest.kb + ' KB') : 'no backup yet'}</p>
    </div>`;

  host.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      const a = b.dataset.act;
      if (a === 'readiness-refresh') return route();
      if (a === 'readiness-sms') { location.hash = '#/sms'; return; }
      if (a === 'readiness-backup') {
        b.disabled = true; const old = b.textContent; b.textContent = 'Backing up…';
        try {
          const r = await api('/api/admin/backup', { method: 'POST', body: {} });
          Toast.show('Backup taken', `${r.file} · integrity ${r.integrity} · ${r.kb} KB`, 'success');
          route();
        } catch (e) {
          Toast.show('Backup failed', e.message || 'Try again', 'error');
        } finally { b.disabled = false; b.textContent = old; }
      }
    });
  });
}

async function renderSms(host, alive) {
  const d = await api('/api/admin/sms');
  if (!alive()) return;
  const s = d.status || {};
  const rows = (d.recent || []).map((r) => `<tr>
      <td>${h(r.phone)}</td>
      <td>${h(r.provider || '—')}</td>
      <td><span class="badge ${r.channel === 'sms' ? 'success' : r.channel === 'onscreen' ? 'warn' : 'danger'}">${h(r.channel)}</span></td>
      <td>${h(r.status)}</td>
      <td class="muted small">${h(relTime(r.created_at))}</td>
      <td class="muted small">${h((r.detail || '').slice(0, 60))}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="muted">No attempts yet.</td></tr>';

  host.innerHTML = `
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="card-title">
        <div><h2>Delivery status</h2><p>Real SMS is sent when a provider key is saved here (or set in the server environment).</p></div>
        <span class="badge ${s.configured ? 'success' : 'warn'}">${s.configured ? 'SMS ON · ' + h(s.provider) : 'Sandbox — code shows in the app'}</span>
      </div>
      <div class="row gap-16 wrap" style="margin-top:6px">
        <div class="meta-pill">Provider: <b>${h(s.provider || 'not configured')}</b></div>
        <div class="meta-pill">Sender: <b>${h(s.sender_name || 'WASHIVO')}</b></div>
        ${s.key_hint ? `<div class="meta-pill">Key: <b>${h(s.key_hint)}</b></div>` : ''}
        <div class="meta-pill">On-screen fallback: <b>${s.onscreen_allowed ? 'allowed' : 'disabled'}</b></div>
      </div>
    </div>

    <div class="split">
      <div class="card card-pad">
        <div class="card-title"><div><h2>Provider</h2><p>Pick one, paste the key, save. No server restart needed.</p></div></div>
        <form id="sms-form" novalidate>
          <div class="field"><label for="sms-provider">Provider</label>
            <select class="select" id="sms-provider">
              ${(s.channels || ['fast2sms']).map((c) => `<option value="${c}"${s.provider === c ? ' selected' : ''}>${c}</option>`).join('')}
            </select>
          </div>
          <div class="field"><label for="sms-f2s">Fast2SMS API key</label>
            <input class="input" id="sms-f2s" placeholder="${s.provider === 'fast2sms' && s.key_hint ? s.key_hint + ' (saved)' : 'paste key'}"></div>
          <div class="field"><label for="sms-m91">MSG91 authkey</label>
            <input class="input" id="sms-m91" placeholder="${s.provider === 'msg91' && s.key_hint ? s.key_hint + ' (saved)' : 'optional'}"></div>
          <div class="form-row">
            <div class="field"><label for="sms-m91t">MSG91 template id</label><input class="input" id="sms-m91t" placeholder="optional"></div>
            <div class="field"><label for="sms-m91s">MSG91 sender id</label><input class="input" id="sms-m91s" placeholder="optional"></div>
          </div>
          <div class="form-row">
            <div class="field"><label for="sms-tsid">Twilio SID</label><input class="input" id="sms-tsid" placeholder="optional"></div>
            <div class="field"><label for="sms-tfrom">Twilio from</label><input class="input" id="sms-tfrom" placeholder="+1…"></div>
          </div>
          <div class="field"><label for="sms-ttok">Twilio token</label><input class="input" id="sms-ttok" placeholder="optional"></div>
          <div class="form-row">
            <div class="field"><label for="sms-sender">Sender name (DLT)</label><input class="input" id="sms-sender" maxlength="11" value="${h(s.sender_name || 'WASHIVO')}"></div>
            <div class="field"><label for="sms-tb">Textbelt key (testing)</label><input class="input" id="sms-tb" placeholder="optional"></div>
          </div>
          <hr class="divider">
          <div class="field"><label for="wa-mode">WhatsApp mode</label>
            <select class="select" id="wa-mode">
              <option value="bridge"${s.whatsapp_mode !== 'cloud' ? ' selected' : ''}>Your own bridge (Baileys)</option>
              <option value="cloud"${s.whatsapp_mode === 'cloud' ? ' selected' : ''}>Meta Cloud API</option>
            </select>
            <div class="hint">Bridge: ${h(s.whatsapp_bridge || 'http://127.0.0.1:8899')} — link the phone by scanning the QR there.</div></div>
          <div class="form-row">
            <div class="field"><label for="wa-bridge">Bridge URL</label><input class="input" id="wa-bridge" value="${h(s.whatsapp_bridge || 'http://127.0.0.1:8899')}"></div>
            <div class="field"><label for="wa-phone-id">Cloud phone number id</label><input class="input" id="wa-phone-id" placeholder="optional"></div>
          </div>
          <div class="field"><label for="wa-token">Cloud API token</label><input class="input" id="wa-token" placeholder="optional"></div>
          <div class="field-err hide" id="sms-err"></div>
          <div class="modal-actions"><button class="btn btn-primary" id="sms-save" type="submit">${'Save settings'}</button></div>
        </form>
      </div>

      <div class="card card-pad">
        <div class="card-title"><div><h2>Send a test</h2><p>Goes to a real phone when a provider is saved.</p></div></div>
        <div class="field"><label for="sms-test-phone">Mobile number</label>
          <input class="input" id="sms-test-phone" inputmode="numeric" maxlength="10" placeholder="98765 43210"></div>
        <button class="btn btn-outline btn-block" id="sms-test" type="button">Send test OTP</button>
        <div class="hint" id="sms-test-result" style="margin-top:12px"></div>
        <hr class="divider">
        <div class="hint">With no key saved, Washivo runs in sandbox: the code appears on the sign-in screen instead of SMS, so the app stays usable in demos.</div>
      </div>
    </div>

    <div class="card card-pad" style="margin-top:18px">
      <div class="card-title"><div><h2>Recent deliveries</h2><p>Last 25 attempts, with the provider's own error text when one fails.</p></div></div>
      <table class="table"><thead><tr><th>Number</th><th>Provider</th><th>Channel</th><th>Status</th><th>When</th><th>Detail</th></tr></thead>
        <tbody>${rows}</tbody></table>
    </div>`;

  const form = document.getElementById('sms-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('sms-err');
    const btn = document.getElementById('sms-save');
    const body = {
      provider: document.getElementById('sms-provider').value,
      fast2sms_api_key: document.getElementById('sms-f2s').value.trim(),
      msg91_authkey: document.getElementById('sms-m91').value.trim(),
      msg91_template_id: document.getElementById('sms-m91t').value.trim(),
      msg91_sender_id: document.getElementById('sms-m91s').value.trim(),
      twilio_sid: document.getElementById('sms-tsid').value.trim(),
      twilio_token: document.getElementById('sms-ttok').value.trim(),
      twilio_from: document.getElementById('sms-tfrom').value.trim(),
      textbelt_key: document.getElementById('sms-tb').value.trim(),
      sender_name: document.getElementById('sms-sender').value.trim(),
      whatsapp_mode: document.getElementById('wa-mode').value,
      whatsapp_bridge: document.getElementById('wa-bridge').value.trim(),
      whatsapp_token: document.getElementById('wa-token').value.trim(),
      whatsapp_phone_id: document.getElementById('wa-phone-id').value.trim(),
    };
    Object.keys(body).forEach((k) => { if (body[k] === '') delete body[k]; });
    btn.disabled = true; btn.textContent = 'Saving…';
    try {
      await api('/api/admin/sms', { method: 'PUT', body });
      Toast.show('Saved', 'SMS settings updated — send a test to confirm.', 'success');
      route();
    } catch (e2) {
      btn.disabled = false; btn.textContent = 'Save settings';
      err.textContent = (e2 && e2.message) || 'Could not save';
      err.classList.remove('hide');
    }
  });

  document.getElementById('sms-test').addEventListener('click', async () => {
    const phone = document.getElementById('sms-test-phone').value.replace(/\D/g, '');
    const out = document.getElementById('sms-test-result');
    const btn = document.getElementById('sms-test');
    if (phone.length !== 10) { out.textContent = 'Enter a 10-digit number.'; return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await api('/api/admin/sms/test', { method: 'POST', body: { phone } });
      out.innerHTML = r.ok
        ? `<b style="color:var(--success)">Sent by ${h(r.provider)} to ${h(r.to)}.</b>`
        : `<b style="color:var(--danger)">${h(r.message || ('Not sent: ' + (r.error || r.channel)))}</b>`;
      setTimeout(() => route(), 1200);
    } catch (e2) {
      out.innerHTML = `<b style="color:var(--danger)">${h(e2.message || 'Test failed')}</b>`;
    }
    btn.disabled = false; btn.textContent = 'Send test OTP';
  });
}

/* ---------------- live updates ---------------- */
let liveTimer = null;
function initLive() {
  Live.connect();
  if (!initLive.bound) {
    initLive.bound = true;
    Live.on('booking:update', () => scheduleLiveRefresh());
    Live.on('centre:update', () => scheduleLiveRefresh());
    setInterval(() => {
      const pill = document.getElementById('live-pill');
      const label = document.getElementById('live-label');
      if (!pill || !label) return;
      const on = !!Live.es;
      pill.classList.toggle('off', !on);
      label.textContent = on ? 'Live' : 'Reconnecting';
    }, 2000);
  }
}
function scheduleLiveRefresh() {
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    if (document.getElementById('modal-root').children.length) return; // never yank an open dialog
    route();
  }, 900);
}

/* ---------------- auth screens ---------------- */
function bindAuth() {
  const tabs = $$('.auth-tab');
  tabs.forEach(t => t.addEventListener('click', () => {
    tabs.forEach(x => x.classList.toggle('active', x === t));
    const mode = t.dataset.mode;
    $('#form-password').classList.toggle('hide', mode !== 'password');
    $('#form-otp').classList.toggle('hide', mode !== 'otp');
    const note = $('#auth-note');
    if (mode === 'otp') note.textContent = 'We send a 6-digit code to your registered mobile.';
    else note.textContent = 'Restricted to accounts with the admin role.';
  }));

  const validPhone = (v) => /^[6-9]\d{9}$/.test(v);

  $('#form-password').addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = $('#pw-phone').value.trim();
    const password = $('#pw-pass').value;
    const btn = $('#pw-submit');
    $('#pw-phone').classList.toggle('err', !validPhone(phone));
    if (!validPhone(phone)) { Toast.show('Check the mobile number', 'Enter a valid 10-digit Indian mobile number.', 'error'); return; }
    if (!password) { $('#pw-pass').classList.add('err'); Toast.show('Password required', 'Enter your admin password.', 'error'); return; }
    setBusy(btn, true, 'Signing in…');
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: { phone, password }, silent: true });
      if (sessionFromLogin(data)) { Toast.show('Welcome back', `Signed in as ${data.user.name}.`, 'success'); enterShell(); }
    } catch (err) {
      Toast.show('Sign in failed', (err && err.message) || 'Check your credentials.', 'error');
    } finally { setBusy(btn, false); }
  });

  $('#otp-send').addEventListener('click', async () => {
    const phone = $('#otp-phone').value.trim();
    const btn = $('#otp-send');
    if (!validPhone(phone)) { $('#otp-phone').classList.add('err'); Toast.show('Check the mobile number', 'Enter a valid 10-digit Indian mobile number.', 'error'); return; }
    setBusy(btn, true, 'Sending…');
    try {
      const data = await api('/api/auth/send-otp', { method: 'POST', body: { phone }, silent: true });
      if (data.dev_otp) {
        $('#otp-dev-val').textContent = data.dev_otp;
        $('#otp-dev').classList.remove('hide');
      }
      Toast.show('Code sent', `A 6-digit code was sent to ${phone}.`, 'success');
      $('#otp-code').focus();
    } catch (err) {
      Toast.show('Could not send code', (err && err.message) || 'Try again.', 'error');
    } finally { setBusy(btn, false); }
  });

  $('#form-otp').addEventListener('submit', async (e) => {
    e.preventDefault();
    const phone = $('#otp-phone').value.trim();
    const code = $('#otp-code').value.trim();
    const btn = $('#otp-submit');
    if (!validPhone(phone)) { Toast.show('Check the mobile number', 'Enter a valid 10-digit Indian mobile number.', 'error'); return; }
    if (!/^\d{6}$/.test(code)) { Toast.show('Check the code', 'Enter the 6-digit code you received.', 'error'); return; }
    setBusy(btn, true, 'Verifying…');
    try {
      const data = await api('/api/auth/verify-otp', { method: 'POST', body: { phone, code }, silent: true });
      if (sessionFromLogin(data)) { Toast.show('Welcome back', `Signed in as ${data.user.name}.`, 'success'); enterShell(); }
    } catch (err) {
      Toast.show('Verification failed', (err && err.message) || 'Try again.', 'error');
    } finally { setBusy(btn, false); }
  });

  document.getElementById('logout-btn').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Sign out of the console?',
      body: 'You will need to sign in again to access the Washivo admin console.',
      confirmText: 'Sign out', danger: true, icon: I.lock,
    });
    if (!ok) return;
    App.clearSession();
    Live.disconnect();
    Toast.show('Signed out', 'Your admin session has ended.', '');
    showAuth('Restricted to accounts with the admin role.');
  });

  document.getElementById('refresh-btn').addEventListener('click', () => route());
}

/* ============================================================
   1) OVERVIEW
   ============================================================ */
function kpiCard({ tint, icon, label, value, sub }) {
  return `<section class="card kpi">
    <span class="stat-ico ${tint}">${icon}</span>
    <div class="k-body">
      <div class="k-label">${h(label)}</div>
      <div class="k-val">${value}</div>
      <div class="k-sub">${sub}</div>
    </div>
  </section>`;
}
function metricRow(label, value) {
  return `<div class="row-between" style="padding:11px 0;border-bottom:1px solid var(--border)">
    <span class="small muted" style="font-weight:650">${h(label)}</span>
    <span class="bold num" style="font-size:14.5px">${value}</span></div>`;
}
function niceCeil(n) {
  if (n <= 10) return 10;
  const mag = Math.pow(10, Math.floor(Math.log10(n)));
  const norm = n / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}
function shortMoney(n) {
  n = Number(n) || 0;
  if (Math.abs(n) >= 100000) return '₹' + (n / 100000).toFixed(n % 100000 ? 1 : 0) + 'L';
  if (Math.abs(n) >= 1000) return '₹' + (n / 1000).toFixed(n % 1000 ? 1 : 0) + 'k';
  return '₹' + n;
}
function revenueChartSvg(days) {
  const W = 780, H = 260, padL = 52, padR = 14, padT = 16, padB = 40;
  const innerW = W - padL - padR, innerH = H - padT - padB;
  const maxRev = niceCeil(Math.max(1, ...days.map(d => Number(d.revenue) || 0)));
  const maxBk = Math.max(1, ...days.map(d => Number(d.bookings) || 0));
  const bw = innerW / Math.max(1, days.length);
  const cx = i => padL + i * bw + bw / 2;
  const revY = v => padT + innerH - (Number(v || 0) / maxRev) * innerH;
  const bkY = v => padT + innerH - (Number(v || 0) / maxBk) * innerH;

  let grid = '', labels = '';
  for (let g = 0; g <= 4; g++) {
    const y = padT + innerH - (innerH * g) / 4;
    const val = Math.round((maxRev * g) / 4);
    grid += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="var(--border)" stroke-width="1" ${g === 0 ? '' : 'stroke-dasharray="3 5"'}/>`;
    labels += `<text x="${padL - 9}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--muted)">${h(shortMoney(val))}</text>`;
  }

  let bars = '', dots = '', xlab = '', hits = '';
  const pts = [];
  days.forEach((d, i) => {
    const x = cx(i);
    const barW = Math.max(6, bw * 0.5);
    const y = revY(d.revenue);
    const bh = Math.max(d.revenue > 0 ? 3 : 0, padT + innerH - y);
    bars += `<rect class="chart-bar" data-i="${i}" x="${(x - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="url(#wvGrad)"/>`;
    pts.push(`${x.toFixed(1)},${bkY(d.bookings).toFixed(1)}`);
    if (i % 2 === 0) {
      xlab += `<text x="${x.toFixed(1)}" y="${H - 14}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--muted)">${h(fmtDayShort(d.date))}</text>`;
    }
    hits += `<rect class="chart-hit" data-i="${i}" x="${(padL + i * bw).toFixed(1)}" y="${padT}" width="${bw.toFixed(1)}" height="${innerH}"/>`;
  });
  dots = days.map((d, i) =>
    `<circle cx="${cx(i).toFixed(1)}" cy="${bkY(d.bookings).toFixed(1)}" r="3.2" fill="#fff" stroke="var(--deep)" stroke-width="2"/>`).join('');

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="14 day revenue and bookings">
    <defs><linearGradient id="wvGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#4FC3F0"/><stop offset="55%" stop-color="#1890F0"/><stop offset="100%" stop-color="#00549C"/>
    </linearGradient></defs>
    ${grid}${labels}
    <polyline points="${pts.join(' ')}" fill="none" stroke="var(--deep)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" opacity=".8"/>
    ${dots}${bars}${xlab}${hits}
  </svg>`;
}
function wireChart(host, days) {
  const wrap = $('.chart-wrap', host);
  const tip = $('.chart-tip', host);
  if (!wrap || !tip) return;
  const show = (i) => {
    const d = days[i];
    if (!d) return;
    const bar = $(`.chart-bar[data-i="${i}"]`, wrap);
    const hit = $(`.chart-hit[data-i="${i}"]`, wrap);
    if (!bar || !hit) return;
    const wr = wrap.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    tip.innerHTML = `<b>${h(fmtDate(d.date, { full: true }))}</b>
      <div class="tip-row"><span>Revenue</span><span>${h(inr(d.revenue))}</span></div>
      <div class="tip-row"><span>Payments</span><span>${h(String(d.payments))}</span></div>
      <div class="tip-row"><span>Bookings</span><span>${h(String(d.bookings))}</span></div>`;
    tip.style.left = (br.left - wr.left + br.width / 2) + 'px';
    tip.style.top = (br.top - wr.top) + 'px';
    tip.classList.add('show');
  };
  const hide = () => tip.classList.remove('show');
  $$('.chart-hit', wrap).forEach(el => {
    const i = Number(el.dataset.i);
    el.addEventListener('mouseenter', () => show(i));
    el.addEventListener('click', () => show(i));
  });
  wrap.addEventListener('mouseleave', hide);
}

async function renderOverview(host, alive) {
  host.innerHTML = skelKpis(6) +
    `<div class="panel-grid">
      <section class="card skeleton" style="height:338px"></section>
      <section class="card skeleton" style="height:338px"></section>
    </div>` +
    skelTable([{ label: 'Code' }, { label: 'Customer' }, { label: 'Vehicle' }, { label: 'Centre' }, { label: 'Service' }, { label: 'Slot' }, { label: 'Amount', num: true }, { label: 'Status' }], 6);

  const ov = await api('/api/admin/overview');
  if (!alive()) return;
  const k = ov.kpis || {};
  setNavCount('nav-centre-pending', k.pending_centres || 0);
  setNavCount('nav-complaint-open', k.open_complaints || 0);
  const days = Array.isArray(ov.days) ? ov.days : [];
  const recent = Array.isArray(ov.recent) ? ov.recent : [];

  const kpis = `<div class="kpi-grid">
    ${kpiCard({ tint: 'tint-deep', icon: I.wallet, label: 'Revenue today', value: h(inr(k.revenue_today)), sub: `${h(inr(k.revenue_total))} lifetime` })}
    ${kpiCard({ tint: '', icon: I.calendar, label: 'Bookings today', value: h(String(k.bookings_today || 0)), sub: `${h(String(k.bookings_total || 0))} all time` })}
    ${kpiCard({ tint: 'tint-warn', icon: I.gauge, label: 'Live washes', value: h(String(k.live_now || 0)), sub: k.live_now ? 'in progress right now' : 'queue is clear' })}
    ${kpiCard({ tint: 'tint-success', icon: I.building, label: 'Active centres', value: h(String(k.centres || 0)), sub: `${h(String(k.pending_centres || 0))} pending verification` })}
    ${kpiCard({ tint: '', icon: I.users, label: 'Customers', value: h(String(k.customers || 0)), sub: 'registered accounts' })}
    ${kpiCard({ tint: 'tint-danger', icon: I.message, label: 'Open complaints', value: h(String(k.open_complaints || 0)), sub: k.open_complaints ? 'need attention' : 'all clear' })}
  </div>`;

  const pendingCta = (k.pending_centres || 0) > 0
    ? `<div class="cta-banner" style="margin-bottom:16px">
        <span class="cta-ico">${I.alert}</span>
        <div class="cta-txt"><b>${k.pending_centres} centre${k.pending_centres === 1 ? '' : 's'} awaiting verification</b>
          <span>Review and verify to make them bookable for customers.</span></div>
        <button class="btn btn-primary btn-sm" data-act="review-pending" type="button">Review now</button>
      </div>` : '';

  const pulse = `<section class="card">
    <div class="card-head"><h3>${I.shield} Network pulse</h3><span class="card-sub">All time</span></div>
    ${pendingCta}
    ${metricRow('Lifetime revenue', h(inr(k.revenue_total)))}
    ${metricRow('Refunds issued', `<span style="color:var(--danger)">${h(inr(k.refunds_total))}</span>`)}
    ${metricRow('Total bookings', h(String(k.bookings_total || 0)))}
    ${metricRow('Active / pending centres', `${h(String(k.centres || 0))} / ${h(String(k.pending_centres || 0))}`)}
    ${metricRow('Complaints open', h(String(k.open_complaints || 0)))}
  </section>`;

  const chart = `<section class="card">
    <div class="card-head">
      <div><h3>${I.chart} Revenue &amp; bookings</h3><div class="card-sub" style="margin-top:3px">Last 14 days · hover a day for detail</div></div>
      <div class="chart-legend"><span><i style="background:var(--brand)"></i>Revenue</span><span><i style="background:var(--deep);border-radius:50%"></i>Bookings</span></div>
    </div>
    <div class="chart-wrap">${revenueChartSvg(days)}<div class="chart-tip"></div></div>
  </section>`;

  const recentTable = `<section class="card">
    <div class="card-head"><h3>${I.clock} Recent bookings</h3><a class="btn btn-ghost btn-sm" href="#/bookings">View all</a></div>
    ${recent.length ? `<div class="table-wrap"><table class="tbl">
      <thead><tr><th>Code</th><th>Customer</th><th>Vehicle</th><th>Centre</th><th>Service</th><th>Slot</th><th class="num">Amount</th><th>Status</th></tr></thead>
      <tbody>${recent.map(b => `<tr>
        <td class="title-cell">${h(b.code)}</td>
        <td>${h(b.customer_name || '—')}</td>
        <td>${h(b.reg_no || '—')}</td>
        <td>${h(b.centre_name || '—')}</td>
        <td>${h(b.service_name || '—')}</td>
        <td>${slotText(b.date, b.slot_start)}</td>
        <td class="num bold">${h(inr(b.amount))}</td>
        <td>${stageBadge(b.status)}</td>
      </tr>`).join('')}</tbody></table></div>`
      : emptyState({ icon: I.calendar, title: 'No bookings yet', body: 'New bookings will appear here the moment customers start washing.' })}
  </section>`;

  host.innerHTML = kpis + `<div class="panel-grid">${chart}${pulse}</div>` + recentTable;
  wireChart(host, days);
  const btn = $('[data-act=review-pending]', host);
  if (btn) btn.addEventListener('click', () => { centresUI.status = 'pending'; location.hash = '#/centres'; if (routeKey() === 'centres') route(); });
}

/* ============================================================
   2) CENTRES
   ============================================================ */
const centresUI = { status: '', rows: [], counts: null };

const CENTRE_COLS = [
  { label: 'Centre' }, { label: 'Area' }, { label: 'Status' }, { label: 'Rating' },
  { label: 'From', num: true }, { label: 'Bays', num: true }, { label: 'Staff' },
  { label: 'Bookings', num: true }, { label: 'Actions', num: true },
];

function centreRowActions(c) {
  const acts = [];
  if (!c.verified) acts.push(`<button class="ibtn ok" data-act="verify" data-id="${h(c.id)}" title="Verify centre" type="button">${I.check}</button>`);
  else acts.push(`<button class="ibtn warn" data-act="unverify" data-id="${h(c.id)}" title="Remove verification" type="button">${I.x}</button>`);
  if (c.status === 'active') acts.push(`<button class="ibtn danger" data-act="suspend" data-id="${h(c.id)}" title="Suspend centre" type="button">${I.pause}</button>`);
  if (c.status === 'suspended') acts.push(`<button class="ibtn ok" data-act="reactivate" data-id="${h(c.id)}" title="Reactivate centre" type="button">${I.play}</button>`);
  if (c.status === 'pending') acts.push(`<button class="ibtn ok" data-act="activate" data-id="${h(c.id)}" title="Set status to active" type="button">${I.play}</button>`);
  acts.push(`<button class="ibtn" data-act="edit" data-id="${h(c.id)}" title="Edit details" type="button">${I.edit}</button>`);
  acts.push(`<button class="ibtn" data-act="staff" data-id="${h(c.id)}" title="Add staff member" type="button">${I.userPlus}</button>`);
  return `<div class="row-actions">${acts.join('')}</div>`;
}

function centresToolbar() {
  const c = centresUI.counts || { total: 0, pending: 0, active: 0, suspended: 0 };
  const chip = (val, label, n) =>
    `<button class="chip count-chip${centresUI.status === val ? ' active brand' : ''}" data-status="${val}" type="button">${h(label)}<span class="c">${n}</span></button>`;
  return `<div class="toolbar">
    <div class="filters" id="centre-filters">
      ${chip('', 'All', c.total)}${chip('pending', 'Pending', c.pending)}${chip('active', 'Active', c.active)}${chip('suspended', 'Suspended', c.suspended)}
    </div>
    <div class="spacer"></div>
    <button class="btn btn-primary btn-sm" id="onboard-btn" type="button">${I.plus}<span>Onboard centre</span></button>
  </div>`;
}

function renderCentreRows(rows) {
  if (!rows.length) {
    return emptyState({
      icon: I.building,
      title: centresUI.status ? 'No centres with this status' : 'No washing centres yet',
      body: centresUI.status ? 'Try another filter, or onboard a new centre.' : 'Onboard your first Kalol centre to start taking bookings.',
      cta: centresUI.status ? '' : '<button class="btn btn-primary btn-sm" data-act="onboard-empty" type="button">Onboard centre</button>',
    });
  }
  return `<div class="table-wrap"><table class="tbl" style="min-width:1020px">
    <thead><tr>${CENTRE_COLS.map(c => `<th class="${c.num ? 'num' : ''}">${h(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(c => `<tr>
      <td>
        <div class="title-cell">${h(c.name)}</div>
        <span class="sub">${h(c.address || '')}</span>
        <span style="display:inline-block;margin-top:6px">${verifiedTag(c.verified)}</span>
      </td>
      <td>${h(c.area || 'Kalol')}</td>
      <td>${centreBadge(c.status)}</td>
      <td><span class="row gap-6" style="align-items:center">${stars(c.rating)}<span class="xsmall muted bold">${h(String(c.rating))} (${h(String(c.review_count || 0))})</span></span></td>
      <td class="num bold">${h(inr(c.min_price))}</td>
      <td class="num">${h(String(c.capacity || 0))}</td>
      <td>${(c.staff && c.staff.length)
        ? `<span class="bold">${h(String(c.staff.length))}</span><span class="sub">${h(c.staff.map(s => s.name).slice(0, 2).join(', '))}</span>`
        : '<span class="muted-dash">None</span>'}</td>
      <td class="num">${h(String(c.bookings_total || 0))}</td>
      <td>${centreRowActions(c)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

async function loadCentres(host, alive) {
  const q = centresUI.status ? `?status=${encodeURIComponent(centresUI.status)}` : '';
  const data = await api('/api/admin/centres' + q);
  if (!alive()) return;
  centresUI.rows = data.centres || [];
  const body = $('#centre-body', host);
  if (body) {
    body.innerHTML = renderCentreRows(centresUI.rows);
    wireCentreRows(host);
  }
}

function wireCentreRows(host) {
  $$('[data-act=onboard-empty]', host).forEach(b => b.addEventListener('click', () => openOnboardModal()));
  $$('#centre-body [data-act]', host).forEach(btn => {
    const id = btn.dataset.id;
    const c = centresUI.rows.find(x => x.id === id);
    if (!c) return;
    const map = {
      verify: () => centreVerify(c, true),
      unverify: () => centreVerify(c, false),
      suspend: () => centreSetStatus(c, 'suspended'),
      reactivate: () => centreSetStatus(c, 'active'),
      activate: () => centreSetStatus(c, 'active'),
      edit: () => openEditCentre(c),
      staff: () => openStaffModal(c),
    };
    const fn = map[btn.dataset.act];
    if (fn) btn.addEventListener('click', fn);
  });
}

async function centreVerify(c, on) {
  const ok = await confirmDialog({
    title: on ? `Verify ${c.name}?` : `Remove verification of ${c.name}?`,
    body: on
      ? `The centre becomes <b>active</b> and customers across Kalol can book it. Its owner is notified by push notification.`
      : `The centre stays online but loses its verified badge. Customers will see it as unverified — the owner is notified.`,
    confirmText: on ? 'Verify centre' : 'Remove verification',
    danger: !on, icon: I.shield,
  });
  if (!ok) return;
  await api(`/api/admin/centres/${c.id}`, { method: 'PATCH', body: { verified: on } });
  Toast.show(on ? 'Centre verified' : 'Verification removed', `${c.name} updated.`, 'success');
  route();
}

async function centreSetStatus(c, status) {
  const verb = status === 'suspended' ? 'Suspend' : status === 'active' ? 'Activate' : 'Update';
  const ok = await confirmDialog({
    title: `${verb} ${c.name}?`,
    body: status === 'suspended'
      ? `The centre is taken offline immediately — customers can no longer book slots there. Existing bookings are unaffected and you can reactivate any time.`
      : `The centre goes online with status <b>${h(status)}</b>. Its owner is notified.`,
    confirmText: `${verb} centre`, danger: status === 'suspended',
    icon: status === 'suspended' ? I.pause : I.play,
  });
  if (!ok) return;
  await api(`/api/admin/centres/${c.id}`, { method: 'PATCH', body: { status } });
  Toast.show(`Centre ${status}`, `${c.name} is now ${status}.`, 'success');
  route();
}

function openEditCentre(c) {
  const m = openModal(`
    ${modalHead('Edit centre', c.name)}
    <div class="field"><label for="ec-name">Name</label><input class="input" id="ec-name" value="${h(c.name)}"></div>
    <div class="field"><label for="ec-addr">Address</label><textarea class="textarea" id="ec-addr" style="min-height:74px">${h(c.address || '')}</textarea></div>
    <div class="form-row">
      <div class="field"><label for="ec-phone">Phone</label><input class="input" id="ec-phone" inputmode="numeric" value="${h(c.phone || '')}"></div>
      <div class="field"><label for="ec-cap">Bays / capacity</label><input class="input" id="ec-cap" type="number" min="1" value="${h(String(c.capacity || 1))}"></div>
    </div>
    <div class="form-row">
      <div class="field"><label for="ec-open">Opens</label><input class="input" id="ec-open" type="time" value="${h(c.hours_open || '08:00')}"></div>
      <div class="field"><label for="ec-close">Closes</label><input class="input" id="ec-close" type="time" value="${h(c.hours_close || '21:00')}"></div>
    </div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
      <button class="btn btn-primary btn-sm" data-act="save" type="button">Save changes</button>
    </div>`, { wide: true });
  $('[data-act=cancel]', m.root).addEventListener('click', m.close);
  $('[data-act=save]', m.root).addEventListener('click', async (e) => {
    const name = $('#ec-name', m.root).value.trim();
    if (!name) { Toast.show('Name required', 'Centre name cannot be empty.', 'error'); return; }
    setBusy(e.currentTarget, true, 'Saving…');
    try {
      await api(`/api/admin/centres/${c.id}`, {
        method: 'PATCH',
        body: {
          name,
          address: $('#ec-addr', m.root).value.trim(),
          phone: $('#ec-phone', m.root).value.trim(),
          capacity: Number($('#ec-cap', m.root).value) || c.capacity,
          hours_open: $('#ec-open', m.root).value || c.hours_open,
          hours_close: $('#ec-close', m.root).value || c.hours_close,
        },
      });
      Toast.show('Centre updated', `${name} saved.`, 'success');
      m.close();
      route();
    } catch { setBusy(e.currentTarget, false); }
  });
}

function openStaffModal(c) {
  const m = openModal(`
    ${modalHead('Add staff member', c.name)}
    <div class="field"><label for="st-phone">Mobile number</label>
      <input class="input" id="st-phone" inputmode="numeric" maxlength="10" placeholder="10-digit Washivo-registered number">
      <div class="hint">The person must already have a Washivo account — ask them to sign up on the customer app first.</div>
    </div>
    <div class="field"><label for="st-role">Staff role</label>
      <select class="select" id="st-role">
        <option value="manager">Manager — full centre access</option>
        <option value="supervisor">Supervisor — queue oversight</option>
        <option value="washer">Washer — wash queue only</option>
      </select>
    </div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
      <button class="btn btn-primary btn-sm" data-act="save" type="button">Add to centre</button>
    </div>`);
  $('[data-act=cancel]', m.root).addEventListener('click', m.close);
  $('[data-act=save]', m.root).addEventListener('click', async (e) => {
    const phone = $('#st-phone', m.root).value.trim();
    if (!/^[6-9]\d{9}$/.test(phone)) {
      $('#st-phone', m.root).classList.add('err');
      Toast.show('Check the number', 'Enter a valid 10-digit Indian mobile number.', 'error');
      return;
    }
    setBusy(e.currentTarget, true, 'Adding…');
    try {
      const res = await api(`/api/admin/centres/${c.id}`, {
        method: 'PATCH',
        body: { staff_phone: phone, staff_role: $('#st-role', m.root).value },
      });
      Toast.show('Staff assigned', `${res.staff_added ? res.staff_added.name : phone} now works at ${c.name}.`, 'success');
      m.close();
      route();
    } catch { setBusy(e.currentTarget, false); }
  });
}

const SVC_CATS = ['exterior', 'interior', 'premium'];
function serviceRowHtml(s = {}) {
  return `<div class="svc-row" data-svc>
    <input class="input" data-f="name" placeholder="Service name" value="${h(s.name || '')}">
    <select class="select" data-f="category">${SVC_CATS.map(c => `<option value="${c}"${s.category === c ? ' selected' : ''}>${c[0].toUpperCase() + c.slice(1)}</option>`).join('')}</select>
    <input class="input" data-f="price" type="number" min="0" step="10" placeholder="₹ price" value="${s.price != null ? h(String(s.price)) : ''}">
    <input class="input" data-f="duration_min" type="number" min="5" step="5" placeholder="mins" value="${s.duration_min != null ? h(String(s.duration_min)) : ''}">
    <button class="ibtn danger" data-act="rm-svc" type="button" title="Remove service">${I.x}</button>
  </div>`;
}

function openOnboardModal() {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const m = openModal(`
    ${modalHead('Onboard a new centre', 'Starts as pending until you verify it')}
    <div class="form-sec">Identity</div>
    <div class="form-row">
      <div class="field"><label for="ob-name">Centre name *</label><input class="input" id="ob-name" placeholder="e.g. Kalol Shine Studio"></div>
      <div class="field"><label for="ob-area">Area</label><input class="input" id="ob-area" placeholder="Kalol" value="Kalol"></div>
    </div>
    <div class="field"><label for="ob-addr">Address *</label><textarea class="textarea" id="ob-addr" style="min-height:70px" placeholder="Shop, street, landmark, Kalol"></textarea></div>
    <div class="form-row">
      <div class="field"><label for="ob-phone">Phone</label><input class="input" id="ob-phone" inputmode="numeric" maxlength="10" placeholder="10-digit number"></div>
      <div class="field"><label for="ob-tag">Tagline</label><input class="input" id="ob-tag" placeholder="Short selling line (optional)"></div>
    </div>

    <div class="form-sec">Operations</div>
    <div class="form-row">
      <div class="field"><label for="ob-open">Opens</label><input class="input" id="ob-open" type="time" value="08:00"></div>
      <div class="field"><label for="ob-close">Closes</label><input class="input" id="ob-close" type="time" value="21:00"></div>
    </div>
    <div class="form-row" style="grid-template-columns:140px 1fr;gap:14px;align-items:end">
      <div class="field"><label for="ob-cap">Bays</label><input class="input" id="ob-cap" type="number" min="1" max="50" value="2"></div>
      <div class="field"><label>Weekly off</label>
        <div class="day-chips" id="ob-off">${days.map(d => `<label class="day-chip"><input type="checkbox" value="${d}"><span>${d}</span></label>`).join('')}</div>
      </div>
    </div>

    <div class="form-sec">Services</div>
    <div id="ob-services">${serviceRowHtml({ category: 'exterior', price: 300, duration_min: 30 })}</div>
    <button class="btn btn-ghost btn-sm" id="ob-add-svc" type="button" style="margin-bottom:6px">${I.plus}<span>Add service</span></button>

    <div class="modal-actions">
      <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
      <button class="btn btn-primary btn-sm" data-act="save" type="button">Create centre</button>
    </div>`, { wide: true });

  $('#ob-add-svc', m.root).addEventListener('click', () => {
    $('#ob-services', m.root).insertAdjacentHTML('beforeend', serviceRowHtml({ category: 'interior' }));
    bindSvcRemove();
  });
  function bindSvcRemove() {
    $$('[data-act=rm-svc]', m.root).forEach(b => {
      b.onclick = () => {
        const rows = $$('[data-svc]', m.root);
        if (rows.length <= 1) { Toast.show('Keep one service', 'A centre needs at least one service.', 'error'); return; }
        b.closest('[data-svc]').remove();
      };
    });
  }
  bindSvcRemove();
  $('[data-act=cancel]', m.root).addEventListener('click', m.close);

  $('[data-act=save]', m.root).addEventListener('click', async (e) => {
    const name = $('#ob-name', m.root).value.trim();
    const address = $('#ob-addr', m.root).value.trim();
    $('#ob-name', m.root).classList.toggle('err', !name);
    $('#ob-addr', m.root).classList.toggle('err', !address);
    if (!name || !address) { Toast.show('Missing details', 'Centre name and address are required.', 'error'); return; }
    const services = $$('[data-svc]', m.root).map(row => ({
      name: $('[data-f=name]', row).value.trim(),
      category: $('[data-f=category]', row).value,
      price: Number($('[data-f=price]', row).value) || 0,
      duration_min: Number($('[data-f=duration_min]', row).value) || 30,
    })).filter(s => s.name);
    if (!services.length) { Toast.show('Add a service', 'At least one service with a name is required.', 'error'); return; }
    const phone = $('#ob-phone', m.root).value.trim();
    if (phone && !/^[6-9]\d{9}$/.test(phone)) { $('#ob-phone', m.root).classList.add('err'); Toast.show('Check the phone', 'Enter a valid 10-digit number or leave it blank.', 'error'); return; }
    const payload = {
      name, address,
      tagline: $('#ob-tag', m.root).value.trim(),
      area: $('#ob-area', m.root).value.trim() || 'Kalol',
      phone,
      hours_open: $('#ob-open', m.root).value || '08:00',
      hours_close: $('#ob-close', m.root).value || '21:00',
      weekly_off: $$('#ob-off input:checked', m.root).map(i => i.value).join(','),
      capacity: Number($('#ob-cap', m.root).value) || 2,
      services,
    };
    setBusy(e.currentTarget, true, 'Creating…');
    try {
      const res = await api('/api/admin/centres', { method: 'POST', body: payload });
      Toast.show('Centre created', `${res.centre.name} is pending verification.`, 'success');
      centresUI.status = '';
      m.close();
      route();
    } catch { setBusy(e.currentTarget, false); }
  });
}

async function renderCentres(host, alive) {
  host.innerHTML = centresToolbar() + skelTable(CENTRE_COLS, 6);
  if (centresUI.counts == null) {
    try {
      const all = await api('/api/admin/centres');
      if (!alive()) return;
      const cs = all.centres || [];
      centresUI.counts = {
        total: cs.length,
        pending: cs.filter(c => c.status === 'pending').length,
        active: cs.filter(c => c.status === 'active').length,
        suspended: cs.filter(c => c.status === 'suspended').length,
      };
      if (!centresUI.status) centresUI.rows = cs;
    } catch (e) { if (alive()) host.innerHTML = centresToolbar() + errorState(e); return; }
  }
  if (!alive()) return;
  host.innerHTML = centresToolbar() + `<div id="centre-body">${skelTable(CENTRE_COLS, 6)}</div>`;
  wireCentresToolbar(host);
  if (centresUI.status) {
    await loadCentres(host, alive);
  } else {
    const body = $('#centre-body', host);
    if (body) { body.innerHTML = renderCentreRows(centresUI.rows); wireCentreRows(host); }
  }
}

function wireCentresToolbar(host) {
  $$('#centre-filters .chip', host).forEach(chip => {
    chip.addEventListener('click', () => {
      centresUI.status = chip.dataset.status || '';
      route();
    });
  });
  const ob = $('#onboard-btn', host);
  if (ob) ob.addEventListener('click', () => openOnboardModal());
}

/* ============================================================
   3) CUSTOMERS & STAFF
   ============================================================ */
const customersUI = { q: '', role: '' };
const USER_COLS = [
  { label: 'User' }, { label: 'Email' }, { label: 'Role' }, { label: 'Status' },
  { label: 'Bookings', num: true }, { label: 'Joined' }, { label: 'Actions', num: true },
];

function userRowActions(u) {
  const self = App.user && u.id === App.user.id;
  const acts = [];
  if (u.status === 'active') {
    acts.push(`<button class="ibtn danger" data-act="suspend" data-id="${h(u.id)}" ${self ? 'disabled' : ''} title="${self ? 'You cannot suspend your own account' : 'Suspend account'}" type="button">${I.pause}</button>`);
  } else {
    acts.push(`<button class="ibtn ok" data-activate="1" data-act="activate" data-id="${h(u.id)}" title="Reactivate account" type="button">${I.play}</button>`);
  }
  acts.push(`<button class="ibtn" data-act="role" data-id="${h(u.id)}" ${self ? 'disabled' : ''} title="${self ? 'You cannot change your own role' : 'Change role'}" type="button">${I.shield}</button>`);
  if (u.phone) acts.push(`<a class="ibtn" href="tel:${h(u.phone)}" title="Call ${h(u.name || u.phone)}" type="button">${I.phone}</a>`);
  return `<div class="row-actions">${acts.join('')}</div>`;
}

function renderUserRows(users) {
  if (!users.length) {
    return emptyState({
      icon: I.users,
      title: customersUI.q ? 'No users match your search' : 'No accounts yet',
      body: customersUI.q ? 'Try a different name or mobile number.' : 'Customers appear here as soon as they sign up on the Washivo app.',
    });
  }
  return `<div class="table-wrap"><table class="tbl" style="min-width:940px">
    <thead><tr>${USER_COLS.map(c => `<th class="${c.num ? 'num' : ''}">${h(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${users.map(u => `<tr>
      <td><div class="cell-flex">${avatarOf(u.name)}<div>
        <div class="title-cell">${h(u.name || '—')}${(App.user && u.id === App.user.id) ? ' <span class="badge neutral">You</span>' : ''}</div>
        <a class="sub tel-btn" href="tel:${h(u.phone || '')}">${h(u.phone || '—')}</a>
      </div></div></td>
      <td>${u.email ? h(u.email) : '<span class="muted-dash">—</span>'}</td>
      <td>${roleBadge(u.role)}</td>
      <td>${userBadge(u.status)}</td>
      <td class="num">${h(String(u.bookings || 0))}</td>
      <td>${h(relTime(u.created_at))}<span class="sub">${fmtTs(u.created_at, false)}</span></td>
      <td>${userRowActions(u)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

async function loadUsers(host, alive) {
  const params = [];
  if (customersUI.q) params.push('q=' + encodeURIComponent(customersUI.q));
  if (customersUI.role && !customersUI.q) params.push('role=' + encodeURIComponent(customersUI.role));
  const data = await api('/api/admin/users' + (params.length ? '?' + params.join('&') : ''));
  if (!alive()) return;
  let users = data.users || [];
  if (customersUI.q && customersUI.role) users = users.filter(u => u.role === customersUI.role);
  const body = $('#users-body', host);
  if (!body) return;
  body.innerHTML = renderUserRows(users);
  $$('#users-body [data-act]', host).forEach(btn => {
    const u = users.find(x => x.id === btn.dataset.id);
    if (!u) return;
    const map = {
      suspend: () => userSuspend(u),
      activate: () => userActivate(u),
      role: () => openRoleModal(u),
    };
    const fn = map[btn.dataset.act];
    if (fn) btn.addEventListener('click', fn);
  });
}

async function userSuspend(u) {
  const ok = await confirmDialog({
    title: `Suspend ${u.name || u.phone}?`,
    body: `The account is blocked <b>immediately</b> — ${h(u.name || 'this user')} can no longer sign in or make bookings. Existing bookings stay valid. You can reactivate any time.`,
    confirmText: 'Suspend account', danger: true, icon: I.pause,
  });
  if (!ok) return;
  await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { status: 'suspended' } });
  Toast.show('Account suspended', `${u.name || u.phone} can no longer sign in.`, 'success');
  route();
}
async function userActivate(u) {
  await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { status: 'active' } });
  Toast.show('Account active', `${u.name || u.phone} can sign in again.`, 'success');
  route();
}

const ROLE_INFO = {
  customer: { title: 'Customer', desc: 'Books washes, manages vehicles and pays online. No access to any dashboard.' },
  staff: { title: 'Staff', desc: 'Centre dashboard — wash queue, booking stages and earnings, but only for their linked centre.' },
  admin: { title: 'Admin', desc: 'Full access: this console, all centres, refunds, users and settings.' },
};

function openRoleModal(u) {
  const m = openModal(`
    ${modalHead('Change role', `${u.name || '—'} · ${u.phone || ''}`)}
    <div class="stack-12" id="role-opts">
      ${Object.entries(ROLE_INFO).map(([key, info]) => `
        <label class="radio-card">
          <input type="radio" name="role" value="${key}"${u.role === key ? ' checked' : ''}>
          <span class="rc-body"><b>${h(info.title)}${u.role === key ? ' <span class="badge neutral" style="margin-left:auto">Current</span>' : ''}</b><span>${h(info.desc)}</span></span>
        </label>`).join('')}
    </div>
    <div class="modal-note" style="margin-top:14px">${I.lock} Role changes apply the next time this account signs in. Staff accounts must also be linked to a washing centre (Centres → Add staff) before they can open the staff dashboard.</div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
      <button class="btn btn-primary btn-sm" data-act="save" type="button">Continue</button>
    </div>`);
  $('[data-act=cancel]', m.root).addEventListener('click', m.close);
  $('[data-act=save]', m.root).addEventListener('click', async () => {
    const selected = $('input[name=role]:checked', m.root);
    if (!selected) return;
    const role = selected.value;
    if (role === u.role) { Toast.show('No change', `${u.name || u.phone} is already ${role}.`, ''); m.close(); return; }
    const info = ROLE_INFO[role];
    const ok = await confirmDialog({
      title: `Change role to ${info.title}?`,
      body: `<b>${h(u.name || u.phone)}</b> moves from <b>${h(ROLE_INFO[u.role] ? ROLE_INFO[u.role].title : u.role)}</b> to <b>${h(info.title)}</b>.<br><br>${h(info.desc)}`,
      confirmText: `Make ${info.title}`, danger: role === 'admin', icon: I.shield,
    });
    if (!ok) return;
    try {
      await api(`/api/admin/users/${u.id}`, { method: 'PATCH', body: { role } });
      Toast.show('Role updated', `${u.name || u.phone} is now ${info.title}.`, 'success');
      m.close();
      route();
    } catch { /* toast handled by api */ }
  });
}

async function renderCustomers(host, alive) {
  host.innerHTML = `<div class="toolbar">
      <div class="search-box">${I.search}<input class="input" id="user-search" placeholder="Search name or mobile number…" value="${h(customersUI.q)}"></div>
      <select class="select mini-select" id="user-role">
        <option value="">All roles</option>
        <option value="customer"${customersUI.role === 'customer' ? ' selected' : ''}>Customers</option>
        <option value="staff"${customersUI.role === 'staff' ? ' selected' : ''}>Staff</option>
        <option value="admin"${customersUI.role === 'admin' ? ' selected' : ''}>Admins</option>
      </select>
      <div class="spacer"></div>
      <span class="card-sub">Roles &amp; access are enforced server-side on every request</span>
    </div>` + skelTable(USER_COLS, 8) + `<div id="users-body"></div>`;

  const search = $('#user-search', host);
  const roleSel = $('#user-role', host);
  const run = debounce(() => loadUsers(host, alive).catch(() => { }), 350);
  search.addEventListener('input', () => { customersUI.q = search.value.trim(); run(); });
  roleSel.addEventListener('change', () => { customersUI.role = roleSel.value; loadUsers(host, alive).catch(() => { }); });

  try {
    await loadUsers(host, alive);
  } catch (e) {
    if (!alive()) return;
    const body = $('#users-body', host);
    if (body) body.innerHTML = errorState(e);
    const retry = $('[data-act=retry]', host);
    if (retry) retry.onclick = () => route();
  }
}

/* ============================================================
   4) BOOKINGS
   ============================================================ */
const bookingsUI = { status: '' };
const BOOKING_STATUSES = [
  ['', 'All'], ['pending_payment', 'Awaiting payment'], ['confirmed', 'Confirmed'],
  ['in_progress', 'Washing'], ['completed', 'Completed'], ['cancelled', 'Cancelled'],
  ['payment_failed', 'Payment failed'], ['no_show', 'No-show'],
];
const BOOKING_COLS = [
  { label: 'Code' }, { label: 'Slot' }, { label: 'Customer' }, { label: 'Vehicle' },
  { label: 'Centre' }, { label: 'Service' }, { label: 'Amount', num: true }, { label: 'Status' },
];

/* The admin bookings payload carries customer {name, phone} directly; the
   code->customer index (payments + overview feed) remains as a fallback. */
function buildCustomerIndex(payments, recent) {
  const idx = new Map();
  (recent || []).forEach(b => { if (b.code && b.customer_name) idx.set(b.code, { name: b.customer_name, phone: '' }); });
  (payments || []).forEach(p => {
    if (p.code && p.customer_name) idx.set(p.code, { name: p.customer_name, phone: p.customer_phone || '' });
  });
  return idx;
}

function bookingFilterBar(rows) {
  const counts = {};
  rows.forEach(b => { counts[b.status] = (counts[b.status] || 0) + 1; });
  return `<div class="toolbar"><div class="filters" id="booking-filters">
    ${BOOKING_STATUSES.map(([val, label]) => {
      const n = val === '' ? rows.length : (counts[val] || 0);
      if (val !== '' && !n && bookingsUI.status !== val) return '';
      return `<button class="chip count-chip${bookingsUI.status === val ? ' active brand' : ''}" data-status="${val}" type="button">${h(label)}<span class="c">${n}</span></button>`;
    }).join('')}
  </div><div class="spacer"></div><span class="card-sub">${rows.length ? h(String(rows.length)) + ' bookings shown' : ''}</span></div>`;
}

function renderBookingRows(rows, idx) {
  if (!rows.length) {
    return emptyState({
      icon: I.calendar,
      title: bookingsUI.status ? 'No bookings with this status' : 'No bookings yet',
      body: bookingsUI.status ? 'Try another status filter.' : 'Bookings created by customers will appear here in real time.',
      cta: bookingsUI.status ? '<button class="btn btn-outline btn-sm" data-act="clear-booking-filter" type="button">Clear filter</button>' : '',
    });
  }
  return `<div class="table-wrap"><table class="tbl" style="min-width:1000px">
    <thead><tr>${BOOKING_COLS.map(c => `<th class="${c.num ? 'num' : ''}">${h(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(b => {
      const cust = b.customer && b.customer.name ? b.customer : idx.get(b.code);
      const veh = b.vehicle || {};
      return `<tr>
        <td class="title-cell">${h(b.code || '')}<span class="sub">${h(relTime(b.created_at))}</span></td>
        <td>${slotText(b.date, b.slot_start)}</td>
        <td>${cust ? `${h(cust.name)}${cust.phone ? `<a class="sub tel-btn" href="tel:${h(cust.phone)}">${h(cust.phone)}</a>` : ''}` : '<span class="muted-dash">—</span>'}</td>
        <td><span class="title-cell">${h(veh.reg_no || '—')}</span><span class="sub">${h([veh.make, veh.model].filter(Boolean).join(' ') || '')}</span></td>
        <td>${h((b.centre && b.centre.name) || '—')}</td>
        <td>${h((b.service && b.service.name) || '—')}</td>
        <td class="num bold">${h(inr(b.amount))}</td>
        <td>${stageBadge(b.status)}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}

async function renderBookings(host, alive) {
  host.innerHTML = `<div class="toolbar"><div class="filters" id="booking-filters">
      ${BOOKING_STATUSES.map(([val, label]) => `<button class="chip${bookingsUI.status === val ? ' active brand' : ''}" data-status="${val}" type="button">${h(label)}</button>`).join('')}
    </div></div>` + skelTable(BOOKING_COLS, 8);

  const [bd, pay, ov] = await Promise.all([
    api('/api/admin/bookings'),
    api('/api/admin/payments').catch(() => ({ payments: [] })),
    api('/api/admin/overview').catch(() => ({ recent: [] })),
  ]);
  if (!alive()) return;
  const rows = bd.bookings || [];
  const idx = buildCustomerIndex(pay.payments, ov.recent);
  const shown = bookingsUI.status ? rows.filter(b => b.status === bookingsUI.status) : rows;

  host.innerHTML = bookingFilterBar(rows) + (shown.length || bookingsUI.status
    ? `<div id="booking-body">${renderBookingRows(shown, idx)}</div>`
    : `<div id="booking-body">${renderBookingRows([], idx)}</div>`);
  wireBookingFilters(host, () => route());
  const clear = $('[data-act=clear-booking-filter]', host);
  if (clear) clear.addEventListener('click', () => { bookingsUI.status = ''; route(); });
}

function wireBookingFilters(host, onChange) {
  $$('#booking-filters .chip', host).forEach(chip => {
    chip.addEventListener('click', () => { bookingsUI.status = chip.dataset.status || ''; onChange(); });
  });
}

/* ============================================================
   5) TRANSACTIONS & REFUNDS
   ============================================================ */
const txUI = { status: '' };
const undoIcon = svgI('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>');
const TX_COLS = [
  { label: 'Transaction' }, { label: 'Customer' }, { label: 'Centre' }, { label: 'Method' },
  { label: 'Status' }, { label: 'Amount', num: true }, { label: 'Paid' }, { label: 'Refund' }, { label: 'Actions', num: true },
];

function refundCell(p) {
  if (p.status === 'refunded') {
    return `<span class="bold" style="color:var(--danger)">${h(inr(p.refund_amount))}</span>
      <span class="sub">${h(p.refund_reason || 'Refund processed')}</span>
      <span class="sub">${fmtTs(p.refunded_at)}</span>`;
  }
  if (p.status === 'failed') return `<span class="muted-dash">${h(p.failure_reason || '—')}</span>`;
  return '<span class="muted-dash">—</span>';
}

function txToolbar(rows) {
  const chip = (val, label, n) =>
    `<button class="chip count-chip${txUI.status === val ? ' active brand' : ''}" data-status="${val}" type="button">${h(label)}<span class="c">${n}</span></button>`;
  const n = s => rows.filter(p => p.status === s).length;
  return `<div class="toolbar"><div class="filters" id="tx-filters">
    ${chip('', 'All', rows.length)}${chip('paid', 'Paid', n('paid'))}${chip('refunded', 'Refunded', n('refunded'))}${chip('failed', 'Failed', n('failed'))}
  </div></div>`;
}

function txTotals(rows) {
  const collected = rows.filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount || 0), 0);
  const refunded = rows.filter(p => p.status === 'refunded').reduce((s, p) => s + Number(p.refund_amount || 0), 0);
  const failed = rows.filter(p => p.status === 'failed').length;
  return `<div class="stat-strip">
    <div class="stat-cell"><div class="sc-label">Collected</div><div class="sc-val">${h(inr(collected))}</div></div>
    <div class="stat-cell"><div class="sc-label">Refunded</div><div class="sc-val" style="color:var(--danger)">${h(inr(refunded))}</div></div>
    <div class="stat-cell"><div class="sc-label">Transactions</div><div class="sc-val">${h(String(rows.length))}</div></div>
    <div class="stat-cell"><div class="sc-label">Failed</div><div class="sc-val">${h(String(failed))}</div></div>
    <div class="stat-cell"><div class="sc-label">Refunds already excluded from collected</div><div class="sc-val" style="font-size:13px;font-weight:700;color:var(--muted)">Live totals</div></div>
  </div>`;
}

function renderTxRows(rows) {
  if (!rows.length) {
    return emptyState({
      icon: I.card,
      title: txUI.status ? 'No transactions with this status' : 'No transactions yet',
      body: txUI.status ? 'Try another filter.' : 'Payments made by customers will appear here instantly.',
    });
  }
  return `<div class="table-wrap"><table class="tbl" style="min-width:1120px">
    <thead><tr>${TX_COLS.map(c => `<th class="${c.num ? 'num' : ''}">${h(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(p => `<tr>
      <td class="title-cell">${h(p.code || '—')}<span class="sub">${h(p.payment_id || p.order_id || '')}</span></td>
      <td>${h(p.customer_name || '—')}<a class="sub tel-btn" href="tel:${h(p.customer_phone || '')}">${h(p.customer_phone || '')}</a></td>
      <td>${h(p.centre_name || '—')}<span class="sub">${slotText(p.date, p.slot_start)}</span></td>
      <td>${methodBadge(p.method)}</td>
      <td>${payBadge(p.status)}</td>
      <td class="num bold">${h(inr(p.amount))}</td>
      <td>${fmtTs(p.paid_at)}</td>
      <td>${refundCell(p)}</td>
      <td>${p.status === 'paid'
        ? `<div class="row-actions"><button class="ibtn danger" data-act="refund" data-id="${h(p.id)}" title="Refund this payment" type="button">${undoIcon}</button></div>`
        : '<span class="muted-dash">—</span>'}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

/* client-side mirror of the server refund policy (payments.js) for preview */
function policyPreview(p) {
  const start = new Date(`${p.date}T${p.slot_start}:00+05:30`).getTime();
  const hoursLeft = (start - Date.now()) / 3600000;
  if (hoursLeft >= 4) return { ratio: 1, label: 'Full refund', why: 'Slot is more than 4 hours away' };
  if (hoursLeft > 0) return { ratio: 0.5, label: '50% refund', why: 'Slot is within the next 4 hours' };
  return { ratio: 0, label: 'No refund applicable', why: 'The slot time has already passed' };
}

function openRefundModal(p) {
  const preview = policyPreview(p);
  const policyAmount = Math.round(Number(p.amount) * preview.ratio);
  const m = openModal(`
    ${modalHead('Refund payment', `${p.code} · ${p.customer_name || ''}`)}
    <div class="stat-strip" style="margin-bottom:16px;grid-template-columns:1fr 1fr">
      <div class="stat-cell"><div class="sc-label">Paid</div><div class="sc-val">${h(inr(p.amount))}</div></div>
      <div class="stat-cell"><div class="sc-label">Method</div><div class="sc-val" style="font-size:15px">${h(String(p.method || '—').toUpperCase())}</div></div>
    </div>
    <div class="stack-12" style="margin-bottom:6px">
      <label class="radio-card">
        <input type="radio" name="refund-kind" value="policy"${preview.ratio > 0 ? ' checked' : ''}>
        <span class="rc-body"><b>${undoIcon} Policy refund <span class="rc-amount">${h(inr(policyAmount))}</span></b>
          <span>${h(preview.label)} — ${h(preview.why)}. Follows the standard Washivo cancellation policy.</span></span>
      </label>
      <label class="radio-card">
        <input type="radio" name="refund-kind" value="full">
        <span class="rc-body"><b>${I.wallet} Full refund <span class="rc-amount">${h(inr(p.amount))}</span></b>
          <span>Returns the entire amount to the original payment method (3–5 working days), regardless of policy.</span></span>
      </label>
    </div>
    <div class="modal-note" style="margin-top:12px">${I.alert} Refunds cannot be undone. The customer is notified immediately and the transaction is marked refunded.</div>
    <div class="modal-actions">
      <button class="btn btn-outline btn-sm" data-act="cancel" type="button">Cancel</button>
      <button class="btn btn-danger btn-sm" data-act="go" type="button">Continue</button>
    </div>`);
  $('[data-act=cancel]', m.root).addEventListener('click', m.close);
  $('[data-act=go]', m.root).addEventListener('click', async (e) => {
    const kind = ($('input[name=refund-kind]:checked', m.root) || {}).value || 'policy';
    const full = kind === 'full';
    const amount = full ? Number(p.amount) : policyAmount;
    const ok = await confirmDialog({
      title: `Process ${inr(amount)} refund?`,
      body: `<b>${h(p.code)}</b> · ${h(p.customer_name || 'customer')} — <b>${full ? 'Full refund' : 'Policy refund'}</b> of <b>${h(inr(amount))}</b>.<br><br>This marks the transaction refunded and notifies the customer. It cannot be reversed.`,
      confirmText: `Refund ${inr(amount)}`, danger: true, icon: undoIcon,
    });
    if (!ok) return;
    setBusy(e.currentTarget, true, 'Refunding…');
    try {
      await api(`/api/admin/payments/${p.id}/refund`, { method: 'POST', body: full ? { full: true } : {} });
      Toast.show('Refund processed', `${inr(amount)} refunded for ${p.code}.`, 'success');
      m.close();
      route();
    } catch { setBusy(e.currentTarget, false); }
  });
}

async function renderTransactions(host, alive) {
  host.innerHTML = `<div class="stat-strip">${Array.from({ length: 5 }).map(() => '<div class="stat-cell"><div class="skeleton skel-bar" style="height:12px;width:60%"></div><div class="skeleton skel-bar" style="height:20px;width:80%;margin-top:8px"></div></div>').join('')}</div>`
    + skelTable(TX_COLS, 6);
  const data = await api('/api/admin/payments');
  if (!alive()) return;
  const rows = data.payments || [];
  const shown = txUI.status ? rows.filter(p => p.status === txUI.status) : rows;
  host.innerHTML = txToolbar(rows) + txTotals(rows) + `<div id="tx-body">${renderTxRows(shown)}</div>`;
  $$('#tx-filters .chip', host).forEach(chip => chip.addEventListener('click', () => { txUI.status = chip.dataset.status || ''; route(); }));
  $$('#tx-body [data-act=refund]', host).forEach(btn => {
    const p = rows.find(x => x.id === btn.dataset.id);
    if (p) btn.addEventListener('click', () => openRefundModal(p));
  });
}

/* ============================================================
   6) COMPLAINTS
   ============================================================ */
function complaintCard(c) {
  const statuses = [['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved']];
  return `<section class="card complaint-card" data-cid="${h(c.id)}">
    <div class="complaint-head">
      <div>
        <div class="complaint-meta"><span class="complaint-code">${h(c.code || '')}</span>
          <b style="color:var(--ink);font-size:15px">${h(c.subject || 'Complaint')}</b>
          <span data-badge>${complaintBadge(c.status)}</span></div>
        <div class="complaint-meta" style="margin-top:7px">
          <span class="cell-flex" style="gap:7px">${avatarOf(c.user_name)}${h(c.user_name || '—')}</span>
          <a class="tel-btn" href="tel:${h(c.user_phone || '')}">${I.phone}${h(c.user_phone || '')}</a>
          <span>${h(relTime(c.created_at))}</span>
          ${c.booking_id ? `<span>Booking ${h(String(c.booking_id).slice(0, 14))}…</span>` : ''}
        </div>
      </div>
      <select class="select status-select" data-status>
        ${statuses.map(([v, l]) => `<option value="${v}"${c.status === v ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="complaint-body">${h(c.body || '')}</div>
    <div>
      <div class="small bold muted" style="margin-bottom:7px">Reply to customer — delivered as a notification on the Washivo app</div>
      <textarea class="textarea" data-reply placeholder="Write a clear, apologetic reply…">${h(c.reply || '')}</textarea>
      <div class="row-between" style="margin-top:11px">
        <span class="xsmall muted" style="font-weight:650">Changing status alone does not notify the customer.</span>
        <button class="btn btn-primary btn-sm" data-act="reply" type="button">${I.send}<span>Send reply</span></button>
      </div>
    </div>
  </section>`;
}

async function renderComplaints(host, alive) {
  host.innerHTML = `<div class="stack-16">${Array.from({ length: 3 }).map(() => '<div class="card skeleton" style="height:210px"></div>').join('')}</div>`;
  const data = await api('/api/admin/complaints');
  if (!alive()) return;
  const rows = data.complaints || [];
  const openCount = rows.filter(c => c.status === 'open').length;
  setNavCount('nav-complaint-open', openCount);

  if (!rows.length) {
    host.innerHTML = emptyState({
      icon: I.shield,
      title: 'No complaints — all clear',
      body: 'When customers raise a complaint it lands here with their booking context. You can reply without leaving the console.',
      cta: '<a class="btn btn-outline btn-sm" href="#/overview">Back to overview</a>',
    });
    return;
  }

  host.innerHTML = `<div class="toolbar">
      <span class="card-sub">${rows.length} complaint${rows.length === 1 ? '' : 's'} · ${openCount} open</span>
      <div class="spacer"></div>
      <span class="card-sub">Replies reach customers as push notifications</span>
    </div>
    <div class="stack-16">${rows.map(complaintCard).join('')}</div>`;

  rows.forEach(c => {
    const card = $(`[data-cid="${c.id}"]`, host);
    if (!card) return;
    const sel = $('[data-status]', card);
    const ta = $('[data-reply]', card);
    const badge = $('[data-badge]', card);

    sel.addEventListener('change', async () => {
      try {
        const res = await api(`/api/admin/complaints/${c.id}`, { method: 'PATCH', body: { status: sel.value } });
        c.status = res.complaint ? res.complaint.status : sel.value;
        badge.innerHTML = complaintBadge(c.status);
        const stillOpen = rows.filter(x => x.status === 'open').length;
        setNavCount('nav-complaint-open', stillOpen);
        Toast.show('Status updated', `${c.code} is now ${c.status.replace('_', ' ')}.`, 'success');
      } catch { sel.value = c.status; }
    });

    $('[data-act=reply]', card).addEventListener('click', async (e) => {
      const reply = ta.value.trim();
      if (!reply) { ta.classList.add('err'); Toast.show('Write a reply first', 'The reply box cannot be empty.', 'error'); return; }
      ta.classList.remove('err');
      setBusy(e.currentTarget, true, 'Sending…');
      try {
        const res = await api(`/api/admin/complaints/${c.id}`, { method: 'PATCH', body: { status: sel.value, reply } });
        c.status = res.complaint ? res.complaint.status : sel.value;
        c.reply = reply;
        badge.innerHTML = complaintBadge(c.status);
        Toast.show('Reply sent', `${c.user_name || 'The customer'} has been notified.`, 'success');
      } catch { } finally { setBusy(e.currentTarget, false); }
    });
  });
}

/* ============================================================
   7) PERFORMANCE / BUSINESS REVIEW
   ============================================================ */
function perfBar(value, max) {
  const w = max > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
  return `<div class="share-track"><div class="share-fill" style="width:${w}%"></div></div>`;
}

async function renderPerformance(host, alive) {
  host.innerHTML = `<div class="stat-strip">${Array.from({ length: 5 }).map(() => '<div class="stat-cell"><div class="skeleton skel-bar" style="height:12px;width:70%"></div><div class="skeleton skel-bar" style="height:19px;width:55%;margin-top:8px"></div></div>').join('')}</div>`
    + `<div class="perf-grid"><div class="card skeleton" style="height:320px"></div><div class="card skeleton" style="height:320px"></div></div>`;

  const [ov, pay, bk, ctr] = await Promise.all([
    api('/api/admin/overview'),
    api('/api/admin/payments'),
    api('/api/admin/bookings'),
    api('/api/admin/centres').catch(() => ({ centres: [] })),
  ]);
  if (!alive()) return;

  const payRows = pay.payments || [];
  const bkRows = bk.bookings || [];
  const centres = ctr.centres || [];
  const k = ov.kpis || {};

  const paidRows = payRows.filter(p => p.status === 'paid');
  const collected = paidRows.reduce((s, p) => s + Number(p.amount || 0), 0);
  const refunded = payRows.filter(p => p.status === 'refunded').reduce((s, p) => s + Number(p.refund_amount || 0), 0);
  const completed = bkRows.filter(b => b.status === 'completed').length;
  const cancelled = bkRows.filter(b => b.status === 'cancelled').length;
  const avgTicket = paidRows.length ? Math.round(collected / paidRows.length) : 0;

  /* --- per centre --- */
  const byCentre = new Map();
  const centreFor = (name) => {
    if (!name) return null;
    if (!byCentre.has(name)) {
      const meta = centres.find(c => c.name === name) || {};
      byCentre.set(name, { id: meta.id || '', name, area: meta.area || '—', status: meta.status || '', verified: !!meta.verified, bookings: 0, collected: 0, refunded: 0 });
    }
    return byCentre.get(name);
  };
  bkRows.forEach(b => { const e = centreFor(b.centre && b.centre.name); if (e) { e.bookings += 1; } });
  payRows.forEach(p => {
    const e = centreFor(p.centre_name);
    if (!e) return;
    if (p.status === 'paid') e.collected += Number(p.amount || 0);
    if (p.status === 'refunded') e.refunded += Number(p.refund_amount || 0);
  });
  const centreRows = Array.from(byCentre.values()).sort((a, b) => b.collected - a.collected || b.bookings - a.bookings);
  const maxCollected = Math.max(1, ...centreRows.map(c => c.collected));

  /* --- per service --- */
  const bySvc = new Map();
  bkRows.forEach(b => {
    const s = b.service || {};
    const key = s.name || '—';
    if (!bySvc.has(key)) bySvc.set(key, { name: key, count: 0, revenue: 0 });
    const e = bySvc.get(key);
    e.count += 1;
    e.revenue += Number(b.amount || 0);
  });
  const svcRows = Array.from(bySvc.values()).sort((a, b) => b.count - a.count || b.revenue - a.revenue);
  const maxCount = Math.max(1, ...svcRows.map(s => s.count));

  /* --- status mix --- */
  const mix = {};
  bkRows.forEach(b => { mix[b.status] = (mix[b.status] || 0) + 1; });
  const mixRows = Object.entries(mix).sort((a, b) => b[1] - a[1]);
  const maxMix = Math.max(1, ...mixRows.map(m => m[1]));

  /* --- best day --- */
  const days = ov.days || [];
  const bestDay = days.reduce((a, b) => (!a || Number(b.revenue) > Number(a.revenue) ? b : a), null);

  const summary = `<div class="stat-strip">
    <div class="stat-cell"><div class="sc-label">Bookings</div><div class="sc-val">${h(String(bkRows.length))}</div></div>
    <div class="stat-cell"><div class="sc-label">Collected</div><div class="sc-val">${h(inr(collected))}</div></div>
    <div class="stat-cell"><div class="sc-label">Refunded</div><div class="sc-val" style="color:var(--danger)">${h(inr(refunded))}</div></div>
    <div class="stat-cell"><div class="sc-label">Avg booking value</div><div class="sc-val">${h(inr(avgTicket))}</div></div>
    <div class="stat-cell"><div class="sc-label">Completion rate</div><div class="sc-val">${pct(completed, bkRows.length)}%</div></div>
    <div class="stat-cell"><div class="sc-label">Best revenue day</div><div class="sc-val" style="font-size:15px">${bestDay ? h(fmtDate(bestDay.date)) : '—'}</div></div>
  </div>`;

  const centresCard = `<section class="card">
    <div class="card-head"><h3>${I.building} Top centres by revenue</h3><span class="card-sub">${centreRows.length} centres trading</span></div>
    ${centreRows.length ? `<div class="table-wrap"><table class="tbl" style="min-width:640px">
      <thead><tr><th>#</th><th>Centre</th><th class="num">Bookings</th><th class="num">Collected</th><th class="num">Refunded</th><th>Share</th></tr></thead>
      <tbody>${centreRows.map((c, i) => `<tr>
        <td><span class="rank-badge${i === 0 ? ' gold' : ''}">${i + 1}</span></td>
        <td><div class="title-cell">${h(c.name)}</div><span class="sub">${h(c.area)}${c.verified ? ' · verified' : ''}</span></td>
        <td class="num">${h(String(c.bookings))}</td>
        <td class="num bold">${h(inr(c.collected))}</td>
        <td class="num" style="color:${c.refunded ? 'var(--danger)' : 'var(--muted)'}">${c.refunded ? h(inr(c.refunded)) : '—'}</td>
        <td style="min-width:96px">${perfBar(c.collected, maxCollected)}</td>
      </tr>`).join('')}</tbody></table></div>`
      : emptyState({ icon: I.building, title: 'No centre activity yet', body: 'Revenue splits appear once bookings start flowing.' })}
  </section>`;

  const servicesCard = `<section class="card">
    <div class="card-head"><h3>${I.spark} Service popularity</h3><span class="card-sub">By bookings</span></div>
    ${svcRows.length ? `<div class="stack-16">${svcRows.map(s => `
      <div>
        <div class="row-between" style="margin-bottom:7px">
          <span class="cell-flex gap-8">${svcIcon('')}<span class="bold small">${h(s.name)}</span></span>
          <span class="small num"><b>${h(String(s.count))}</b> <span class="muted">· ${h(inr(s.revenue))}</span></span>
        </div>
        ${perfBar(s.count, maxCount)}
      </div>`).join('')}</div>`
      : emptyState({ icon: I.spark, title: 'No bookings yet', body: 'Service mix appears once customers start booking.' })}
    <hr class="divider">
    <div class="card-head" style="margin-bottom:12px"><h3>${I.gauge} Booking outcomes</h3></div>
    ${mixRows.length ? `<div class="stack-12">${mixRows.map(([status, n]) => `
      <div>
        <div class="row-between" style="margin-bottom:6px">${stageBadge(status)}<span class="small num bold">${h(String(n))} · ${pct(n, bkRows.length)}%</span></div>
        ${perfBar(n, maxMix)}
      </div>`).join('')}</div>` : '<div class="muted small">No bookings to break down.</div>'}
    <hr class="divider">
    <div class="row-between"><span class="small muted" style="font-weight:650">Lifetime revenue (KPI)</span><span class="bold num">${h(inr(k.revenue_total || 0))}</span></div>
    <div class="row-between" style="margin-top:8px"><span class="small muted" style="font-weight:650">Cancelled bookings</span><span class="bold num">${h(String(cancelled))}</span></div>
  </section>`;

  host.innerHTML = summary + `<div class="perf-grid">${centresCard}${servicesCard}</div>`;
}

/* ============================================================
   BOOT
   ============================================================ */
function boot() {
  bindAuth();
  window.addEventListener('hashchange', () => {
    const shellOpen = !document.getElementById('shell').classList.contains('hide');
    if (shellOpen) route();
  });
  if (App.token && App.user && App.user.role === 'admin') {
    enterShell();
  } else if (App.token && App.user) {
    showAuth(`You are signed in as ${App.user.name || App.user.phone} with the “${App.user.role}” role — this console requires an admin account.`);
  } else {
    showAuth();
  }
}
boot();

/* ---------------- Email (SMTP) ---------------- */
let mailStream = null;

function closeMailStream() { try { mailStream && mailStream.close(); } catch {} mailStream = null; }

function mailRow(r) {
  const cls = r.status === 'sent' ? 'success' : r.status === 'captured' ? 'warn' : r.status === 'failed' ? 'danger' : '';
  return `<tr>
    <td>${h(r.to_addr)}</td>
    <td>${h((r.subject || '').slice(0, 46))}</td>
    <td><span class="badge ${cls}">${h(r.status)}</span></td>
    <td>${h(r.channel || '—')}</td>
    <td class="muted small">${h(relTime(r.created_at))}</td>
    <td class="muted small">${h((r.error || '').slice(0, 50))}</td>
  </tr>`;
}

async function refreshMailLog(host) {
  const d = await api('/api/admin/mail');
  const body = host.querySelector('#mail-rows');
  if (!body) return;
  body.innerHTML = (d.recent || []).map(mailRow).join('') || '<tr><td colspan="6" class="muted">No email yet.</td></tr>';
  const badge = host.querySelector('#mail-state');
  if (badge) {
    badge.className = 'badge ' + (d.status.configured ? 'success' : 'warn');
    badge.textContent = d.status.configured ? 'SMTP ON · ' + d.status.host : 'Captured (no SMTP configured)';
  }
}

async function renderMail(host, alive) {
  closeMailStream();
  const d = await api('/api/admin/mail');
  if (!alive()) return;
  const s = d.status || {};
  const c = s.counts || {};

  host.innerHTML = `
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="card-title">
        <div><h2>Email delivery</h2><p>OTP codes, booking confirmations and wash updates are emailed from this server. Every message is logged below, live.</p></div>
        <span class="badge ${s.configured ? 'success' : 'warn'}" id="mail-state">${s.configured ? 'SMTP ON · ' + h(s.host) : 'Captured (no SMTP configured)'}</span>
      </div>
      <div class="row gap-16 wrap" style="margin-top:6px">
        <div class="meta-pill">Sent: <b>${c.sent || 0}</b></div>
        <div class="meta-pill">Captured: <b>${c.captured || 0}</b></div>
        <div class="meta-pill">Failed: <b>${c.failed || 0}</b></div>
        <div class="meta-pill">Total: <b>${c.total || 0}</b></div>
        <div class="meta-pill">Password saved: <b>${s.has_password ? 'yes' : 'no'}</b></div>
      </div>
    </div>

    <div class="split">
      <div class="card card-pad">
        <div class="card-title"><div><h2>SMTP settings</h2><p>Gmail, Brevo, Resend, Zoho, SES — anything with SMTP works. Saved in the database, no restart.</p></div></div>
        <form id="mail-form" novalidate>
          <div class="field"><label for="m-preset">Provider</label>
            <select class="select" id="m-preset">
              <option value="">— choose one to fill the fields —</option>
              <option value="gmail">Gmail / Google Workspace</option>
              <option value="outlook">Outlook / Hotmail / Microsoft 365</option>
              <option value="zoho">Zoho Mail</option>
              <option value="brevo">Brevo (300 free/day)</option>
              <option value="resend">Resend</option>
              <option value="ses">Amazon SES</option>
              <option value="custom">Other / my own domain</option>
            </select>
            <div class="hint" id="m-help">Gmail and Outlook need an <b>app password</b> (16 characters), not your normal password.</div>
          </div>
          <div class="form-row">
            <div class="field"><label for="m-host">SMTP host</label><input class="input" id="m-host" placeholder="smtp.gmail.com" value="${h(s.host || '')}"></div>
            <div class="field"><label for="m-port">Port</label><input class="input" id="m-port" inputmode="numeric" placeholder="587" value="${h(String(s.port || 587))}"></div>
          </div>
          <div class="field"><label for="m-user">Username</label><input class="input" id="m-user" placeholder="you@gmail.com" value="${h(s.user || '')}"></div>
          <div class="field"><label for="m-pass">Password / app password ${s.has_password ? '· saved' : ''}</label><input class="input" id="m-pass" type="password" placeholder="${s.has_password ? 'leave blank to keep the saved one' : 'app password'}"></div>
          <div class="form-row">
            <div class="field"><label for="m-fromname">From name</label><input class="input" id="m-fromname" value="${h(s.from_name || 'Washivo')}"></div>
            <div class="field"><label for="m-fromemail">From address</label><input class="input" id="m-fromemail" placeholder="no-reply@washivo.in" value="${h(s.from_email || '')}"></div>
          </div>
          <label class="chk"><input type="checkbox" id="m-secure" ${s.secure ? 'checked' : ''}> Use TLS on connect (port 465)</label>
          <div class="form-row" style="margin-top:14px">
            <button class="btn btn-primary" id="m-save" type="submit">Save &amp; test connection</button>
            <button class="btn btn-outline" id="m-test" type="button">Send test email</button>
          </div>
          <div id="m-msg" class="muted small" style="margin-top:10px"></div>
        </form>
      </div>

      <div class="card card-pad">
        <div class="card-title"><div><h2>Delivery log</h2><p>Newest first — updates as messages are sent.</p></div></div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>To</th><th>Subject</th><th>Status</th><th>Channel</th><th>When</th><th>Error</th></tr></thead>
            <tbody id="mail-rows">${(d.recent || []).map(mailRow).join('') || '<tr><td colspan="6" class="muted">No email yet.</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    </div>`;

  const msg = (t, cls = 'muted') => { const el = host.querySelector('#m-msg'); el.className = cls + ' small'; el.textContent = t; };

  const PRESETS = {
    gmail:   { host: 'smtp.gmail.com', port: 587, secure: false, help: 'Gmail: turn on 2-Step Verification, then create an <b>App password</b> and paste it here.', link: 'https://myaccount.google.com/apppasswords' },
    outlook: { host: 'smtp-mail.outlook.com', port: 587, secure: false, help: 'Outlook: create an <b>app password</b> under Security → Advanced options.', link: 'https://account.live.com/proofs/AppPassword' },
    zoho:    { host: 'smtp.zoho.in', port: 587, secure: false, help: 'Zoho: enable IMAP, then create an <b>app-specific password</b>.', link: 'https://accounts.zoho.in/home#security' },
    brevo:   { host: 'smtp-relay.brevo.com', port: 587, secure: false, help: 'Brevo: SMTP key from Settings → SMTP & API. 300 emails/day free.', link: 'https://app.brevo.com/settings/keys/smtp' },
    resend:  { host: 'smtp.resend.com', port: 587, secure: false, help: 'Resend: username is literally <b>resend</b>, password is your API key.', link: 'https://resend.com/api-keys' },
    ses:     { host: 'email-smtp.ap-south-1.amazonaws.com', port: 587, secure: false, help: 'SES: use SMTP credentials from the console (not your AWS keys).', link: 'https://console.aws.amazon.com/ses/' },
    custom:  { host: '', port: 587, secure: false, help: 'Any host that speaks SMTP. Port 465 = TLS on connect, 587 = STARTTLS.', link: '' },
  };

  host.querySelector('#m-preset').addEventListener('change', (e) => {
    const p = PRESETS[e.target.value];
    if (!p) return;
    host.querySelector('#m-host').value = p.host;
    host.querySelector('#m-port').value = String(p.port);
    host.querySelector('#m-secure').checked = p.secure;
    const help = host.querySelector('#m-help');
    help.innerHTML = p.help + (p.link ? ` <a href="${p.link}" target="_blank" rel="noopener" style="color:#0B66B4;font-weight:700">Open the page</a>` : '');
  });

  host.querySelector('#mail-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = host.querySelector('#m-save');
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Saving…';
    try {
      const payload = {
        host: host.querySelector('#m-host').value.trim(),
        port: Number(host.querySelector('#m-port').value || 587),
        secure: host.querySelector('#m-secure').checked,
        user: host.querySelector('#m-user').value.trim(),
        pass: host.querySelector('#m-pass').value,
        from_name: host.querySelector('#m-fromname').value.trim(),
        from_email: host.querySelector('#m-fromemail').value.trim(),
        enabled: true,
      };
      const r = await api('/api/admin/mail', { method: 'POST', body: payload });
      msg(r.verify && r.verify.ok ? '✓ ' + r.verify.message : 'Saved, but the connection test failed: ' + (r.verify && r.verify.message || 'unknown'),
          r.verify && r.verify.ok ? 'ok small' : 'warn small');
      await refreshMailLog(host);
    } catch (err) {
      msg(err.message || 'Could not save', 'danger small');
    } finally { btn.disabled = false; btn.textContent = old; }
  });

  host.querySelector('#m-test').addEventListener('click', async () => {
    const btn = host.querySelector('#m-test');
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Sending…';
    try {
      const r = await api('/api/admin/mail/test', { method: 'POST', body: {} });
      msg(r.ok ? `✓ ${r.mode === 'smtp' ? 'Sent to ' + (r.to || 'the from address') : 'Captured locally (configure SMTP to deliver)'}` : '✗ ' + (r.error || 'failed'),
          r.ok ? 'ok small' : 'danger small');
      await refreshMailLog(host);
    } catch (err) { msg(err.message || 'failed', 'danger small'); }
    finally { btn.disabled = false; btn.textContent = old; }
  });

  // live log: every send shows up without a refresh
  try {
    const tok = localStorage.getItem('wv_admin_token') || '';
    mailStream = new EventSource('/api/stream?token=' + encodeURIComponent(tok));
    const onMail = () => refreshMailLog(host);
    mailStream.addEventListener('mail:update', onMail);
  } catch {}
}

window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#/email')) closeMailStream(); });

/* ---------------- Payments & the permanent QR ---------------- */
async function renderPayments(host, alive) {
  const cfg = await api('/api/pay/config');
  if (!alive()) return;
  const mode = cfg.mode || 'sandbox';
  const qr = cfg.qr && cfg.qr.url ? cfg.qr.url : '';
  const option = (v, label, hint) => `
    <label class="pay-mode ${mode === v ? 'on' : ''}" data-mode="${v}">
      <input type="radio" name="pay-mode" value="${v}" ${mode === v ? 'checked' : ''}>
      <span><b>${label}</b><i>${hint}</i></span>
    </label>`;

  host.innerHTML = `
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="card-title">
        <div><h2>How customers pay</h2><p>Direct UPI needs no gateway and no fee: the money goes straight to your UPI ID, and the shop confirms each payment.</p></div>
        <span class="badge ${mode === 'upi' ? 'success' : mode === 'razorpay' ? 'success' : 'warn'}">${mode === 'upi' ? 'UPI direct' : mode === 'razorpay' ? 'Razorpay live' : 'Sandbox'}</span>
      </div>
      <div class="pay-modes">
        ${option('upi', 'UPI QR (recommended)', 'Customers scan your permanent QR, pay the amount, then paste the UTR. The shop confirms it.')}
        ${option('razorpay', 'Razorpay (automatic)', 'Payments verify themselves. Needs gateway keys.')}
        ${option('cash', 'Pay at the centre', 'The slot is reserved and confirmed now; the shop collects cash or UPI at the counter. No gateway needed — this is the safe mode to launch in before online payments are live.')}
        ${option('sandbox', 'Sandbox', 'For testing only — no money moves.')}
      </div>
    </div>

    <div class="split">
      <div class="card card-pad">
        <div class="card-title"><div><h2>Your UPI ID</h2><p>This is the account customers pay into. It is printed inside the QR.</p></div></div>
        <form id="pay-form" novalidate>
          <div class="field"><label for="p-vpa">UPI ID</label>
            <input class="input" id="p-vpa" placeholder="yourname@okhdfcbank" value="${h(cfg.vpa || '')}"></div>
          <div class="field"><label for="p-payee">Payee name shown in the UPI app</label>
            <input class="input" id="p-payee" placeholder="Washivo" value="${h(cfg.payee || 'Washivo')}"></div>
          <button class="btn btn-primary" id="p-save" type="submit">Save &amp; build the QR</button>
          <div id="p-msg" class="muted small" style="margin-top:10px"></div>
        </form>
        <hr class="divider">
        <p class="muted small">This QR is permanent: the same image keeps working, and it is safe to print or stick on the counter.</p>
      </div>

      <div class="card card-pad" style="text-align:center">
        <div class="card-title" style="text-align:left"><div><h2>Permanent QR</h2><p>${qr ? 'Scans straight into any UPI app.' : 'Add a UPI ID to generate it.'}</p></div></div>
        ${qr ? `<div class="qr-preview"><img id="qr-img" src="${qr}" alt="UPI QR" width="260" height="260"></div>
        <div class="bold" style="font-size:15px;margin-top:8px">${h(cfg.payee || 'Washivo')}</div>
        <div class="muted small" style="font-family:monospace">${h(cfg.vpa || '')}</div>
        <div class="row gap-16 wrap" style="justify-content:center;margin-top:14px">
          <a class="btn btn-outline" href="${qr}" download="washivo-upi-qr.png">Download PNG</a>
          <a class="btn btn-outline" href="/pay-poster.html" target="_blank">Printable poster</a>
        </div>` : '<div class="muted">No UPI ID yet.</div>'}
      </div>
    </div>`;

  const msg = (t, cls = 'muted') => { const el = host.querySelector('#p-msg'); el.className = cls + ' small'; el.textContent = t; };

  host.querySelectorAll('.pay-mode').forEach((el) => {
    el.addEventListener('click', async () => {
      const v = el.dataset.mode;
      host.querySelectorAll('.pay-mode').forEach((x) => x.classList.toggle('on', x === el));
      try {
        await api('/api/admin/payments/settings', { method: 'POST', body: { mode: v } });
        Toast.show('Payment mode updated', v === 'upi' ? 'Customers will pay to your UPI QR.' : v === 'razorpay' ? 'Razorpay handles verification.' : 'Sandbox for testing.', 'success');
        route();
      } catch (e) { Toast.show('Could not switch', e.message, 'error'); }
    });
  });

  // one-glance live status, added after render so it never fights the template
  const isLive = mode === 'upi' && cfg.vpa && !/washivo@okaxis/.test(cfg.vpa);
  host.insertAdjacentHTML('afterbegin', `
    <div class="card card-pad" style="margin-bottom:18px;border-left:4px solid ${isLive ? '#1E9E63' : '#E8A317'}">
      <div class="card-title" style="margin-bottom:6px">
        <div><h2 style="margin:0">${isLive ? '🟢 Live — customers pay you directly' : '🟡 Not live yet — one field to go'}</h2>
        <p style="margin:4px 0 0">${isLive
          ? 'Payments go to <b>' + h(cfg.vpa) + '</b>. Every booking shows this QR; the customer pastes the UTR and you confirm it in Shop mode.'
          : 'Type the UPI ID where you want the money and press save — the QR builds itself and checkout switches to UPI straight away.'}</p></div>
      </div>
      ${isLive ? '' : '<div class="row gap-16 wrap"><div class="meta-pill">1 · type your UPI ID</div><div class="meta-pill">2 · Save &amp; build the QR</div><div class="meta-pill">Done — live</div></div>'}
    </div>`);

  host.querySelector('#pay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = host.querySelector('#p-save');
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Building…';
    try {
      const r = await api('/api/admin/payments/settings', { method: 'POST', body: {
        mode: host.querySelector('.pay-mode.on')?.dataset.mode || mode,
        vpa: host.querySelector('#p-vpa').value.trim(),
        payee: host.querySelector('#p-payee').value.trim(),
      } });
      msg(r.qr ? '✓ QR built for ' + r.vpa : 'Saved', 'ok small');
      await route();
    } catch (err) { msg(err.message || 'Could not save', 'danger small'); }
    finally { btn.disabled = false; btn.textContent = old; }
  });
}
