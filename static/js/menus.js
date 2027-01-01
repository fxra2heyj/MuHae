(function () {
  'use strict';
  const MH = window.MH, P = MH.player;
  let menuEl = null, restore = null;

  const closeMenu = () => { if (menuEl) { const m = menuEl; menuEl = null; if (m._mo) { const b = m._btn, back = m.contains(document.activeElement); m._mo.close(); if (back) b.focus({ preventScroll: true }); return; } m.classList.add('out'); m.style.pointerEvents = 'none'; setTimeout(() => m.remove(), 140); } };
  MH.closeMenu = closeMenu;

  // A dialog with free content that grows out of a button (morph.js). Fill and update the returned handle's body.
  MH.popover = (btn, cls, title, html) => {
    closeMenu();
    const m = menuEl = document.createElement('div'); m.className = 'menu ' + cls; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', title); m.tabIndex = -1; m.innerHTML = html;
    m._btn = btn; m._mo = MH.morph(btn, m, title); m.focus({ preventScroll: true }); return m._mo;
  };
  // items: [{label, icon, fn, danger}] or 'sep'. Opened by a button (anchor) it morphs out of it; its title is the first head item, `title` or the button's name.
  MH.menu = (items, x, y, anchor, title) => {
    closeMenu();
    const m = menuEl = document.createElement('div'), grow = !!anchor && anchor.getClientRects().length > 0;
    m.className = 'menu'; m.setAttribute('role', 'menu');
    if (grow && items[0].head) { title = items[0].head; items = items.slice(1); }
    m.innerHTML = items.map((it, i) => (it === 'sep' ? '<hr>' : it.head ? `<div class="mhead">${MH.esc(it.head)}</div>` :
      `<button role="${it.icon === 'check' ? 'menuitemradio" aria-checked="true' : 'menuitem'}" data-mi="${i}" class="${it.danger ? 'danger' : ''}">${it.thumb !== undefined ? `<span class="mthumb">${it.thumb ? MH.img(it.thumb, 56) : MH.ic(it.icon || 'playlist')}</span>` : it.icon ? MH.ic(it.icon) : '<span class="ic"></span>'}<span>${MH.esc(it.label)}</span></button>`)).join('');
    if (grow) { m._btn = anchor; m._mo = MH.morph(anchor, m, title || anchor.getAttribute('aria-label') || anchor.textContent.trim()); }
    else {   // at the pointer: kept inside the viewport, above it when there is no room below
      document.body.appendChild(m);
      const w = m.offsetWidth, h = m.offsetHeight, up = y + h > innerHeight - 8;
      m.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
      m.style.top = Math.max(8, up ? innerHeight - h - 8 : y) + 'px';
      m.style.transformOrigin = (up ? 'bottom' : 'top') + ' left';   // grow out of the thing that opened it
    }
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-mi]'); if (!b) return;
      const it = items[+b.dataset.mi]; closeMenu(); it.fn && it.fn();
    });
    m.addEventListener('keydown', (e) => {
      const bs = MH.$$('[data-mi]', m), i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') { e.preventDefault(); bs[(i + 1) % bs.length].focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
      if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); bs[e.key === 'Home' ? 0 : bs.length - 1].focus(); }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {   // typeahead
        const t = e.key.toLowerCase(), n = [...bs.slice(i + 1), ...bs.slice(0, i + 1)].find((b) => b.textContent.trim().toLowerCase().startsWith(t));
        if (n) { e.preventDefault(); n.focus(); }
      }
    });
    MH.$('[data-mi]', m)?.focus({ preventScroll: true });
    return m;
  };
  document.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target) && !e.target.closest('.mh-list')) closeMenu(); }, true);   // .mh-list: the open list of a dropdown inside the panel
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu); window.addEventListener('hashchange', closeMenu);
  document.addEventListener('scroll', (e) => { if (!(e.target.closest && e.target.closest('#fs, .ly-wrap, .mo, .mh-list'))) closeMenu(); }, true);   // lyrics auto-scroll and a panel's own scrolling must not close menus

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

  MH.prompt = (title, placeholder = '', value = '', okLabel = 'Create') => {
    const p = MH.modal(`<h3>${MH.esc(title)}</h3><input type="text" class="field" maxlength="80" placeholder="${MH.esc(placeholder)}" value="${MH.esc(value)}">
      <div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary" data-v="ok">${MH.esc(okLabel)}</button></div>`);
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

  // Signed in, the user also chooses where it is kept. `tracks` go straight in.
  MH.createPlaylist = async (tracks = []) => {
    const p = MH.prompt('New playlist', 'Playlist name'), o = MH._modal; let yt = false;
    if (MH.pls.status.logged_in) {
      MH.$('.modal-act', o).insertAdjacentHTML('beforebegin', '<div class="seg pl-where" role="radiogroup" aria-label="Save to"><button type="button" role="radio" aria-checked="true">This PC</button><button type="button" role="radio" aria-checked="false">YouTube Music (private)</button></div>');
      const bs = MH.$$('.pl-where button', o);
      bs.forEach((b, i) => b.addEventListener('click', () => { yt = i === 1; bs.forEach((x) => x.setAttribute('aria-checked', x === b)); MH.$('input', o).focus(); }));
    }
    const name = await p;
    if (!name) return null;
    const j = await MH.api(yt ? '/api/muhae/yt/playlist/create' : '/api/muhae/playlist/create', { title: name, description: '', tracks }).catch((e) => ({ success: false, error: e.message }));
    if (j.success === false) { MH.toast(j.error || 'Could not create playlist', 'err'); return null; }
    const pl = j.playlist || j;
    if (yt && j.added < j.total) MH.toast(`Created "${name}", but YouTube took only ${j.added} of ${j.total} songs`, 'err');
    else MH.toast(tracks.length ? `Created "${name}" with ${tracks.length === 1 ? '1 song' : tracks.length + ' songs'}` : `Created "${name}"`);
    await MH.loadPlaylists();
    return pl;
  };

  // `track` may be one track or an array (bulk bar).
  MH.addToPlaylist = (track, x, y, anchor) => {
    const tracks = [].concat(track), st = MH.pls.status, add = async (id, title, yt) => {
      const j = await MH.api(yt ? '/api/muhae/yt/playlist/add' : '/api/muhae/playlist/add-tracks', { playlist_id: id, tracks }).catch((e) => ({ success: false, error: e.message }));
      if (j.success === false) return MH.toast(j.error || 'Could not add', 'err');
      const n = yt ? j.added : tracks.length, had = j.skipped || 0;
      MH.toast(!n ? (had > 1 ? `These songs are already in ${title}` : `Already in ${title}`) : (n > 1 ? n + ' songs' : 'Song') + ' added to ' + title + (had ? `, ${had} already there` : ''));
      MH.emit('playlists-dirty');
    };
    const yts = st.logged_in ? MH.pls.google.filter((p) => p.owned) : [];
    const opts = MH.pls.local.filter((p) => p.id !== 'fav-01' && p.id !== 'history-01').map((p) => ({ label: p.title, icon: 'playlist', thumb: MH.plThumbUrl ? MH.plThumbUrl(p) : '', fn: () => add(p.id, p.title) }));
    opts.unshift({ head: 'Add to playlist' });
    if (yts.length) opts.push({ head: 'YouTube Music' }, ...yts.map((p) => ({ label: p.title, icon: 'playlist', thumb: p.thumbnail || '', fn: () => add(p.id, p.title, true) })));
    opts.push('sep', { label: 'New playlist...', icon: 'plus', fn: () => MH.createPlaylist(tracks) });
    if (!st.logged_in) opts.push({ label: 'Sign in for YouTube playlists', icon: 'user', fn: () => { MH.closeFS && MH.closeFS(); location.hash = '#/settings/account'; } });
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
      { label: 'Start a radio', icon: 'spark', fn: () => P.radio(track) },
      { label: 'Add to playlist', icon: 'playlist', fn: () => MH.addToPlaylist(track, x, y, pt ? null : anchor) },
      { label: liked ? 'Remove from Liked Music' : 'Like', icon: 'star', fn: () => MH.toggleLike(track) },
      { label: dl ? 'Remove download' : 'Download', icon: 'download', fn: () => (dl ? MH.offline.remove(track.id) : MH.offline.add(track)) },
      'sep',
      { label: 'Go to artist', icon: 'mic', fn: () => { MH.closeFS && MH.closeFS(); const a = (track.artists || [])[0]; location.hash = '#/artist/' + encodeURIComponent(a ? a.id || a.name : (track.artist || '').split(',')[0].trim()); } },
      { label: 'Go to album', icon: 'disc', fn: async () => { const m = track.albumId ? null : await MH.trackMeta(track.id); const id = track.albumId || (m && m.album && m.album.id); MH.closeFS && MH.closeFS(); location.hash = id ? '#/album/' + encodeURIComponent(id) : '#/search?q=' + encodeURIComponent(((track.album || track.title) + ' ' + (track.artist || '')).trim()); } },
    ];
    items.push('sep', MH.hidden.songItem(track));
    if (ctx.move) {
      items.push('sep');
      if (ctx.i > 0) items.push({ label: 'Move up', icon: 'down', fn: () => ctx.move(-1) });
      if (ctx.i < ctx.n - 1) items.push({ label: 'Move down', icon: 'down', fn: () => ctx.move(1) });
    }
    if (ctx.plId) items.push('sep', { label: ctx.plId === 'fav-01' ? 'Remove from Liked Music' : 'Remove from this playlist', icon: 'trash', danger: true, fn: () => MH.removeFromPlaylist(ctx.plId, track) });
    if (ctx.extra) items.push('sep', ...ctx.extra);   // player-only items (speed, loudness), from playerui.js
    MH.menu(items, x, y, pt ? null : anchor, track.title);
  };

  // Removes tracks from a local playlist (or un-likes them) and offers Undo.
  MH.removeFromPlaylist = async (plId, tracks) => {
    tracks = [].concat(tracks); const n = tracks.length, what = n === 1 ? '"' + tracks[0].title + '"' : n + ' songs';
    // removed rows slide out first; the soft refresh then glides the rest up (MH.flip)
    const gone0 = new Set(tracks.map((t) => t.id)), rows = MH.lite() ? [] : MH.$$('#view .trow').filter((r) => gone0.has(r.dataset.id));
    const out = Promise.all(rows.map((r) => r.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(28px)' }], { duration: 180, easing: 'cubic-bezier(.2,0,0,1)', fill: 'forwards' }).finished.catch(() => 0)));
    if (plId === 'fav-01') {
      const gone = tracks.filter((t) => MH.liked.has(t.id));
      for (const t of gone) await MH.toggleLike(t, true);
      MH.toastUndo('Removed ' + what + ' from Liked Music', async () => { for (const t of gone) await MH.toggleLike(t, true); MH.emit('route-refresh'); });
      await out; return MH.emit('route-refresh');
    }
    if ((MH.plById(plId) || {}).source === 'google') {       // a playlist of the signed-in account
      const edit = (k) => MH.api('/api/muhae/yt/playlist/' + k, { playlist_id: plId, tracks }).catch((e) => ({ success: false, error: e.message }));
      const r = await edit('remove');
      if (r.success === false) { rows.forEach((x) => x.getAnimations().forEach((a) => a.cancel())); return MH.toast(r.error || 'Could not remove', 'err'); }
      MH.toastUndo('Removed ' + what + ' from YouTube Music', async () => {
        const b = await edit('add');
        MH.toast(b.success === false ? b.error || 'Could not undo' : 'Added back at the end of the playlist', b.success === false ? 'err' : ''); MH.emit('route-refresh');
      });
      await out; MH.emit('playlists-dirty'); return;
    }
    const snap = ((await MH.api('/api/muhae/playlist/tracks/' + encodeURIComponent(plId))).tracks || []), ids = new Set(tracks.map((t) => t.id));
    const j = await MH.api('/api/muhae/playlist/set-tracks', { playlist_id: plId, tracks: snap.filter((t) => !ids.has(t.id)) });
    if (j.success === false) { rows.forEach((r) => r.getAnimations().forEach((a) => a.cancel())); return MH.toast(j.error || 'Could not remove', 'err'); }
    MH.toastUndo('Removed ' + what, async () => {            // put back into the saved list: songs may have come, gone or moved since
      const c = await MH.api('/api/muhae/playlist/tracks/' + encodeURIComponent(plId));
      const r = c.success === false ? c : await MH.api('/api/muhae/playlist/set-tracks', { playlist_id: plId, tracks: MH.putBack(c.tracks || [], snap, snap.filter((t) => ids.has(t.id)), 0, (t) => t.id) });
      if (r.success === false) return MH.toast(r.error || 'Could not undo', 'err');
      MH.emit('route-refresh');
    });
    await out; MH.emit('route-refresh');
  };
})();
