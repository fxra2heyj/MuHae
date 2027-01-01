// Artist / album / playlist pages (tinted by the cover), track -> album/artist links, playlist covers. Loaded after browse.js: overrides pages.artist / pages.album.
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, U = MH.ui, A = MH.acts, pages = MH.pages, esc = MH.esc, ic = MH.ic, $ = MH.$, $$ = MH.$$;
  const main = $('#main'), enc = encodeURIComponent;
  const norm = (t) => { const n = MH.norm(t); if (!n.duration) n.duration = MH.durSec(t.duration_str); return n; };
  const prep = (tracks) => (tracks || []).map(norm).filter((t) => t.id);
  const mins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`; };

  // ================= links: track title -> album, artist name -> artist =================
  const names = (t) => (t.artists && t.artists.length ? t.artists : String(t.artist || '').split(/,\s+/).filter(Boolean).map((name) => ({ name, id: '' })));
  const artistHref = (x) => '#/artist/' + enc(x.id || x.name);
  const albumHref = (t) => (t.albumId ? '#/album/' + enc(t.albumId) : '#/search?q=' + enc(((t.album || t.title || '') + ' ' + ((names(t)[0] || {}).name || '')).trim()));
  MH.artistLinks = (t) => {
    const a = names(t);
    return a.length ? a.map((x) => `<a class="lk" href="${esc(artistHref(x))}" data-go="artist" aria-label="Go to artist: ${esc(x.name)}">${esc(x.name)}</a>`).join(', ') : esc(t.artist || '');
  };
  MH.albumLink = (t, label) => {
    const what = t.album || t.title || '';
    return what ? `<a class="lk" href="${esc(albumHref(t))}" data-go="album" data-tid="${esc(t.id)}" aria-label="Go to album: ${esc(what)}">${esc(label == null ? t.album : label)}</a>` : esc(label || '');
  };

  // video id -> {album:{id,name}, artists:[{id,name}]}; one request per track, null cached for a minute after a failure
  const metaMap = new Map();
  MH.trackMeta = (id) => {
    if (!id) return Promise.resolve(null);
    const hit = metaMap.get(id);
    if (hit && (hit.v || Date.now() - hit.at < 60000)) return hit.p;
    const p = MH.api('/api/muhae/track-meta?id=' + enc(id)).then((j) => (j && j.success ? j : null)).catch(() => null);
    const e = { p, v: false, at: Date.now() }; metaMap.set(id, e);
    p.then((j) => { e.v = !!j; });
    if (metaMap.size > 300) metaMap.delete(metaMap.keys().next().value);
    return p;
  };

  const SLOTS = { miniTitle: (t) => MH.albumLink(t, t.title), miniArtist: (t) => MH.artistLinks(t), fsTitle: (t) => MH.albumLink(t, t.title),
    fsSub: (t) => [MH.artistLinks(t), t.album ? MH.albumLink(t) : ''].filter(Boolean).join(' \u2022 ') };
  function linkTrack(enriched) {
    const t = P.cur; if (!t) return;
    const key = [t.id, t.title, t.artist, t.album, t.albumId, (t.artists || []).map((x) => x.id).join()].join('|');
    Object.entries(SLOTS).forEach(([id, f]) => { const el = document.getElementById(id); if (el && (el.dataset.lk !== key || !el.querySelector('a'))) { el.innerHTML = f(t); el.dataset.lk = key; } });
    if (!enriched && (!t.albumId || !(t.artists && t.artists[0] && t.artists[0].id))) {   // once only: a meta with an empty artist id used to re-trigger this forever (microtask loop = frozen renderer)
      MH.trackMeta(t.id).then((m) => {
        if (!m || P.cur !== t) return;
        if (m.album && m.album.id) { t.albumId = m.album.id; if (!t.album) t.album = m.album.name; }
        if (m.artists && m.artists.length) t.artists = m.artists;
        linkTrack(true);
      });
    }
  }
  MH.on('track', () => linkTrack());

  // capture phase: runs before row selection / queue handlers; plain navigation is left to the anchor itself
  document.addEventListener('click', async (e) => {
    const a = e.target.closest && e.target.closest('a[data-go]'); if (!a) return;
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.stopPropagation();
    const fs = $('#fs') && !$('#fs').hidden, href = a.getAttribute('href');
    const go = (h) => { if (fs && MH.closeFS) MH.closeFS(); if (location.hash === h) MH.refreshRoute && MH.refreshRoute(); else location.hash = h; };
    if (a.dataset.go === 'album' && a.dataset.tid && !/^#\/album\//.test(href)) {
      e.preventDefault();
      const m = await MH.trackMeta(a.dataset.tid);
      return go(m && m.album && m.album.id ? '#/album/' + enc(m.album.id) : href);   // unknown album: search for it instead of doing nothing
    }
    if (fs) { e.preventDefault(); go(href); }
  }, true);

  // ================= theme from a cover =================
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
  const rgb = (c) => `rgb(${c.join(',')})`;
  MH.contrast = contrast;

  function buildTheme(d) {
    const W = [255, 255, 255], K = [0, 0, 0];
    let a, b, ac; const pale = d.lum > 0.5;
    if (pale) {
      b = mix(d.avg, W, 0.82); a = mix(d.avg, W, 0.6);
      ac = mix(d.rgb, K, 0.25); for (let i = 0; i < 12 && contrast(ac, a) < 4.5; i++) ac = mix(ac, K, 0.15);
    } else {
      a = d.rgb.slice(); for (let i = 0; i < 14 && contrast(W, a) < 4.5; i++) a = mix(a, K, 0.1);
      b = mix(a, K, 0.6); ac = d.accent;
    }
    const v = pale
      ? { '--tx': '#1d1d1f', '--tx2': 'rgba(29,29,31,.84)', '--mu': 'rgba(29,29,31,.7)', '--line': 'rgba(0,0,0,.12)', '--hov': 'rgba(0,0,0,.06)', '--sel': 'rgba(0,0,0,.1)',
        '--s1': 'rgba(0,0,0,.05)', '--s2': 'rgba(0,0,0,.07)', '--s3': 'rgba(0,0,0,.1)', '--s4': 'rgba(0,0,0,.15)', '--pg-pbg': '#1d1d1f', '--pg-pfg': '#fff', '--pg-bar': 'rgba(255,255,255,.55)' }
      : { '--tx': '#f5f5f7', '--tx2': 'rgba(245,245,247,.84)', '--mu': 'rgba(235,235,245,.68)', '--line': 'rgba(255,255,255,.12)', '--hov': 'rgba(255,255,255,.09)', '--sel': 'rgba(255,255,255,.15)',
        '--s1': 'rgba(255,255,255,.06)', '--s2': 'rgba(255,255,255,.1)', '--s3': 'rgba(255,255,255,.16)', '--s4': 'rgba(255,255,255,.22)', '--pg-pbg': '#fff', '--pg-pfg': '#000', '--pg-bar': 'rgba(0,0,0,.35)' };
    v['--ac'] = rgb(ac);
    return { pale, a: rgb(a), b: rgb(b), vars: v, style: Object.entries(v).map(([k, x]) => `${k}:${x}`).join(';') };
  }
  // 20x20 preview from the server -> average colour + brightness (tells pale heroes from dark ones)
  const tinyStats = (src) => new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = c.height = 20; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 20, 20);
        const px = x.getImageData(0, 0, 20, 20).data, ch = [[], [], []];
        for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) ch[k].push(px[i + k]);
        // median per channel: a pale studio backdrop with dark outfits still reads as pale (the mean would not)
        const avg = ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1]); res({ avg, lum: lum(avg) });
      } catch (e) { res(null); }
    };
    im.onerror = () => res(null); im.src = src;
  });
  const themes = new Map();
  MH.coverTheme = (url, opts = {}) => {
    if (!url || !/^https:/.test(url)) return Promise.resolve(null);
    const k = url + (opts.dark ? '|d' : '');
    if (themes.has(k)) return themes.get(k);
    const p = Promise.race([(async () => {
      const j = await MH.api('/api/muhae/cover-color?url=' + enc(url), undefined, { retries: 1, timeout: 8000 });
      if (!j || !j.success) return null;
      const s = await tinyStats(j.tiny) || { avg: j.rgb, lum: 0.2 };
      return buildTheme({ rgb: j.rgb, accent: j.accent, avg: s.avg, lum: opts.dark ? Math.min(s.lum, 0.3) : s.lum });
    })().catch(() => null), new Promise((r) => setTimeout(() => r(null), 2500))]);
    themes.set(k, p); p.then((t) => { if (!t) themes.delete(k); }); if (themes.size > 60) themes.delete(themes.keys().next().value);
    return p;
  };
  let tintOn = false, tintTimer = 0;
  // Paints the content area (not the sidebar) with the page colour; vars are registered colours so changes cross-fade.
  MH.applyTint = (th) => {
    clearTimeout(tintTimer);
    if (!th) return MH.clearTint();
    tintOn = true; main.classList.add('pg-on'); main.classList.toggle('pg-pale', th.pale); document.documentElement.classList.toggle('amb-pale', th.pale);
    main.style.setProperty('--pg-a', th.a); main.style.setProperty('--pg-b', th.b);
    const de = document.documentElement; de.style.setProperty('--amb', th.a); de.style.setProperty('--amb-ac', th.vars['--ac']); de.classList.add('amb-on');
  };
  MH.clearTint = () => {
    if (!tintOn) return; tintOn = false; document.documentElement.classList.remove('amb-on');
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#1c1c1e';
    main.style.setProperty('--pg-a', bg); main.style.setProperty('--pg-b', bg);
    tintTimer = setTimeout(() => { main.classList.remove('pg-on', 'pg-pale'); document.documentElement.classList.remove('amb-pale'); main.style.removeProperty('--pg-a'); main.style.removeProperty('--pg-b'); }, 800);
  };
  addEventListener('hashchange', () => { if (!/^#\/(artist|album|pl)\//.test(location.hash)) MH.clearTint(); });

  // ================= shared bits =================
  const imgFade = (url, cls, size, fb) => `<img class="${cls} pg-img" src="${esc(size ? MH.thumb(url, size) : url)}" alt="" loading="eager" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer"${fb ? ` data-fb="${esc(fb)}"` : ''} onload="this.classList.add('ld')" onerror="if(this.dataset.fb){this.src=this.dataset.fb;delete this.dataset.fb}else{this.classList.add('broken','ld')}">`;
  const bar = (title) => `<div class="pg-bar"><button class="pg-back" data-act="goback" aria-label="Back">${ic('left')}</button><span class="pg-bar-t">${esc(title)}</span></div>`;
  let navs = 0; addEventListener('hashchange', () => { navs++; });
  A.goback = () => { if (navs > 0 && history.length > 1) history.back(); else location.hash = '#/home'; };
  const sec = (title, inner, extra = '') => `<section class="sec"><div class="sec-h"><h2>${title}</h2>${extra}</div>${inner}</section>`;
  const car = (inner) => `<div class="car-wrap"><button class="car-btn l" data-act="carprev" aria-label="Scroll left">${ic('left')}</button><div class="car">${inner}</div><button class="car-btn r" data-act="carnext" aria-label="Scroll right">${ic('right')}</button></div>`;
  const albumCard = (a) => `<div class="card" role="button" tabindex="0" data-act="album" data-aid="${esc(a.id)}"><div class="card-img">${MH.img(a.thumbnail, 400)}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(a.title)}</b><span>${esc([a.type, a.year, a.artist].filter(Boolean).join(' \u00b7 '))}</span></div>`;
  const plCard = (p) => `<div class="card" role="button" tabindex="0" data-act="openpl" data-pid="${esc(p.id)}"><div class="card-img">${p.thumbnail ? MH.img(p.thumbnail, 400) : `<div class="cv ph">${ic('playlist')}</div>`}<span class="card-play">${ic('play', 'f')}</span></div><b>${esc(p.title)}</b><span>${esc(p.author || 'Playlist')}</span></div>`;
  const avatarCard = (r) => `<div class="card art" role="button" tabindex="0" data-act="artist" data-aid="${esc(r.id)}" data-name="${esc(r.name)}"><div class="card-img round">${MH.img(r.thumbnail, 300)}</div><b>${esc(r.name)}</b><span>${esc(r.subscribers ? r.subscribers + ' subscribers' : 'Artist')}</span></div>`;
  A.artist = (el) => { location.hash = '#/artist/' + enc(el.dataset.aid || el.dataset.name); };
  const lid = (tracks) => MH.regList(tracks);

  // The page bar turns solid once the big title has scrolled away.
  let barIO = null, calmed = null; MH.on('calm', () => { if (calmed) calmed(); });
  function stickyBar(pg, target) {
    if (barIO) barIO.disconnect();      // a live observer keeps its whole page in memory
    const b = $('.pg-bar', pg), t = $(target, pg); if (!b || !t || !('IntersectionObserver' in window)) return;
    barIO = new IntersectionObserver(([e]) => b.classList.toggle('solid', !e.isIntersecting && e.boundingClientRect.top < 0), { root: main, rootMargin: '-100px 0px 0px 0px' }); barIO.observe(t);
  }
  const root = () => $('.pg', $('#view'));
  const skip = (h) => h.replace(/\s+/g, ' ');

  // ================= artist =================
  const cols = () => { const w = main.clientWidth; return w >= 1250 ? 4 : w >= 940 ? 3 : w >= 600 ? 2 : 1; };
  function fitTop(pg, tracks, id) {
    const g = $('.pg-top', pg); if (!g) return; const c = cols(), n = c * 5;
    g.style.setProperty('--tc', c);
    g.innerHTML = tracks.slice(0, n).map((t, i) => U.compact(t, id, i)).join('');
  }
  let refit = null;      // one listener for all visits: only the latest page is kept
  addEventListener('resize', () => { if (refit) refit(); });
  pages.artist = async (key) => {
    const [j, lib] = await Promise.all([
      MH.api('/api/muhae/artist/' + enc(key), undefined, { retries: 2 }),
      MH.api('/api/library/songs').catch(() => null),
    ]);
    if (!j || !j.success) return U.errorState((j && j.error) || 'Could not load this artist.');
    const wide = !!j.banner, th = await MH.coverTheme(j.bannerSmall || (j.avatar && MH.thumb(j.avatar, 200)));
    const top = prep(j.songs), tid = lid(top), videos = prep(j.videos), live = prep(j.live);
    const mine = lib && lib.tracks ? prep(lib.tracks).filter((t) => t.artist.toLowerCase().includes(j.name.toLowerCase())).slice(0, 16) : [];
    const releases = [...j.albums, ...j.singles].filter((x) => x.id), latest = j.latest;
    const stats = [j.subscribers && j.subscribers + ' subscribers', j.monthly && String(j.monthly).replace(/ monthly.*/i, '') + ' monthly listeners'].filter(Boolean).join(' \u00b7 ');
    const aura = '<div class="pg-aura" aria-hidden="true"><i></i><i></i><i></i></div>';
    const hero = `<div class="pg-hero ${wide ? 'wide' : 'sq'}" id="pgHero">${wide ? imgFade(j.banner, 'pg-himg', 0, j.avatar)
      : `${j.avatar ? imgFade(j.avatar, 'pg-blur') : ''}${j.avatar ? imgFade(j.avatar, 'pg-av', 0) : ''}`}
      <div class="pg-hero-in"><h1 id="pgName">${esc(j.name)}</h1>
      ${stats ? `<p class="pg-stats">${esc(stats)}</p>` : ''}
      <div class="pg-hero-act">${top.length ? `<button class="pg-play" data-act="playall" data-list="${tid}" aria-label="Play ${esc(j.name)}">${ic('play', 'f')}</button><button class="pg-circ" data-act="shuffleall" data-list="${tid}" aria-label="Shuffle">${ic('shuffle')}</button><button class="pg-circ" data-act="lradio" data-list="${tid}" aria-label="Start a radio" title="Start a radio">${ic('spark')}</button>` : ''}<button class="pg-circ" data-act="armore" data-aid="${esc(j.id)}" data-name="${esc(j.name)}" data-cover="${esc(j.avatar || '')}" aria-label="More options" title="More options" aria-haspopup="menu">${ic('more')}</button></div></div></div>`;
    const topSec = top.length ? `<section class="sec pg-topsec"><div class="sec-h"><h2>Top songs</h2></div><div class="pg-top"></div></section>` : '';
    const latestSec = latest ? `<section class="sec pg-latest-sec"><div class="sec-h"><h2>Latest release</h2></div><div class="pg-latest" role="button" tabindex="0" data-act="album" data-aid="${esc(latest.id)}">${MH.img(latest.thumbnail, 400)}<div><b>${esc(latest.title)}</b><span>${esc([latest.type || 'Album', latest.year].filter(Boolean).join(' \u00b7 '))}</span></div></div></section>` : '';
    const body = [
      (latestSec || topSec) ? `<div class="pg-row">${latestSec}${topSec}</div>` : '',
      j.albums.length ? sec('Albums', car(j.albums.map(albumCard).join(''))) : '',
      j.singles.length ? sec('Singles &amp; EPs', car(j.singles.map(albumCard).join(''))) : '',
      videos.length ? sec('Videos', U.trackCarousel(videos)) : '',
      live.length ? sec('Live performances', U.trackCarousel(live)) : '',
      j.playlists.length ? sec(`Playlists by ${esc(j.name)}`, car(j.playlists.map(plCard).join(''))) : '',
      mine.length ? sec('From your library', U.miniCarousel(mine)) : '',
      j.related.length ? sec('Fans might also like', car(j.related.map(avatarCard).join(''))) : '',
      j.description ? `<section class="sec pg-about"><div class="sec-h"><h2>About ${esc(j.name)}</h2></div><p class="pg-desc" id="pgDesc">${esc(j.description)}</p><button class="pg-more" data-act="aboutmore" aria-expanded="false" hidden>More</button>${j.views ? `<p class="pg-views">${esc(j.views)}</p>` : ''}</section>` : '',
    ].join('');
    const empty = !body.trim() ? U.empty('mic', 'Nothing here yet', `YouTube Music has no content for ${j.name}.`) : '';
    return {
      html: `<div class="pg pg-artist${th && th.pale ? ' pale' : ''}" style="${th ? esc(th.style) : ''}">${aura}${bar(j.name)}${hero}<div class="pg-body">${skip(body)}${empty}</div></div>`,
      after() {
        const pg = root(); if (!pg) return;
        MH.applyTint(th); stickyBar(pg, '#pgName'); fitTop(pg, top, tid); liven(pg, j.name);
        let last = cols(); refit = () => { const c = cols(); if (c !== last) { last = c; fitTop(pg, top, tid); } };
        const d = $('#pgDesc', pg); if (d && d.scrollHeight > d.clientHeight + 2) $('.pg-more', pg).hidden = false;
        if (j.id && key !== j.id) history.replaceState(history.state, '', '#/artist/' + enc(j.id));
      },
    };
  };
  // The three strongest colours of a picture (RGBA pixels), so the ambient light matches the banner / video and nothing else.
  function palette(px) {
    const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]), flat = [0, 0, 0, 0];
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2], max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      flat[0] += r; flat[1] += g; flat[2] += b; flat[3]++;
      if (max < 40 || d < max * 0.22) continue;   // near black / grey carries no hue
      const h = (max === r ? (g - b) / d + 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6, w = (d / max) * (max / 255), bin = bins[(h * 2) | 0];
      bin[0] += r * w; bin[1] += g * w; bin[2] += b * w; bin[3] += w;
    }
    const min = (px.length / 4) * 0.004;
    const out = bins.filter((x) => x[3] > min).sort((p, q) => q[3] - p[3]).slice(0, 3).map((x) => [0, 1, 2].map((k) => x[k] / x[3]));
    if (!out.length) out.push([0, 1, 2].map((k) => flat[k] / (flat[3] || 1)));   // monochrome art stays monochrome
    const lift = (c, to) => { const m = Math.max(...c, 1); return `rgb(${c.map((v) => Math.round(Math.min(255, v * to / m))).join(',')})`; };
    return [lift(out[0], 210), lift(out[1] || out[0], out[1] ? 210 : 150), lift(out[2] || out[0], out[2] ? 210 : 255)];
  }
  const sampler = document.createElement('canvas'); sampler.width = 32; sampler.height = 18;
  function ambientFrom(source) {
    try {
      const x = sampler.getContext('2d', { willReadFrequently: true }); x.drawImage(source, 0, 0, 32, 18);
      palette(x.getImageData(0, 0, 32, 18).data).forEach((c, i) => document.documentElement.style.setProperty('--amb' + (i + 1), c));
    } catch (_) { /* unreadable frame: keep the current colours */ }
  }

  // Logo wordmark, hero video (when the artist has one) and the live ambient light; all undone when the page goes away.
  function liven(pg, name) {
    const de = document.documentElement; let video = null, io = null, seen = true, gone = false;
    const sync = () => video && video.play(seen && !document.hidden && !MH.calm);
    let timer = 0;
    ['--amb1', '--amb2', '--amb3'].forEach((k) => de.style.removeProperty(k));
    const banner = $('.pg-himg, .pg-blur', pg);
    if (banner) { if (banner.complete && banner.naturalWidth) ambientFrom(banner); else banner.addEventListener('load', () => { if (!gone && !timer) ambientFrom(banner); }, { once: true }); }
    const ambient = (on) => { de.classList.toggle('amb-artist', on); MH.ambLive = on; MH.emit('ambient'); };
    const leave = () => {
      if (gone || $('#view').contains(pg)) return;   // the old page may live on for a moment as a transition ghost
      gone = true; clearInterval(timer); obs.disconnect(); document.removeEventListener('visibilitychange', sync); if (calmed === sync) calmed = null; if (io) io.disconnect(); if (video) video.stop();
      if (!$('#view .pg-artist')) ambient(false);
    };
    const obs = new MutationObserver(leave); obs.observe($('#view'), { childList: true, subtree: true });
    ambient(true);
    MH.api('/api/muhae/artist-visual?name=' + enc(name)).then((v) => {
      if (gone || !v || !v.success) return;
      if (v.logo) {
        const im = new Image(); im.className = 'pg-logo ' + (v.style || 'color'); im.alt = name; im.referrerPolicy = 'no-referrer';
        im.onload = () => { const h = $('#pgName', pg); if (h && !gone) { h.textContent = ''; h.appendChild(im); } };   // text name stays until the logo really loaded
        im.src = v.logo;
      }
      const hero = $('#pgHero', pg);
      if (v.hls && hero && MH.videoLayer && MH.settings.motion !== false && !MH.lite()) {
        const host = document.createElement('div'); host.className = 'pg-hvid'; hero.insertBefore(host, $('.pg-hero-in', hero));
        video = MH.videoLayer(host, false); video.start(v.hls, !document.hidden && !MH.calm);
        timer = setInterval(() => { const el = $('video', host); if (el && el.readyState >= 2 && !el.paused) ambientFrom(el); }, 2500);   // the light follows the video
        document.addEventListener('visibilitychange', sync); calmed = sync;
        io = new IntersectionObserver(([e]) => { if (!gone) { seen = e.isIntersecting; sync(); } }); io.observe(hero);
      }
    }).catch(() => {});
  }

  A.aboutmore = (el) => { const d = $('#pgDesc'), on = d.classList.toggle('open'); el.textContent = on ? 'Less' : 'More'; el.setAttribute('aria-expanded', String(on)); };

  // ================= album =================
  const arow = (t, l, i) => `<div class="trow arow${U.nowCls(t)}" role="button" tabindex="0" data-act="selrow" ${U.attrs(l, i, t)}>
    <span class="tr-n"><i>${i + 1}</i></span>
    <div class="ar-song">${U.playCv(t)}<div class="tr-t"><b>${esc(t.title)}</b></div></div>
    <span class="ar-ar">${MH.artistLinks(t)}</span><span class="ar-al">${MH.albumLink(t)}</span><span class="tr-d">${t.duration ? MH.fmt(t.duration) : ''}</span>
    <button class="ib like ${MH.liked.has(t.id) ? 'on' : ''}" data-act="like" data-like-id="${esc(t.id)}" aria-label="Like">${ic('star')}</button>
    <button class="ib" data-act="more" aria-label="More options">${ic('more')}</button></div>`;
  const table = (tracks) => { const l = lid(tracks); return `<div class="arow ah" aria-hidden="true"><span>#</span><span>Song</span><span>Artist</span><span>Album</span><span class="tr-d">Time</span><span></span><span></span></div><div class="tlist">${tracks.map((t, i) => arow(t, l, i)).join('')}</div>`; };

  pages.album = async (id) => {
    const j = await MH.api('/api/library/album/' + enc(id), undefined, { retries: 2 });
    if (!j || !j.success) return U.errorState((j && j.error) || 'Could not load this album.');
    const tracks = prep(j.tracks).map((t, i) => Object.assign(t, { artists: j.tracks[i].artists, albumId: id, thumbnail: t.thumbnail || j.thumbnail }));
    const th = await MH.coverTheme(MH.thumb(j.thumbnail, 160)), l = lid(tracks), secs = tracks.reduce((a, t) => a + (t.duration || 0), 0);
    const meta = [j.type || 'Album', j.year, `${tracks.length} song${tracks.length === 1 ? '' : 's'}`, secs ? mins(secs) : ''].filter(Boolean).join(' \u00b7 ');
    const arts = j.artists && j.artists.length ? j.artists.map((x) => `<a class="lk" href="${esc(artistHref(x))}" data-go="artist" aria-label="Go to artist: ${esc(x.name)}">${esc(x.name)}</a>`).join(', ') : '';
    const head = `<header class="al-head"><div class="al-cv">${imgFade(j.thumbnail, 'cv', 400)}</div><div class="al-info"><h1 id="pgName">${esc(j.title)}</h1>
      ${arts ? `<p class="al-ar">${arts}</p>` : ''}<p class="al-meta">${esc(meta)}</p>
      ${tracks.length ? `<div class="al-act"><button class="pg-circ" data-act="shuffleall" data-list="${l}" aria-label="Shuffle">${ic('shuffle')}</button><button class="btn primary al-play" data-act="playall" data-list="${l}">${ic('play', 'f')}Play</button>
      <button class="pg-circ" data-act="aladd" data-list="${l}" aria-label="Add to playlist" title="Add to playlist">${ic('plus')}</button><button class="pg-circ" data-act="almore" data-list="${l}" data-aid="${esc((j.artists[0] || {}).id || '')}" aria-label="More options" aria-haspopup="menu">${ic('more')}</button></div>` : ''}</div></header>`;
    const by = j.artists && j.artists[0];
    return {
      html: `<div class="pg pg-album${th && th.pale ? ' pale' : ''}" style="${th ? esc(th.style) : ''}">${bar(j.title)}<div class="pg-body">${skip(head)}${tracks.length ? table(tracks) : U.empty('disc', 'No tracks', 'This album has no playable songs.')}${j.description ? `<p class="al-desc">${esc(j.description)}</p>` : ''}<div id="alMore"></div></div></div>`,
      after() {
        const pg = root(); if (!pg) return;
        MH.applyTint(th); stickyBar(pg, '#pgName');
        if (by && by.id) MH.api('/api/muhae/artist/' + enc(by.id)).then((a) => {
          const more = a && a.success ? [...a.albums, ...a.singles].filter((x) => x.id && x.id !== id).slice(0, 14) : [], box = $('#alMore', pg);
          if (more.length && box) box.innerHTML = sec(`More by ${esc(by.name)}`, car(more.map(albumCard).join('')), `<a class="sec-more" href="#/artist/${enc(by.id)}">Show all${ic('right')}</a>`);
          if (box) $$('.car', box).forEach(MH.carState);
        }).catch(() => {});
      },
    };
  };
  // radio from an artist or album: seeded by one of its songs, a different one each time
  A.lradio = (el) => { const l = MH.lists.get(+el.dataset.list) || []; if (l.length) P.radio(l[Math.floor(Math.random() * l.length)]); };
  A.aladd = (el) => MH.addToPlaylist(MH.lists.get(+el.dataset.list) || [], 0, 0, el);
  A.almore = (el) => {
    const l = MH.lists.get(+el.dataset.list) || [], aid = el.dataset.aid;
    const items = [{ label: 'Play next', icon: 'play', fn: () => [...l].reverse().forEach((t) => P.add(t, true)) }, { label: 'Add to queue', icon: 'queue', fn: () => { l.forEach((t) => P.add(t, false)); MH.toast(l.length + ' songs added to the queue'); } },
      { label: 'Start a radio', icon: 'spark', fn: () => A.lradio(el) }, { label: 'Add to playlist', icon: 'playlist', fn: () => MH.addToPlaylist(l, 0, 0, el) }];
    if (aid) items.push('sep', { label: 'Go to artist', icon: 'mic', fn: () => { location.hash = '#/artist/' + enc(aid); } });
    MH.menu(items, 0, 0, el);
  };

  // ================= playlists: covers + header =================
  const isPh = (u) => !u || /images\.unsplash\.com/.test(u);
  const coverUrl = (p) => { if (!isPh(p.thumbnail) && p.id !== 'fav-01') return p.thumbnail; const t = (p.tracks || []).find((x) => x && x.thumbnail); return t ? t.thumbnail : ''; };
  const uniq = (tracks) => { const s = new Set(); return (tracks || []).map((t) => t.thumbnail).filter((u) => u && !s.has(u) && s.add(u)); };
  const phBox = (icon, cls = '') => `<div class="cv ph ${cls}">${ic(icon)}</div>`;
  // card / header cover: own thumbnail, else a 2x2 collage of up to 4 track covers, else a placeholder
  MH.plCover = (p, size = 400, cls = '') => {
    const fav = p.id === 'fav-01', u = fav ? '' : coverUrl(p);
    if (u) return MH.img(u, size, cls);
    const c = uniq(p.tracks).slice(0, 4);
    if (c.length >= 4) return `<div class="cv pl-collage ${cls}">${c.map((x) => MH.img(x, 200)).join('')}</div>`;
    if (c.length) return MH.img(c[0], size, cls);
    return phBox(fav ? 'star' : 'playlist', cls);
  };
  MH.plThumbUrl = (p) => coverUrl(p) || uniq(p.tracks)[0] || '';
  MH.plThumb = (p) => { const u = MH.plThumbUrl(p); return `<span class="nav-cv${u ? '' : ' ph'}">${u ? MH.img(u, 56) : ic(p.id === 'fav-01' ? 'star' : 'playlist')}</span>`; };
  MH.plHeader = (o) => {
    const c = o.cover ? MH.img(o.cover, 400) : MH.plCover({ id: o.fav ? 'fav-01' : o.id, tracks: o.tracks }, 400);
    return `<header class="al-head pl-head"><div class="al-cv">${c}</div><div class="al-info"><p class="al-kick">Playlist</p><h1 id="pgName">${esc(o.name)}</h1><p class="al-meta">${esc(o.sub)}</p>${o.acts || ''}</div></header>`;
  };
  // pages.pl calls this from after(): tint only, always dark so text never flashes
  MH.plTint = (url) => { if (!url) return MH.clearTint(); MH.coverTheme(MH.thumb(url, 160), { dark: true }).then((th) => { if (/^#\/pl\//.test(location.hash)) MH.applyTint(th); }); };
})();
