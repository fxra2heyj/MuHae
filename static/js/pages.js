(function () {
  'use strict';
  const MH = window.MH, P = MH.player, esc = MH.esc, ic = MH.ic, $ = MH.$;
  const view = $('#view'), main = $('#main');
  let navToken = 0, homeCache = null;

  // ---------- sidebar ----------
  const NAV = [
    [['search', 'Search', 'search'], ['home', 'Home', 'home'], ['new', 'New', 'new']],
    [['Library'], ['recent', 'Recently Played', 'clock'], ['artists', 'Artists', 'mic'], ['albums', 'Albums', 'disc'],
      ['songs', 'Songs', 'note'], ['mixes', 'Made for You', 'user'], ['downloads', 'Downloads', 'download']],
  ];
  const navItem = ([r, label, icon], cover) => `<a class="nav" href="#/${r}" data-r="${esc(r)}" title="${esc(label)}">${cover || ic(icon)}<span class="sb-text">${esc(label)}</span></a>`;

  function renderSidebar() {
    const userPls = [...MH.pls.local.filter((p) => p.id !== 'fav-01'), ...MH.pls.google];
    // playlists created / deleted / renamed: the rows below glide instead of jumping
    MH.flip($('#sbNav'), '.nav', () => {
      $('#sbNav').innerHTML = NAV.map((g) => `<div class="nav-group">${g.map((it) => (it.length === 1 ? `<div class="nav-label sb-text">${it[0]}</div>` : navItem(it))).join('')}</div>`).join('') +
        `<div class="nav-group"><div class="nav-label sb-text">Playlists<button class="ib sm" data-act="newpl" aria-label="Create playlist">${ic('plus')}</button></div>
          ${navItem(['playlists', 'All Playlists', 'layers'])}${navItem(['pl/fav-01', 'Liked Music', 'star'])}
          ${userPls.map((p) => navItem(['pl/' + p.id, p.title, 'playlist'])).join('')}</div>`;
      ind.classList.remove('show', 'anim'); $('#sbNav').appendChild(ind);
      markActive();
    }, (el) => el.dataset.r);
    const u = MH.accountUser(), av = $('#sbAvatar');
    $('#sbName').textContent = u.name;
    $('#sbName').title = av.title = u.warn ? 'Reconnecting to Google...' : '';
    av.style.opacity = u.warn ? '.65' : '';
    av.innerHTML = u.avatar ? `<img src="${esc(u.avatar)}" alt="" referrerpolicy="no-referrer" data-l="${esc(u.name[0].toUpperCase())}" onerror="this.parentNode.textContent=this.dataset.l">` : esc(u.name[0].toUpperCase());
  }
  // Google account shown in the sidebar footer; field names vary by backend, so be lenient.
  MH.accountUser = () => {
    // Before the backend answers (startup) show the last known good account instead of flashing Guest.
    let st = MH.pls.status;
    if (!st) { try { st = JSON.parse(localStorage.getItem('mh.acct') || 'null'); } catch (e) { /* ignore */ } }
    st = st || {};
    const u = st.user;
    if (!st.logged_in && !u) return { name: 'Guest', avatar: '', in: false };
    const o = typeof u === 'string' ? { name: u } : u || {};
    return { name: o.name || o.email || o.username || o.handle || 'Google Connected', avatar: o.avatar || o.picture || o.thumbnail || o.photo || '', handle: o.handle || '', in: true, warn: !!(st.degraded || st.reconnecting), state: st.state || '', verified: st.verified_at || 0 };
  };
  function routeKey() {
    const [name, ...rest] = (location.hash.slice(2) || 'home').split('?')[0].split('/');
    if (name === 'pl') return 'pl/' + rest.join('/');
    return { artist: 'artists', album: 'albums' }[name] || name;
  }
  const ind = Object.assign(document.createElement('i'), { className: 'sb-ind' });
  function placeInd() {
    const n = $('.nav.active');
    if (!n || !n.offsetWidth) { ind.classList.remove('show', 'anim'); return; }
    ind.style.width = n.offsetWidth + 'px'; ind.style.height = n.offsetHeight + 'px';
    ind.style.transform = `translate(${n.offsetLeft}px,${n.offsetTop}px)`;
    if (!ind.classList.contains('show')) { ind.classList.add('show'); requestAnimationFrame(() => requestAnimationFrame(() => ind.classList.add('anim'))); }
  }
  addEventListener('resize', () => { ind.classList.remove('anim'); placeInd(); requestAnimationFrame(() => ind.classList.add('anim')); });
  function markActive() {
    const r = routeKey(), k = r === 'category' ? 'search' : r;
    MH.$$('.nav').forEach((n) => { const on = n.dataset.r === k; n.classList.toggle('active', on); on ? n.setAttribute('aria-current', 'page') : n.removeAttribute('aria-current'); });
    placeInd();
  }

  // ---------- components ----------
  // Loading skeletons reuse the real page classes (.page, .page-h, .sec, .car-wrap, .cmp-grid, .tlist, .grid-art, .pg, .al-head), so paddings,
  // widths and heights are the real ones and nothing shifts when the content replaces them. Only the leaves are placeholders.
  const sk = (cls = '', st = '') => `<i class="sk ${cls}"${st ? ` style="${st}"` : ''}></i>`;
  const skTitle = (sub) => `<div class="page-h sk-h1">${sk('', 'width:180px;height:30px')}${sub ? sk('sub', 'width:260px;height:14px') : ''}</div>`;
  const skSec = (inner, tall) => `<section class="sec"><div class="sec-h" style="height:${tall ? 36 : 28}px">${sk('', 'width:140px;height:20px')}</div>${inner}</section>`;
  const skCard = (round) => `<div class="sk-card">${sk('sk-img' + (round ? ' round' : ''))}<div class="sk-tail">${sk('', 'width:78%;height:12px')}${sk('', 'width:52%;height:10px')}</div></div>`;
  const skCmp = () => `<div class="sk-cmp">${sk('', 'width:48px;height:48px;border-radius:6px;flex:none')}<div class="sk-lines">${sk('', 'width:70%;height:12px')}${sk('', 'width:45%;height:10px')}</div></div>`;
  const skRow = () => `<div class="sk-trow">${sk('', 'width:44px;height:44px;border-radius:6px')}<div class="sk-lines">${sk('', 'width:42%;height:12px')}${sk('', 'width:26%;height:10px')}</div></div>`;
  const rep = (f, n) => Array.from({ length: n }, () => f()).join('');
  const skCars = () => `<div class="car-wrap sk-car no-scroll"><div class="car">${rep(skCard, 8)}</div></div>`;
  const skCmpCar = () => `<div class="car-wrap sk-car no-scroll"><div class="cmp-grid g4 car">${rep(skCmp, 20)}</div></div>`;
  const skRows = (n = 8) => `<div class="tlist sk-rows">${rep(skRow, n)}</div>`;
  const skLib = (inner, btns) => `<div class="lib-bar sk-libbar">${sk('', 'width:280px;height:36px;border-radius:10px')}${sk('', 'width:150px;height:36px;border-radius:10px')}<span class="grow"></span>${btns ? sk('', 'width:196px;height:36px;border-radius:10px') : ''}</div><div class="sk-count">${sk('', 'width:90px;height:10px')}</div><div>${inner}</div>`;
  const pgWrap = (cls, inner) => `<div class="page"><div class="pg ${cls} sk-pg">${inner}</div></div>`;
  const skHead = (cls) => pgWrap(cls, `<div class="pg-body"><header class="al-head"><div class="al-cv sk"></div><div class="al-info">${sk('', 'width:120px;height:12px')}${sk('', 'width:min(360px,60%);height:34px;margin:6px 0')}${sk('', 'width:160px;height:14px')}${sk('', 'width:100px;height:12px')}<div class="al-act">${sk('', 'width:44px;height:44px;border-radius:50%')}${sk('', 'width:120px;height:44px;border-radius:10px')}</div></div></header>${skRows(8)}</div>`);
  const skKinds = {
    home: () => `<div class="page sk-page">${skTitle()}${skSec(skCmpCar())}${skSec(skCars())}${skSec(skCmpCar())}${skSec(skCmpCar())}</div>`,
    new: () => `<div class="page sk-page">${skTitle()}${skSec(skCars())}${skSec(`<div class="cmp-grid g2">${rep(skCmp, 16)}</div>`)}${skSec(skCars())}</div>`,
    mixes: () => `<div class="page sk-page">${skTitle(1)}${rep(() => skSec(skCars(), 1), 3)}</div>`,
    list: () => `<div class="page sk-page">${skTitle()}${skLib(skRows(8), 1)}</div>`,
    grid: () => `<div class="page sk-page">${skTitle()}${skLib(`<div class="grid-art">${rep(skCard, 8)}</div>`)}</div>`,
    artists: () => `<div class="page sk-page">${skTitle()}${skLib(`<div class="grid-art">${rep(() => skCard(1), 8)}</div>`)}</div>`,
    playlists: () => `<div class="page sk-page">${skTitle(1)}<div class="grid-art">${rep(skCard, 8)}</div></div>`,
    album: () => skHead('pg-album'),
    pl: () => skHead('pg-pl'),
    artist: () => pgWrap('pg-artist', `<div class="pg-hero wide"><div class="pg-hero-in">${sk('', 'width:min(420px,70%);height:clamp(40px,6.2vw,92px)')}${sk('', 'width:150px;height:13px')}<div class="pg-hero-act">${sk('', 'width:56px;height:56px;border-radius:50%')}${sk('', 'width:44px;height:44px;border-radius:50%')}</div></div></div><div class="pg-body"><div class="pg-row"><section class="sec"><div class="sec-h" style="height:28px">${sk('', 'width:120px;height:20px')}</div>${sk('', 'width:100%;height:132px;border-radius:14px')}</section><section class="sec"><div class="sec-h" style="height:28px">${sk('', 'width:120px;height:20px')}</div><div class="pg-top">${rep(skCmp, 20)}</div></section></div></div>`),
  };
  const skRoute = { new: 'new', mixes: 'mixes', recent: 'list', songs: 'list', downloads: 'list', artists: 'artists', albums: 'grid', playlists: 'playlists', album: 'album', pl: 'pl', artist: 'artist' };
  const skel = (name) => (skKinds[skRoute[name] || 'home'] || skKinds.home)();
  const empty = (icon, title, sub, btn = '') => `<div class="empty">${ic(icon)}<h3>${esc(title)}</h3><p>${esc(sub)}</p>${btn}</div>`;
  const errorState = (msg) => empty('close', 'Something went wrong', msg || 'Please try again.', '<button class="btn" data-act="retry">Retry</button>');
  const attrs = (lid, i, t) => `data-list="${lid}" data-i="${i}" data-id="${esc(t.id)}"`;
  const nowCls = (t) => (P.cur && P.cur.id === t.id ? ' now' : '');

  const compact = (t, lid, i) => `<div class="cmp${nowCls(t)}" role="button" tabindex="0" data-act="playrow" ${attrs(lid, i, t)}><span class="q-cv">${MH.img(t.thumbnail, 96)}<span class="q-play" aria-hidden="true">${ic('play', 'f')}</span></span><div class="cmp-t"><b>${esc(t.title)}</b><span>${MH.artistLinks ? MH.artistLinks(t) : esc(t.artist)}</span></div></div>`;
  const card = (t, lid, i, act = 'playrow') => `<div class="card${nowCls(t)}" role="button" tabindex="0" data-act="${act}" ${attrs(lid, i, t)}>
    <div class="card-img">${MH.img(t.thumbnail, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(t.title)}</b><span>${t.artist && MH.artistLinks ? MH.artistLinks(t) : esc(t.artist || t.subtitle || '')}</span></div>`;
  const albumCard = (al) => `<div class="card" role="button" tabindex="0" data-act="album" data-aid="${esc(al.id)}"><div class="card-img">${MH.img(al.thumbnail, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(al.title)}</b><span>${esc(al.artist || '')}</span></div>`;

  const playCv = (t) => `<span class="q-cv">${MH.img(t.thumbnail, 96)}<button class="q-play tr-play" data-act="playrow" tabindex="-1" aria-label="Play ${esc(t.title)}">${ic('play', 'f')}</button></span>`;   // a list row selects on click, its cover plays
  const row = (t, lid, i, n) => `<div class="trow${nowCls(t)}" role="button" tabindex="0" data-act="selrow" ${attrs(lid, i, t)}>
    <span class="tr-n"><i>${n}</i></span>${playCv(t)}
    <div class="tr-t"><b>${esc(t.title)}</b><span>${MH.artistLinks ? MH.artistLinks(t) : esc(t.artist)}</span></div><span class="tr-al">${MH.albumLink && t.album ? MH.albumLink(t) : esc(t.album)}</span>
    <span class="tr-d">${t.duration ? MH.fmt(t.duration) : ''}</span>
    <button class="ib like ${MH.liked.has(t.id) ? 'on' : ''}" data-act="like" data-like-id="${esc(t.id)}" aria-label="Like">${ic('star')}</button>
    <button class="ib" data-act="more" aria-label="More options">${ic('more')}</button></div>`;

  function trackList(tracks, opts = {}) {
    const list = tracks.map(MH.norm).filter((t) => t.id), lid = MH.regList(list), max = opts.max || 60;
    const html = list.slice(0, max).map((t, i) => row(t, lid, i, i + 1)).join('');
    const more = list.length > max ? `<button class="btn more" data-act="showmore" data-list="${lid}" data-from="${max}">Show ${list.length - max} more</button>` : '';
    return `<div class="tlist" ${opts.pl ? `data-pl="${esc(opts.pl)}"` : ''}>${html}</div>${more}`;
  }
  const more = (href) => `<a class="sec-more" href="${href}">Show all${ic('right')}</a>`;
  function section(title, inner, extra = '', href = '') { return `<section class="sec"><div class="sec-h">${href ? `<a class="sec-t" href="${href}"><h2>${title}</h2>${ic('right')}</a>` : `<h2>${title}</h2>`}${extra}</div>${inner}</section>`; }
  function carousel(inner, attr = '') {
    return `<div class="car-wrap"><button class="car-btn l" data-act="carprev" aria-label="Scroll left">${ic('left')}</button><div class="car"${attr}>${inner}</div><button class="car-btn r" data-act="carnext" aria-label="Scroll right">${ic('right')}</button></div>`;
  }
  // Carousels paint their first screenful at once; the remaining cards are appended in idle chunks (fillCars), so Home builds ~60% less DOM in the first task.
  const lazyCars = new Map(); let lazySeq = 0;
  const lazyHead = (l, first, fn) => { if (l.length <= first + 4) return { html: l.map(fn).join(''), attr: '' }; const k = ++lazySeq; lazyCars.set(k, { l, fn, at: first }); if (lazyCars.size > 40) lazyCars.delete(lazyCars.keys().next().value); return { html: l.slice(0, first).map(fn).join(''), attr: ` data-lazy="${k}"` }; };
  function fillCars(pg) {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 40));
    MH.$$('.car[data-lazy]', pg).forEach((c) => {
      const st = lazyCars.get(+c.dataset.lazy); if (!st) return;
      const step = () => {
        if (!c.isConnected) return lazyCars.delete(+c.dataset.lazy);
        c.insertAdjacentHTML('beforeend', st.l.slice(st.at, st.at + 8).map((t, k) => st.fn(t, st.at + k)).join('')); st.at += 8;
        if (st.at < st.l.length) idle(step); else { lazyCars.delete(+c.dataset.lazy); c.removeAttribute('data-lazy'); }
        carState(c);
      };
      idle(step);
    });
  }
  const trackCarousel = (tracks) => { const l = tracks.map(MH.norm).filter((t) => t.id), lid = MH.regList(l), h = lazyHead(l, 14, (t, i) => card(t, lid, i)); return carousel(h.html, h.attr); };
  // Reference-style "Song mixes": compact rows laid out in 4-row columns that scroll sideways.
  const miniCarousel = (tracks) => { const l = tracks.map(MH.norm).filter((t) => t.id), lid = MH.regList(l), h = lazyHead(l, 24, (t, i) => compact(t, lid, i));
    return `<div class="car-wrap"><button class="car-btn l" data-act="carprev" aria-label="Scroll left">${ic('left')}</button><div class="cmp-grid g4 car"${h.attr} style="grid-template-rows:repeat(${Math.min(4, l.length)}, 56px)">${h.html}</div><button class="car-btn r" data-act="carnext" aria-label="Scroll right">${ic('right')}</button></div>`; };
  const compactGrid = (tracks) => { const l = tracks.map(MH.norm).filter((t) => t.id), lid = MH.regList(l); return `<div class="cmp-grid g2">${l.map((t, i) => compact(t, lid, i)).join('')}</div>`; };
  const playAll = (tracks) => { const l = tracks.map(MH.norm).filter((t) => t.id), lid = MH.regList(l); return `<span class="hero-act"><button class="btn primary" data-act="playall" data-list="${lid}">${ic('play', 'f')}Play</button><button class="btn" data-act="shuffleall" data-list="${lid}">${ic('shuffle')}Shuffle</button></span>`; };
  const title = (t, sub = '') => `<div class="page-h"><h1>${esc(t)}</h1>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;

  async function getHome(force) {
    if (!force && homeCache && Date.now() - homeCache.at < 300000) return homeCache.data;
    if (!force && !homeCache) {   // launch: show the last Home at once and swap in the new one if you have not started using the page
      const h = MH.store.get('home.last', null);
      if (h && h.who === homeWho() && Date.now() - h.at < 3 * 864e5) {
        homeCache = { at: h.at, data: h.data }; let used = false; const mark = () => { used = true; };
        addEventListener('pointerdown', mark, { once: true, capture: true }); addEventListener('keydown', mark, { once: true, capture: true });
        getHome(true).then(() => { if (!used && routeKey() === 'home' && $('#main').scrollTop < 40) render({ soft: true }); }).catch(() => {});
        return h.data;
      }
    }
    const j = await MH.api('/api/muhae/home');
    if (!j.sections) throw new Error(j.error || 'Could not load Home');
    homeCache = { at: Date.now(), data: j.sections.filter((s) => s.items && s.items.length) };
    if (homeCache.data.length) MH.store.set('home.last', { at: homeCache.at, who: homeWho(), data: homeCache.data.slice(0, 9).map((s) => ({ ...s, items: s.items.slice(0, 24) })) });
    return homeCache.data;
  }
  function homeWho() { try { const u = (JSON.parse(localStorage.getItem('mh.acct')) || {}).user || {}; return u.handle || u.name || ''; } catch (e) { return ''; } }   // another account must not see this feed

  MH.getHome = getHome; MH.homeAt = () => (homeCache ? homeCache.at : 0);

  // ---------- pages ----------
  const pages = MH.pages = {};

  pages.home = async () => {
    const [recent, sections] = await Promise.all([MH.api('/api/library/recent').catch(() => ({})), getHome().catch(() => null)]);
    let html = title('Home');
    const rt = (recent.tracks || []).slice(0, 16);
    if (rt.length) {
      const l = rt.map(MH.norm), lid = MH.regList(l);
      html += section('Recently Played', miniCarousel(rt.map((t) => t)), '', '#/recent');
    } else html += `<div class="start"><div><h3>Start your listening</h3><p>Play a few songs and your history, mixes and recommendations will build up here.</p></div><a class="btn primary" href="#/search">${ic('search')}Search music</a></div>`;
    if (!sections) html += errorState('Could not load recommendations.');
    else {
      // Skip the history rows the backend already lists above; keep up to 8 rich sections.
      const rest = sections.filter((s) => !/riwayat|history|recently/i.test(s.title) || !rt.length).slice(0, 8);
      rest.forEach((s, i) => { html += section(esc(s.title), s.items.length < 4 ? compactGrid(s.items) : i % 3 === 0 ? trackCarousel(s.items) : miniCarousel(s.items), '', s.items.length > 6 ? '#/mixes' : ''); });
    }
    if (!rt.length && sections && !sections.length) html += empty('home', 'Nothing here yet', 'Search for a song to get started.');
    return html;
  };

  pages.search = (arg, qs) => ({
    html: `${title('Search')}<label class="searchbox">${ic('search')}<input id="q" type="search" placeholder="Songs, artists, albums" autocomplete="off" aria-label="Search" value="${esc(qs.get('q') || '')}"></label><div id="results"></div>`,
    after() {
      const q = $('#q'), out = $('#results');
      const run = async (text) => {
        text = text.trim();
        if (!text) { out.innerHTML = empty('search', 'Search MuHae', 'Find songs from YouTube Music.'); return; }
        out.innerHTML = skRows(8);
        const j = await MH.api('/api/muhae/search?q=' + encodeURIComponent(text)).catch(() => null);
        if (q.value.trim() !== text) return;
        if (!j || j.success === false) out.innerHTML = errorState('Search failed.');
        else out.innerHTML = j.results.length ? section('Songs', trackList(j.results), playAll(j.results)) : empty('search', 'No results', `Nothing found for "${text}".`);
      };
      const deb = MH.debounce((v) => { history.replaceState(null, '', '#/search' + (v.trim() ? '?q=' + encodeURIComponent(v.trim()) : '')); run(v); }, 350);
      q.addEventListener('input', () => deb(q.value));
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { run(q.value); } });
      run(q.value);
      if (!q.value) q.focus();
    },
  });

  pages.new = async () => {
    const j = await MH.api('/api/library/new');
    if (!j.success) return errorState(j.error);
    let html = title('New');
    if (j.albums.length) html += section('New releases', carousel(j.albums.map(albumCard).join('')));
    if (j.top_songs.length) html += section('Top songs', compactGrid(j.top_songs.slice(0, 16)));
    if (j.trending.length) html += section('Trending', trackCarousel(j.trending));
    return html.length < 60 ? html + empty('new', 'Nothing new right now', 'Check back later.') : html;
  };

  pages.recent = async () => {
    const j = await MH.api('/api/library/recent');
    return title('Recently Played') + (j.tracks && j.tracks.length ? section('Tracks', trackList(j.tracks, { max: 50 }), playAll(j.tracks)) : empty('clock', 'No history yet', 'Songs you play will show up here.'));
  };
  pages.songs = async () => {
    const j = await MH.api('/api/library/songs');
    return title('Songs') + (j.tracks && j.tracks.length ? section(`${j.tracks.length} songs`, trackList(j.tracks, { max: 60 }), playAll(j.tracks)) : empty('note', 'No songs yet', 'Like or play songs to build your library.'));
  };
  pages.artists = async () => {
    const j = await MH.api('/api/library/artists');
    const list = j.artists || [];
    return title('Artists') + (list.length ? `<div class="grid-art">${list.map((a) => `<div class="card art" role="button" tabindex="0" data-act="artist" data-name="${esc(a.name)}"><div class="card-img round">${MH.img(a.thumbnail, 300)}</div><b>${esc(a.name)}</b><span>${a.count ? a.count + (a.count === 1 ? ' play' : ' plays') : 'Artist'}</span></div>`).join('')}</div>` : empty('mic', 'No artists yet', 'Play some music and your artists will appear here.'));
  };
  pages.albums = async () => {
    const j = await MH.api('/api/library/albums');
    if (j.needs_login) return title('Albums') + empty('disc', 'Connect Google to see your albums', 'Albums come from your YouTube Music library.', '<button class="btn primary" data-act="settings">Connect Google</button>');
    return title('Albums') + ((j.albums || []).length ? `<div class="grid-art">${j.albums.map(albumCard).join('')}</div>` : empty('disc', 'No saved albums', 'Albums you save in YouTube Music show up here.'));
  };
  pages.mixes = async () => {
    const s = await getHome();
    return title('Made for You', 'Mixes picked from what you listen to') + s.map((x) => section(esc(x.title), trackCarousel(x.items), playAll(x.items))).join('');
  };
  pages.downloads = () => {
    const l = MH.offline.list();
    return { html: title('Downloads', l.length ? `${l.length} songs available offline` : '') + (l.length ? section('Offline', trackList(l, { max: 100 }), playAll(l)) : empty('download', 'Nothing downloaded', 'Use "Download" in a song menu to keep it offline.')) };
  };
  pages.playlists = () => {
    const all = [...MH.pls.local, ...MH.pls.google];
    const cards = all.map((p) => `<div class="card" role="button" tabindex="0" data-act="openpl" data-pid="${esc(p.id)}"><div class="card-img">${p.thumbnail && p.id !== 'fav-01' ? MH.img(p.thumbnail, 400) : `<div class="cv ph">${ic(p.id === 'fav-01' ? 'star' : 'playlist')}</div>`}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(p.id === 'fav-01' ? 'Liked Music' : p.title)}</b><span>${p.id === 'fav-01' ? 'Auto playlist' : 'Playlist'}</span></div>`).join('');
    return title('All Playlists') + `<div class="grid-art">${cards}<div class="card" role="button" tabindex="0" data-act="newpl"><div class="card-img"><div class="cv ph add">${ic('plus')}</div></div><b>New playlist</b><span>Create</span></div></div>`;
  };

  pages.artist = async (name) => {
    const j = await MH.api('/api/muhae/search?q=' + encodeURIComponent(name + ' songs') + '&limit=30');
    let r = j.results || [];
    const m = r.filter((t) => t.artist.toLowerCase().includes(name.toLowerCase()));
    if (m.length >= 5) r = m;
    return `<div class="hero art-hero"><div class="hero-in"><p class="kicker">Artist</p><h1>${esc(name)}</h1>${r.length ? playAll(r) : ''}</div></div>` +
      (r.length ? section('Songs', trackList(r)) : empty('mic', 'No songs found', `Nothing found for ${name}.`));
  };
  pages.album = async (id) => {
    const j = await MH.api('/api/library/album/' + encodeURIComponent(id));
    if (!j.success) return errorState(j.error);
    return `<div class="hero">${MH.img(j.thumbnail, 400, 'hero-cv')}<div class="hero-in"><p class="kicker">Album</p><h1>${esc(j.title)}</h1><p class="sub">${j.tracks.length} songs</p>${playAll(j.tracks)}</div></div>${trackList(j.tracks)}`;
  };
  pages.pl = async (id) => {
    const j = await MH.api('/api/muhae/playlist/tracks/' + encodeURIComponent(id));
    if (j.success === false) return errorState(j.error);
    const meta = MH.plById(id) || {}, tracks = j.tracks || [];
    const name = id === 'fav-01' ? 'Liked Music' : j.title || meta.title || 'Playlist';
    const cover = meta.thumbnail || (tracks[0] && tracks[0].thumbnail);
    const local = MH.pls.local.some((p) => p.id === id) && id !== 'fav-01';
    return `<div class="hero">${cover && id !== 'fav-01' ? MH.img(cover, 400, 'hero-cv') : `<div class="cv hero-cv ph">${ic(id === 'fav-01' ? 'star' : 'playlist')}</div>`}
      <div class="hero-in"><p class="kicker">Playlist</p><h1>${esc(name)}</h1><p class="sub">${tracks.length} songs</p>
      ${tracks.length ? playAll(tracks) : ''}${local ? `<button class="btn ghost" data-act="delpl" data-pid="${esc(id)}">${ic('trash')}Delete playlist</button>` : ''}</div></div>
      ${tracks.length ? trackList(tracks, { pl: id, max: 100 }) : id === 'fav-01' ? empty('star', 'No liked songs yet', 'Tap the star on any song to save it here.') : empty('playlist', 'This playlist is empty', 'Add songs from any song menu.')}`;
  };

  // ---------- router ----------
  let lastDepth = 0;
  // Cards/rows rise in one after another (first screenful only); CSS reads --i.
  function stagger(pg) {
    if (MH.lite()) return;   // lite: no entrance animation (CSS) so skip the ~60 querySelector/setProperty calls too
    let i = 0;
    MH.$$(':scope > :not(.pg)', pg).forEach((el) => { el.classList.add('stg'); el.style.setProperty('--i', Math.min(i++, 6)); });   // .pg heroes stagger their parts, not one block
    [['.tlist > .trow', 16], ['.grid-art > .card', 18], ['.car > .card', 8], ['.cmp-grid > .cmp', 16], ['.slist > .srow', 10], ['.al-cv', 1], ['.al-info > *', 6], ['.pg-hero-in > *', 4], ['.pg-body > :not(header)', 6]].forEach(([sel, max]) => {
      MH.$$(sel, pg).slice(0, max).forEach((el, k) => { el.classList.add('stg'); el.style.setProperty('--i', k + 2); });
    });
  }
  // The page being replaced fades out in place (fixed, clipped to the content area) while the new one enters: a crossfade instead of a hard cut.
  function ghost(el, dx) {
    if (!el || MH.lite()) return;
    const r = el.getBoundingClientRect(), m = main.getBoundingClientRect();
    if (!r.width || !r.height) return;
    Object.assign(el.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: '0', zIndex: 5, pointerEvents: 'none',
      clipPath: `inset(${Math.max(0, m.top - r.top)}px 0 ${Math.max(0, r.bottom - m.bottom)}px 0)` });
    el.classList.remove('enter', 'push', 'pop'); el.setAttribute('inert', ''); el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
    el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${dx || 0}px) scale(.985)` }], { duration: dx ? 260 : 220, easing: MH.EASE.emph, fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  }
  // opts.soft: in-place refresh (rename, delete, undo): no skeleton, no enter animation, rows glide to their new spots.
  async function render(opts) {
    const soft = !!opts && opts.soft === true;
    const my = ++navToken, raw = location.hash.slice(2) || 'home', [path, q] = raw.split('?');
    const [name, ...rest] = path.split('/'), arg = decodeURIComponent(rest.join('/')), qs = new URLSearchParams(q || '');
    const fn = pages[name] || pages.home;
    MH.lists.clear(); markActive(); closeSidebar();
    // keep the old page until data is ready; the skeleton only appears if loading takes longer than a beat (no flash on fast routes)
    const late = soft ? 0 : setTimeout(() => { if (my === navToken) { ghost(view.firstElementChild); view.innerHTML = skel(name); main.scrollTop = 0; } }, 140);
    let out;
    try { out = await fn(arg, qs); } catch (e) { out = errorState(e.message); }
    clearTimeout(late);
    if (my !== navToken) return;
    const html = typeof out === 'string' ? out : out.html;
    const depth = name === 'settings' ? (rest.length ? (rest[0] === 'glass' || rest[0] === 'hidden' ? 3 : 2) : 1) : 0, dir = depth && lastDepth && depth !== lastDepth ? (depth > lastDepth ? 'push' : 'pop') : '';
    lastDepth = depth;
    const swap = () => {
      if (!soft) ghost(view.firstElementChild, dir === 'push' ? -28 : dir === 'pop' ? 28 : 0);
      view.innerHTML = `<div class="page${html.startsWith('<div class="set-page"') ? ' is-set' : ''}">${html}</div>`;
      const pg = view.firstChild;
      if (!soft) { pg.classList.add('enter'); if (dir) pg.classList.add(dir); stagger(pg); main.scrollTop = 0; }
      MH.$$('.car', pg).forEach(carState);
      fillCars(pg);
      if (out.after) out.after();
    };
    if (soft) MH.flip(view, '.trow', swap); else swap();
  }
  window.addEventListener('hashchange', () => render());
  MH.refreshRoute = () => render();
  MH.on('route-refresh', () => render({ soft: true }));
  MH.focusSearch = () => {
    if (routeKey() !== 'search') { location.hash = '#/search'; setTimeout(() => $('#q') && $('#q').focus(), 60); } else $('#q') && $('#q').focus();
  };

  // ---------- actions ----------
  const A = MH.acts;
  const rt = (el) => MH.rowTrack(el);
  A.playrow = (el) => { const r = rt(el); if (r) P.playList(r.list, r.i); };
  A.like = (el) => { const r = rt(el); if (r) MH.toggleLike(r.track); };
  A.more = (el) => { const r = rt(el); if (r) MH.trackMenu(r.track, el, MH.rowCtx(el)); };
  const listOf = (el) => MH.lists.get(+el.dataset.list);
  A.playall = (el) => P.playList(listOf(el), 0);
  A.shuffleall = (el) => P.playList(listOf(el), 0, { shuffle: true });
  A.showmore = (el) => {
    const l = listOf(el), lid = el.dataset.list, box = el.previousElementSibling;
    box.insertAdjacentHTML('beforeend', l.slice(+el.dataset.from).map((t, i) => row(t, lid, +el.dataset.from + i, +el.dataset.from + i + 1)).join(''));
    el.remove();
  };
  A.album = (el) => { location.hash = '#/album/' + encodeURIComponent(el.dataset.aid); };
  A.artist = (el) => { location.hash = '#/artist/' + encodeURIComponent(el.dataset.name); };
  A.openpl = (el) => { location.hash = '#/pl/' + encodeURIComponent(el.dataset.pid); };
  A.newpl = async () => { const pl = await MH.createPlaylist(); if (pl && pl.id) location.hash = '#/pl/' + encodeURIComponent(pl.id); };
  A.delpl = async (el) => {
    if (!(await MH.confirm('Delete this playlist?'))) return;
    const j = await MH.api('/api/muhae/playlist/delete', { playlist_id: el.dataset.pid });
    if (j.success === false) return MH.toast(j.error || 'Could not delete', 'err');
    await MH.loadPlaylists(); location.hash = '#/playlists';
  };
  A.retry = () => { homeCache = null; render(); };
  A.settings = () => { location.hash = '#/settings/account'; };
  const scrollCar = (el, d) => { const c = el.parentElement.querySelector('.car'); c.scrollBy({ left: d * c.clientWidth * 0.85, behavior: MH.lite() ? 'auto' : 'smooth' }); };
  // re-check arrows/fade when a row changes size (window resize, collapsed section reopened)
  const carRO = new ResizeObserver((es) => es.forEach((e) => carState(e.target)));
  MH.carState = carState;
  function carState(c) {
    carRO.observe(c);
    const w = c.parentElement, max = c.scrollWidth - c.clientWidth - 2;
    w.classList.toggle('at-start', c.scrollLeft < 2); w.classList.toggle('at-end', c.scrollLeft > max); w.classList.toggle('no-scroll', max < 0);
  }
  document.addEventListener('scroll', (e) => { if (e.target.classList && e.target.classList.contains('car')) carState(e.target); }, true);
  A.carprev = (el) => scrollCar(el, -1);
  A.carnext = (el) => scrollCar(el, 1);

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && A[el.dataset.act]) { e.preventDefault(); A[el.dataset.act](el, e); }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role=button][data-act]')) { e.preventDefault(); e.target.click(); }
  });
  document.addEventListener('contextmenu', (e) => {
    const r = e.target.closest('[data-list]') && rt(e.target);
    if (!r) return;
    e.preventDefault(); MH.trackMenu(r.track, null, MH.rowCtx(e.target), { x: e.clientX, y: e.clientY });
  });
  // Broken cover images fall back to the placeholder tint.
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.remove('broken'); }, true);   // the player's cover is one <img> reused for every song

  // ---------- sidebar behaviour ----------
  const closeSidebar = () => document.body.classList.remove('sb-open');
  $('#hamburger').addEventListener('click', () => document.body.classList.add('sb-open'));
  $('#sbScrim').addEventListener('click', closeSidebar);
  MH.openSettings = () => { MH.closeFS && MH.closeFS(); location.hash = '#/settings'; };
  $('#openSettings').addEventListener('click', () => MH.openSettings());
  MH.on('playlists', renderSidebar);
  MH.on('playlists-dirty', () => { MH.loadPlaylists(); if (/^#\/pl\//.test(location.hash)) render(); });
  MH.on('downloads', () => { if (routeKey() === 'downloads') render(); });
  MH.renderSidebar = renderSidebar; MH.render = render;
  MH.ui = { playAll, row, playCv, trackList, section, title, empty, errorState, skel, skRows, card, albumCard, compact, carousel, miniCarousel, trackCarousel, nowCls, attrs, routeKey };
})();
