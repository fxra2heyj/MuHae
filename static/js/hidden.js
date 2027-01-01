// "Not interested": hides a song or an artist from everything MuHae suggests. The server keeps the list (muhae/hidden.py) and cleans its answers;
// this file clears what is already on screen or waiting in the queue, and draws Settings, Content, Hidden.
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, A = MH.acts, { esc, ic, $, $$ } = MH;
  const list = { songs: new Map(), artists: new Map() };   // key -> entry
  const call = (act, body) => MH.api('/api/muhae/hidden/' + act, body).catch((e) => ({ success: false, error: e.message }));
  const load = async () => {
    const j = await MH.api('/api/muhae/hidden'); if (!j.success) throw new Error(j.error || 'Could not load your hidden music.');
    for (const k of ['songs', 'artists']) list[k] = new Map(j[k].map((x) => [x.key, x]));
  };
  const name = (x) => x.title || x.name, waiting = (t) => t.auto || t.mix;   // not picked by hand

  // Cards on a page that suggests music, as [{ el, it }].
  function onScreen() {
    const at = location.hash.slice(2) || 'home', sel = /^(home|new|mixes|category\/|pl\/RD)/.test(at) ? '[data-list][data-i], .card[data-act=artist], .card[data-act=album]' : /^artist\//.test(at) ? '.card[data-act=artist]' : '';
    return sel ? $$(sel, $('#view')).map((el) => {
      const r = MH.rowTrack(el), d = el.dataset;
      return { el, it: r ? r.track : d.act === 'artist' ? { id: d.aid || '', name: d.name } : { id: d.aid, artist: el.lastElementChild.textContent } };
    }).filter((x) => x.it) : [];
  }
  const slim = ({ id, name: n, title, artist, artists }) => ({ id, name: n, title, artist, artists });

  // The cards shrink away, then the rest of their row glides into the gap.
  async function sweep(cards) {
    if (!cards.length) return;
    const lite = MH.lite(), ids = new Set(cards.map((x) => x.it.id)), els = cards.map((x) => x.el), ease = MH.EASE.emph;
    await Promise.all(els.map((el) => el.animate([{ opacity: 1 }, lite ? { opacity: 0 } : { opacity: 0, transform: 'scale(.9)' }], { duration: 200, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => 0)));
    const boxes = new Set(els.map((el) => el.parentElement).filter(Boolean)), rest = lite ? [] : [...boxes].flatMap((b) => [...b.children]).filter((el) => !els.includes(el));
    const from = rest.map((el) => el.getBoundingClientRect());
    els.forEach((el) => el.remove());
    // Play all and "play from here" use these lists: the hidden songs leave them too, and the cards keep pointing at their own song.
    MH.lists.forEach((l, lid) => {
      const to = []; let n = 0; l.forEach((t) => { to.push(n); if (!ids.has(t.id)) n++; });
      if (n === l.length) return;
      $$(`[data-list="${lid}"][data-i]`).forEach((el) => { el.dataset.i = to[+el.dataset.i]; });
      l.splice(0, l.length, ...l.filter((t) => !ids.has(t.id)));
    });
    boxes.forEach((b) => { if (!b.children.length) (b.closest('.sec') || b).remove(); else if (b.classList.contains('car')) MH.carState(b); });
    rest.forEach((el, i) => {
      const a = from[i], b = el.getBoundingClientRect(), x = a.left - b.left, y = a.top - b.top;
      if ((x || y) && b.width && b.left < innerWidth && b.right > 0 && b.top < innerHeight && b.bottom > 0) el.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 340, easing: ease });
    });
  }

  async function hide(kind, item) {
    const cards = onScreen(), q0 = P.queue.slice(), i0 = P.index, cur = P.cur;
    const j = await call('add', { kind, item, among: [...cards.map((x) => x.it), ...q0].map(slim) });
    if (!j.success) return MH.toast(j.error || 'Could not hide this', 'err');
    list[kind].set(j.entry.key, j.entry);
    const hit = new Set(j.hit), inQ = (i) => hit.has(cards.length + i), drop = new Set(q0.filter((t, i) => i > i0 && waiting(t) && inQ(i)));
    sweep(cards.filter((_, i) => hit.has(i)));
    P.queue = P.queue.filter((t) => t === P.cur || !drop.has(t)); P.repick(true); MH.emit('queue');
    // a song you picked keeps playing when only its artist is hidden
    const skip = cur && P.cur === cur && (kind === 'songs' ? cur.id === item.id : waiting(cur) && inQ(i0)), was = P.playing, pos = P.needsLoad ? P.pendingSeek : MH.audio.currentTime;
    if (skip) { await P.next(); if (!was) P.pause(); }
    const now = P.cur, n = P.queue.length;
    MH.getHome(true).catch(() => {});
    MH.toast(`${kind === 'songs' ? `"${name(j.entry)}"` : name(j.entry)} won't be suggested again`, '', { action: { label: 'Undo', fn: async () => {
      if (!await again(kind, j.entry.key)) return;
      if (P.cur !== now || P.queue.length !== n) return;   // the queue moved on: leave it alone
      if (skip && now !== cur) { P.queue = q0; await P.load(i0, { seek: pos }); if (!was) P.pause(); } else if (drop.size) { P.queue = q0; P.index = Math.max(0, q0.indexOf(now)); MH.emit('queue'); }
    } } });
  }
  async function again(kind, key) {
    const j = await call('remove', { kind, key });
    if (!j.success) { MH.toast(j.error || 'Could not change this', 'err'); return false; }
    list[kind].delete(key); back(); return true;
  }
  async function back() {                                  // something may be suggested again
    P.repick(true); await MH.getHome(true).catch(() => {});
    if (/^#\/(home|new|mixes|category\/|pl\/RD|artist\/|$)/.test(location.hash || '#/')) MH.emit('route-refresh');
  }

  // ---------- menu items ----------
  const entry = (kind, on, it, off) => (on ? { label: 'Suggest again', icon: 'refresh', fn: async () => { if (await again(kind, on.key)) MH.toast(`${kind === 'songs' ? `"${name(on)}"` : name(on)} can be suggested again`); } } : { label: off, icon: 'hide', fn: () => hide(kind, it) });
  const songItem = (t) => entry('songs', list.songs.get(t.id), t, 'Not interested');
  const artistItem = (a) => entry('artists', [...list.artists.values()].find((x) => (a.id && x.id === a.id) || x.name.toLowerCase() === a.name.toLowerCase()), a, "Don't recommend this artist");
  A.armore = (el) => MH.menu([{ head: el.dataset.name }, artistItem({ id: el.dataset.aid, name: el.dataset.name, thumbnail: el.dataset.cover })], 0, 0, el);
  document.addEventListener('contextmenu', (e) => {
    const c = e.target.closest('.card[data-act=artist]'); if (!c) return;
    const im = $('img', c); e.preventDefault();
    MH.menu([{ label: 'Go to artist', icon: 'mic', fn: () => A.artist(c) }, artistItem({ id: c.dataset.aid || '', name: c.dataset.name, thumbnail: im ? im.src : '' })], e.clientX, e.clientY);
  });

  // ---------- Settings, Content, Hidden ----------
  const day = (at) => new Date(at * 1000).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
  const row = (kind, x) => `<div class="srow hid-row" data-kind="${kind}" data-key="${esc(x.key)}">${x.thumbnail ? MH.img(x.thumbnail, 96, kind === 'artists' ? 'round' : '') : `<div class="cv ph ${kind === 'artists' ? 'round' : ''}">${ic(kind === 'artists' ? 'mic' : 'note')}</div>`}
    <div class="srow-t"><b>${esc(name(x))}</b><span>${esc([x.artist, 'Hidden ' + day(x.at)].filter(Boolean).join(' \u2022 '))}</span></div><div class="srow-c"><button class="btn" data-again aria-label="Show ${esc(name(x))} again">Show again</button></div></div>`;
  const draw = (box) => {
    const part = (kind, title) => (list[kind].size ? `<div class="sgroup-l">${title} (${list[kind].size})</div><div class="slist">${[...list[kind].values()].sort((a, b) => b.at - a.at).map((x) => row(kind, x)).join('')}</div>` : '');
    box.innerHTML = list.songs.size + list.artists.size
      ? `<div class="hid-top"><p class="snote">MuHae no longer suggests these. They are still in Search, your playlists and Liked Music. This list stays on this PC.</p><button class="btn" data-again-all>Show all again</button></div>${part('songs', 'Songs')}${part('artists', 'Artists')}`
      : MH.ui.empty('hide', 'Nothing is hidden', 'Choose "Not interested" in a song\u2019s menu, or "Don\u2019t recommend this artist" on an artist, and it shows up here.');
  };
  const bind = async (root) => {
    const box = $('#hidBox', root);
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-again]');
      if (b) {
        const r = b.closest('.hid-row'), x = list[r.dataset.kind].get(r.dataset.key); b.disabled = true;
        if (!await again(r.dataset.kind, r.dataset.key)) { b.disabled = false; return; }
        MH.toast(`${r.dataset.kind === 'songs' ? `"${name(x)}"` : name(x)} can be suggested again`);
        await r.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: MH.lite() ? 'none' : 'translateX(28px)' }], { duration: 180, easing: 'ease-in-out', fill: 'forwards' }).finished.catch(() => 0);
        MH.flip(box, '.hid-row', () => draw(box), (el) => el.dataset.kind + el.dataset.key);
      } else if (e.target.closest('[data-again-all]')) {
        if (!await MH.confirm('Show all hidden songs and artists again?', 'Show all')) return;
        const j = await call('clear', {}); if (!j.success) return MH.toast(j.error || 'Could not change this', 'err');
        list.songs.clear(); list.artists.clear(); draw(box); back(); MH.toast('Everything can be suggested again');
      }
    });
    try { await load(); draw(box); } catch (e) { box.innerHTML = MH.ui.errorState(e.message); }
  };
  MH.hidden = { songItem, artistItem, bind, html: () => '<div id="hidBox"></div>' };
  document.addEventListener('DOMContentLoaded', () => load().catch(() => {}));   // the menus show "Suggest again" for what is hidden
})();
