// Settings > Account & Integrations: Spotify import and scrobbling. Also counts what was really played, for scrobbles.
(function () {
  'use strict';
  const MH = window.MH, $ = MH.$, esc = MH.esc, ic = MH.ic;
  const SUPPORT_URL = 'https://sociabuzz.com/fxra_heyj/tribe';
  const native = (fn) => { const a = window.pywebview && window.pywebview.api; return a && a[fn] ? a[fn] : null; };
  const post = (path, body = {}) => MH.api('/api/muhae/' + path, body).catch((e) => ({ success: false, error: e.message }));
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const chip = (c, t) => `<span class="stc ${c}"><i></i>${t}</span>`;
  // `ok` runs when the main button is pressed; the dialog stays open when it returns false.
  const dialog = (title, body, okLabel, ok) => {
    const p = MH.modal(`<h3>${esc(title)}</h3>${body}<div class="modal-act"><button class="btn" data-v="">Cancel</button><button class="btn primary" data-v="ok">${esc(okLabel)}</button></div>`), o = MH._modal;
    o.classList.add('cn-modal');
    o.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-v]'); if (!b) return;
      if (!b.dataset.v) return o.done(null);
      b.disabled = true; const r = ok ? await ok(o) : true; b.disabled = false;
      if (r !== false) o.done(r);
    });
    return p;
  };

  // ---- Spotify ----
  let sp = null, spTimer = 0, spBusy = '';
  const LIKED = { uri: 'liked', name: 'Liked Songs', owner: 'Saved as "Liked on Spotify"', image: '' };
  const running = () => !!sp && sp.job.state === 'running';
  const spLoad = async () => { sp = await MH.api('/api/muhae/spotify/status').catch(() => sp); spDraw(); if (running()) spPoll(); };
  const spPoll = () => { clearTimeout(spTimer); spTimer = setTimeout(async () => {      // only while an import runs
    sp = await MH.api('/api/muhae/spotify/status').catch(() => sp);
    spDraw();
    if (running()) return spPoll();
    const ok = sp.job.lists.filter((l) => l.state === 'done');
    if (sp.job.error) MH.toast(sp.job.error, 'err'); else if (ok.length) MH.toast(`Imported ${plural(ok.length, 'playlist')} from Spotify`);
    if (ok.length) { await MH.loadPlaylists(); MH.renderSidebar(); }
  }, 1000); };
  const spStart = async (path, body) => {
    const j = await post(path, body);
    if (!j.success) return MH.toast(j.error || 'Could not start the import', 'err');
    sp = j; spDraw(); spPoll();
    const r = await native('spotify_read')(j.uris).catch((e) => ({ success: false, error: e.message }));
    if (!r.success && running() && !sp.job.error) { await post('spotify/cancel'); MH.toast(r.error, 'err'); }
  };
  const spConnect = async (ask = true) => {
    if (ask && !await dialog('Connect Spotify', `<p class="cn-p">Spotify's own sign-in page opens in a new window. MuHae only reads the names and songs of your playlists and Liked Songs. It never sees your password and changes nothing.</p>
      <p class="cn-p">The songs are then looked up on YouTube Music and play from there.</p><p class="cn-p mut">This is not an official Spotify feature, and Spotify's terms do not allow reading playlists this way. Use it only for your own account, at your own risk.</p>`, 'Continue')) return;
    spBusy = ask ? 'Waiting for sign-in...' : 'Reading your playlists...'; spDraw();
    const r = await native('spotify_connect')().catch((e) => ({ success: false, error: e.message }));
    spBusy = ''; await spLoad();
    r.success ? spChoose() : MH.toast(r.error || 'Spotify was not connected', 'err');
  };
  const spChoose = async () => {
    const all = [LIKED, ...sp.account.lists], on = new Set();
    const row = (l, i) => `<button type="button" class="cn-row" role="checkbox" aria-checked="false" data-i="${i}">${l.image ? MH.img(l.image, 40) : `<span class="cn-cv">${ic(i ? 'playlist' : 'heart')}</span>`}<span class="cn-t"><b>${esc(l.name)}</b><span>${esc(l.owner)}</span></span><span class="cn-ck">${ic('check')}</span></button>`;
    const p = dialog('Import from Spotify', `<p class="cn-p">Each one becomes a playlist on this PC. Importing it again updates that playlist.</p><div class="cn-all"><span>${plural(all.length, 'playlist')}</span><button type="button" class="btn ghost" data-all>Select all</button></div><div class="cn-list">${all.map(row).join('')}</div>`, 'Import', () => {
      if (!on.size) { MH.toast('Choose a playlist first'); return false; }
      return [...on].sort((a, b) => a - b).map((i) => all[i]);
    }), o = MH._modal, rows = MH.$$('.cn-row', o), ok = $('[data-v=ok]', o);
    const set = (i, v) => { v ? on.add(i) : on.delete(i); rows[i].setAttribute('aria-checked', v); ok.textContent = on.size ? `Import ${on.size}` : 'Import'; $('[data-all]', o).textContent = on.size === all.length ? 'Select none' : 'Select all'; };
    o.addEventListener('click', (e) => {
      const b = e.target.closest('.cn-row'); if (b) set(+b.dataset.i, !on.has(+b.dataset.i));
      if (e.target.closest('[data-all]')) { const v = on.size !== all.length; all.forEach((_, i) => set(i, v)); }
    });
    const lists = await p; if (lists) spStart('spotify/import', { lists });
  };
  const spLink = async () => { const link = await MH.prompt('Import a public playlist', 'https://open.spotify.com/playlist/...', '', 'Import'); if (link) spStart('spotify/link', { link }); };
  const spOut = async () => {
    if (!await MH.confirm('Disconnect Spotify? Playlists you imported stay on this PC.', 'Disconnect')) return;
    const r = await native('spotify_forget')().catch((e) => ({ success: false, error: e.message }));      // the window's sign-in first: the card keeps offering Disconnect when that fails
    if (!r.success) return MH.toast(r.error, 'err');
    await post('spotify/disconnect'); MH.toast('Spotify disconnected'); spLoad();
  };
  const spProgress = (job) => {
    const L = job.lists, cur = ['matching', 'reading', 'waiting'].map((s) => L.find((l) => l.state === s)).find(Boolean) || L[L.length - 1], m = cur.state === 'matching', songs = (l) => Math.max(1, l.total - l.other);
    const pct = Math.min(100, L.reduce((a, l) => a + (l.state === 'done' ? 1 : (l.total ? l.read / l.total * .3 : 0) + (l.state === 'matching' ? l.done / songs(l) * .7 : 0)), 0) / L.length * 100);
    const count = m ? `, ${cur.done} of ${songs(cur)}` : cur.total ? `, ${cur.read} of ${cur.total}` : '';
    return `<p role="status">${job.note && !m ? esc(job.note) : `${m ? 'Finding songs on YouTube Music' : 'Reading from Spotify'}: ${esc(cur.name || 'playlist')}${L.length > 1 ? ` (${L.indexOf(cur) + 1} of ${L.length})` : ''}${count}`}</p><div class="up-bar" role="progressbar" aria-label="Import" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct.toFixed(1)}%"></i></div>`;
  };
  const spResult = (job) => (job.error ? `<p class="warn">${esc(job.error)}</p>` : '') + job.lists.filter((l) => l.state === 'done').map((l) => `<div class="cn-res"><div class="cn-t"><b>${esc(l.name)}</b><span>${l.found} of ${l.found + l.missing.length} found${l.other ? `, ${plural(l.other, 'item')} skipped (podcasts, local files or unavailable)` : ''}</span></div>${l.id ? `<a class="btn" href="#/pl/${encodeURIComponent(l.id)}">Open</a>` : ''}</div>
    ${l.missing.length ? `<details class="cn-miss"><summary>${plural(l.missing.length, 'song')} not found${ic('right', 'chev')}</summary><ul>${l.missing.map((t) => `<li>${esc(t.title)} <span>${esc(t.artist)}</span></li>`).join('')}</ul></details>` : ''}`).join('');
  function spDraw() {
    const box = $('#spCard'); if (!box) return;
    const on = sp && sp.connected, job = sp ? sp.job : { state: 'idle', lists: [] }, can = !!native('spotify_connect');
    const sub = !can ? 'Available in the MuHae desktop app.' : on ? (sp.account.user ? 'Signed in as ' + esc(sp.account.user) + '. ' : '') + plural(sp.account.lists.length, 'playlist') : 'Copy your playlists and Liked Songs to this PC.';
    const btns = !can ? '' : running() ? '<button class="btn" data-sp="stop">Cancel</button>' : spBusy ? `<button class="btn" disabled>${spBusy}</button>`
      : on ? `<button class="btn primary" data-sp="choose">Import</button><button class="btn" data-sp="more" aria-label="More Spotify options">${ic('more')}</button>` : '<button class="btn" data-sp="link">Use a link</button><button class="btn primary" data-sp="connect">Connect</button>';
    const head = `${ic('spotify')}<div><b>Spotify ${on ? chip('ok', 'Connected') : chip('off', 'Not connected')}</b><span>${sub}</span></div>${btns}`, note = running() ? spProgress(job) : spResult(job);
    if (box._h !== head) { box.innerHTML = `<div class="int-h">${head}</div><div class="int-note"></div>`; box._h = head; box._n = ''; }
    if (box._n !== note) { $('.int-note', box).innerHTML = note; box._n = note; }
  }
  const spClick = (e) => {
    const b = e.target.closest('[data-sp]'); if (!b) return;
    if (b.dataset.sp === 'more') return MH.menu([{ label: 'Use a link', icon: 'plus', fn: spLink }, { label: 'Refresh my playlists', icon: 'refresh', fn: () => spConnect(false) }, 'sep', { label: 'Disconnect', icon: 'close', danger: true, fn: spOut }], 0, 0, b, 'Spotify');
    ({ connect: () => spConnect(), choose: spChoose, link: spLink, stop: () => { b.disabled = true; post('spotify/cancel'); } })[b.dataset.sp]();
  };

  // ---- scrobbling: ListenBrainz ----
  let lb = null, told = false;
  const lbSet = (j) => {
    if (j && j.success && 'connected' in j) lb = j;
    if (lb && lb.problem && !told && !$('#lbCard')) { told = true; MH.toast(lb.problem, 'err', { action: { label: 'Open', fn: () => { location.hash = '#/settings/account'; } } }); }
    if (lb && !lb.problem) told = false;
    lbDraw();
  };
  const lbLoad = async () => lbSet(await MH.api('/api/muhae/listenbrainz/status').catch(() => null));
  const lbConnect = async () => {
    const p = dialog('Connect ListenBrainz', `<p class="cn-p">ListenBrainz is a free, open service that keeps a history of the songs you play.</p><p class="cn-p">Open <a href="https://listenbrainz.org/settings/" target="_blank" rel="noopener">your ListenBrainz settings</a>, copy your user token and paste it here. It is kept encrypted on this PC.</p>
      <input class="field" type="password" maxlength="40" placeholder="User token" aria-label="User token" autocomplete="off" spellcheck="false"><p class="cn-err" role="alert"></p>`, 'Connect', async (o) => {
      const j = await post('listenbrainz/connect', { token: $('input', o).value.trim() });
      if (!j.success) { $('.cn-err', o).textContent = j.error; return false; }
      lbSet(j); return true;
    }), o = MH._modal;
    $('input', o).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('[data-v=ok]', o).click(); });
    if (await p) MH.toast('ListenBrainz connected');
  };
  const lbOut = async () => {
    if (!await MH.confirm('Disconnect ListenBrainz? MuHae forgets your token and plays that are still waiting.', 'Disconnect')) return;
    const j = await post('listenbrainz/disconnect'); lbSet(j); MH.toast(j.success ? 'ListenBrainz disconnected' : 'Could not disconnect. Try again.', j.success ? '' : 'err');
  };
  function lbDraw() {
    const box = $('#lbCard'); if (!box) return;
    const on = lb && lb.connected, bad = on && lb.problem;
    const sub = !on ? 'Save the songs you play to your ListenBrainz profile.' : bad ? `<span class="warn">${esc(lb.problem)}</span>` : 'Signed in as ' + esc(lb.user) + (lb.waiting ? `. ${plural(lb.waiting, 'play')} waiting to be sent` : '');
    const btns = !on ? '<button class="btn primary" data-lb="in">Connect</button>' : `${bad ? '<button class="btn primary" data-lb="in">Reconnect</button>' : ''}<button class="btn" data-lb="out">Disconnect</button>`;
    const card = (icon, title, text, end) => `<div class="srow sblock"><div class="int"><div class="int-h">${ic(icon)}<div><b>${title}</b><span>${text}</span></div>${end}</div></div></div>`;
    const html = card('scrobble', `ListenBrainz ${!on ? chip('off', 'Not connected') : bad ? chip('warn', 'Needs attention') : chip('ok', 'Connected')}`, sub, btns)
      + (on ? `<div class="srow cn-sub"><div class="srow-t"><b>Scrobble what I play</b><span>A song counts after half of it, or 4 minutes. Plays without a connection are sent later.</span></div><div class="srow-c"><button class="switch ${lb.scrobble ? 'on' : ''}" data-lb="set" role="switch" aria-checked="${!!lb.scrobble}" aria-label="Scrobble what I play"><i></i></button></div></div>` : '')
      + card('lastfm', 'Last.fm', 'Coming soon. Last.fm now requires a paid Pro subscription for its API. Your support helps cover it.', `<a class="btn" href="${SUPPORT_URL}" target="_blank" rel="noopener">${ic('heart')}Support</a>`);
    if (box._h !== html) { box.innerHTML = html; box._h = html; }
  }
  const lbClick = async (e) => {
    const b = e.target.closest('[data-lb]'); if (!b) return;
    if (b.dataset.lb !== 'set') return b.dataset.lb === 'in' ? lbConnect() : lbOut();
    const v = !b.classList.contains('on'), show = (x) => { b.classList.toggle('on', x); b.setAttribute('aria-checked', x); };
    show(v);
    const j = await post('listenbrainz/set', { scrobble: v });
    if (!j.success) { show(!v); return MH.toast('Could not change that setting', 'err'); }
    lb = j;
  };

  // ---- what was really played ----
  // Adds up the seconds the song moved forward at playing speed: pauses, seeks and skips add nothing.
  MH.playClock = () => ({ t: 0, pos: null, at: 0, tick(pos, now, speed) {
    const d = this.pos == null ? 0 : pos - this.pos;
    if (d > 0 && d <= (now - this.at) / 1000 * speed + 0.5) this.t += d;
    this.pos = pos; this.at = now; return this.t;
  } });
  let c = MH.playClock(), from = 0, hinted = false, sent = false;
  const fresh = () => { c = MH.playClock(); from = 0; hinted = sent = false; };
  MH.on('track', fresh);
  MH.audio.addEventListener('ended', () => { if (MH.player.repeat === 'one') fresh(); });      // the same song again is another play
  MH.on('state', () => { c.pos = null; });
  MH.on('time', () => {
    const P = MH.player;
    if (sent || !lb || !lb.connected || !lb.scrobble || !P.cur || MH.audio.paused || (window.MHRecovery && MHRecovery.safe)) return;
    const t = c.tick(MH.audio.currentTime, performance.now(), P.speed || 1), dur = isFinite(MH.audio.duration) && MH.audio.duration > 0 ? MH.audio.duration : P.cur.duration || 0;
    if (!from) from = Date.now() / 1000;
    if (!hinted && t >= 3) { hinted = true; post('listenbrainz/playing', { track: P.cur, duration: dur }).then(lbSet); }
    if (dur > 30 && t >= Math.min(dur / 2, 240)) { sent = true; post('listenbrainz/scrobble', { track: P.cur, started: from, played: t, duration: dur }).then(lbSet); }
  });
  setTimeout(lbLoad, 4000);
  window.addEventListener('pywebviewready', spDraw);      // the buttons need the desktop shell, which can arrive after the page is drawn

  MH.connect = { mount() {
    $('#spCard').addEventListener('click', spClick); $('#lbCard').addEventListener('click', lbClick);
    spDraw(); lbDraw(); spLoad(); lbLoad();
  } };
})();
