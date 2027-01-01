// Library pages, playlists, search, multi-select, Home extras and scroll memory. Loaded after pages.js (overrides its page functions).
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, U = MH.ui, A = MH.acts, pages = MH.pages, esc = MH.esc, ic = MH.ic, $ = MH.$, $$ = MH.$$;
  const view = $('#view'), main = $('#main');
  const api = (p, b) => MH.api('/api/muhae/playlist/' + p, b);
  const isLocal = (id) => id !== 'fav-01' && id !== 'history-01' && MH.pls.local.some((p) => p.id === id);
  const mins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`; };
  const summary = (t) => { const s = t.reduce((a, x) => a + (x.duration || 0), 0); return `${t.length} song${t.length === 1 ? '' : 's'}${s ? ' \u00b7 ' + mins(s) : ''}`; };
  const prep = (tracks) => (tracks || []).map((t) => { const n = MH.norm(t); if (!n.duration) n.duration = MH.durSec(t.duration_str); return n; }).filter((t) => t.id);
  const cmp = (f) => (a, b) => f(a).localeCompare(f(b), undefined, { sensitivity: 'base' });

  // ---------- undo toast ----------
  MH.toastUndo = (msg, undo) => {
    const t = document.createElement('div'); t.className = 'toast act'; t.innerHTML = '<span></span><button class="toast-btn">Undo</button>';
    t.firstChild.textContent = msg; $('#toasts').appendChild(t); requestAnimationFrame(() => t.classList.add('in'));
    const kill = () => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); };
    t.lastChild.onclick = () => { kill(); undo(); };
    setTimeout(kill, 7000);
  };

  // ---------- page state: the list behind Play/Shuffle, and the reorderable playlist (if any) ----------
  let cv = { arr: [] }, LV = null;
  A.lvplay = () => cv.arr.length && P.playList(cv.arr, 0);
  A.lvshuffle = () => cv.arr.length && P.playList(cv.arr, 0, { shuffle: true });
  const acts = (extra = '') => `<span class="hero-act"><button class="btn primary" data-act="lvplay">${ic('play', 'f')}Play</button><button class="btn" data-act="lvshuffle">${ic('shuffle')}Shuffle</button>${extra}</span>`;

  // ---------- generic library page: filter + sort + play all over a list or a grid ----------
  const TRACK_SORTS = (first) => ({
    added: [first, null], az: ['A-Z', cmp((t) => t.title)],
    artist: ['Artist', (a, b) => cmp((t) => t.artist)(a, b) || cmp((t) => t.title)(a, b)], dur: ['Duration', (a, b) => b.duration - a.duration],
  });
  function libPage(o) {
    const sorts = o.sorts || {}, canSort = Object.keys(sorts).length > 1;
    const bar = o.bar === 'never' || (o.bar === 'auto' && o.items.length < 8) ? '' : `<div class="lib-bar"><label class="filter">${ic('search')}<input id="lvq" type="search" placeholder="Filter" aria-label="Filter" autocomplete="off"></label>${canSort ? `<button class="btn" id="lvSort" data-act="lvsort" aria-haspopup="menu"></button>` : ''}<span class="grow"></span>${o.acts ? acts() : ''}</div>`;
    return {
      html: `${o.head || ''}${bar}<div class="lib-count" id="lvCount"></div><div id="lv"></div>`,
      after() {
        const st = { q: '', sort: MH.store.get('sort.' + o.key, 'added') }; if (!sorts[st.sort]) st.sort = 'added';
        const all = o.items.slice(), lv = $('#lv'), btn = $('#lvSort');
        // after the first paint, filter / sort / reorder glide rows to their new positions (MH.flip)
        const draw = () => (lv.querySelector('.trow') ? MH.flip(lv, '.trow', paint) : paint());
        const paint = () => {
          if (!sorts[st.sort]) st.sort = Object.keys(sorts)[0];   // saved sort may not exist on this page
          let a =st.q ? all.filter((t) => o.text(t).includes(st.q)) : all.slice();
          const f = sorts[st.sort] && sorts[st.sort][1]; if (f) a = a.slice().sort(f);
          cv = { arr: o.tracks ? a : [] };
          LV.reorderable = !!o.drag && !st.q && st.sort === 'added';
          lv.innerHTML = a.length ? o.render(a) : U.empty('search', 'Nothing matches', `No results for "${st.q}".`);
          const host = $('.tlist', lv); if (host && LV.reorderable) { host.dataset.drag = '1'; markDrag(host); }
          $('#lvCount').textContent = st.q ? `${a.length} of ${all.length}` : o.count(a);
          if (btn) btn.innerHTML = `${ic('sliders')}${esc(sorts[st.sort][0])}`;
          clearSel();
        };
        LV = { st, draw, sorts, all, key: o.key, reorderable: false, pl: o.pl };
        LV.move = async (from, to) => {
          if (!LV.reorderable || to < 0 || to >= all.length || from === to) return;
          all.splice(to, 0, all.splice(from, 1)[0]); draw();
          const j = await api('reorder', { playlist_id: o.pl, order: all.map((t) => t.id) });
          if (j.success === false) MH.toast(j.error || 'Could not reorder', 'err');
        };
        const q = $('#lvq'); if (q) q.addEventListener('input', () => { st.q = q.value.trim().toLowerCase(); draw(); });
        draw();
        if (lv) bindDrag(lv);
      },
    };
  }
  A.lvsort = (el) => {
    if (!LV) return;
    MH.menu(Object.entries(LV.sorts).map(([k, [label]]) => ({ label, icon: k === LV.st.sort ? 'check' : null, fn: () => { LV.st.sort = k; MH.store.set('sort.' + LV.key, k); LV.draw(); } })), 0, 0, el);
  };
  const trackPage = (key, tracks, first, empty, extra = {}) => !tracks.length ? { html: empty } : libPage({
    key, items: tracks, sorts: TRACK_SORTS(first), tracks: true, acts: true, bar: 'always', text: (t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase(),
    render: (a) => U.trackList(a, { max: 100 }), count: summary, ...extra,
  });
  const withTitle = (h, p) => ({ html: h + p.html, after: p.after });

  pages.songs = async () => {
    const j = await MH.api('/api/library/songs');
    return withTitle(U.title('Songs'), trackPage('songs', prep(j.tracks), 'Recently added', U.empty('note', 'No songs yet', 'Like or play songs to build your library.')));
  };
  pages.recent = async () => {
    const j = await MH.api('/api/library/recent');
    return withTitle(U.title('Recently Played'), trackPage('recent', prep(j.tracks), 'Recently played', U.empty('clock', 'No history yet', 'Songs you play will show up here.')));
  };
  pages.downloads = () => {
    const l = prep(MH.offline.list());
    return withTitle(U.title('Downloads', l.length ? `${l.length} songs available offline` : ''), trackPage('downloads', l, 'Recently downloaded', U.empty('download', 'Nothing downloaded', 'Use "Download" in a song menu to keep it offline.')));
  };

  const grid = (key, title, items, sorts, card, text, noun, empty) => {
    if (!items.length) return { html: U.title(title) + empty };
    const p = libPage({ key, items, sorts, bar: 'always', text, render: (a) => `<div class="grid-art">${a.map(card).join('')}</div>`, count: (a) => `${a.length} ${noun}${a.length === 1 ? '' : 's'}` });
    return withTitle(U.title(title), p);
  };
  const artistCard = (a) => `<div class="card art" role="button" tabindex="0" data-act="artist" data-name="${esc(a.name)}"><div class="card-img round">${MH.img(a.thumbnail, 300)}</div><b>${esc(a.name)}</b><span>${a.count ? a.count + (a.count === 1 ? ' play' : ' plays') : 'Artist'}</span></div>`;
  const albumCard = (a) => `<div class="card" role="button" tabindex="0" data-act="album" data-aid="${esc(a.id)}"><div class="card-img">${MH.img(a.thumbnail, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(a.title)}</b><span>${esc([a.type, a.artist, a.year].filter(Boolean).join(' \u00b7 '))}</span></div>`;
  const plCard = (p) => `<div class="card" role="button" tabindex="0" data-act="openpl" data-pid="${esc(p.id)}"><div class="card-img">${MH.img(p.thumbnail, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(p.title)}</b><span>${esc(p.author || 'Playlist')}</span></div>`;

  pages.artists = async () => {
    const j = await MH.api('/api/library/artists');
    return grid('artists', 'Artists', j.artists || [], { plays: ['Most played', null], az: ['A-Z', cmp((a) => a.name)] }, artistCard, (a) => a.name.toLowerCase(), 'artist',
      U.empty('mic', 'No artists yet', 'Play some music and your artists will appear here.'));
  };
  pages.albums = async () => {
    const j = await MH.api('/api/library/albums');
    if (j.needs_login) return U.title('Albums') + U.empty('disc', 'Connect Google to see your albums', 'Albums come from your YouTube Music library.', '<button class="btn primary" data-act="settings">Connect Google</button>');
    return grid('albums', 'Albums', j.albums || [], { added: ['Recently added', null], az: ['A-Z', cmp((a) => a.title)], artist: ['Artist', cmp((a) => a.artist)] }, albumCard, (a) => `${a.title} ${a.artist}`.toLowerCase(), 'album',
      U.empty('disc', 'No saved albums', 'Albums you save in YouTube Music show up here.'));
  };

  // ---------- album / artist / playlist pages ----------
  const heroCover = (url, ph) => (url ? MH.img(url, 400, 'hero-cv') : `<div class="cv hero-cv ph">${ic(ph)}</div>`);
  pages.album = async (id) => {
    const j = await MH.api('/api/library/album/' + encodeURIComponent(id));
    if (!j.success) return U.errorState(j.error);
    const tracks = prep(j.tracks);
    return { html: `<div class="hero">${heroCover(j.thumbnail, 'disc')}<div class="hero-in"><p class="kicker">Album</p><h1>${esc(j.title)}</h1><p class="sub">${summary(tracks)}</p>${tracks.length ? acts() : ''}</div></div>${U.trackList(tracks)}`, after() { cv = { arr: tracks }; LV = null; } };
  };
  pages.artist = async (name) => {
    const j = await MH.api('/api/muhae/search?q=' + encodeURIComponent(name + ' songs') + '&limit=30');
    let r = prep(j.results);
    const m = r.filter((t) => t.artist.toLowerCase().includes(name.toLowerCase()));
    if (m.length >= 5) r = m;
    return { html: `<div class="hero art-hero"><div class="hero-in"><p class="kicker">Artist</p><h1>${esc(name)}</h1>${r.length ? `<p class="sub">${summary(r)}</p>${acts()}` : ''}</div></div>` +
      (r.length ? U.section('Songs', U.trackList(r)) : U.empty('mic', 'No songs found', `Nothing found for ${name}.`)), after() { cv = { arr: r }; LV = null; } };
  };
  pages.pl = async (id) => {
    const j = await MH.api('/api/muhae/playlist/tracks/' + encodeURIComponent(id));
    if (j.success === false) return U.errorState(j.error);
    const meta = MH.plById(id) || {}, tracks = prep(j.tracks), fav = id === 'fav-01', local = isLocal(id), own = local || fav;
    const name = fav ? 'Liked Music' : j.title || meta.title || 'Playlist';
    const cover = !fav && (meta.thumbnail || (tracks[0] && tracks[0].thumbnail));
    const menu = own ? `<button class="ib" data-act="plmenu" data-pid="${esc(id)}" aria-label="Playlist options" aria-haspopup="menu">${ic('more')}</button>` : '';
    const body = tracks.length ? libPage({
      key: 'pl-' + id, items: tracks, sorts: TRACK_SORTS('Playlist order'), tracks: true, bar: 'auto', pl: own ? id : null, drag: local, text: (t) => `${t.title} ${t.artist} ${t.album}`.toLowerCase(),
      render: (a) => U.trackList(a, { pl: own || j.owned ? id : '', max: 100 }), count: summary,
    }) : { html: fav ? U.empty('star', 'No liked songs yet', 'Tap the star on any song to save it here.') : U.empty('playlist', 'This playlist is empty', 'Add songs from any song menu.') };
    return {
      html: `<div class="pg pg-pl"><div class="pg-body">${MH.plHeader({ id, name, cover: fav ? '' : j.thumbnail || (cover && !/unsplash/.test(cover) ? cover : ''), tracks, fav, sub: summary(tracks), acts: tracks.length ? acts(menu).replace('class="hero-act"', 'class="al-act"') : menu ? `<span class="al-act">${menu}</span>` : '' })}${body.html}</div></div>`,
      after() { cv = { arr: tracks }; LV = null; if (body.after) body.after(); MH.plTint(fav ? '' : MH.plThumbUrl({ id, thumbnail: j.thumbnail || cover, tracks })); },
    };
  };
  pages.playlists = () => {
    const all = [...MH.pls.local, ...MH.pls.google];
    const cards = all.map((p) => {
      const fav = p.id === 'fav-01', sub = Array.isArray(p.tracks) ? `${p.tracks.length} song${p.tracks.length === 1 ? '' : 's'}` : (p.count ? String(p.count) : 'Playlist');
      return `<div class="card" role="button" tabindex="0" data-act="openpl" data-pid="${esc(p.id)}"><div class="card-img">${MH.plCover(p, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(fav ? 'Liked Music' : p.title)}</b><span>${esc(sub)}</span></div>`;
    }).join('');
    return U.title('All Playlists', 'Right-click a playlist to rename, duplicate or delete it') + `<div class="grid-art">${cards}<div class="card" role="button" tabindex="0" data-act="newpl"><div class="card-img"><div class="cv ph add">${ic('plus')}</div></div><b>New playlist</b><span>Create</span></div></div>`;
  };

  // ---------- playlist management ----------
  async function plRename(id) {
    const cur = (MH.plById(id) || {}).title || '', name = await MH.prompt('Rename playlist', 'Playlist name', cur, 'Save');
    if (!name || name === cur) return;
    const j = await api('rename', { playlist_id: id, title: name });
    if (j.success === false) return MH.toast(j.error || 'Could not rename', 'err');
    await MH.loadPlaylists(); MH.toast('Renamed to "' + name + '"'); MH.emit('route-refresh');
  }
  async function plDup(id) {
    const j = await api('duplicate', { playlist_id: id });
    if (j.success === false) return MH.toast(j.error || 'Could not duplicate', 'err');
    await MH.loadPlaylists(); MH.toast('Created "' + j.playlist.title + '"'); location.hash = '#/pl/' + encodeURIComponent(j.playlist.id);
  }
  async function plCopy(id) {
    const title = id === 'fav-01' ? 'Liked in MuHae' : (MH.plById(id) || {}).title || 'Playlist';
    MH.toast(`Copying "${title}" to YouTube Music\u2026`);
    const j = await MH.api('/api/muhae/yt/playlist/create', { title, from: id }, { timeout: 120000 }).catch((e) => ({ success: false, error: e.message }));
    if (j.success === false) return MH.toast(j.error || 'Could not copy', 'err');
    await MH.loadPlaylists(); MH.emit('route-refresh');
    j.added < j.total ? MH.toast(`YouTube took ${j.added} of ${j.total} songs`, 'err') : MH.toast(`Copied ${j.added} song${j.added === 1 ? '' : 's'} to a private playlist`);
  }
  async function plDelete(id) {
    const meta = MH.plById(id) || {}, snap = (await api('tracks/' + encodeURIComponent(id)).catch(() => ({}))).tracks || [];
    const j = await MH.api('/api/muhae/playlist/delete', { playlist_id: id });
    if (j.success === false) return MH.toast(j.error || 'Could not delete', 'err');
    await MH.loadPlaylists();
    if (U.routeKey() === 'pl/' + id) location.hash = '#/playlists'; else MH.emit('route-refresh');
    MH.toastUndo('Deleted "' + (meta.title || 'playlist') + '"', async () => {
      await api('restore', { playlist: { id, title: meta.title, description: meta.description || '', tracks: snap } });
      await MH.loadPlaylists(); MH.emit('route-refresh');
    });
  }
  const plMenu = (id, x, y, anchor) => {
    const items = [{ label: 'Duplicate', icon: 'layers', fn: () => plDup(id) }];
    if (MH.pls.status.logged_in) items.push({ label: 'Copy to YouTube Music', icon: 'playlist', fn: () => plCopy(id) });
    if (id !== 'fav-01') items.unshift({ label: 'Rename', icon: 'type', fn: () => plRename(id) }), items.push('sep', { label: 'Delete playlist', icon: 'trash', danger: true, fn: () => plDelete(id) });
    MH.menu(items, x, y, anchor);
  };
  A.plmenu = (el) => plMenu(el.dataset.pid, 0, 0, el);
  document.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('[data-act=openpl]'), nav = e.target.closest('.nav[data-r^="pl/"]');
    const id = card ? card.dataset.pid : nav ? decodeURIComponent(nav.dataset.r.slice(3)) : '';
    if (!id || !(isLocal(id) || id === 'fav-01')) return;
    e.preventDefault(); plMenu(id, e.clientX, e.clientY);
  });

  // ---------- drag-and-drop reorder (local playlists) ----------
  const markDrag = (host) => host && $$('.trow', host).forEach((r) => { r.draggable = true; });
  const showMore = A.showmore; A.showmore = (el, e) => { const host = el.previousElementSibling; showMore(el, e); if (host && host.dataset.drag) markDrag(host); };
  function bindDrag(lv) {
    let from = null; const clear = () => $$('.drop-before,.drop-after,.dragging', lv).forEach((r) => r.classList.remove('drop-before', 'drop-after', 'dragging'));
    const below = (e, r) => e.clientY > r.getBoundingClientRect().top + r.offsetHeight / 2;
    lv.addEventListener('dragstart', (e) => { const r = e.target.closest && e.target.closest('.trow'); if (!r || !LV || !LV.reorderable) return; from = +r.dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.dataset.id); r.classList.add('dragging'); });
    lv.addEventListener('dragover', (e) => { if (from == null) return; e.preventDefault(); const r = e.target.closest('.trow'); $$('.drop-before,.drop-after', lv).forEach((x) => x.classList.remove('drop-before', 'drop-after')); if (r) r.classList.add(below(e, r) ? 'drop-after' : 'drop-before'); });
    lv.addEventListener('drop', (e) => {
      if (from == null) return; e.preventDefault(); const r = e.target.closest('.trow'), f = from; from = null; clear();
      if (!r) return; let to = +r.dataset.i + (below(e, r) ? 1 : 0); if (f < to) to--;
      LV.move(f, to);
    });
    lv.addEventListener('dragend', () => { from = null; clear(); });
  }
  MH.rowCtx = (el) => {
    const host = el.closest('[data-pl]'), r = MH.rowTrack(el); if (!host) return {};
    const ctx = { plId: host.dataset.pl };
    if (host.dataset.drag && r && LV) Object.assign(ctx, { i: r.i, n: r.list.length, move: (d) => LV.move(r.i, r.i + d) });
    return ctx;
  };

  // ---------- multi-select + bulk bar, double-click, Enter ----------
  const bar = Object.assign(document.createElement('div'), { className: 'selbar' });
  bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Selected songs'); document.body.appendChild(bar);
  const selected = () => $$('.trow.picked').map((el) => (MH.rowTrack(el) || {}).track).filter(Boolean);
  let anchor = null;
  function updateBar() {
    const n = $$('.trow.picked').length; bar.classList.toggle('on', n >= 2); if (n < 2) return;   // slides in/out via CSS; content stays while it leaves
    const host = $('.trow.picked').closest('[data-pl]'), pl = host && host.dataset.pl;
    bar.innerHTML = `<b>${n} selected</b><button class="btn" data-act="bk" data-k="queue">${ic('queue')}Add to queue</button><button class="btn" data-act="bk" data-k="pl">${ic('playlist')}Add to playlist</button>
      <button class="btn" data-act="bk" data-k="dl">${ic('download')}Download</button><button class="btn" data-act="bk" data-k="like">${ic('star')}Like</button>
      ${pl ? `<button class="btn danger" data-act="bk" data-k="rm" data-pl="${esc(pl)}">${ic('trash')}Remove</button>` : ''}<button class="ib sm" data-act="bk" data-k="x" aria-label="Clear selection">${ic('close')}</button>`;
  }
  function clearSel() { $$('.trow.picked').forEach((r) => r.classList.remove('picked')); anchor = null; updateBar(); }
  A.selrow = (el, e) => {
    const rows = $$('.trow', el.parentElement), i = rows.indexOf(el);
    if (e.shiftKey && anchor && anchor.parentElement === el.parentElement) {
      const a = rows.indexOf(anchor); if (!(e.ctrlKey || e.metaKey)) rows.forEach((r) => r.classList.remove('picked'));
      rows.slice(Math.min(a, i), Math.max(a, i) + 1).forEach((r) => r.classList.add('picked'));
    } else if (e.ctrlKey || e.metaKey) { el.classList.toggle('picked'); anchor = el; }
    else { const only = el.classList.contains('picked') && $$('.trow.picked').length === 1; $$('.trow.picked').forEach((r) => r.classList.remove('picked')); if (!only) el.classList.add('picked'); anchor = el; }
    updateBar();
  };
  A.bk = async (el) => {
    const k = el.dataset.k, t = selected(); if (k === 'x') return clearSel();
    if (k === 'queue') { t.forEach((x) => P.add(x, false)); MH.toast(t.length + ' songs added to the queue'); clearSel(); }
    else if (k === 'pl') MH.addToPlaylist(t, 0, 0, el);
    else if (k === 'like') { const n = t.filter((x) => !MH.liked.has(x.id)); for (const x of n) await MH.toggleLike(x, true); MH.toast(n.length ? n.length + ' songs added to Liked Music' : 'Already in Liked Music'); clearSel(); }
    else if (k === 'dl') { clearSel(); for (const x of t) await MH.offline.add(x); }
    else if (k === 'rm') { clearSel(); MH.removeFromPlaylist(el.dataset.pl, t); }
  };
  document.addEventListener('dblclick', (e) => {
    const r = e.target.closest && e.target.closest('.trow'); if (!r || e.target.closest('.ib,.tr-play')) return;
    const x = MH.rowTrack(r); if (x) P.playList(x.list, x.i);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('trow')) {
      e.preventDefault(); e.stopImmediatePropagation(); const x = MH.rowTrack(e.target); if (x) P.playList(x.list, x.i);
    }
  }, true);
  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName) || (e.target && e.target.isContentEditable);
    if (e.key === 'Escape' && !typing && $('.trow.picked')) clearSel();
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing && $('#view .tlist')) { e.preventDefault(); $$('#view .tlist .trow').forEach((r) => r.classList.add('picked')); updateBar(); }
  });

  // ---------- search ----------
  pages.search = (arg, qs) => ({
    html: `${U.title('Search')}<div class="sbox"><label class="searchbox">${ic('search')}<input id="q" type="search" role="combobox" aria-expanded="false" aria-controls="sugg" aria-autocomplete="list" placeholder="Songs, albums, artists, playlists" autocomplete="off" aria-label="Search" value="${esc(qs.get('q') || '')}"><button type="button" class="kbd-hint" data-act="cmdk" aria-label="Open command palette, Ctrl K" title="Command palette"><kbd>Ctrl</kbd><kbd>K</kbd></button></label><div class="sugg" id="sugg" role="listbox" aria-label="Suggestions" hidden></div></div><div class="chips" id="chips" role="tablist" aria-label="Result type" hidden></div><div id="results"></div>`,
    after: searchPage,
  });
  let rerun = null; A.sretry = () => rerun && rerun();
  function searchPage() {
    const q = $('#q'), out = $('#results'), sg = $('#sugg'), chips = $('#chips');
    let ctl = null, sctl = null, tok = 0, ai = -1, data = null, tab = 'top', committed = '';
    const recents = () => MH.store.get('recent.search', []), setRecents = (r) => MH.store.set('recent.search', r.slice(0, 10));
    const remember = (t) => { t = (t || '').trim(); if (t) setRecents([t, ...recents().filter((x) => x.toLowerCase() !== t.toLowerCase())]); };
    const row = (t, i, recent) => `<div class="sg" role="option" id="sg${i}" data-q="${esc(t)}">${ic(recent ? 'clock' : 'search')}<span>${esc(t)}</span>${recent ? `<button class="sg-x" data-rm="${esc(t)}" tabindex="-1" aria-label="Remove ${esc(t)} from recent searches">${ic('close')}</button>` : ''}</div>`;
    const open = (html) => { sg.classList.toggle('fresh', !!html && sg.hidden); sg.innerHTML = html; sg.hidden = !html; q.setAttribute('aria-expanded', String(!!html)); q.removeAttribute('aria-activedescendant'); ai = -1; };
    const close = () => open('');
    const showRecents = () => { const r = recents(); open(r.length ? `<div class="sg-h"><span>Recent searches</span><button data-clear>Clear</button></div>${r.map((t, i) => row(t, i, true)).join('')}` : ''); };
    const mark = () => { const it = $$('.sg', sg); it.forEach((e, i) => e.classList.toggle('act', i === ai)); if (it[ai]) { q.setAttribute('aria-activedescendant', it[ai].id); it[ai].scrollIntoView({ block: 'nearest' }); } };
    const suggest = MH.debounce(async (v) => {
      if (sctl) sctl.abort(); sctl = new AbortController();
      try {
        const j = await (await fetch('/api/muhae/search/suggest?q=' + encodeURIComponent(v), { signal: sctl.signal })).json();
        if (q.value.trim() !== v || committed === v || document.activeElement !== q) return;
        open((j.suggestions || []).map((t, i) => row(t, i, false)).join(''));
      } catch (_) { /* aborted or offline: live results still run */ }
    }, 140);

    const artistC = (a) => artistCard(a), tracks = (a) => (a || []).map(MH.norm).filter((t) => t.id);
    const render = () => {
      if (!data) return;
      const g = (k) => (data.all && data.all[k]) || [], v = tracks(g('videos'));
      const tabs = [['top', 'Top', 1], ['songs', 'Songs', data.songs.length], ['albums', 'Albums', g('albums').length], ['artists', 'Artists', g('artists').length], ['playlists', 'Playlists', g('playlists').length], ['videos', 'Videos', v.length]].filter((t) => t[2]);
      if (!tabs.some((t) => t[0] === tab)) tab = 'top';
      chips.hidden = tabs.length < 3;
      chips.innerHTML = tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" data-tab="${k}">${l}</button>`).join('');
      const see = (k) => `<button class="sec-link" data-tab="${k}">See all</button>`, gr = (items, f, n) => `<div class="grid-art">${items.slice(0, n).map(f).join('')}</div>`;
      let h = '';
      if (tab === 'top') {
        if (data.songs.length) h += U.section('Songs', U.trackList(data.songs, { max: 5 }), `<span class="hero-act more-act">${data.songs.length > 5 ? see('songs') : ''}${U.playAll(data.songs)}</span>`);
        if (g('artists').length) h += U.section('Artists', gr(g('artists'), artistC, 6), g('artists').length > 6 ? see('artists') : '');
        if (g('albums').length) h += U.section('Albums', gr(g('albums'), albumCard, 6), g('albums').length > 6 ? see('albums') : '');
        if (g('playlists').length) h += U.section('Playlists', gr(g('playlists'), plCard, 6), g('playlists').length > 6 ? see('playlists') : '');
        if (v.length) h += U.section('Videos', U.trackList(v, { max: 4 }), v.length > 4 ? see('videos') : '');
      } else if (tab === 'songs') h = U.section('Songs', U.trackList(data.songs, { max: 30 }), U.playAll(data.songs));
      else if (tab === 'albums') h = U.section('Albums', gr(g('albums'), albumCard, 30));
      else if (tab === 'artists') h = U.section('Artists', gr(g('artists'), artistC, 30));
      else if (tab === 'playlists') h = U.section('Playlists', gr(g('playlists'), plCard, 30));
      else h = U.section('Videos', U.trackList(v, { max: 30 }), U.playAll(v));
      out.innerHTML = h;
    };
    const run = async (text) => {
      text = text.trim(); const my = ++tok; if (ctl) ctl.abort();
      rerun = () => run(q.value);
      if (!text) { data = null; chips.hidden = true; MH.showCategories(out, () => my === tok && out.isConnected); return; }
      ctl = new AbortController(); const sig = ctl.signal, e = encodeURIComponent(text), get = (u) => fetch(u, { signal: sig }).then((r) => r.json());
      chips.hidden = true; out.innerHTML = U.skRows(8);
      try {
        const more = get('/api/muhae/search/all?q=' + e).catch(() => null);          // albums/artists/playlists/videos fold in when ready
        const s = await get('/api/muhae/search?q=' + e);
        if (my !== tok) return;
        if (s.success === false) throw new Error(s.error || 'Search failed');
        data = { q: text, songs: tracks(s.results), all: null }; tab = 'top';
        if (data.songs.length) render();
        const a = await more; if (my !== tok) return;
        data.all = a && a.success !== false ? a : null;
        const any = data.songs.length || (data.all && ['albums', 'artists', 'playlists', 'videos'].some((k) => (data.all[k] || []).length));
        if (any) { const y = main.scrollTop; render(); main.scrollTop = y; } else { chips.hidden = true; out.innerHTML = U.empty('search', `No results for "${text}"`, 'Check the spelling, try fewer words, or search by artist name.'); }
      } catch (x) {
        if (x.name === 'AbortError' || my !== tok) return;
        data = null; chips.hidden = true;
        out.innerHTML = U.errorState('Could not reach YouTube Music. Check your internet connection and try again.').replace('data-act="retry"', 'data-act="sretry"');
      }
    };
    const commit = (t) => {
      t = t.trim(); q.value = t; committed = t; close();
      history.replaceState(history.state, '', '#/search' + (t ? '?q=' + encodeURIComponent(t) : '')); remember(t); run(t);
    };
    const deb = MH.debounce((v) => run(v), 350);
    let auto = false;   // the page focuses the box itself: recent searches would cover the categories, so they wait for a click or a key
    q.addEventListener('focus', () => { if (!auto && !q.value.trim()) showRecents(); });
    q.addEventListener('click', () => { if (sg.hidden && !q.value.trim()) showRecents(); });
    q.addEventListener('blur', () => setTimeout(close, 120));
    q.addEventListener('input', () => {
      const v = q.value.trim(); committed = '';
      history.replaceState(history.state, '', '#/search' + (v ? '?q=' + encodeURIComponent(v) : ''));
      if (!v) { showRecents(); run(''); return; }
      suggest(v); deb(v);
    });
    q.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (sg.hidden && !q.value.trim()) showRecents();
        const n = $$('.sg', sg).length; if (!n) return; e.preventDefault();
        const d = e.key === 'ArrowDown' ? 1 : -1; ai = ai < 0 ? (d > 0 ? 0 : n - 1) : (ai + d + n) % n; mark();
      } else if (e.key === 'Enter') { e.preventDefault(); const s = $$('.sg', sg)[ai]; commit(s ? s.dataset.q : q.value); }
      else if (e.key === 'Escape' && !sg.hidden) { e.stopPropagation(); close(); }
    });
    sg.addEventListener('mousedown', (e) => e.preventDefault());
    sg.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      if (rm) { setRecents(recents().filter((x) => x !== rm.dataset.rm)); return showRecents(); }
      if (e.target.closest('[data-clear]')) { setRecents([]); return close(); }
      const s = e.target.closest('.sg'); if (s) commit(s.dataset.q);
    });
    const pick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; render(); } };
    chips.addEventListener('click', pick); out.addEventListener('click', pick);
    out.addEventListener('click', (e) => { if (data && e.target.closest('[data-act]')) remember(data.q); });
    run(q.value);
    if (!q.value) { auto = true; q.focus({ preventScroll: true }); auto = false; }
  }

  // ---------- home: Jump back in, collapsible sections, refresh ----------
  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ago'; };
  const compactGrid = (items) => { const l = items.map(MH.norm).filter((t) => t.id), lid = MH.regList(l); return `<div class="cmp-grid g2">${l.map((t, i) => U.compact(t, lid, i)).join('')}</div>`; };
  pages.home = async () => {
    const [recent, sections] = await Promise.all([MH.api('/api/library/recent').catch(() => ({})), MH.getHome().catch(() => null)]);
    const col = MH.store.get('home.collapsed', {}), at = MH.homeAt();
    const sec = (key, title, inner, href) => `<section class="sec${col[key] ? ' collapsed' : ''}" data-sec="${esc(key)}"><div class="sec-h"><button class="sec-tg" data-act="sectoggle" aria-expanded="${!col[key]}"><h2>${title}</h2>${ic('down')}</button>${href ? `<a class="sec-more" href="${href}">Show all${ic('right')}</a>` : ''}</div><div class="sec-body">${inner}</div></section>`;
    let html = `<div class="page-h home-h"><h1>Home</h1><div>${at ? `<span class="upd" id="homeUpd" data-at="${at}">Updated ${ago(at)}</span>` : ''}<button class="ib" data-act="homerefresh" aria-label="Refresh Home" title="Refresh">${ic('refresh')}</button></div></div>`;
    const seen = new Set(), rt = prep(recent.tracks).filter((t) => !seen.has(t.id) && seen.add(t.id)).slice(0, 12);
    if (rt.length) html += sec('jump', 'Jump back in', U.trackCarousel(rt), '#/recent');
    else html += `<div class="start"><div><h3>Start your listening</h3><p>Play a few songs and your history, mixes and recommendations will build up here.</p></div><a class="btn primary" href="#/search">${ic('search')}Search music</a></div>`;
    if (!sections) html += U.errorState('Could not load recommendations.');
    else {
      const rest = sections.filter((s) => !/riwayat|history|recently/i.test(s.title) || !rt.length).slice(0, 8);
      rest.forEach((s, i) => { html += sec('s:' + s.title, esc(s.title), s.items.length < 4 ? compactGrid(s.items) : i % 3 === 0 ? U.trackCarousel(s.items) : U.miniCarousel(s.items), s.items.length > 6 ? '#/mixes' : ''); });
    }
    if (!rt.length && sections && !sections.length) html += U.empty('home', 'Nothing here yet', 'Search for a song to get started.');
    return { html, after() { const t = setInterval(() => { const u = $('#homeUpd'); if (!u) return clearInterval(t); u.textContent = 'Updated ' + ago(+u.dataset.at); }, 30000); } };
  };
  A.homerefresh = async (el) => { el.classList.add('spin'); await MH.getHome(true).catch(() => null); MH.render(); };
  A.sectoggle = (el) => {
    const s = el.closest('.sec'), body = $('.sec-body', s), on = !s.classList.contains('collapsed'), col = MH.store.get('home.collapsed', {});
    // one-off grid-rows glide (not per-frame JS); the chevron turns right away via .folding
    const kid = body && body.firstElementChild;
    if (kid && !MH.lite()) {
      const fin = () => { body.style.display = kid.style.minHeight = kid.style.overflow = ''; s.classList.remove('folding'); };
      const glide = (open) => {
        body.style.display = 'grid'; kid.style.minHeight = '0'; kid.style.overflow = 'hidden';
        const f = [{ gridTemplateRows: '0fr', opacity: 0 }, { gridTemplateRows: '1fr', opacity: 1 }];
        return body.animate(open ? f : f.reverse(), { duration: 420, easing: MH.EASE.emph }).finished;
      };
      if (on) { s.classList.add('folding'); glide(false).then(() => { s.classList.add('collapsed'); fin(); }, fin); }
      else { s.classList.remove('collapsed'); glide(true).then(fin, fin); }
    } else s.classList.toggle('collapsed', on);
    on ? (col[s.dataset.sec] = 1) : delete col[s.dataset.sec]; MH.store.set('home.collapsed', col); el.setAttribute('aria-expanded', String(!on));
  };

  // Playlists load after the first route render on startup; redraw a playlist page once they arrive so ownership (reorder/remove) is known.
  let plSeen = '';
  MH.on('playlists', () => { const k = MH.pls.local.map((p) => p.id).join(); if (k !== plSeen && /^pl\//.test(U.routeKey())) MH.render({ soft: true }); plSeen = k; });

  // ---------- remember scroll position (back/forward and in-place refreshes) ----------
  const saved = new Map(); let curId = 0, navigating = false, seq = 0;
  main.addEventListener('scroll', () => { if (!navigating && curId) saved.set(curId, main.scrollTop); }, { passive: true });
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (!(n instanceof Element)) continue;
      if (!n.classList.contains('page')) { if (!navigating) { navigating = true; clearSel(); } continue; }
      const st = history.state;
      if (st && st.mh) { curId = st.mh; main.scrollTop = saved.get(curId) || 0; }
      else { curId = Date.now() * 1000 + (++seq); history.replaceState(Object.assign({}, st, { mh: curId }), '', location.href); }
      requestAnimationFrame(() => requestAnimationFrame(() => { navigating = false; }));
    }
  }).observe(view, { childList: true });
})();
