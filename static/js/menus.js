(function () {
  'use strict';
  const MH = window.MH, P = MH.player;
  let menuEl = null, restore = null;

  const closeMenu = () => { if (menuEl) { const m = menuEl; menuEl = null; m.classList.add('out'); m.style.pointerEvents = 'none'; setTimeout(() => m.remove(), 140); } };
  MH.closeMenu = closeMenu;

  // items: [{label, icon, fn, danger}] or 'sep'
  MH.menu = (items, x, y, anchor) => {
    closeMenu();
    const m = menuEl = document.createElement('div');
    m.className = 'menu'; m.setAttribute('role', 'menu');
    m.innerHTML = items.map((it, i) => (it === 'sep' ? '<hr>' : it.head ? `<div class="mhead">${MH.esc(it.head)}</div>` :
      `<button role="menuitem" data-mi="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? MH.ic(it.icon) : '<span class="ic"></span>'}<span>${MH.esc(it.label)}</span></button>`)).join('');
    document.body.appendChild(m);
    if (anchor) { const r = anchor.getBoundingClientRect(); x = r.right - m.offsetWidth; y = r.bottom + 6; }
    // Keep inside the viewport; flip above when there is no room below.
    const w = m.offsetWidth, h = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
    m.style.top = Math.max(8, y + h > innerHeight - 8 ? (anchor ? anchor.getBoundingClientRect().top - h - 6 : innerHeight - h - 8) : y) + 'px';
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mi]'); if (!b) return;
      const it = items[+b.dataset.mi]; closeMenu(); it.fn && it.fn();
    });
    m.addEventListener('keydown', (e) => {
      const bs = MH.$$('button', m), i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
    });
    MH.$('button', m)?.focus({ preventScroll: true });
    return m;
  };
  document.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);
  document.addEventListener('scroll', (e) => { if (!(e.target.closest && e.target.closest('#fs'))) closeMenu(); }, true);   // lyrics auto-scroll must not close menus

  // ---- modal ----
  MH.modal = (html) => new Promise((resolve) => {
    restore = document.activeElement;
    const o = document.createElement('div'); o.className = 'modal';
    o.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
    document.body.appendChild(o);
    const done = (v) => { o.classList.add('out'); o.style.pointerEvents = 'none'; setTimeout(() => o.remove(), 160); restore && restore.focus && restore.focus(); resolve(v); };
    o.addEventListener('click', (e) => { if (e.target === o) done(null); });
    o.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } });
    o.done = done; o.card = o.firstChild;
    (MH.$('input,button.primary', o) || o.card).focus();
    o.dispatchEvent(new CustomEvent('ready'));
    MH._modal = o;
  });

  MH.prompt = (title, placeholder = '', value = '') => {
    const p = MH.modal(`<h3>${MH.esc(title)}</h3><input type="text" class="field" maxlength="80" placeholder="${MH.esc(placeholder)}" value="${MH.esc(value)}">
      <div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary" data-v="ok">Create</button></div>`);
    const o = MH._modal, inp = MH.$('input', o);
    const fin = (ok) => o.done(ok ? inp.value.trim() || null : null);
    o.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) fin(b.dataset.v === 'ok'); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') fin(true); });
    return p;
  };
  MH.confirm = (title, okLabel = 'Delete') => {
    const p = MH.modal(`<h3>${MH.esc(title)}</h3><div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary danger" data-v="ok">${MH.esc(okLabel)}</button></div>`);
    const o = MH._modal;
    o.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) o.done(b.dataset.v === 'ok'); });
    return p;
  };

  MH.createPlaylist = async () => {
    const name = await MH.prompt('New playlist', 'Playlist name');
    if (!name) return null;
    const j = await MH.api('/api/muhae/playlist/create', { title: name, description: '' });
    if (j.success === false) { MH.toast(j.error || 'Could not create playlist', 'err'); return null; }
    await MH.loadPlaylists(); MH.toast('Created "' + name + '"');
    return j.playlist || j;
  };

  MH.addToPlaylist = (track, x, y, anchor) => {
    const opts = MH.pls.local.filter((p) => p.id !== 'fav-01').map((p) => ({
      label: p.title, icon: 'playlist',
      fn: async () => {
        const j = await MH.api('/api/muhae/playlist/add-track', { playlist_id: p.id, track });
        j.success === false ? MH.toast(j.error || 'Could not add', 'err') : MH.toast('Added to ' + p.title);
        MH.emit('playlists-dirty');
      },
    }));
    opts.push('sep', {
      label: 'New playlist...', icon: 'plus',
      fn: async () => {
        const pl = await MH.createPlaylist(); if (!pl || !pl.id) return;
        await MH.api('/api/muhae/playlist/add-track', { playlist_id: pl.id, track }); MH.toast('Added to ' + (pl.title || 'playlist'));
      },
    });
    MH.menu(opts, x, y, anchor);
  };

  // Full track menu; `ctx.plId` set when the row belongs to a local playlist.
  MH.trackMenu = (track, anchor, ctx = {}, pt) => {
    if (!track) return;
    track = MH.norm(track);
    const liked = MH.liked.has(track.id), dl = MH.offline.has(track.id), r = anchor ? anchor.getBoundingClientRect() : null;
    const x = pt ? pt.x : r.right, y = pt ? pt.y : r.bottom + 6;
    const items = [
      { label: 'Play next', icon: 'play', fn: () => P.add(track, true) },
      { label: 'Add to queue', icon: 'queue', fn: () => P.add(track, false) },
      { label: 'Add to playlist', icon: 'playlist', fn: () => MH.addToPlaylist(track, x, y, pt ? null : anchor) },
      { label: liked ? 'Remove from Liked Music' : 'Like', icon: 'star', fn: () => MH.toggleLike(track) },
      { label: dl ? 'Remove download' : 'Download', icon: 'download', fn: () => (dl ? MH.offline.remove(track.id) : MH.offline.add(track)) },
      'sep',
      { label: 'Go to artist', icon: 'mic', fn: () => { MH.closeFS && MH.closeFS(); location.hash = '#/artist/' + encodeURIComponent((track.artist || '').split(',')[0].trim()); } },
    ];
    if (ctx.plId) items.push('sep', { label: 'Remove from this playlist', icon: 'trash', danger: true, fn: () => MH.removeFromPlaylist(ctx.plId, track) });
    MH.menu(items, x, y, pt ? null : anchor);
  };

  MH.removeFromPlaylist = async (plId, track) => {
    if (plId === 'fav-01') return MH.toggleLike(track).then(() => MH.emit('route-refresh'));
    const j = await MH.api('/api/muhae/playlist/remove-track', { playlist_id: plId, track_id: track.id });
    j.success === false ? MH.toast(j.error || 'Could not remove', 'err') : MH.toast('Removed');
    MH.emit('route-refresh');
  };
})();
