/* Washivo — phone-first centre dashboard (Hinglish, matches the owner's reference) */
(() => {
  const $ = (s) => document.querySelector(s);
  const state = { filter: 'all', data: null, busy: new Set() };

  if (!App.token) { location.replace('/owner'); return; }

  /* ---------------- helpers ---------------- */
  const dateLabel = () => {
    const d = new Date();
    const day = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    return `Centre Dashboard · Aaj, ${day}`;
  };

  function toast(msg, kind = '') {
    const host = $('#toasts');
    const el = document.createElement('div');
    el.className = 'tst ' + kind;
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
  const time = (t) => {
    if (!t) return '';
    const [h, m] = String(t).split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM';
    return `${((h % 12) || 12)}:${String(m).padStart(2, '0')} ${ap}`;
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* status → pill + action */
  function statusOf(b) {
    if (b.status === 'pending_approval') return { key: 'new', pill: 'Naya', cls: 'new' };
    if (b.status === 'completed') return { key: 'done', pill: 'Complete', cls: 'done' };
    if (b.status === 'in_progress') return { key: 'running', pill: 'Wash chalu', cls: 'running' };
    if (b.status === 'confirmed') return { key: 'confirmed', pill: 'Confirmed', cls: 'confirmed' };
    return { key: 'cancelled', pill: b.status === 'cancelled' ? 'Cancel' : b.status, cls: 'cancelled' };
  }

  /* ---------------- actions ---------------- */
  async function act(id, kind, btn) {
    if (state.busy.has(id)) return;
    state.busy.add(id);
    const old = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    try {
      if (kind === 'accept') {
        await App.api(`/api/staff/bookings/${id}/accept`, { method: 'POST', body: {} });
        toast('Booking accept ho gayi', 'ok');
      } else if (kind === 'reject') {
        const reason = (prompt('Reject kyun kar rahe hain? Customer ko dikhega aur poora refund jayega.') || '').trim();
        if (reason === null) { state.busy.delete(id); if (btn) { btn.disabled = false; btn.innerHTML = old; } return; }
        await App.api(`/api/staff/bookings/${id}/decline`, { method: 'POST', body: { reason } });
        toast('Reject kar diya · refund shuru', 'ok');
      } else if (kind === 'start') {
        await App.api(`/api/staff/bookings/${id}/stage`, { method: 'POST', body: { stage: 'exterior' } });
        toast('Wash shuru ho gaya', 'ok');
      } else if (kind === 'complete') {
        await App.api(`/api/staff/bookings/${id}/stage`, { method: 'POST', body: { stage: 'completed' } });
        toast('Wash complete ✓', 'ok');
      }
      await load();
    } catch (e) {
      toast((e && e.message) || 'Kuch galat hua', 'err');
      if (btn) { btn.disabled = false; btn.innerHTML = old; }
    } finally {
      state.busy.delete(id);
    }
  }

  /* ---------------- render ---------------- */
  function card(b) {
    const s = statusOf(b);
    const veh = b.vehicle || {};
    const name = (b.customer && b.customer.name ? String(b.customer.name).split(' ')[0] + ' ' + (String(b.customer.name).split(' ')[1] ? String(b.customer.name).split(' ')[1][0] + '.' : '') : 'Customer');
    let acts = '';
    if (s.key === 'new') {
      acts = `<div class="acts">
        <button class="btn ghost" data-act="reject" data-id="${esc(b.id)}">Reject</button>
        <button class="btn primary" data-act="accept" data-id="${esc(b.id)}">Accept</button>
      </div>`;
    } else if (s.key === 'confirmed') {
      acts = `<div class="acts"><button class="btn primary wide" data-act="start" data-id="${esc(b.id)}">Wash shuru</button></div>`;
    } else if (s.key === 'running') {
      acts = `<div class="acts"><button class="btn primary wide" data-act="complete" data-id="${esc(b.id)}">Complete ✓</button></div>`;
    }

    return `<article class="card">
      <span class="pill ${s.cls}">${esc(s.pill)}</span>
      <h3>${esc((b.service && b.service.name) || 'Car wash')}</h3>
      <div class="line2">${esc(name)} · ${esc(time(b.slot_start))} · ${money(b.amount)}</div>
      <span class="plate">${esc(veh.reg_no || '—')}</span>
      <div class="bkid">ID: ${esc(b.code)}</div>
      ${acts}
    </article>`;
  }

  function render() {
    const d = state.data || {};
    const today = d.today || {};
    const rows = [...(d.pending_approvals || []), ...(d.bookings || [])];

    // header + KPIs
    $('#c-name').textContent = (d.centre && d.centre.name) || 'Washivo';
    $('#c-sub').textContent = dateLabel();
    const openNow = d.centre ? d.centre.open_now : false;
    const st = $('#c-state');
    st.textContent = openNow ? '● Open' : '● Closed';
    st.classList.toggle('closed', !openNow);

    $('#k-bookings').textContent = today.total != null ? today.total : rows.length;
    $('#k-pending').textContent = today.pending_approval != null ? today.pending_approval : (d.pending_approvals || []).length;
    $('#k-kamai').textContent = money(today.revenue);

    // chips counts
    const counts = { all: rows.length, new: 0, confirmed: 0, running: 0, done: 0 };
    rows.forEach((b) => { const s = statusOf(b); if (counts[s.key] != null) counts[s.key]++; });
    document.querySelectorAll('.chip').forEach((c) => {
      const f = c.dataset.f;
      const label = { all: 'Sab', new: 'Naye', confirmed: 'Confirmed', running: 'Chalu', done: 'Complete' }[f];
      c.textContent = `${label}${counts[f] ? ' (' + counts[f] + ')' : ''}`;
      c.classList.toggle('on', state.filter === f);
    });

    // list
    const filtered = state.filter === 'all' ? rows : rows.filter((b) => statusOf(b).key === state.filter);
    const list = $('#list');
    if (!filtered.length) {
      list.innerHTML = `<div class="empty"><b>Koi booking nahi</b>Aaj ke liye koi ${state.filter === 'all' ? '' : 'aisi '}booking nahi hai. Nayi booking aate hi yahan dikhegi.</div>`;
      return;
    }
    list.innerHTML = filtered.map(card).join('');
  }

  /* ---------------- data ---------------- */
  async function load() {
    try {
      const d = await App.api('/api/staff/overview', { silent: true });
      state.data = d;
      render();
    } catch (e) {
      if (e && e.status === 401) { App.clearSession(); location.replace('/owner'); return; }
      $('#list').innerHTML = `<div class="empty"><b>Load nahi hua</b>${esc((e && e.message) || 'Dobara koshish karein.')}</div>`;
    }
  }

  /* events */
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (btn) { act(btn.dataset.id, btn.dataset.act, btn); return; }
    const chip = e.target.closest('.chip');
    if (chip) { state.filter = chip.dataset.f; render(); }
  });

  Live.connect();
  Live.on('booking:update', () => load());
  Live.on('centre:update', () => load());
  Live.on('notification', () => load());

  load();
  setInterval(load, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
