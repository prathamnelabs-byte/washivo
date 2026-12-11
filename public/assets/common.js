/* WASHIVO shared client library: auth, api, toasts, live SSE, helpers */
'use strict';

/* Each surface (customer / centre / admin) sets window.WV_STORAGE_PREFIX BEFORE this
   script loads, so staff or admin sessions never overwrite the customer's login. */
const _PFX = (typeof WV_STORAGE_PREFIX !== 'undefined' && WV_STORAGE_PREFIX) ? WV_STORAGE_PREFIX : 'wv';
const _LOGIN = (typeof WV_LOGIN_PATH !== 'undefined' && WV_LOGIN_PATH) ? WV_LOGIN_PATH : '/';

const App = {
  token: localStorage.getItem(_PFX + '_token') || '',
  user: JSON.parse(localStorage.getItem(_PFX + '_user') || 'null'),
  storagePrefix: _PFX,

  setSession(token, user) {
    this.token = token;
    this.user = user;
    localStorage.setItem(_PFX + '_token', token);
    localStorage.setItem(_PFX + '_user', JSON.stringify(user));
  },
  clearSession() {
    this.token = '';
    this.user = null;
    localStorage.removeItem(_PFX + '_token');
    localStorage.removeItem(_PFX + '_user');
  },
  requireRole(role) {
    if (!this.user || (role && this.user.role !== role)) return false;
    return true;
  },

  /* ---------------- real OS notifications (Web Push) ---------------- */
  push: {
    supported() {
      return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    },
    permission() {
      if (!this.supported()) return 'unsupported';
      return Notification.permission;
    },
    _key(publicKey) {
      const pad = '='.repeat((4 - (publicKey.length % 4)) % 4);
      const b64 = (publicKey + pad).replace(/-/g, '+').replace(/_/g, '/');
      const raw = atob(b64);
      const out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    },
    async _reg() {
      if (!('serviceWorker' in navigator)) return null;
      try { return await navigator.serviceWorker.ready; } catch { return null; }
    },
    async current() {
      const reg = await this._reg();
      if (!reg || !reg.pushManager) return null;
      return reg.pushManager.getSubscription();
    },
    async enable() {
      if (!this.supported()) return { ok: false, reason: 'unsupported' };
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return { ok: false, reason: perm };
      const reg = await this._reg();
      if (!reg) return { ok: false, reason: 'no-service-worker' };
      const info = await App.api('/api/push/key', { silent: true });
      if (!info.available || !info.publicKey) return { ok: false, reason: 'server' };
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: this._key(info.publicKey) });
      }
      await App.api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), platform: navigator.platform || '' } });
      return { ok: true };
    },
    async disable() {
      const sub = await this.current();
      if (sub) { try { await App.api('/api/push/unsubscribe', { method: 'POST', body: { subscription: sub.toJSON() }, silent: true }); } catch {} await sub.unsubscribe().catch(() => {}); }
      return { ok: true };
    },
    async test() {
      try { return await App.api('/api/push/test', { method: 'POST', body: {} }); }
      catch (e) { return { ok: false, error: e.message || 'failed' }; }
    },
    /* silent: re-attach an existing permission after a reload or a new login */
    async auto() {
      if (!this.supported() || Notification.permission !== 'granted') return;
      try { await this.enable(); } catch {}
    }
  },

  async api(path, { method = 'GET', body, silent } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: 'Bearer ' + this.token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      if (!silent) Toast.show('You appear to be offline', 'Check your internet connection and try again.', 'error');
      throw { status: 0, message: 'Network error' };
    }
    let data = {};
    try { data = await res.json(); } catch { }
    if (!res.ok) {
      if (res.status === 401 && this.user) {
        this.clearSession();
        location.href = _LOGIN;
        return;
      }
      const err = { status: res.status, message: data.error || 'Something went wrong', code: data.code };
      if (!silent) Toast.show('Washivo', err.message, 'error');
      throw err;
    }
    return data;
  },
};

/* ---------------- toast ---------------- */
const Toast = {
  show(title, body, type = '') {
    let host = document.querySelector('.toasts');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toasts';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    const ico = type === 'success'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>'
      : type === 'error'
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';
    el.innerHTML = `${ico}<div><div class="t-title">${escapeHtml(title)}</div>${body ? `<div class="t-body">${escapeHtml(body)}</div>` : ''}</div>`;
    host.appendChild(el);
    setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 260); }, 3600);
  },
};

/* ---------------- live updates (SSE) ---------------- */
const Live = {
  es: null,
  handlers: {},
  connect() {
    if (!App.token || this.es) return;
    try {
      this.es = new EventSource('/api/stream?token=' + encodeURIComponent(App.token));
      this.es.addEventListener('notification', (e) => {
        const n = JSON.parse(e.data);
        if (n.title) {
          Toast.show(n.title, n.body || '', '');
          nativeNotify(n.title, n.body || '');
        }
        this.emit('notification', n);
      });
      this.es.addEventListener('booking:update', (d) => this.emit('booking:update', JSON.parse(d.data)));
      this.es.addEventListener('centre:update', (d) => this.emit('centre:update', JSON.parse(d.data)));
      this.es.onerror = () => { this.es.close(); this.es = null; setTimeout(() => this.connect(), 4000); };
    } catch { }
  },
  on(event, fn) { (this.handlers[event] = this.handlers[event] || []).push(fn); },
  emit(event, data) { (this.handlers[event] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); },
  disconnect() { if (this.es) { this.es.close(); this.es = null; } },
};

/* ---------------- helpers ---------------- */
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/* ---------------- visual FX: ripple, confetti, stagger ---------------- */
document.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.btn');
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const size = Math.max(r.width, r.height);
  const s = document.createElement('span');
  s.className = 'ripple';
  s.style.width = s.style.height = size + 'px';
  s.style.left = (e.clientX - r.left - size / 2) + 'px';
  s.style.top = (e.clientY - r.top - size / 2) + 'px';
  btn.appendChild(s);
  setTimeout(() => s.remove(), 600);
}, { passive: true });

function confettiBurst(host) {
  const root = host || document.querySelector('.app') || document.body;
  const colors = ['#1890F0', '#4FC3F0', '#00549C', '#F7B500', '#12A150', '#FFFFFF'];
  for (let i = 0; i < 34; i++) {
    const p = document.createElement('i');
    p.className = 'confetti-piece';
    p.style.left = (8 + Math.random() * 84) + '%';
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = (1.1 + Math.random() * 1.1) + 's';
    p.style.animationDelay = (Math.random() * .35) + 's';
    p.style.width = (6 + Math.random() * 6) + 'px';
    p.style.height = (10 + Math.random() * 8) + 'px';
    root.appendChild(p);
    setTimeout(() => p.remove(), 2600);
  }
}

function staggerIn(scope) {
  const sel = '.centre-card, .bk-card, .svc-row, .veh-card, .ntf-item, .queue-tile, .pay-method, .review-item, .stat-tile';
  const nodes = (scope || document).querySelectorAll(sel);
  nodes.forEach((n, i) => {
    n.classList.remove('rise');
    void n.offsetWidth;
    n.style.animationDelay = Math.min(i * 45, 400) + 'ms';
    n.classList.add('rise');
  });
}

/* native OS notifications — only when the user already granted permission */
function nativeNotify(title, body) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.hasFocus && document.hasFocus()) return; // don't double up with the in-app toast
    new Notification('Washivo · ' + title, { body, icon: '/assets/washivo-mark.png', tag: 'washivo' });
  } catch { }
}
async function askNotifyPermission() {
  try {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    return await Notification.requestPermission();
  } catch { return 'denied'; }
}
function inr(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); }
function fmtDate(ds, opts = {}) {
  try {
    const d = new Date(ds + 'T00:00:00+05:30');
    return d.toLocaleDateString('en-IN', opts.full ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' });
  } catch { return ds; }
}
function fmtTime(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${String(m).padStart(2, '0')} ${ap}`;
}
function relTime(ts) {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return hrs + ' h ago';
  const days = Math.round(hrs / 24);
  return days === 1 ? 'yesterday' : days + ' days ago';
}
function etaText(ts) {
  if (!ts) return '—';
  const mins = Math.max(0, Math.round((ts - Date.now()) / 60000));
  if (mins <= 0) return 'any moment now';
  if (mins < 60) return `in ~${mins} min`;
  return `at ${new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}
function todayStr() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function stars(rating, size = 13) {
  const full = Math.round(Number(rating));
  let out = '';
  for (let i = 1; i <= 5; i++) {
    out += `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${i <= full ? '#F7B500' : 'none'}" stroke="#F7B500" stroke-width="2" stroke-linejoin="round"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>`;
  }
  return `<span class="row gap-6" style="vertical-align:-2px">${out}</span>`;
}
function openState(open, hours) {
  return open
    ? `<span class="badge success"><span class="dot"></span>Open now</span>`
    : `<span class="badge neutral"><span class="dot"></span>Closed</span>`;
}
function svcIcon(cat) {
  if (cat === 'exterior') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17h18M5 17V9l2-4h10l2 4v8"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/><path d="M9 5.5c.8 1.2 1.6 1.2 2.4 0s1.6-1.2 2.4 0 1.6 1.2 2.4 0"/></svg>`;
  if (cat === 'interior') return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18v-6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6"/><path d="M7 9V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v3"/><path d="M4 18h16M6 18v2M18 18v2"/></svg>`;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 1.9 4.5L18.5 9l-4.6 1.5L12 15l-1.9-4.5L5.5 9l4.6-1.5L12 3z"/><path d="M18.5 15.5 19.5 18l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5z"/></svg>`;
}
function vehSilhouette() {
  return `<svg viewBox="0 0 64 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" width="64" height="32"><path d="M6 22h52M10 22V14l6-8h24l8 8h6v8"/><circle cx="18" cy="22" r="4" fill="#fff"/><circle cx="46" cy="22" r="4" fill="#fff"/></svg>`;
}
function stageBadge(status) {
  const map = {
    pending_payment: ['warn', 'Awaiting payment'],
    pending_approval: ['warn', 'Awaiting centre'],
    declined: ['danger', 'Declined · refunded'],
    payment_failed: ['danger', 'Payment failed'],
    confirmed: ['success', 'Confirmed'],
    in_progress: ['warn', 'Washing in progress'],
    completed: ['success', 'Completed'],
    cancelled: ['neutral', 'Cancelled'],
    no_show: ['danger', 'No-show'],
  };
  const [cls, label] = map[status] || ['neutral', status];
  return `<span class="badge ${cls}">${label}</span>`;
}
function debounce(fn, ms = 350) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

/* ---------- one-time "turn on notifications" chip, shared by every surface ---------- */
(function pushPrompt() {
  const KEY = 'wv_push_ask';
  function recentlyDismissed() {
    try { const t = Number(localStorage.getItem(KEY) || 0); return Date.now() - t < 3 * 86400e3; } catch { return false; }
  }
  function chip() {
    let el = document.getElementById('wv-push-chip');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'wv-push-chip';
    el.className = 'push-chip';
    el.innerHTML =
      '<span class="pc-ico">🔔</span>' +
      '<span class="pc-txt"><b>Turn on notifications</b><i>Booking updates and your OTP, right on the phone.</i></span>' +
      '<button class="pc-yes" type="button">Turn on</button>' +
      '<button class="pc-no" type="button" aria-label="Not now">✕</button>';
    document.body.appendChild(el);
    el.querySelector('.pc-yes').addEventListener('click', async () => {
      const btn = el.querySelector('.pc-yes');
      btn.disabled = true; btn.textContent = 'Turning on…';
      const r = await App.push.enable();
      if (r.ok) {
        await App.push.test();
        el.remove();
        if (window.Toast) Toast.show('Notifications on', 'We will ping you when your wash moves.', 'success');
      } else {
        btn.disabled = false; btn.textContent = 'Turn on';
        if (window.Toast) Toast.show('Could not enable', r.reason === 'denied' ? 'Allow notifications in your browser settings.' : 'Try again from the browser menu.', 'error');
      }
    });
    el.querySelector('.pc-no').addEventListener('click', () => {
      try { localStorage.setItem(KEY, String(Date.now())); } catch {}
      el.remove();
    });
    setTimeout(() => { if (!el.isConnected) return; el.classList.add('show'); }, 1200);
    return el;
  }
  window.addEventListener('load', () => {
    if (!App.push.supported()) return;
    if (Notification.permission !== 'default') { App.push.auto(); return; }
    if (recentlyDismissed()) return;
    if (!App.token && !localStorage.getItem(App.storagePrefix + '_token')) return;
    setTimeout(chip, 2500);
  });
})();
