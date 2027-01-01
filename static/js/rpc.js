// Settings > Discord Rich Presence editor: live Discord-style preview + persisted options (server renders the preview, so UI and presence agree).
(function () {
  'use strict';
  const MH = window.MH, esc = MH.esc, ic = MH.ic, $ = MH.$;
  const PH = [['title', 'Song title'], ['artist', 'Artist'], ['album', 'Album'], ['duration', 'Total length'], ['position', 'Current time'], ['app', 'App name']];
  const SAMPLE = { id: 'sample', title: 'Blinding Lights', artist: 'The Weeknd', album: 'After Hours', duration: 200, thumbnail: '' };
  const TYPES = [['listening', 'Listening to'], ['playing', 'Playing'], ['watching', 'Watching'], ['competing', 'Competing in']];
  const BTN_PRESETS = [['Listen on YouTube Music', '{music_url}'], ['Listen on Spotify', '{spotify_url}'], ['Watch on YouTube', '{video_url}'], ['Search on YouTube Music', '{search_url}'], ['Get MuHae Free', 'https://fxra2heyj.github.io/MuHae/']];
  const PRESETS = [['default', 'Default'], ['minimal', 'Minimal'], ['lyrics', 'Lyrics'], ['compact', 'Compact']];
  const LYRIC_EVERY = 15000;
  let cfg = {}, st = {}, root = null, act = {}, actAt = 0, pend = {}, saveT = 0, prevT = 0, tick = 0, poll = 0;
  const pv = { playing: true, pos: 42 };

  // Current synced lyric line (used for the preview and for "lyrics as status").
  MH.rpcLyric = () => {
    const L = MH.lyrics, P = MH.player;
    if (!L || !P.cur || L.id !== P.cur.id || L.sync === 'plain') return '';
    const t = MH.audio.currentTime, it = (L.items || []).find((x) => x.type === 'line' && t >= x.s && t < x.e);
    return it ? it.text : '';
  };
  const track = () => { const c = MH.player.cur; return c ? { id: c.id, title: c.title, artist: c.artist, album: c.album || '', thumbnail: c.thumbnail || '', duration: MH.audio.duration || c.duration || 200 } : SAMPLE; };
  const sw = (k, on, label) => `<button class="switch ${on ? 'on' : ''}" data-rk="${k}" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}"><i></i></button>`;
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const sel = (k, list, label) => `<select class="sel" data-s="${k}" aria-label="${esc(label)}">${opts(list, cfg[k])}</select>`;
  const row = (title, sum, ctl) => `<div class="srow"><div class="srow-t"><b>${title}</b><span>${sum}</span></div><div class="srow-c">${ctl}</div></div>`;
  const group = (label, body) => `<div class="sgroup-l">${label}</div><div class="slist">${body}</div>`;
  const chips = () => `<div class="rp-chips" aria-label="Insert placeholder">${PH.map(([p, l]) => `<button type="button" class="rp-chip" data-ins="${p}" title="${l}">{${p}}</button>`).join('')}</div>`;
  const tpl = (k, title, sum, max = 128) => `<div class="srow col"><div class="rp-lab"><div class="srow-t"><b>${title}</b><span>${sum}</span></div><span class="rp-cnt" data-cnt="${k}"></span></div><input class="field" data-t="${k}" maxlength="${max}" value="${esc(cfg[k])}" spellcheck="false" autocomplete="off" aria-label="${esc(title)}">${chips()}</div>`;
  const urlRow = (k, title) => `<div class="srow col" data-vis="${k}"><div class="srow-t"><b>${title}</b><span>Public https:// image link. Discord fetches it through its own proxy.</span></div><input class="field" data-u="${k}" value="${esc(cfg[k])}" placeholder="https://example.com/image.png" spellcheck="false" autocomplete="off" aria-label="${esc(title)}"><span class="rp-err" hidden>Must be a valid https:// link.</span></div>`;
  const btnRow = (i) => { const b = cfg.buttons[i]; return `<div class="srow col" data-b="${i}"><div class="rp-lab"><div class="srow-t"><b>Button ${i + 1}</b><span>${i ? 'Optional second button.' : 'Shown under your activity.'}</span></div>${sw('b' + i, b.enabled, 'Button ' + (i + 1))}</div>
    <div class="rp-lab"><input class="field" data-bl maxlength="32" value="${esc(b.label)}" placeholder="Label" aria-label="Button ${i + 1} label"><span class="rp-cnt" data-bc></span></div>
    <input class="field" data-bu value="${esc(b.url)}" placeholder="https://... or {music_url}" spellcheck="false" aria-label="Button ${i + 1} link"><span class="rp-err" hidden>Use an https:// link or {video_url}, {music_url}, {spotify_url}, {search_url}.</span>
    <div class="rp-chips">${BTN_PRESETS.map(([l, u], n) => `<button type="button" class="rp-chip wide" data-bp="${n}">${esc(l)}</button>`).join('')}</div></div>`; };

  function layout() {
    root.innerHTML = `<div class="rp-grid"><div class="rp-main">
      ${group('Status', `<div class="srow"><span class="tile t-indigo">${ic('discord')}</span><div class="srow-t"><b>Show on my Discord profile</b><span id="rpSt"></span></div><div class="srow-c">${sw('enabled', cfg.enabled, 'Discord Rich Presence')}</div></div>
        <div class="srow col rp-pre"><div class="srow-t"><b>Presets</b><span>Start from a look, then fine-tune below.</span></div><div class="rp-lab"><div class="seg" role="group" aria-label="Presets">${PRESETS.map(([v, l]) => `<button type="button" data-preset="${v}">${l}</button>`).join('')}</div><button class="btn ghost" id="rpReset">Reset all</button></div></div>`)}
      ${group('Activity', row('Activity type', 'The verb Discord shows before the name.', sel('activity_type', TYPES, 'Activity type')) +
        row('Name', 'Shown after the verb, e.g. "Listening to MuHae".', sel('name_mode', [['app', 'MuHae'], ['title', 'Song title'], ['artist', 'Artist'], ['custom', 'Custom']], 'Name')) +
        `<div class="srow col" data-vis="name_custom"><div class="rp-lab"><div class="srow-t"><b>Custom name</b></div><span class="rp-cnt" data-cnt="name_custom"></span></div><input class="field" data-t="name_custom" maxlength="32" value="${esc(cfg.name_custom)}" aria-label="Custom name"></div>`)}
      ${group('Text', tpl('details', 'Details', 'First line under the name.') + tpl('state', 'State', 'Second line.') +
        row('Show the current lyric line as State', `Needs synced lyrics. Discord limits updates to about one every ${st.lyric_min_interval || 15} seconds, so the line may lag behind the song.`, sw('lyrics_state', cfg.lyrics_state, 'Lyrics as state')))}
      ${group('Images', row('Large image', 'Shown on the left of the activity.', sel('large_image', [['cover', 'Album cover'], ['app', 'App logo'], ['custom', 'Custom URL']], 'Large image')) + urlRow('large_custom', 'Large image URL') +
        tpl('large_text', 'Large image hover text', 'Shown when someone hovers the large image.') +
        row('Small image', 'The little badge on the large image.', sel('small_image', [['none', 'None'], ['app', 'App logo'], ['state', 'Play / Pause icon'], ['custom', 'Custom URL']], 'Small image')) + urlRow('small_custom', 'Small image URL') +
        tpl('small_text', 'Small image hover text', 'Shown when someone hovers the badge.'))}
      ${group('Time', row('Timestamps', 'The progress bar needs a known song length.', sel('timestamps', [['bar', 'Progress bar'], ['elapsed', 'Elapsed time only'], ['none', 'Hide']], 'Timestamps')))}
      ${group('Buttons', btnRow(0) + btnRow(1) + '<div class="srow rp-note"><span>Discord allows up to 2 buttons. Your own Discord does not show them to you, others do. Listen on Spotify opens the same song there: MuHae looks it up by title and artist on ListenBrainz. Songs Spotify does not have get a YouTube Music button.</span></div>')}
      ${group('Behavior', row('Hide when paused', 'On: your status clears on pause. Off: it shows "Paused".', sw('hide_when_paused', cfg.hide_when_paused, 'Hide when paused')) +
        row('Show when the window is hidden to tray', 'Off: your status clears while MuHae is only in the tray.', sw('show_in_tray', cfg.show_in_tray, 'Show when hidden to tray')) +
        '<div class="srow rp-note"><span>Hiding when your Discord status is Invisible or Do Not Disturb is not possible: Discord does not expose that to apps.</span></div>')}
    </div><aside class="rp-pv"><div class="rp-pvh"><b>Live preview</b><div class="seg" role="group" aria-label="Preview state"><button type="button" data-pvs="1" aria-checked="true" role="radio">Playing</button><button type="button" data-pvs="0" aria-checked="false" role="radio">Paused</button></div></div>
      <div id="rpCard"></div><p class="rp-hint">Preview uses the song you are playing, or a sample. It is rendered by the same code that sends your status.</p></aside></div>`;
    sync();
  }

  function statusChip(s = st) {
    const on = s.enabled, c = !on ? ['off', 'Off'] : s.connected ? ['ok', 'Connected' + (s.user ? ' as ' + (s.user_info && s.user_info.global_name || s.user) : '')] : s.reconnecting ? ['warn', 'Reconnecting'] : ['off', 'Not connected'];
    return `<span class="stc ${c[0]}"><i></i>${esc(c[1])}</span>`;
  }
  MH.rpcChip = statusChip;
  function sync() {   // refresh counters, visibility, status
    if (!root) return;
    root.querySelectorAll('[data-t]').forEach((i) => { const c = root.querySelector(`[data-cnt="${i.dataset.t}"]`); if (c) { c.textContent = i.value.length + '/' + i.maxLength; c.classList.toggle('full', i.value.length >= i.maxLength); } });
    root.querySelectorAll('[data-b]').forEach((r) => { const i = +r.dataset.b, b = cfg.buttons[i]; r.querySelector('[data-bc]').textContent = b.label.length + '/32'; const ok = !b.url || /^(https:\/\/|http:\/\/|\{)/.test(b.url); r.querySelector('.rp-err').hidden = ok; r.querySelector('[data-bu]').classList.toggle('bad', !ok); });
    const vis = { name_custom: cfg.name_mode === 'custom', large_custom: cfg.large_image === 'custom', small_custom: cfg.small_image === 'custom' };
    root.querySelectorAll('[data-vis]').forEach((r) => { r.hidden = !vis[r.dataset.vis]; });
    const s = $('#rpSt', root); if (s) s.innerHTML = statusChip() + (st.last_error && st.enabled ? ` <span class="rp-errtx">${esc(st.last_error)}</span>` : '');
  }

  function save(patch) {
    Object.assign(cfg, patch); Object.assign(pend, patch);
    MH.rpc.lyrics = !!cfg.lyrics_state; MH.rpc.tray = cfg.show_in_tray !== false;
    clearTimeout(saveT); saveT = setTimeout(flush, 350); schedule(); sync();
  }
  async function flush() {
    const p = pend; pend = {};
    const j = await MH.api('/api/muhae/rpc/settings', p).catch(() => null);
    if (!j || !j.success) return MH.toast('Could not save Discord settings', 'err');
    st = j.rpc || st; MH.rpc.enabled = !!st.enabled; sync();
    if (p.enabled && MH.player.cur) MH.audio.dispatchEvent(new Event('seeked'));   // push the current song right away
  }
  const schedule = () => { clearTimeout(prevT); prevT = setTimeout(preview, 120); };
  async function preview() {
    if (!root || !root.isConnected) return;
    const T = track(), j = await MH.api('/api/muhae/rpc/preview', { settings: cfg, track: T, is_playing: pv.playing, position: pv.pos, duration: T.duration, lyric: MH.rpcLyric() || 'Your current lyric line appears here' }).catch(() => null);
    if (!j || !root.isConnected) return;
    act = j.activity || {}; actAt = Date.now(); card();
  }

  function card() {
    const box = $('#rpCard', root); if (!box) return;
    if (!act.assets) { box.innerHTML = `<div class="dc-card empty">${ic('discord')}<span>${pv.playing ? 'Nothing to show with these settings.' : 'Your status is cleared while paused.'}</span></div>`; return; }
    const a = act.assets, verb = (TYPES.find((t) => t[0] === cfg.activity_type) || TYPES[0])[1];
    const img = (u, c, t) => `<img class="${c}" src="${esc(u)}" alt="" title="${esc(t || '')}" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`;
    box.innerHTML = `<div class="dc-card"><div class="dc-top">${ic('discord')}<span>${esc(verb)} <b>${esc(act.name)}</b></span></div>
      <div class="dc-row"><div class="dc-art">${a.large_image ? img(a.large_image, 'dc-lg', a.large_text) : ''}${a.small_image ? img(a.small_image, 'dc-sm', a.small_text) : ''}</div>
      <div class="dc-t">${act.details ? `<b>${esc(act.details)}</b>` : ''}${act.state ? `<span>${esc(act.state)}</span>` : ''}<div class="dc-time" id="dcTime"></div></div></div>
      ${(act.buttons || []).map((b) => `<div class="dc-btn">${esc(b.label)}</div>`).join('')}</div>`;
    progress();
  }
  function progress() {
    const el = $('#dcTime', root), ts = act.timestamps; if (!el) return;
    if (!ts) { el.innerHTML = ''; return; }
    const now = Date.now() / 1000, el0 = Math.max(0, now - ts.start);
    if (ts.end) {
      const dur = ts.end - ts.start; if (el0 > dur) { pv.pos = 0; return preview(); }
      el.innerHTML = `<div class="dc-bar"><i style="width:${Math.min(100, el0 / dur * 100)}%"></i></div><div class="dc-tt"><span>${fmt(el0)}</span><span>${fmt(dur)}</span></div>`;
    } else el.innerHTML = `<div class="dc-tt el">${ic('clock')}<span>${fmt(el0)} elapsed</span></div>`;
  }

  function bind() {
    if (root._bound) return; root._bound = true;
    root.addEventListener('click', async (e) => {
      const sw1 = e.target.closest('[data-rk]'), chip = e.target.closest('[data-ins]'), bp = e.target.closest('[data-bp]'), ps = e.target.closest('[data-preset]'), pvs = e.target.closest('[data-pvs]');
      if (sw1) {
        const k = sw1.dataset.rk, on = !sw1.classList.contains('on'); sw1.classList.toggle('on', on); sw1.setAttribute('aria-checked', on);
        if (/^b\d$/.test(k)) { cfg.buttons[+k[1]].enabled = on; save({ buttons: cfg.buttons }); } else save({ [k]: on });
      } else if (chip) {
        const inp = chip.closest('.srow').querySelector('input'), p = `{${chip.dataset.ins}}`, a = inp._c ?? inp.value.length, b = inp._e ?? a;
        if (inp.value.length + p.length > inp.maxLength) return MH.toast('Over the character limit', 'err');
        inp.value = inp.value.slice(0, a) + p + inp.value.slice(b); inp.focus(); inp.setSelectionRange(a + p.length, a + p.length); inp._c = inp._e = a + p.length; inp.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (bp) {
        const i = +bp.closest('[data-b]').dataset.b, [l, u] = BTN_PRESETS[+bp.dataset.bp], r = bp.closest('[data-b]');
        cfg.buttons[i].label = l; cfg.buttons[i].url = u; cfg.buttons[i].enabled = true; r.querySelector('[data-bl]').value = l; r.querySelector('[data-bu]').value = u;
        const s1 = r.querySelector('.switch'); s1.classList.add('on'); s1.setAttribute('aria-checked', true); save({ buttons: cfg.buttons });
      } else if (ps || e.target.closest('#rpReset')) {
        const j = await MH.api('/api/muhae/rpc/settings', ps ? { preset: ps.dataset.preset } : { reset: true }).catch(() => null);
        if (!j || !j.success) return MH.toast('Could not apply that preset', 'err');
        cfg = j.settings; st = j.rpc; pend = {}; MH.rpc.lyrics = !!cfg.lyrics_state; MH.rpc.tray = cfg.show_in_tray !== false; layout(); preview(); MH.toast(ps ? ps.textContent + ' preset applied' : 'Discord settings reset');
      } else if (pvs) {
        pv.playing = pvs.dataset.pvs === '1';
        root.querySelectorAll('[data-pvs]').forEach((b) => b.setAttribute('aria-checked', b === pvs)); preview();
      }
    });
    root.addEventListener('focusout', (e) => { if (e.target.matches('[data-t]')) { e.target._c = e.target.selectionStart; e.target._e = e.target.selectionEnd; } });
    root.addEventListener('change', (e) => { const s = e.target.dataset.s; if (s) { save({ [s]: e.target.value }); } });
    root.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.t) save({ [t.dataset.t]: t.value });
      else if (t.dataset.u) { const ok = !t.value || /^https:\/\/\S+\.\S+/.test(t.value); t.classList.toggle('bad', !ok); t.parentNode.querySelector('.rp-err').hidden = ok; if (ok) save({ [t.dataset.u]: t.value.trim() }); }
      else if (t.dataset.bl !== undefined || t.dataset.bu !== undefined) { const i = +t.closest('[data-b]').dataset.b; cfg.buttons[i][t.dataset.bl !== undefined ? 'label' : 'url'] = t.value; save({ buttons: cfg.buttons }); }
    });
  }

  MH.rpcUi = {
    async mount(el) {
      root = el; clearInterval(tick); clearInterval(poll);
      const j = await MH.api('/api/muhae/rpc/settings').catch(() => null);
      if (!j || !j.settings) { el.innerHTML = '<p class="set-empty">Could not load Discord settings. Restart MuHae and try again.</p>'; return; }
      cfg = j.settings; st = j.rpc || {}; pv.pos = MH.player.cur && MH.audio.currentTime || 42; pend = {};
      layout(); bind(); preview();
      tick = setInterval(() => { if (!root.isConnected) { clearInterval(tick); clearInterval(poll); return; } progress(); }, 1000);
      poll = setInterval(async () => { const s = await MH.api('/api/muhae/rpc/status').catch(() => null); if (s && s.rpc) { st = s.rpc; sync(); } }, 6000);
    },
  };

  // Lyrics as status: push a new line at most every 15 s (the server enforces the same limit).
  let lastLy = '', lastAt = 0;
  MH.on('time', () => {
    if (!MH.rpc.enabled || !MH.rpc.lyrics || MH.audio.paused) return;
    const ly = MH.rpcLyric(), now = Date.now();
    if (ly && ly !== lastLy && now - lastAt >= LYRIC_EVERY) { lastLy = ly; lastAt = now; MH.rpc.sync(); }
  });
  document.addEventListener('visibilitychange', () => { if (MH.rpc.enabled && MH.rpc.tray === false) MH.rpc.sync(); });
})();
