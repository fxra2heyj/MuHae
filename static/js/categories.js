/* Search landing page (Browse categories, after Apple Music) and the page of one category. */
(function () {
  'use strict';
  const MH = window.MH, U = MH.ui, { esc, ic, $$ } = MH, pages = MH.pages;
  const COLORS = ['#fa2d48', '#e2592c', '#d98a00', '#1fae6b', '#0c9fb8', '#3f7df0', '#8a63e0', '#ec3d86', '#b8323f', '#5b8a2c'];
  const tile = (c, i) => `<a class="cat" href="#/category/${encodeURIComponent(c.title)}" style="--c:${COLORS[(i * 3 + (i / 10 | 0)) % 10]}" data-cat="${esc(c.title)}">${c.art ? MH.img(c.art, 400) : ''}<b>${esc(c.title)}</b></a>`;
  let list = null;
  const html = () => [['Browse categories', false], ['Moods & moments', true]].map(([t, mood]) => { const a = list.filter((c) => c.mood === mood); return a.length ? U.section(esc(t), `<div class="cats">${a.map((c, i) => tile(c, mood ? i + 4 : i)).join('')}</div>`) : ''; }).join('');
  // Tiles first; their pictures fade in when ready.
  MH.showCategories = async (out, current) => {
    if (!list) {
      out.innerHTML = `<div class="cats">${'<div class="cat sk"></div>'.repeat(12)}</div>`;
      const j = await MH.api('/api/muhae/categories').catch(() => null);
      if (j && j.success !== false && j.categories.length) list = j.categories;
      if (!current()) return;
      if (!list) { out.innerHTML = U.empty('search', 'Search MuHae', 'Find songs, albums, artists and playlists from YouTube Music.'); return; }
    }
    out.innerHTML = html();
    if (list.every((c) => c.art)) return;
    const j = await MH.api('/api/muhae/categories/art').catch(() => null);
    if (!j || j.success === false) return;
    list.forEach((c) => { c.art = c.art || j.art[c.title] || ''; });
    if (current()) $$('.cat:not(:has(img))', out).forEach((el) => { const c = list.find((x) => x.title === el.dataset.cat); if (c && c.art) el.insertAdjacentHTML('afterbegin', MH.img(c.art, 400, 'late')); });
  };

  const card = (x) => {
    const at = x.kind === 'album' ? `data-act="album" data-aid="${esc(x.id)}"` : x.kind === 'artist' ? `data-act="artist" data-name="${esc(x.title)}"` : `data-act="openpl" data-pid="${esc(x.id)}"`;
    return `<div class="card${x.kind === 'artist' ? ' art' : ''}" role="button" tabindex="0" ${at}><div class="card-img${x.kind === 'artist' ? ' round' : ''}">${MH.img(x.thumbnail, 400)}${x.kind === 'artist' ? '' : `<span class="card-play">${ic('play', 'f')}</span>`}</div><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></div>`;
  };
  pages.category = async (name) => {
    const j = await MH.api('/api/muhae/category?name=' + encodeURIComponent(name)).catch(() => ({ success: false }));
    const back = `<a class="cat-back" href="#/search">${ic('left')}Search</a>`;
    if (j.success === false) return back + U.title(esc(name)) + U.errorState(j.error || 'Could not load this category.');
    return back + U.title(esc(name)) + (j.shelves.filter((s) => s.items.length).map((s) => {
      const songs = s.items.filter((x) => x.kind === 'song').map((x) => ({ id: x.id, title: x.title, artist: x.sub, thumbnail: x.thumbnail })), rest = s.items.filter((x) => x.kind !== 'song');
      return U.section(esc(s.title), songs.length ? U.trackCarousel(songs) : U.carousel(rest.map(card).join('')), songs.length ? U.playAll(songs) : '');
    }).join('') || U.empty('search', 'Nothing here right now', 'Try another category.'));
  };
})();
