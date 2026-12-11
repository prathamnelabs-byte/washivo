/* ============================================================
   WASHIVO customer app — core: router, auth, discovery, detail
   ============================================================ */
'use strict';

/* ---------------- router ---------------- */
const Router = {
  routes: {},
  current: null,
  params: {},
  state: { compare: new Set(), compareCap: 3 },

  register(pattern, handler) {
    const keys = [];
    const rx = new RegExp('^' + pattern.replace(/:[a-zA-Z_]+/g, m => { keys.push(m.slice(1)); return '([^/]+)'; }) + '$');
    this.routes[pattern] = { rx, keys, handler };
  },
  go(hash, replace) {
    if (replace) location.replace('#' + hash);
    else location.hash = hash;
  },
  parse() {
    const h = location.hash.replace(/^#/, '') || '/';
    return h;
  },
  async render() {
    const path = this.parse();
    // tab bar visibility
    const noTabs = ['/', '/login', '/signup', '/otp', '/onboarding', '/owner', '/join'];
    const tabbar = document.getElementById('tabbar');
    tabbar.classList.toggle('hide', !App.user || noTabs.includes(path) || path.startsWith('/book-flow') || path.startsWith('/track/'));

    let matched = null, params = {};
    for (const k in this.routes) {
      const m = path.match(this.routes[k].rx);
      if (m) {
        matched = this.routes[k];
        this.keys = this.routes[k].keys;
        this.keys.forEach((key, i) => { params[key] = decodeURIComponent(m[i + 1]); });
        break;
      }
    }
    if (!matched) {
      if (App.user) matched = this.routes['/home'] || this.routes['/'];
      else matched = this.routes['/'];
      params = {};
    }
    this.current = path;
    this.params = params;
    const host = document.getElementById('screens');
    host.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'screen' + (noTabs.includes(path) || path.startsWith('/book-flow') || path.startsWith('/track/') ? ' no-tabs' : '');
    host.appendChild(el);
    try {
      await matched.handler(el, params);
    } catch (e) {
      if (e && e.status === 401) return;
      console.error(e);
      el.innerHTML = `<div class="page"><div class="empty">
        <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg></div>
        <h3>Something went wrong</h3><p>${escapeHtml(e.message || 'Unexpected error')}</p>
        <button class="btn btn-primary" onclick="Router.render()">Try again</button></div></div>`;
    }
    requestAnimationFrame(() => { try { staggerIn(host); } catch { } });
    // active tab
    document.querySelectorAll('.tab').forEach(t => {
      const map = { home: '/home', bookings: '/bookings', vehicles: '/vehicles', profile: '/profile' };
      t.classList.toggle('active', map[t.dataset.tab] === path);
    });
    updateNotifDot();
  },

  boot() {
    window.addEventListener('hashchange', () => this.render());
    document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
      const target = { home: '/home', bookings: '/bookings', vehicles: '/vehicles', profile: '/profile', 'book-new': '/book' }[t.dataset.tab];
      if (target) this.go(target);
    }));
    // splash
    setTimeout(() => {
      const s = document.getElementById('screen-splash');
      s.classList.add('gone');
      setTimeout(() => s.remove(), 600);
      this.render();
    }, 1500);
    if (App.token) { Live.connect(); }
    Live.on('notification', updateNotifDot);
    Live.on('booking:update', () => {
      const p = Router.current || '';
      if (p.startsWith('/track/') || p === '/bookings' || p.startsWith('/booking/')) Router.render();
    });
    // a centre changed something (hours, photos, prices, closed slot) → refresh what is on screen
    Live.on('centre:update', () => {
      const p = Router.current || '';
      if (p === '/home' || p.startsWith('/centre/') || p === '/compare' || p.startsWith('/book/') || p === '/book') {
        clearTimeout(window.__wvCentreRefresh);
        window.__wvCentreRefresh = setTimeout(() => Router.render(), 350);
      }
    });
  },
};

/* ---------------- shared UI ---------------- */
function hdrBack(title, right = '') {
  return `<div class="hdr"><div class="hdr-row">
    <button class="back-btn" onclick="history.length>1?history.back():Router.go('/home')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
    </button>
    <h2 style="font-size:17px;font-weight:800">${escapeHtml(title)}</h2>
    <div style="width:40px">${right}</div>
  </div></div>`;
}
function hdrShadow() {
  setTimeout(() => {
    document.querySelectorAll('.screen').forEach(sc => {
      const h = sc.querySelector('.hdr');
      if (!h) return;
      sc.addEventListener('scroll', () => h.classList.toggle('stuck', sc.scrollTop > 6), { passive: true });
    });
  }, 0);
}
function skeleton(h = 150, w = '100%') {
  return `<div class="skeleton" style="height:${h}px;width:${w}"></div>`;
}
async function openSheet(html) {
  const host = document.getElementById('sheet-host');
  document.getElementById('sheet').innerHTML = `<div class="sheet-grab"></div>${html}`;
  host.classList.remove('hide');
  host.onclick = (e) => { if (e.target === host) closeSheet(); };
}
function closeSheet() { document.getElementById('sheet-host').classList.add('hide'); }
async function updateNotifDot() {
  if (!App.user) return;
  try {
    const { unread } = await App.api('/api/notifications', { silent: true });
    document.getElementById('tab-dot').classList.toggle('hide', !unread);
    document.querySelectorAll('.icon-btn .ping').forEach(p => p.classList.toggle('hide', !unread));
  } catch { }
}

/* ---------------- geolocation ---------------- */
let USER_LOC = JSON.parse(localStorage.getItem('wv_loc') || 'null');
function locate(cb) {
  if (USER_LOC) { cb(USER_LOC); return; }
  if (!navigator.geolocation) { cb(null); return; }
  navigator.geolocation.getCurrentPosition(
    pos => {
      USER_LOC = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      localStorage.setItem('wv_loc', JSON.stringify(USER_LOC));
      cb(USER_LOC);
    },
    () => cb(null),
    { timeout: 7000, maximumAge: 300000 }
  );
}
function locQuery() { return USER_LOC ? `lat=${USER_LOC.lat}&lng=${USER_LOC.lng}` : ''; }

/* ============================================================
   AUTH SCREENS
   ============================================================ */
Router.register('/', (el) => {
  if (App.user) return Router.go('/home', true);
  if (!localStorage.getItem('wv_onboarded')) return Router.go('/welcome', true);
  Router.go('/login', true);
});
Router.register('/home', (el) => {
  if (!App.user) { Router.go('/login', true); return; }
  Home.render(el);
});

Router.register('/login', (el) => {
  el.innerHTML = `
  <div class="auth-screen">
    ${authBell()}
    <div class="auth-top">
      <div class="auth-logo"><img src="/assets/washivo-mark.png" alt=""></div>
      <h1>Welcome to<br>Washivo</h1>
      <p>Skip the queue at car-washing centres across Kalol. Sign in to book your slot.</p>
    </div>
    <div class="auth-body">
      <div class="role-tabs three">
        <button class="active" type="button">${iconUser()} Customer</button>
        <button type="button" onclick="Router.go('/owner')">${iconShop()} Owner</button>
        <button type="button" class="join-tab" onclick="Router.go('/join')">+ New centre</button>
      </div>
      <div class="seg" style="margin-bottom:22px">
        <button class="active" id="seg-otp" onclick="switchAuth('otp')">Mobile OTP</button>
        <button id="seg-pw" onclick="switchAuth('pw')">Password</button>
      </div>

      <div id="auth-otp">
        <div class="field">
          <label>Mobile number</label>
          <div class="search-box" style="height:50px;border-radius:14px">
            <span style="font-weight:800;color:var(--ink-2)">+91</span>
            <input id="in-phone" type="tel" inputmode="numeric" maxlength="10" placeholder="98765 43210" oninput="this.value=this.value.replace(/\\D/g,'')">
          </div>
        </div>
        <div class="field" style="margin-top:2px">
          <label>Email <span class="muted" style="font-weight:600">(optional — get the code by email too)</span></label>
          <input class="input" id="in-email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com">
        </div>
        <button class="btn btn-primary btn-block btn-lg" id="btn-otp" onclick="sendOtp()">Send OTP</button>
        <div class="hint" style="text-align:center;margin-top:14px">New here? <b>Sending an OTP creates your account automatically.</b></div>
      </div>

      <div id="auth-pw" class="hide">
        <div class="field">
          <label>Mobile number</label>
          <input class="input" id="in-phone2" type="tel" inputmode="numeric" maxlength="10" placeholder="98765 43210" oninput="this.value=this.value.replace(/\\D/g,'')">
        </div>
        <div class="field">
          <label>Password</label>
          <input class="input" id="in-pw" type="password" placeholder="••••••••">
        </div>
        <button class="btn btn-primary btn-block btn-lg" id="btn-pw" onclick="loginPw()">Sign in</button>
      </div>

      <hr class="divider">
      <button class="btn btn-outline btn-block" onclick="Router.go('/signup')">Create an account</button>
      <div class="demo-note" style="margin-top:18px">
        <span>💡</span><div><b>Demo:</b> customer 9876543210 / demo@123 &nbsp;·&nbsp; OTP appears on-screen in sandbox mode.</div>
      </div>
    </div>
  </div>`;
});

/* -------- on-device notification inbox (covers signed-out screens) -------- */
const DeviceInbox = {
  key: 'wv_device_notifs',
  all() { try { return JSON.parse(localStorage.getItem(this.key) || '[]'); } catch { return []; } },
  push(n) {
    const list = this.all();
    list.unshift({ id: 'dn' + Date.now() + Math.random().toString(36).slice(2, 6), at: Date.now(), read: false, ...n });
    localStorage.setItem(this.key, JSON.stringify(list.slice(0, 20)));
    this.badge();
    if (window.Notification && Notification.permission === 'granted') {
      try { new Notification(n.title || 'Washivo', { body: n.body || '', icon: '/assets/icon-192.png' }); } catch {}
    }
  },
  unread() { return this.all().filter((n) => !n.read).length; },
  markAll() {
    localStorage.setItem(this.key, JSON.stringify(this.all().map((n) => ({ ...n, read: true }))));
    this.badge();
  },
  badge() {
    document.querySelectorAll('[data-device-badge]').forEach((el) => {
      const n = this.unread();
      el.textContent = n ? String(n) : '';
      el.classList.toggle('hide', !n);
    });
  },
};

function authBell() {
  const n = DeviceInbox.unread();
  return `<button class="auth-bell" onclick="openDeviceInbox()" aria-label="Notifications">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
    <i data-device-badge class="${n ? '' : 'hide'}">${n || ''}</i>
  </button>`;
}

function openDeviceInbox() {
  const list = DeviceInbox.all();
  const rows = list.length ? list.map((n) => `
    <div class="dn-row${n.read ? '' : ' unread'}">
      <div class="grow">
        <div class="dn-title">${escapeHtml(n.title || 'Washivo')}</div>
        <div class="dn-body">${escapeHtml(n.body || '')}</div>
        <div class="dn-time">${new Date(n.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>
      ${n.code ? `<button class="btn btn-primary btn-sm" onclick="useOtpCode('${escapeHtml(n.code)}')">Use code</button>` : ''}
    </div>`).join('') : '<div class="empty" style="padding:26px 10px"><h3 style="font-size:15px">No notifications yet</h3><p style="font-size:13px">Verification codes and booking updates appear here.</p></div>';
  openSheet(`
    <div class="row-between" style="margin-bottom:12px">
      <h2>Notifications</h2>
      <div class="row gap-8">
        <button class="chip" style="height:32px" onclick="DeviceInbox.markAll();openDeviceInbox()">Mark read</button>
        <button class="modal-x" onclick="closeSheet()">✕</button>
      </div>
    </div>
    <div class="dn-list">${rows}</div>`);
  DeviceInbox.markAll();
}

function useOtpCode(code) {
  closeSheet();
  const boxes = [...document.querySelectorAll('.otp-box')];
  if (!boxes.length) { Toast.show('Code copied', code, 'success'); return; }
  boxes.forEach((b, i) => { b.value = code[i] || ''; });
  Toast.show('Code filled in', 'Tap Verify to continue.', 'success');
  const btn = document.getElementById('otp-btn');
  if (btn) btn.focus();
}

/* -------- owner signup: list a centre from inside the same app -------- */
Router.register('/join', (el) => {
  el.innerHTML = `
  <div class="auth-screen" style="align-items:flex-start">
      ${authBell()}
    <div class="auth-top" style="padding-top:36px">
      <div class="auth-logo"><img src="/assets/washivo-mark.png" alt=""></div>
      <h1>List your<br>wash centre</h1>
      <p>Free to join. Add your shop, photos and prices — customers in Kalol book and pay online.</p>
    </div>
    <div class="auth-body">
      <div class="field">
        <label>Your name</label>
        <input class="input" id="j-name" placeholder="Owner name" maxlength="60">
      </div>
      <div class="field">
        <label>Mobile number</label>
        <div class="row gap-8">
          <input class="input" id="j-phone" type="tel" inputmode="numeric" maxlength="10" placeholder="98765 43210"
            oninput="this.value=this.value.replace(/\D/g,'')">
          <button class="btn btn-outline" id="j-otp-btn" type="button" onclick="joinSendOtp()" style="flex:0 0 auto">Send OTP</button>
        </div>
      </div>
      <div class="field">
        <label>OTP</label>
        <input class="input" id="j-code" inputmode="numeric" maxlength="6" placeholder="6-digit code">
        <div class="hint" id="j-otp-hint">We'll send a code to verify your number.</div>
      </div>
      <div class="field">
        <label>Password (for the console)</label>
        <input class="input" id="j-pw" type="password" placeholder="At least 6 characters">
      </div>
      <hr class="divider">
      <div class="field">
        <label>Centre name</label>
        <input class="input" id="j-cname" placeholder="e.g. Shreeji Car Spa" maxlength="70">
      </div>
      <div class="field">
        <label>Address</label>
        <textarea class="input" id="j-addr" rows="2" placeholder="Shop no, road, area, Kalol" maxlength="200"></textarea>
      </div>
      <div class="row gap-8">
        <div class="field grow"><label>Area</label><input class="input" id="j-area" placeholder="Station Road" maxlength="40"></div>
        <div class="field" style="width:120px"><label>Bays</label><input class="input" id="j-cap" type="number" min="1" max="20" value="2"></div>
      </div>
      <div class="row gap-8">
        <div class="field grow"><label>Opens</label><input class="input" id="j-open" type="time" value="08:00"></div>
        <div class="field grow"><label>Closes</label><input class="input" id="j-close" type="time" value="21:00"></div>
      </div>
      <button class="btn btn-primary btn-block btn-lg" id="j-submit" onclick="joinSubmit()">Create my centre</button>
      <div class="hint" style="text-align:center;margin-top:12px">Washivo reviews every centre before it goes live — usually within a day.</div>
      <button class="btn btn-outline btn-block" style="margin-top:10px" onclick="Router.go('/owner')">I already have an account</button>
    </div>
  </div>`;
});

async function joinSendOtp() {
  const phone = document.getElementById('j-phone').value.trim();
  if (phone.length !== 10) return Toast.show('Check the number', 'Enter a 10-digit mobile number', 'error');
  const btn = document.getElementById('j-otp-btn');
  btn.disabled = true; btn.textContent = 'Sending…';
  try {
    const r = await App.api('/api/auth/send-otp', { method: 'POST', body: { phone }, silent: true });
    document.getElementById('j-otp-hint').innerHTML = r.dev_otp
      ? `Sandbox mode — your code is <b>${r.dev_otp}</b>`
      : `Code sent to ${r.masked_phone || 'your phone'}.`;
    DeviceInbox.push({
      title: 'Washivo verification code',
      body: r.dev_otp ? `Your code is ${r.dev_otp}. It expires in 5 minutes.` : `Sent to ${r.masked_phone} to verify your centre.`,
      code: r.dev_otp || '',
    });
    Toast.show('OTP sent', r.dev_otp ? `Code: ${r.dev_otp}` : 'Check your messages', 'success');
  } catch (e) {
    Toast.show('Could not send OTP', (e && e.message) || 'Try again', 'error');
  }
  btn.disabled = false; btn.textContent = 'Send OTP';
}

async function joinSubmit() {
  const g = (id) => (document.getElementById(id).value || '').trim();
  const body = {
    name: g('j-name'), phone: g('j-phone'), code: g('j-code'), password: g('j-pw'),
    centre: {
      name: g('j-cname'), address: g('j-addr'), area: g('j-area'), phone: g('j-phone'),
      capacity: Number(g('j-cap')) || 2, hours_open: g('j-open'), hours_close: g('j-close'),
    },
  };
  if (!body.name) return Toast.show('Add your name', '', 'error');
  if (body.phone.length !== 10) return Toast.show('Check the number', 'Enter a 10-digit mobile number', 'error');
  if (body.code.length < 4) return Toast.show('OTP needed', 'Send and enter the code first', 'error');
  if (body.password.length < 6) return Toast.show('Password too short', 'At least 6 characters', 'error');
  if (body.centre.name.length < 3) return Toast.show('Centre name', 'Tell us the shop name', 'error');
  if (body.centre.address.length < 6) return Toast.show('Address', 'Add the full address', 'error');
  const btn = document.getElementById('j-submit');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Creating…';
  try {
    const r = await fetch('/api/owner/apply', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Could not create the centre');
    localStorage.setItem('wv_centre_token', j.token);
    localStorage.setItem('wv_centre_user', JSON.stringify(j.user));
    Toast.show('Centre created', 'Add photos and prices in your console.', 'success');
    setTimeout(() => location.replace('/centre'), 700);
  } catch (e) {
    Toast.show('Could not create', e.message, 'error');
    btn.disabled = false; btn.textContent = 'Create my centre';
  }
}

/* -------- one app, two sides: the owner console login lives in the same shell -------- */
Router.register('/owner', (el) => {
  el.innerHTML = `
  <div class="auth-screen">
      ${authBell()}
    <div class="auth-top">
      <div class="auth-logo"><img src="/assets/washivo-mark.png" alt=""></div>
      <h1>Centre<br>console</h1>
      <p>For wash-centre owners and staff — bookings, queues and live wash status.</p>
    </div>
    <div class="auth-body">
      <div class="role-tabs three">
        <button type="button" onclick="Router.go('/login')">${iconUser()} Customer</button>
        <button class="active" type="button">${iconShop()} Owner</button>
        <button type="button" class="join-tab" onclick="Router.go('/join')">+ New centre</button>
      </div>
      <div class="field">
        <label>Mobile number</label>
        <input class="input" id="own-phone" type="tel" inputmode="numeric" maxlength="10" placeholder="97000 00000"
          oninput="this.value=this.value.replace(/\D/g,'')">
      </div>
      <div class="field">
        <label>Password</label>
        <input class="input" id="own-pw" type="password" placeholder="••••••••"
          onkeydown="if(event.key==='Enter')ownerLogin()">
      </div>
      <button class="btn btn-primary btn-block btn-lg" id="own-btn" onclick="ownerLogin()">Open my console</button>
      <button class="btn btn-outline btn-block" style="margin-top:8px" onclick="Router.go('/join')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:17px;height:17px"><path d="M12 5v14M5 12h14"/></svg>
        Create a new centre account
      </button>
      <div class="hint" style="text-align:center;margin-top:8px">New to Washivo? Register your wash centre in 2 minutes — free.</div>
      <div class="hint" style="text-align:center;margin-top:12px">Washivo admin? The same login opens the admin console.</div>
      <div class="demo-note" style="margin-top:14px">
        <span>💡</span><div><b>Demo centre:</b> 9700000000 / centre@123 &nbsp;·&nbsp; <b>admin:</b> 9999999999 / admin@123</div>
      </div>
    </div>
  </div>`;
});

function iconUser() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c0-3.6 3.3-5.6 7.5-5.6s7.5 2 7.5 5.6"/></svg>';
}
function iconShop() {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px"><path d="M4 9h16v11H4z"/><path d="M3 9l1.6-4h14.8L21 9"/><path d="M9.5 20v-6h5v6"/></svg>';
}

async function ownerLogin() {
  const phone = (document.getElementById('own-phone').value || '').trim();
  const pw = document.getElementById('own-pw').value || '';
  if (phone.length !== 10 || !pw) return Toast.show('Missing details', 'Enter the mobile number and password', 'error');
  const btn = document.getElementById('own-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner sm"></span> Signing in…';
  try {
    const r = await fetch('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, password: pw }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Sign in failed');
    if (j.user.role === 'staff') {
      localStorage.setItem('wv_centre_token', j.token);
      localStorage.setItem('wv_centre_user', JSON.stringify(j.user));
      location.replace('/centre');
      return;
    }
    if (j.user.role === 'admin') {
      localStorage.setItem('wv_admin_token', j.token);
      localStorage.setItem('wv_admin_user', JSON.stringify(j.user));
      location.replace('/admin');
      return;
    }
    throw new Error('That is a customer account — use the Customer tab.');
  } catch (e) {
    Toast.show('Could not sign in', e.message, 'error');
    btn.disabled = false;
    btn.textContent = 'Open my console';
  }
}

function switchAuth(mode) {
  document.getElementById('seg-otp').classList.toggle('active', mode === 'otp');
  document.getElementById('seg-pw').classList.toggle('active', mode === 'pw');
  document.getElementById('auth-otp').classList.toggle('hide', mode !== 'otp');
  document.getElementById('auth-pw').classList.toggle('hide', mode !== 'pw');
}

async function sendOtp() {
  const phone = document.getElementById('in-phone').value;
  if (phone.length !== 10) return Toast.show('Check the number', 'Enter a valid 10-digit mobile number', 'error');
  const btn = document.getElementById('btn-otp');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Sending…';
  try {
    const emailEl = document.getElementById('in-email');
    const email = emailEl && emailEl.value ? emailEl.value.trim() : '';
    const r = await App.api('/api/auth/send-otp', { method: 'POST', body: { phone, email } });
    const canon = r.phone || phone;
    sessionStorage.setItem('wv_email', r.email || email || '');
    sessionStorage.setItem('wv_phone', canon);
    sessionStorage.setItem('wv_devotp', r.dev_otp || '');
    sessionStorage.setItem('wv_otp_channel', r.channel || '');
    sessionStorage.setItem('wv_otp_masked', r.masked_phone || '');
    const sentBy = r.channel === 'email' ? 'email' : r.channel === 'sms' ? 'SMS' : r.channel === 'whatsapp' ? 'WhatsApp' : 'the app';
    const where = r.channel === 'email' ? (r.email || 'your email') : r.masked_phone;
    DeviceInbox.push({
      title: 'Washivo verification code',
      body: r.channel === 'onscreen'
        ? `Your code is ${r.dev_otp}. It expires in 5 minutes.`
        : `Sent to ${where} by ${sentBy}. It expires in 5 minutes.`,
      code: r.dev_otp || '',
    });
    Toast.show(r.channel === 'onscreen' ? 'OTP ready' : `OTP sent by ${sentBy}`,
      r.channel === 'onscreen' ? `Your code is ${r.dev_otp} — also in notifications.` : `Code sent to ${where}.`,
      'success');
    Router.go('/otp');
  } catch { }
  btn.disabled = false; btn.textContent = 'Send OTP';
}

async function loginPw() {
  const phone = document.getElementById('in-phone2').value;
  const pw = document.getElementById('in-pw').value;
  if (phone.length !== 10 || !pw) return Toast.show('Missing details', 'Enter your mobile number and password', 'error');
  const btn = document.getElementById('btn-pw');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Signing in…';
  try {
    const r = await App.api('/api/auth/login', { method: 'POST', body: { phone, password: pw } });
    App.setSession(r.token, r.user);
    Live.connect();
    Toast.show('Welcome back', `Signed in as ${r.user.name}`, 'success');
    Router.go('/home');
  } catch { }
  btn.disabled = false; btn.textContent = 'Sign in';
}

Router.register('/signup', (el) => {
  el.innerHTML = `
  <div class="auth-screen">
      ${authBell()}
    <div class="auth-top" style="padding-top:44px">
      <button class="auth-logo" onclick="Router.go('/login')" style="border:none;cursor:pointer">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0A1626" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
      </button>
      <h1>Create your<br>account</h1>
      <p>One account for all your vehicles, bookings and receipts.</p>
    </div>
    <div class="auth-body">
      <div class="field"><label>Full name</label>
        <input class="input" id="su-name" placeholder="e.g. Pratham Ramnani"></div>
      <div class="field"><label>Mobile number</label>
        <div class="search-box" style="height:50px;border-radius:14px">
          <span style="font-weight:800;color:var(--ink-2)">+91</span>
          <input id="su-phone" type="tel" inputmode="numeric" maxlength="10" placeholder="98765 43210" oninput="this.value=this.value.replace(/\\D/g,'')">
        </div></div>
      <div class="field"><label>Email <span class="muted" style="font-weight:500">(optional)</span></label>
        <input class="input" id="su-email" type="email" placeholder="you@example.com"></div>
      <div class="field"><label>Password</label>
        <input class="input" id="su-pw" type="password" placeholder="Minimum 6 characters">
        <div class="hint">Used when you prefer password sign-in over OTP.</div></div>
      <button class="btn btn-primary btn-block btn-lg" id="su-btn" onclick="signup()">Create account</button>
      <div class="hint" style="text-align:center;margin-top:16px">Already have an account? <a href="#/login"><b>Sign in</b></a></div>
    </div>
  </div>`;
});

async function signup() {
  const name = document.getElementById('su-name').value.trim();
  const phone = document.getElementById('su-phone').value;
  const email = document.getElementById('su-email').value.trim();
  const password = document.getElementById('su-pw').value;
  if (!name) return Toast.show('Name required', 'Please enter your full name', 'error');
  if (phone.length !== 10) return Toast.show('Check the number', 'Enter a valid 10-digit mobile number', 'error');
  if (password.length < 6) return Toast.show('Weak password', 'Use at least 6 characters', 'error');
  const btn = document.getElementById('su-btn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Creating…';
  try {
    const r = await App.api('/api/auth/signup', { method: 'POST', body: { name, phone, email, password } });
    App.setSession(r.token, r.user);
    Live.connect();
    Toast.show('Account created', 'Welcome to Washivo!', 'success');
    Router.go('/home');
  } catch { }
  btn.disabled = false; btn.textContent = 'Create account';
}

Router.register('/otp', (el) => {
  const phone = sessionStorage.getItem('wv_phone') || '';
  const dev = sessionStorage.getItem('wv_devotp') || '';
  const ch = sessionStorage.getItem('wv_otp_channel') || '';
  const masked = sessionStorage.getItem('wv_otp_masked') || '';
  if (!phone) { Router.go('/login', true); return; }
  el.innerHTML = `
  <div class="auth-screen">
      ${authBell()}
    <div class="auth-top" style="padding-top:44px">
      <button class="auth-logo" onclick="Router.go('/login')" style="border:none;cursor:pointer">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0A1626" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
      </button>
      <h1>Verify your<br>number</h1>
      <p>${ch === 'sms'
        ? `We sent a 6-digit code by SMS to <b style="color:#fff">${escapeHtml(masked || '+91 ' + phone)}</b> — it expires in 5 minutes.`
        : `We sent a 6-digit code to <b style="color:#fff">+91 ${escapeHtml(phone)}</b>`}</p>
    </div>
    <div class="auth-body">
      <div class="otp-boxes" id="otp-boxes">
        ${[0, 1, 2, 3, 4, 5].map(i => `<input class="otp-box" maxlength="1" inputmode="numeric" data-i="${i}" oninput="otpInput(this)" onkeydown="otpKey(event,this)">`).join('')}
      </div>
      ${dev ? `<div class="demo-note" style="margin-top:16px"><span>🔐</span><div>Sandbox mode — your code is <b style="font-size:15px;letter-spacing:.1em">${dev}</b> — tap Verify to continue.</div></div>` : `
      <div class="sms-note" style="margin-top:16px"><span>📩</span><div>Code sent to your phone. Didn’t get it? Check the number, or resend below.</div></div>`}
      <div class="hint" style="text-align:center;margin-top:14px" id="otp-resend"></div>
      <button class="btn btn-outline btn-block" style="margin-top:10px" onclick="openDeviceInbox()">Open notifications (code inside)</button>
      <div class="otp-auto hide" id="otp-auto"><span class="spinner sm"></span> Auto-filling your code…</div>
      <button class="btn btn-primary btn-block btn-lg" id="otp-btn" onclick="verifyOtp()" style="margin-top:18px">Verify &amp; continue</button>
      <div class="hint" style="text-align:center;margin-top:16px"><a href="#/login"><b>Change mobile number</b></a></div>
    </div>
  </div>`;
  startResendTimer();
  setTimeout(() => document.querySelector('.otp-box')?.focus(), 350);
  const manual = sessionStorage.getItem('wv_otp_manual') === '1';
  if (!manual && dev) {
    // sandbox: the code is already on this device — fill it and sign in without typing
    setTimeout(() => autoFillOtp(dev), 350);
  } else if (!manual) {
    // real SMS: Android Chrome reads the code out of the message (WebOTP) and we submit it
    webOtpAutofill();
  }
});

let resendT;
function startResendTimer() {
  let s = 30;
  clearInterval(resendT);
  const el = document.getElementById('otp-resend');
  const tick = () => {
    if (!document.body.contains(el)) { clearInterval(resendT); return; }
    if (s > 0) { el.innerHTML = `Resend code in <b>0:${String(s).padStart(2, '0')}</b>`; s--; }
    else el.innerHTML = `<a href="#" onclick="resendOtp();return false"><b>Resend OTP</b></a>`;
  };
  tick();
  resendT = setInterval(tick, 1000);
}
async function resendOtp() {
  const phone = sessionStorage.getItem('wv_phone');
  try {
    const r = await App.api('/api/auth/send-otp', { method: 'POST', body: { phone } });
    sessionStorage.setItem('wv_devotp', r.dev_otp || '');
    document.querySelectorAll('.otp-box').forEach(b => { b.value = ''; b.classList.remove('filled'); });
    if (r.dev_otp) Toast.show('OTP sent', `Code: ${r.dev_otp}`, 'success');
    startResendTimer();
    Router.render();
  } catch { }
}
function otpInput(inp) {
  inp.value = inp.value.replace(/\D/g, '');
  inp.classList.toggle('filled', !!inp.value);
  if (inp.value) {
    const next = inp.parentElement.querySelector(`[data-i="${+inp.dataset.i + 1}"]`);
    if (next) next.focus();
  }
}
function otpKey(e, inp) {
  if (e.key === 'Backspace' && !inp.value) {
    const prev = inp.parentElement.querySelector(`[data-i="${+inp.dataset.i - 1}"]`);
    if (prev) { prev.focus(); prev.value = ''; prev.classList.remove('filled'); }
  }
  if (e.key === 'Enter') verifyOtp();
}
let _otpBusy = false;
function autoFillOtp(code) {
  if (!code || code.length !== 6) return;
  const boxes = [...document.querySelectorAll('.otp-box')];
  if (!boxes.length) return;
  const line = document.getElementById('otp-auto');
  if (line) line.classList.remove('hide');
  let i = 0;
  const tick = setInterval(() => {
    if (!document.querySelector('.otp-box')) { clearInterval(tick); return; }
    boxes[i].value = code[i];
    boxes[i].classList.add('filled');
    i++;
    if (i >= 6) {
      clearInterval(tick);
      setTimeout(() => { if (document.getElementById('otp-btn')) verifyOtp(); }, 450);
    }
  }, 65);
}

/* Real-SMS autofill on Android Chrome (WebOTP) — no typing, the code is read from the SMS. */
async function webOtpAutofill() {
  try {
    if (!('OTP' in window) || !navigator.credentials || !navigator.credentials.get) return;
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 60000);
    const cred = await navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal });
    const code = cred && cred.code ? String(cred.code) : '';
    if (code.length >= 4) {
      const boxes = [...document.querySelectorAll('.otp-box')];
      boxes.forEach((b, i) => { b.value = code[i] || ''; });
      verifyOtp();
    }
  } catch { /* user can type it; nothing to do */ }
}

async function verifyOtp() {
  if (_otpBusy) return;
  const code = [...document.querySelectorAll('.otp-box')].map(b => b.value).join('');
  if (code.length !== 6) return Toast.show('Incomplete code', 'Enter all 6 digits', 'error');
  const phone = sessionStorage.getItem('wv_phone');
  const btn = document.getElementById('otp-btn');
  _otpBusy = true;
  btn.disabled = true; btn.innerHTML = '<span class="spinner sm"></span> Verifying…';
  try {
    const r = await App.api('/api/auth/verify-otp', { method: 'POST', body: { phone, code } });
    App.setSession(r.token, r.user);
    Live.connect();
    Toast.show('Verified', `Welcome, ${r.user.name}!`, 'success');
    sessionStorage.removeItem('wv_phone');
    sessionStorage.removeItem('wv_devotp');
    Router.go('/home');
  } catch {
    document.querySelectorAll('.otp-box').forEach(b => { b.value = ''; b.classList.remove('filled'); });
    document.querySelector('.otp-box')?.focus();
  }
  _otpBusy = false;
  btn.disabled = false; btn.textContent = 'Verify & continue';
}

/* ============================================================
   HOME / DISCOVERY
   ============================================================ */
const Home = {
  sort: 'distance',
  category: '',
  query: '',
  centres: [],

  async render(el) {
    el.innerHTML = `
      <div class="hdr hdr-hero bubbles chev-bg">
        <div class="hdr-row">
          <div>
            <div class="loc-line" id="loc-line">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
              <span>Locating…</span>
            </div>
            <div class="hello">Good ${greeting()},</div>
            <div class="hello-name">${escapeHtml((App.user?.name || '').split(' ')[0])} 👋</div>
          </div>
          <button class="icon-btn" onclick="openNotifications()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
            <i class="ping hide"></i>
          </button>
        </div>
        <div class="search-box" style="margin-top:15px">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="home-search" placeholder="Search centres, areas…" oninput="Home.search(this.value)">
        </div>
      </div>
      <div class="hero-strip" id="hero-strip">
        <div class="hs-tile"><div class="v"><span class="spinner sm"></span></div><div class="l">Loading</div></div>
      </div>
      <div class="chips-strip" style="margin-top:18px" id="sort-chips">
        ${chip('distance', 'Nearby', 'pin')}
        ${chip('price', 'Lowest price', 'tag')}
        ${chip('rating', 'Top rated', 'star')}
        ${chip('availability', 'Free today', 'clock')}
        <button class="chip brand" data-sort="__fav__" onclick="Home.selectChip('__fav__');Home.load()">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 21s-7.5-4.7-9.5-9A5.3 5.3 0 0 1 12 6.5 5.3 5.3 0 0 1 21.5 12c-2 4.3-9.5 9-9.5 9z"/></svg>Saved</button>
      </div>
      <div class="page" style="padding-top:16px">
        <div id="live-mount"></div>
        <div id="rail-mount"></div>
        <div class="row-between" style="margin-bottom:13px;margin-top:6px">
          <h3 id="res-count"><span class="spinner sm"></span></h3>
          <button class="chip" onclick="openComparePicker()" id="cmp-btn" style="display:none">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M3 12h18"/></svg>
            Compare <b id="cmp-count"></b>
          </button>
        </div>
        <div id="centre-list" class="stack-16"></div>
      </div>`;
    hdrShadow();
    attachPTR(el.closest('.screen') || el, () => this.load());
    locate(() => this.load());
    updateNotifDot();
    this.selectChip(this.sort);
  },

  selectChip(sort) {
    this.sort = sort;
    document.querySelectorAll('#sort-chips .chip').forEach(c => c.classList.toggle('active', c.dataset.sort === sort));
  },

  async load() {
    const list = document.getElementById('centre-list');
    if (!list) return;
    if (this.sort === '__fav__') {
      const count0 = document.getElementById('res-count');
      if (count0) count0.textContent = 'Saved centres';
      list.innerHTML = '';
      this.paint();
      this.live();
      return;
    }
    list.innerHTML = skeleton(150) + skeleton(150);
    try {
      const qs = [`sort=${this.sort}`, locQuery(), this.category ? `category=${this.category}` : '', this.query ? `q=${encodeURIComponent(this.query)}` : ''].filter(Boolean).join('&');
      const r = await App.api('/api/centres?' + qs);
      this.centres = r.centres;
      const count = document.getElementById('res-count');
      if (count) count.textContent = `${r.total} washing centre${r.total === 1 ? '' : 's'} in Kalol`;
      this.paint();
    } catch {
      list.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/></svg></div><h3>Couldn't load centres</h3><p>Check your connection and try again.</p><button class="btn btn-primary" onclick="Home.load()">Retry</button></div>`;
    }
  },

  paint() {
    const list = document.getElementById('centre-list');
    if (!list) return;
    const q = this.query.toLowerCase();
    let data = this.centres.filter(c => !q || c.name.toLowerCase().includes(q) || (c.area || '').toLowerCase().includes(q) || (c.address || '').toLowerCase().includes(q));
    if (this.sort === '__fav__') {
      data = this.centres.filter(c => Favs.has(c.id));
      if (!data.length) {
        list.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 21s-7.5-4.7-9.5-9A5.3 5.3 0 0 1 12 6.5 5.3 5.3 0 0 1 21.5 12c-2 4.3-9.5 9-9.5 9z"/></svg></div><h3>No saved centres yet</h3><p>Tap the ♥ on any centre card to save it here for quick access.</p></div>`;
        return;
      }
    }
    const count = document.getElementById('res-count');
    if (count) count.textContent = q
      ? `${data.length} match${data.length === 1 ? '' : 'es'} for “${this.query}”`
      : `${this.centres.length} washing centre${this.centres.length === 1 ? '' : 's'} in Kalol`;
    if (!data.length) {
      list.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg></div><h3>No matches</h3><p>No centre matches “${escapeHtml(this.query)}”. Try another area or clear the search.</p><button class="btn btn-ghost" onclick="Home.search('');document.getElementById('home-search').value=''">Clear search</button></div>`;
      return;
    }
    list.innerHTML = data.map((c, i) => centreCard(c, i)).join('');
    // featured rail: top-rated centres (real data)
    const rail = document.getElementById('rail-mount');
    if (rail && this.sort !== '__fav__' && !q && this.centres.length >= 3) {
      const top = [...this.centres].sort((a, b) => b.rating - a.rating || b.review_count - a.review_count).slice(0, 6);
      rail.innerHTML = `<div class="sect-head"><h3>Top rated near you</h3></div>
        <div class="rail">${top.map(c => `
          <div class="feat-card" onclick="Router.go('/centre/${c.id}')">
            <div class="fc-cover" style="background:${coverArt(c.id, c.name)}"></div>
            <div class="fc-body">
              <div class="fc-n">${escapeHtml(c.name)}</div>
              <div class="fc-m">
                <span class="fc-r">${Number(c.rating).toFixed(1)}</span>
                <span class="fc-d">${c.distance_km ?? '–'} km</span>
                <b class="fc-p">${inr(c.min_price)}</b>
              </div>
            </div>
          </div>`).join('')}</div>`;
      staggerIn(rail);
    }
    // floating live-stats strip (real data only)
    const strip = document.getElementById('hero-strip');
    if (strip && this.centres.length) {
      const open = this.centres.filter(c => c.open_now).length;
      const cheapest = Math.min(...this.centres.map(c => c.min_price));
      const topRated = [...this.centres].sort((a, b) => b.rating - a.rating)[0];
      strip.innerHTML = `
        <div class="hs-tile"><div class="v grad-text">${open}</div><div class="l">Open now</div></div>
        <div class="hs-tile"><div class="v grad-text">₹${cheapest}</div><div class="l">Wash from</div></div>
        <div class="hs-tile"><div class="v grad-text">★ ${Number(topRated.rating).toFixed(1)}</div><div class="l">Top rated</div></div>`;
      staggerIn(strip);
    }
    const btn = document.getElementById('cmp-btn');
    btn.style.display = Router.state.compare.size ? 'inline-flex' : 'none';
    document.getElementById('cmp-count').textContent = Router.state.compare.size ? `(${Router.state.compare.size})` : '';
  },

  async live() {
    const mount = document.getElementById('live-mount');
    if (!mount) return;
    mount.innerHTML = '';
    try {
      const r = await App.api('/api/bookings?filter=upcoming', { silent: true });
      const b = r.bookings.find(x => x.status === 'in_progress' || x.status === 'confirmed');
      if (!b) return;
      const stageL = { queued: 'Waiting in queue', exterior: 'Exterior washing', interior: 'Interior cleaning', drying: 'Drying & finishing' }[b.stage] || 'Confirmed';
      mount.innerHTML = `
        <div class="live-banner" onclick="Router.go('/track/${b.id}')">
          <div class="lb-row">
            <div class="lb-pulse"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M6 17v2M18 17v2M4 17v-5l2-5h12l2 5v5"/></svg></div>
            <div class="grow">
              <div class="lb-t">${b.status === 'in_progress' ? 'Your car is being washed now' : 'Upcoming wash'} · ${b.vehicle.reg_no}</div>
              <div class="lb-s">${escapeHtml(b.centre.name)} · ${b.status === 'in_progress' ? stageL : fmtTime(b.slot_start) + ' today'}</div>
            </div>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
          </div>
        </div>`;
    } catch { }
  },

  search: debounce(function (v) { Home.query = v; Home.paint(); }, 280),
};

function chip(sort, label, icon) {
  const icons = {
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    tag: '<path d="M12 2H2v10l9.3 9.3a2 2 0 0 0 2.8 0l7.2-7.2a2 2 0 0 0 0-2.8L12 2Z"/><circle cx="7" cy="7" r="1.5"/>',
    star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  };
  return `<button class="chip brand" data-sort="${sort}" onclick="Home.selectChip('${sort}');Home.load()">
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[icon]}</svg>${label}</button>`;
}
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}
function centreCard(c, i) {
  const checked = Router.state.compare.has(c.id);
  const next = c.next_slot
    ? (c.next_slot.date === todayStr() ? `Today ${fmtTime(c.next_slot.start)}` : `${fmtDate(c.next_slot.date)} ${fmtTime(c.next_slot.start)}`)
    : 'Fully booked';
  return `
  <div class="centre-card" style="position:relative" onclick="Router.go('/centre/${c.id}')">
    <button class="fav-btn ${Favs.has(c.id) ? 'on' : ''}" title="Save centre" onclick="event.stopPropagation();toggleFav('${c.id}',this)">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 21s-7.5-4.7-9.5-9A5.3 5.3 0 0 1 12 6.5 5.3 5.3 0 0 1 21.5 12c-2 4.3-9.5 9-9.5 9z"/></svg>
    </button>
    <div class="cc-cover" style="background:${coverArt(c.id, c.name)}">
      <div class="cover-tag">${c.open_now ? 'Open now' : 'Opens ' + fmtTime(c.hours_open)}</div>
      <div class="cover-car">${vehSilhouette()}</div>
      <div class="cover-ini">${initials(c.name)}</div>
    </div>
    <button class="cmp-tick ${checked ? 'on' : ''}" onclick="event.stopPropagation();toggleCompare('${c.id}',this)" title="Add to compare">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
    </button>
    <div class="cc-top">
      <div class="cc-logo alt-${i % 4}">${initials(c.name)}</div>
      <div class="grow">
        <div class="cc-name">${escapeHtml(c.name)}
          ${c.verified ? `<span class="verified" title="Verified by Washivo"><svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 1.8 2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3 1 3-2.6 1.9-1 3-3.2-.1L12 21.1l-2.6-1.9-3.2.1-1-3-2.6-1.9 1-3-1-3 2.6-1.9 1-3 3.2.1L12 1.8Z"/><path d="m8.4 12.2 2.4 2.4 4.8-4.8" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>` : ''}
        </div>
        <div class="cc-addr">${escapeHtml(c.address)}</div>
      </div>
    </div>
    <div class="cc-meta">
      <span class="meta-pill rating"><svg viewBox="0 0 24 24" fill="currentColor"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>${c.rating} <span class="muted" style="font-weight:500">(${c.review_count})</span></span>
      ${c.distance_km != null ? `<span class="meta-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/></svg>${c.distance_km} km</span>` : ''}
      ${openState(c.open_now)}
      <span class="meta-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${fmtTime(c.hours_open)}–${fmtTime(c.hours_close)}</span>
    </div>
    <div class="cc-bottom">
      <div class="cc-price">from ${inr(c.min_price)} <small>/ wash</small></div>
      <div class="cc-actions">
        <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();toggleCompare('${c.id}',this.closest('.centre-card').querySelector('.cmp-tick'))">Compare</button>
        <button class="btn btn-primary btn-sm" onclick="event.stopPropagation();Router.go('/book/${c.id}')">Book slot</button>
      </div>
    </div>
    <div class="small muted" style="margin-top:9px;display:flex;align-items:center;gap:6px">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.4" stroke-linecap="round"><path d="M20 6 9 17l-5-5"/></svg>
      Next free slot: <b style="color:var(--ink)">${next}</b>
    </div>
  </div>`;
}
function initials(name) {
  return name.split(/\s+/).filter(w => w.length > 2).slice(0, 2).map(w => w[0].toUpperCase()).join('');
}

function toggleFav(id, btn) {
  const on = Favs.toggle(id);
  if (btn) btn.classList.toggle('on', on);
  Toast.show(on ? 'Saved' : 'Removed', on ? 'Added to your saved centres' : 'Removed from saved centres', on ? 'success' : '');
  if (Router.current === '/home' && Home.query === '__fav__') Home.paint();
}
function toggleCompare(id, tick) {
  const set = Router.state.compare;
  if (set.has(id)) set.delete(id);
  else {
    if (set.size >= 3) return Toast.show('Compare up to 3', 'Remove one centre to add another', 'error');
    set.add(id);
  }
  if (tick) tick.classList.toggle('on', set.has(id));
  const btn = document.getElementById('cmp-btn');
  if (btn) {
    btn.style.display = set.size ? 'inline-flex' : 'none';
    document.getElementById('cmp-count').textContent = set.size ? `(${set.size})` : '';
  }
  // keep floating bar in sync
  const bar = document.getElementById('cmp-float');
  if (bar) bar.remove();
  if (set.size >= 2) document.getElementById('screens').appendChild(cmpFloatBar());
}
function cmpFloatBar() {
  const div = document.createElement('div');
  div.id = 'cmp-float';
  div.className = 'cmp-bar';
  div.innerHTML = `<div style="font-size:13.5px;font-weight:700">${Router.state.compare.size} centres selected</div>
    <div class="row gap-8">
      <button class="btn btn-outline btn-sm" style="background:transparent;color:#fff;border-color:rgba(255,255,255,.3)" onclick="Router.state.compare.clear();Router.render()">Clear</button>
      <button class="btn btn-primary btn-sm" onclick="Router.go('/compare')">Compare now</button>
    </div>`;
  return div;
}
function openComparePicker() {
  if (Router.state.compare.size < 2) return Toast.show('Pick 2+ centres', 'Tap the ✓ on cards to select centres to compare', 'error');
  Router.go('/compare');
}

/* ============================================================
   COMPARE
   ============================================================ */
Router.register('/compare', async (el) => {
  const ids = [...Router.state.compare];
  if (ids.length < 2) {
    el.innerHTML = hdrBack('Compare centres') + `<div class="page"><div class="empty">
      <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18M3 12h18"/></svg></div>
      <h3>Select centres to compare</h3><p>Go back and tap ✓ on two or more washing centres to compare them side by side.</p>
      <button class="btn btn-primary" onclick="Router.go('/home')">Browse centres</button></div></div>`;
    return;
  }
  el.innerHTML = hdrBack('Compare centres') + `<div class="page"><div id="cmp-body">${skeleton(300)}</div></div>`;
  hdrShadow();
  try {
    const r = await App.api(`/api/compare?ids=${ids.join(',')}&${locQuery()}`);
    const cs = r.centres;
    const best = r.baseline;
    const rowsFor = (c, i) => {
      const full = c.services.find(s => s.category === 'full') || c.services[c.services.length - 1];
      return `
      <div class="cmp-col ${i === 0 ? '' : ''}">
        <div class="cmp-col-hd">
          ${best.cheapest === c.id ? '<span class="cmp-tag">Cheapest</span>' : best.top_rated === c.id ? '<span class="cmp-tag">Top rated</span>' : best.closest === c.id ? '<span class="cmp-tag">Closest</span>' : ''}
          <div class="n">${escapeHtml(c.name)}</div>
          <div class="a">${escapeHtml(c.area || c.address.slice(0, 46))}</div>
        </div>
        <div class="cmp-row"><span class="k">Rating</span><span class="v ${best.top_rated === c.id ? 'win' : ''}">★ ${c.rating} (${c.review_count})</span></div>
        <div class="cmp-row"><span class="k">Distance</span><span class="v ${best.closest === c.id ? 'win' : ''}">${c.distance_km != null ? c.distance_km + ' km' : '—'}</span></div>
        <div class="cmp-row"><span class="k">Starting price</span><span class="v ${best.cheapest === c.id ? 'win' : ''}">${inr(c.min_price)}</span></div>
        <div class="cmp-row"><span class="k">Full wash</span><span class="v">${full ? inr(full.price) : '—'}</span></div>
        <div class="cmp-row"><span class="k">Hours</span><span class="v">${fmtTime(c.hours_open)}–${fmtTime(c.hours_close)}</span></div>
        <div class="cmp-row"><span class="k">Status</span><span class="v">${c.open_now ? '<span style="color:var(--success)">Open</span>' : 'Closed'}</span></div>
        <div class="cmp-row"><span class="k">Next free slot</span><span class="v">${c.next_slot ? (c.next_slot.date === todayStr() ? 'Today ' + fmtTime(c.next_slot.start) : fmtDate(c.next_slot.date) + ' ' + fmtTime(c.next_slot.start)) : '—'}</span></div>
        <div style="padding:13px"><button class="btn btn-primary btn-block btn-sm" onclick="Router.go('/book/${c.id}')">Book this centre</button></div>
      </div>`;
    };
    document.getElementById('cmp-body').innerHTML = `
      <div class="info-banner" style="margin-bottom:16px">
        <span>💡</span><div>Green values mark the best figure in that row across your selection.</div>
      </div>
      <div class="cmp-scroll"><div class="cmp-grid">${cs.map(rowsFor).join('')}</div></div>`;
  } catch (e) {
    document.getElementById('cmp-body').innerHTML = `<div class="empty"><h3>Could not compare</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
});

/* ============================================================
   CENTRE DETAIL
   ============================================================ */
Router.register('/centre/:id', async (el, p) => {
  el.innerHTML = `<div style="padding:18px">${skeleton(110)}<div style="height:14px"></div>${skeleton(210)}<div style="height:14px"></div>${skeleton(300)}</div>`;
  let c;
  try {
    c = await App.api(`/api/centres/${p.id}?${locQuery()}`);
  } catch (e) {
    el.innerHTML = hdrBack('Centre') + `<div class="page"><div class="empty"><h3>Centre unavailable</h3><p>${escapeHtml(e.message || '')}</p><button class="btn btn-primary" onclick="Router.render()">Retry</button></div></div>`;
    return;
  }
  el.innerHTML = `
  <div class="detail-hero">
    <div class="hdr-row">
      <button class="icon-btn" onclick="history.length>1?history.back():Router.go('/home')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button>
      <button class="icon-btn" onclick="toggleCompare('${c.id}',null);Toast.show('Compare list updated',Router.state.compare.size+' centre(s) selected','success')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 3v18M3 12h18"/></svg></button>
    </div>
  </div>
  <div class="detail-body">
    <div class="detail-title-card">
      ${(c.photos || []).length ? `<div class="photo-strip">
        ${c.photos.map((p, i) => `<img src="${p}" alt="Centre photo ${i + 1}" loading="lazy" onclick="openPhotoViewer('${p}')">`).join('')}
      </div>` : ''}
      <div class="cc-cover" style="background:${(c.photos || [])[0] ? `url('${c.photos[0]}') center/cover` : coverArt(c.id, c.name)};height:96px;margin:-4px 0 14px">
        <div class="cover-tag">${c.open_now ? 'Open now' : 'Opens ' + fmtTime(c.hours_open)}${c.distance_km != null ? ' · ' + c.distance_km + ' km away' : ''}</div>
        <div class="cover-car" style="width:110px">${vehSilhouette()}</div>
        <div class="cover-ini" style="font-size:40px">${initials(c.name)}</div>
      </div>
      <div class="row gap-12" style="align-items:flex-start">
        <div class="cc-logo" style="width:56px;height:56px">${initials(c.name)}</div>
        <div class="grow">
          <div style="font-size:19px;font-weight:800;letter-spacing:-.03em;display:flex;gap:7px;align-items:center">${escapeHtml(c.name)}
            ${c.verified ? '<span class="verified" style="color:var(--brand);display:inline-flex"><svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor"><path d="m12 1.8 2.6 1.9 3.2-.1 1 3 2.6 1.9-1 3 1 3-2.6 1.9-1 3-3.2-.1L12 21.1l-2.6-1.9-3.2.1-1-3-2.6-1.9 1-3-1-3 2.6-1.9 1-3 3.2.1L12 1.8Z"/><path d="m8.4 12.2 2.4 2.4 4.8-4.8" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : ''}
          </div>
          <div class="cc-addr" style="margin-top:4px">${escapeHtml(c.address)}</div>
          <div class="row gap-8 wrap" style="margin-top:9px">
            ${c.tagline ? `<span class="badge">“${escapeHtml(c.tagline)}”</span>` : ''}
            ${openState(c.open_now)}
          </div>
        </div>
      </div>
      <div class="stat-grid">
        <div class="stat-tile"><div class="v">★ ${c.rating}</div><div class="l">${c.review_count} reviews</div></div>
        <div class="stat-tile"><div class="v">${c.distance_km != null ? c.distance_km + ' km' : '—'}</div><div class="l">from you</div></div>
        <div class="stat-tile"><div class="v">${c.capacity}</div><div class="l">wash bays</div></div>
      </div>
      <div class="row gap-8" style="margin-top:13px">
        <span class="meta-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>${fmtTime(c.hours_open)} – ${fmtTime(c.hours_close)}${c.weekly_off ? ' · off ' + c.weekly_off : ''}</span>
        <a class="meta-pill" href="tel:${c.phone}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z"/></svg>${c.phone}</a>
      </div>
      ${(c.owner_name || (c.team || []).length) ? `
      <div class="who-card">
        ${c.owner_name ? `<div class="who-owner">
          <span class="who-av">${escapeHtml(initials(c.owner_name))}</span>
          <div class="grow"><b>${escapeHtml(c.owner_name)}</b><small>Owner · runs this centre</small></div>
        </div>` : ''}
        ${(c.team || []).length ? `<div class="who-team">
          <span class="who-label">Team</span>
          ${c.team.map((t) => `<span class="who-chip">${escapeHtml(t.name)}<i>${t.role}</i></span>`).join('')}
        </div>` : ''}
      </div>` : ''}
      <div class="act-row">
        <a class="act-btn" href="https://maps.google.com/?q=${c.lat},${c.lng}" target="_blank" rel="noopener" onclick="event.stopPropagation()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 19-9-9 19-2-8-8-2z"/></svg>Directions</a>
        <a class="act-btn" href="tel:${c.phone}" onclick="event.stopPropagation()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z"/></svg>Call</a>
        <button class="act-btn ${Favs.has(c.id) ? 'on' : ''}" id="detail-fav" onclick="event.stopPropagation();detailFav('${c.id}')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 21s-7.5-4.7-9.5-9A5.3 5.3 0 0 1 12 6.5 5.3 5.3 0 0 1 21.5 12c-2 4.3-9.5 9-9.5 9z"/></svg>Save</button>
        <button class="act-btn" onclick="event.stopPropagation();shareCentre('${escapeHtml(c.name)}', ${c.lat}, ${c.lng})">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>Share</button>
      </div>
    </div>

    <h3 style="margin:22px 0 12px">Services &amp; pricing</h3>
    <div class="stack-10">
      ${c.services.map(s => `
        <div class="svc-row" onclick="Router.go('/book/${c.id}?svc=${s.id}')">
          <div class="svc-ico">${svcIcon(s.category)}</div>
          <div class="grow">
            <div class="svc-name">${escapeHtml(s.name)}</div>
            <div class="svc-desc">${escapeHtml(s.description || '')}</div>
            <div class="xsmall muted" style="margin-top:4px">⏱ ~${s.duration_min} min</div>
          </div>
          <div class="svc-price">${inr(s.price)}<small>per wash</small></div>
        </div>`).join('')}
    </div>

    <div class="row-between" style="margin:24px 0 12px">
      <h3>Reviews</h3>
      <span class="badge">★ ${c.rating} · ${c.review_count}</span>
    </div>
    <div class="card">
      ${c.reviews.length ? c.reviews.map(r => `
        <div class="review-item">
          <div class="review-head">
            <div class="avatar" style="width:34px;height:34px;font-size:13px">${escapeHtml(r.user_name[0])}</div>
            <span class="review-name">${escapeHtml(r.user_name)}</span>
            ${stars(r.rating, 12)}
            <span class="review-date">${relTime(r.created_at)}</span>
          </div>
          <div class="review-body">${escapeHtml(r.comment)}</div>
        </div>`).join('') : `<div class="empty" style="padding:24px"><p>No reviews yet — be the first after your wash.</p></div>`}
    </div>
  </div>

  <div class="sticky-cta">
    <div class="row-between" style="margin-bottom:11px">
      <div><div class="xsmall muted bold" style="text-transform:uppercase;letter-spacing:.08em">Starts from</div>
      <div style="font-size:21px;font-weight:800">${inr(c.min_price)}</div></div>
      <div style="text-align:right"><div class="xsmall muted bold" style="text-transform:uppercase;letter-spacing:.08em">Next free slot</div>
      <div style="font-weight:800;color:var(--brand)">${c.next_slot ? (c.next_slot.date === todayStr() ? 'Today ' + fmtTime(c.next_slot.start) : fmtDate(c.next_slot.date) + ' ' + fmtTime(c.next_slot.start)) : 'Fully booked'}</div></div>
    </div>
    <button class="btn btn-grad btn-block btn-lg" onclick="Router.go('/book/${c.id}')">Book a slot</button>
  </div>`;
  hdrShadow();
});

/* ============================================================
   NOTIFICATIONS
   ============================================================ */
async function openNotifications() {
  await openSheet(`<div class="row-between" style="margin-bottom:16px">
      <h2>Notifications</h2>
      <button class="chip" onclick="markAllRead()">Mark all read</button>
    </div>
    <div id="ntf-list" class="stack-10">${skeleton(70)}</div>`);
  try {
    const r = await App.api('/api/notifications');
    const host = document.getElementById('ntf-list');
    if (!r.notifications.length) {
      host.innerHTML = `<div class="empty"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg></div><h3>All caught up</h3><p>Booking confirmations, reminders and wash updates will appear here.</p></div>`;
      return;
    }
    const icons = {
      payment: ['success', '<path d="M20 6 9 17l-5-5"/>'],
      refund: ['warn', '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'],
      booking: ['', '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>'],
      wash: ['', '<path d="M12 3 4 7v6c0 5 3.4 7.7 8 8.5 4.6-.8 8-3.5 8-8.5V7l-8-4z"/>'],
      welcome: ['', '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>'],
      centre: ['', '<path d="M3 21h18M5 21V8l7-5 7 5v13"/>'],
      support: ['', '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><path d="M12 17h.01"/>'],
      security: ['', '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'],
    };
    host.innerHTML = r.notifications.map(n => {
      const [cls, path] = icons[n.type] || ['', '<circle cx="12" cy="12" r="9"/>'];
      return `<div class="ntf-item ${n.read ? '' : 'unread'}">
        <div class="ntf-ico ${cls}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg></div>
        <div class="grow">
          <div class="ntf-title">${escapeHtml(n.title)}</div>
          <div class="ntf-body">${escapeHtml(n.body)}</div>
          <div class="ntf-time">${relTime(n.created_at)}</div>
        </div>
      </div>`;
    }).join('');
  } catch (e) {
    document.getElementById('ntf-list').innerHTML = `<div class="empty"><h3>Could not load</h3><p>${escapeHtml(e.message || '')}</p></div>`;
  }
}
async function markAllRead() {
  try { await App.api('/api/notifications/read', { method: 'POST', body: {} }); updateNotifDot(); openNotifications(); } catch { }
}

/* ============================================================
   v3 UI MODULE — generated cover art, favourites, onboarding,
   pull-to-refresh, install prompt, haptics
   ============================================================ */

/* deterministic cover art per centre (brand gradients + chevron motif) */
function coverArt(centreId, name) {
  let h = 0;
  const s = (name || centreId || 'x');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const grads = [
    ['#4FC3F0', '#1890F0', '#00549C'],
    ['#1890F0', '#0B66B4', '#00549C'],
    ['#00549C', '#1890F0', '#4FC3F0'],
    ['#2BA7F5', '#0F7AD6', '#00549C'],
    ['#0B66B4', '#4FC3F0', '#1890F0'],
  ];
  const g = grads[h % grads.length];
  const angle = 118 + (h % 40);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="90" viewBox="0 0 340 90">` +
    `<defs><linearGradient id="g" gradientTransform="rotate(${angle} .5 .5)">` +
    `<stop offset="0" stop-color="${g[0]}"/><stop offset=".55" stop-color="${g[1]}"/><stop offset="1" stop-color="${g[2]}"/></linearGradient></defs>` +
    `<rect width="340" height="90" fill="url(#g)"/>` +
    `<g transform="skewX(-24)" fill="#ffffff" fill-opacity=".09">` +
    `<rect x="${150 + (h % 60)}" y="-30" width="30" height="160" rx="7"/>` +
    `<rect x="${196 + (h % 60)}" y="-30" width="18" height="160" rx="6"/>` +
    `<rect x="${36 + (h % 90)}" y="-30" width="12" height="160" rx="4"/></g>` +
    `<circle cx="${270 - (h % 80)}" cy="16" r="46" fill="#ffffff" fill-opacity=".08"/></svg>`;
  // encodeURIComponent turns every quote/# into %XX so the data URI can never
  // break out of the HTML style="..." attribute (previously leaked as ")'&gt;)
  return `url('data:image/svg+xml,${encodeURIComponent(svg)}')`;
}

function openPhotoViewer(url) {
  openSheet(`<div style="margin:-6px -4px 0">
    <img src="${url}" alt="Centre photo" style="width:100%;border-radius:16px;display:block">
    <button class="btn btn-outline btn-block" style="margin-top:14px" onclick="closeSheet()">Close</button>
  </div>`);
}

/* favourites (persisted on device) */
const Favs = {
  list: JSON.parse(localStorage.getItem('wv_favs') || '[]'),
  has(id) { return this.list.includes(id); },
  toggle(id) {
    const i = this.list.indexOf(id);
    if (i >= 0) this.list.splice(i, 1); else this.list.push(id);
    localStorage.setItem('wv_favs', JSON.stringify(this.list));
    try { navigator.vibrate && navigator.vibrate(12); } catch { }
    return this.list.includes(id);
  },
};

/* haptics helper */
function buzz(ms = 10) { try { navigator.vibrate && navigator.vibrate(ms); } catch { } }

/* pull-to-refresh on a scrollable screen */
function attachPTR(screen, onRefresh) {
  if (!screen || screen.dataset.ptr) return;
  screen.dataset.ptr = '1';
  const el = document.createElement('div');
  el.className = 'ptr';
  el.innerHTML = '<span class="ptr-spin"></span> Pull to refresh';
  screen.prepend(el);
  let startY = null, pulling = false;
  screen.addEventListener('touchstart', (e) => {
    if (screen.scrollTop <= 0) { startY = e.touches[0].clientY; pulling = false; }
  }, { passive: true });
  screen.addEventListener('touchmove', (e) => {
    if (startY == null) return;
    const dy = e.touches[0].clientY - startY;
    if (dy > 10 && screen.scrollTop <= 0) {
      pulling = true;
      el.classList.add('show');
      el.lastChild.textContent = dy > 90 ? ' Release to refresh' : ' Pull to refresh';
      el.style.transform = `translateY(${Math.min(dy * .5, 52)}px)`;
    }
  }, { passive: true });
  screen.addEventListener('touchend', () => {
    if (pulling) {
      el.classList.add('go');
      el.lastChild.textContent = ' Refreshing…';
      el.style.transform = 'translateY(0)';
      buzz(14);
      setTimeout(async () => { try { await onRefresh(); } catch { } el.classList.remove('show', 'go'); }, 650);
    }
    startY = null; pulling = false;
  });
}

/* install-to-homescreen banner */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (localStorage.getItem('wv_install_dismissed')) return;
  if (App.user && !document.getElementById('install-bar')) showInstallBar();
});
function showInstallBar() {
  if (document.getElementById('install-bar') || !deferredInstall) return;
  const bar = document.createElement('div');
  bar.id = 'install-bar';
  bar.className = 'install-bar';
  bar.innerHTML = `<img src="/assets/icon-192.png" alt="">
    <div class="grow"><div class="ib-t">Install Washivo</div><div class="ib-s">Opens full-screen like a regular app</div></div>
    <button class="btn btn-primary" id="ib-go">Install</button>
    <button class="modal-x" id="ib-x" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.2);color:#fff">✕</button>`;
  document.body.appendChild(bar);
  bar.querySelector('#ib-go').onclick = async () => { bar.remove(); deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; };
  bar.querySelector('#ib-x').onclick = () => { bar.remove(); localStorage.setItem('wv_install_dismissed', '1'); };
}

/* onboarding (first run, no account yet) */
const ONB = [
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>', t: 'Skip the queue entirely', p: 'See which washing centres in Kalol are free right now and book the exact minute that suits you — no waiting, no uncertainty.' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/></svg>', t: 'Pay online, 100% secure', p: 'UPI, cards and net banking. Your slot is confirmed the moment you pay — with instant digital receipts and easy refunds.' },
  { icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 7v6c0 5 3.4 7.7 8 8.5 4.6-.8 8-3.5 8-8.5V7l-8-4z"/><path d="m9 12 2 2 4-4.5"/></svg>', t: 'Watch your car being washed', p: 'Live tracking from queue to drying — your car’s status updates in real time, straight from the centre’s bay.' },
];
let onbIdx = 0;
function renderOnb(el, idx) {
  onbIdx = idx;
  const s = ONB[idx];
  el.innerHTML = `
    <div class="onb" id="onb">
      <button class="onb-skip" onclick="finishOnb()">Skip</button>
      <div class="onb-art"><div class="ob-circle bubbles">${s.icon.replace('class=', 'class="big" data-x=')}</div></div>
      <div>
        <h2>${s.t}</h2>
        <p>${s.p}</p>
        <div class="onb-dots">${ONB.map((_, i) => `<i class="${i === idx ? 'on' : ''}" onclick="renderOnb(document.querySelector('.screen'), ${i})"></i>`).join('')}</div>
        <button class="btn btn-grad btn-block" onclick="${idx < ONB.length - 1 ? `renderOnb(document.querySelector('.screen'), ${idx + 1})` : 'finishOnb()'}">
          ${idx < ONB.length - 1 ? 'Next' : 'Get started'}</button>
      </div>
    </div>`;
  // scale the illustration
  const big = el.querySelector('.ob-circle svg');
  if (big) { big.classList.add('big'); }
}
function finishOnb() {
  localStorage.setItem('wv_onboarded', '1');
  buzz(12);
  Router.go(App.user ? '/home' : '/login');
}
Router.register('/welcome', (el) => renderOnb(el, 0));

/* boot on load */
window.addEventListener('DOMContentLoaded', () => Router.boot());
