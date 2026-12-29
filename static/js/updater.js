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

  // Popup shown after the silent check. Never installs by itself; "Later" (or Escape) snoozes that version for a day, so an update is never forgotten.
  let box = null;
  const busy = () => !!((MH.isFS && MH.isFS()) || MH.$('.modal') || MH.$('.welcome') || /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName));
  const view = () => {
    const i = U.info, p = U.phase, load = p === 'downloading' || p === 'installing';
    const st = p === 'downloading' ? `Downloading... ${U.pct}%` : p === 'installing' ? esc(U.msg || 'Installing. MuHae will restart in a moment.') : esc(U.msg);
    return `<header class="up-h"><img src="${esc(S.appLogo || MH.DEFAULT_ICON)}" alt=""><div><h3>Update available</h3><p>MuHae ${esc(MH.VERSION)} <span aria-label="to">\u2192</span> <b>${esc(i.version)}</b> \u00b7 ${mb(i.asset.size)}</p></div></header>
      ${i.notes ? `<div class="nts" tabindex="-1">${MH.notesHtml(i.notes)}</div>` : ''}
      ${load ? `<div class="up-bar"><i style="width:${p === 'installing' ? 100 : U.pct}%"></i></div>` : ''}<p class="up-st${U.msg && !load ? ' err' : ''}" role="status">${st}</p>
      <div class="modal-act">${p === 'installing' ? '' : p === 'downloading' ? '<span class="up-hint">MuHae restarts when it is done.</span><button class="btn" data-a="x">Hide</button>' : `<button class="btn" data-a="x">Later</button><button class="btn primary" data-a="go">${i.frozen ? 'Update now' : 'View release'}</button>`}</div>`;
  };
  U.popup = () => {
    const i = U.info; if (!i || !i.available || box) return;
    const closed = MH.modal(view()), o = box = MH._modal;
    o.classList.add('note-modal'); o.card.setAttribute('aria-label', 'Update available');
    o.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'x') return o.done(null);
      U.start(); if (!i.frozen) o.done(null);
    });
    closed.then(() => { box = null; if (U.phase === 'available') MH.store.set('updateSnooze', { v: i.version, at: Date.now() }); });
  };
  function offer() {
    const i = U.info, snooze = MH.store.get('updateSnooze', {});
    if (!i || !i.available || U.phase !== 'available' || box || (snooze.v === i.version && Date.now() - snooze.at < DAY)) return;
    if (busy()) return void setTimeout(offer, 20000);      // not over the full-screen player, another dialog or while typing
    U.popup();
  }
  let shown = '';
  MH.on('update', () => {
    if (box) {
      if (U.phase === 'downloading' && shown === 'downloading') { MH.$('.up-bar i', box).style.width = U.pct + '%'; MH.$('.up-st', box).textContent = `Downloading... ${U.pct}%`; }
      else if (['available', 'downloading', 'installing'].includes(U.phase)) { const n = MH.$('.nts', box), y = n ? n.scrollTop : 0; box.card.innerHTML = view(); if (n) MH.$('.nts', box).scrollTop = y; (MH.$('.btn.primary', box) || MH.$('.btn', box) || box.card).focus(); }
    } else if (U.phase === 'available' && U.msg) MH.toast(U.msg, 'err');
    shown = U.phase;
  });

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
    if (p === 'idle') act = btn('upNew', "What's new", 'ghost') + act;
    if (p === 'available' && U.msg) sub = esc(U.msg);
    const bar = p === 'downloading' ? `<div class="up-bar"><i style="width:${U.pct}%"></i></div>` : '';
    const notes = p === 'available' && i.notes ? `<div class="up-notes">${MH.notesHtml(i.notes)}</div>` : '';
    return `<div class="int-h"><span class="tile t-blue">${MH.ic('refresh')}</span><div><b>Software update</b><span>${sub}</span></div>${act}</div>${bar}${notes}`;
  }
  U.mount = (el) => {
    const draw = () => {
      if (!el.isConnected) return;
      el.innerHTML = body();
      el.querySelector('#upCheck')?.addEventListener('click', () => U.check(true));
      el.querySelector('#upNew')?.addEventListener('click', MH.whatsNew);
      el.querySelector('#upGo')?.addEventListener('click', U.start);
    };
    const h = () => { if (!el.isConnected) return; if (U.phase === 'downloading' && el.querySelector('.up-bar i')) { el.querySelector('.up-bar i').style.width = U.pct + '%'; el.querySelector('.int-h span:not(.tile)').textContent = `Downloading... ${U.pct}%`; } else draw(); };
    draw(); MH.on('update', h);
  };

  // Windows notification, once per version (the desktop shell skips it while MuHae is in front: the popup is visible then).
  function notify() {
    const i = U.info, api = window.pywebview && window.pywebview.api;
    if (!i || !i.available || !api || !api.notify_update || MH.store.get('updateNotified', '') === i.version) return;
    MH.store.set('updateNotified', i.version); api.notify_update(i.version);
  }
  // At every launch, then every 6 hours while running (the app can sit in the tray for days). The server caches GitHub for 6 hours.
  async function auto() {
    if (S.autoUpdate === false) return;
    await U.check(false, true); offer(); notify();
  }
  setTimeout(auto, 8000);
  setInterval(auto, DAY / 4);
})();
