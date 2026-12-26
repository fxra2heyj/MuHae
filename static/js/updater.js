(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, esc = MH.esc, DAY = 864e5;
  if (S.autoUpdate === undefined) S.autoUpdate = true;   // default on; the generic settings switch handler toggles S[key]
  const U = MH.update = { phase: 'idle', info: null, pct: 0, msg: '' };
  const setPhase = (phase, extra) => { Object.assign(U, { phase, msg: '' }, extra); MH.emit('update'); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Latest release check. quiet = no UI state change when nothing is new or the network fails.
  U.check = async (force, quiet) => {
    if (U.phase === 'downloading' || U.phase === 'installing') return U.info;
    if (!quiet) setPhase('checking');
    const j = await MH.api('/api/muhae/update/check' + (force ? '?force=1' : '')).catch(() => null);
    MH.store.set('updateChecked', Date.now());
    if (!j || j.ok === false) { if (!quiet) setPhase('error', { msg: 'Could not check for updates. Check your connection.' }); return null; }
    U.info = j;
    setPhase(j.available ? 'available' : 'idle', { upToDate: !j.available });
    return j;
  };

  U.start = async () => {
    const i = U.info;
    if (!i || !i.available) return;
    if (!i.frozen) return window.open(i.page, '_blank', 'noopener');
    setPhase('downloading', { pct: 0 });
    let s = await MH.api('/api/muhae/update/download', {}).catch(() => null);
    while (s && s.state === 'downloading') {
      U.pct = s.total ? Math.min(100, Math.round(s.done / s.total * 100)) : 0; MH.emit('update');
      await wait(400); s = await MH.api('/api/muhae/update/status').catch(() => null);
    }
    if (!s || s.state !== 'ready') return setPhase('available', { msg: (s && s.error) || 'Download failed. Try again later.' });
    setPhase('installing');
    const r = await MH.api('/api/muhae/update/install', {}).catch(() => null);
    if (!r || !r.ok) return setPhase('available', { msg: (r && r.error) || 'Could not start the installer.' });
    await wait(1200);
    const api = window.pywebview && window.pywebview.api;
    api && api.quit ? api.quit() : setPhase('installing', { msg: 'Close MuHae to finish the update.' });
  };

  // Banner shown after the silent startup check. Never installs by itself.
  function banner() {
    const i = U.info;
    // dismissing only snoozes that version for a day, so an update is never forgotten
    const snooze = MH.store.get('updateSnooze', {});
    if (!i || !i.available || MH.$('#upBar') || (snooze.v === i.version && Date.now() - snooze.at < DAY)) return;
    const b = document.createElement('div');
    b.id = 'upBar'; b.className = 'upbar'; b.setAttribute('role', 'status');
    b.innerHTML = `<span>MuHae ${esc(i.version)} is available</span><button class="btn primary" data-a="go">Update</button><button class="up-x" data-a="x" aria-label="Dismiss">${MH.ic('close')}</button>`;
    b.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      MH.store.set('updateSnooze', { v: i.version, at: Date.now() });
      b.classList.remove('in'); setTimeout(() => b.remove(), 300);
      if (a.dataset.a === 'go') { location.hash = '#/settings/about'; U.start(); }
    });
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add('in'));
  }
  MH.on('update', () => { if (U.phase !== 'available') { const b = MH.$('#upBar'); if (b) { b.removeAttribute('id'); b.classList.remove('in'); setTimeout(() => b.remove(), 320); } } });

  // About card.
  const mb = (n) => (n / 1048576).toFixed(0) + ' MB';
  function body() {
    const i = U.info || {}, p = U.phase;
    const btn = (id, label, cls = '') => `<button class="btn ${cls}" id="${id}">${label}</button>`;
    let sub = '', act = btn('upCheck', 'Check for updates');
    if (p === 'checking') { sub = 'Checking...'; act = btn('upCheck', 'Checking...', 'ghost').replace('<button', '<button disabled'); }
    else if (p === 'available') { sub = `MuHae ${esc(i.version)} is available (${mb(i.asset.size)})`; act = btn('upGo', i.frozen ? 'Update now' : 'View release', 'primary'); }
    else if (p === 'downloading') { sub = `Downloading... ${U.pct}%`; act = ''; }
    else if (p === 'installing') { sub = U.msg || 'Installing. MuHae will restart in a moment.'; act = ''; }
    else if (p === 'error') sub = U.msg;
    else if (U.upToDate) sub = `You are up to date (v${esc(MH.VERSION)})`;
    else sub = `v${esc(MH.VERSION)}`;
    if (p === 'available' && U.msg) sub = esc(U.msg);
    const bar = p === 'downloading' ? `<div class="up-bar"><i style="width:${U.pct}%"></i></div>` : '';
    const notes = p === 'available' && i.notes ? `<pre class="up-notes">${esc(i.notes)}</pre>` : '';
    return `<div class="int-h"><span class="tile t-blue">${MH.ic('refresh')}</span><div><b>Software update</b><span>${sub}</span></div>${act}</div>${bar}${notes}`;
  }
  U.mount = (el) => {
    const draw = () => {
      if (!el.isConnected) return;
      el.innerHTML = body();
      el.querySelector('#upCheck')?.addEventListener('click', () => U.check(true));
      el.querySelector('#upGo')?.addEventListener('click', U.start);
    };
    const h = () => { if (!el.isConnected) return; if (U.phase === 'downloading' && el.querySelector('.up-bar i')) { el.querySelector('.up-bar i').style.width = U.pct + '%'; el.querySelector('.int-h span:not(.tile)').textContent = `Downloading... ${U.pct}%`; } else draw(); };
    draw(); MH.on('update', h);
  };

  // Windows notification, once per version (the desktop shell skips it while MuHae is in front: the banner is visible then).
  function notify() {
    const i = U.info, api = window.pywebview && window.pywebview.api;
    if (!i || !i.available || !api || !api.notify_update || MH.store.get('updateNotified', '') === i.version) return;
    MH.store.set('updateNotified', i.version); api.notify_update(i.version);
  }
  // At every launch, then every 6 hours while running (the app can sit in the tray for days). The server caches GitHub for 6 hours.
  async function auto() {
    if (S.autoUpdate === false) return;
    await U.check(false, true); banner(); notify();
  }
  setTimeout(auto, 8000);
  setInterval(auto, DAY / 4);
})();
