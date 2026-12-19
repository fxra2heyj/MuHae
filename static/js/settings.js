/* settings.js - settings slide-over: audio quality, Visual penuh, Integrations (Google, Discord RPC). */
(function () {
  'use strict';
  const MH = window.MH, esc = MH.esc, ic = MH.ic, S = MH.settings, $ = MH.$;
  const drawer = $('#settings'), scrim = $('#setScrim');
  let pollTimer = 0, rpcTimer = 0, lastFocus = null;

  const QUALITIES = [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['lossless', 'Lossless']];
  const sw = (id, on, label) => `<button class="switch ${on ? 'on' : ''}" id="${id}" role="switch" aria-checked="${on}" aria-label="${esc(label)}"><i></i></button>`;

  function shell() {
    drawer.innerHTML = `
      <header class="dr-h"><h2>Settings</h2><button class="ib" id="setClose" aria-label="Close settings">${ic('close')}</button></header>
      <div class="dr-b">
        <section class="set"><h3>Playback</h3>
          <div class="set-row"><div><b>Audio quality</b><span>Applies to the next song you play.</span></div>
            <div class="seg" id="qualSeg" role="radiogroup" aria-label="Audio quality">${QUALITIES.map(([v, l]) => `<button role="radio" data-q="${v}" aria-checked="${S.quality === v}">${l}</button>`).join('')}</div></div>
        </section>
        <section class="set"><h3>Appearance</h3>
          <div class="set-row"><div><b>Full Visual</b><span>Blur, background and morph animations. Turn off for a lighter UI.</span></div>${sw('fxSw', S.fx, 'Full Visual')}</div>
        </section>
        <section class="set"><h3>Integrations</h3>
          <div class="int" id="gCard"></div>
          <div class="int" id="dCard"></div>
        </section>
      </div>`;
    $('#setClose').addEventListener('click', close);
    $('#qualSeg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]'); if (!b) return;
      S.quality = b.dataset.q; MH.saveSettings();
      MH.$$('#qualSeg button').forEach((x) => x.setAttribute('aria-checked', x === b));
    });
    $('#fxSw').addEventListener('click', (e) => {
      S.fx = !S.fx; MH.saveSettings(); MH.applyFx();
      e.currentTarget.classList.toggle('on', S.fx); e.currentTarget.setAttribute('aria-checked', S.fx);
    });
    renderGoogle(); renderRpc(); pollRpc();
  }

  // ---- Google ----
  async function renderGoogle(msg = '') {
    const box = $('#gCard'); if (!box) return;
    const j = await MH.api('/api/muhae/google/status').catch(() => null);
    const st = (j && j.status) || { logged_in: false };
    MH.pls.status = st; MH.renderSidebar();
    const user = st.user && (typeof st.user === 'string' ? st.user : st.user.name || st.user.email || '');
    box.innerHTML = `<div class="int-h">${ic('google')}<div><b>Google / YouTube Music</b><span>${st.logged_in ? 'Connected' + (user ? ' as ' + esc(user) : '') : 'Not connected'}</span></div>
      ${st.logged_in ? '<button class="btn" id="gOut">Disconnect</button>' : '<button class="btn primary" id="gAuth">Authorize</button>'}</div>
      <div class="int-note" id="gMsg">${msg}</div>`;
    $('#gOut')?.addEventListener('click', async () => { await MH.api('/api/muhae/google/logout', {}); MH.toast('Google disconnected'); await MH.loadPlaylists(); renderGoogle(); });
    $('#gAuth')?.addEventListener('click', authorize);
  }

  async function authorize() {
    const w = window.open('', '_blank');               // opened at click time so the popup is not blocked
    const btn = $('#gAuth'); btn.disabled = true;
    const j = await MH.api('/api/muhae/google/oauth/start', {}).catch((e) => ({ error: e.message }));
    if (j.need_credentials) {
      if (w) w.close(); btn.disabled = false;
      $('#gMsg').innerHTML = `<p class="warn">Google credentials are missing. Add <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code> to <code>.env</code> (OAuth client type "TVs and Limited Input devices", YouTube Data API v3 enabled), then restart MuHae.</p>`;
      return;
    }
    if (!j.success || !j.url) { if (w) w.close(); btn.disabled = false; return MH.toast(j.error || 'Could not start Google login', 'err'); }
    if (w) w.location.href = j.url;
    $('#gMsg').innerHTML = `<p>Enter this code on the Google page: <b class="code">${esc(j.user_code || '')}</b> <a href="${esc(j.url)}" target="_blank" rel="noopener">Open page</a></p><p class="mut">Waiting for approval...</p>`;
    const end = Date.now() + (j.expires_in || 600) * 1000;
    clearInterval(pollTimer);
    pollTimer = setInterval(async () => {
      const p = await MH.api('/api/muhae/google/oauth/poll', {}).catch(() => ({}));
      if (p.done || p.success === true && !p.pending) { clearInterval(pollTimer); MH.toast('Google connected'); await MH.loadPlaylists(); renderGoogle(); MH.loadLikes(); }
      else if (p.error || Date.now() > end) { clearInterval(pollTimer); renderGoogle(`<p class="warn">${esc(p.error || 'Login timed out. Try again.')}</p>`); }
    }, Math.max(2, j.interval || 5) * 1000);
  }

  // ---- Discord Rich Presence ----
  async function renderRpc() {
    const box = $('#dCard'); if (!box) return;
    const j = await MH.api('/api/muhae/rpc/status').catch(() => null), r = (j && j.rpc) || {};
    MH.rpc.enabled = !!r.enabled;
    const ui = r.user_info || {}, name = ui.global_name || ui.username || (typeof r.user === 'string' ? r.user : (r.user && r.user.username)) || '';
    const avatar = ui.avatar_url || (ui.id && ui.avatar ? `https://cdn.discordapp.com/avatars/${ui.id}/${ui.avatar}.png?size=64` : '');
    const status = !r.enabled ? 'Off' : r.connected ? 'Connected' + (name ? ' as ' + name : '') : 'Waiting for Discord...';
    box.innerHTML = `<div class="int-h">${avatar ? `<img class="av" src="${esc(avatar)}" alt="" referrerpolicy="no-referrer">` : ic('discord')}<div><b>Discord Rich Presence</b><span>${esc(status)}</span></div>${sw('rpcSw', r.enabled, 'Discord Rich Presence')}</div>
      <div class="int-note"><span class="mut">Shows what you are listening to on your Discord profile.</span></div>`;
    $('#rpcSw').addEventListener('click', async () => {
      const on = !MH.rpc.enabled;
      const t = await MH.api('/api/muhae/rpc/toggle', { enabled: on }).catch(() => null);
      MH.rpc.enabled = on; renderRpc();
      if (on && MH.player.cur) MH.audio.dispatchEvent(new Event('seeked'));
      if (!t) MH.toast('Could not reach Discord RPC', 'err');
    });
  }
  const pollRpc = () => { clearInterval(rpcTimer); rpcTimer = setInterval(() => { if (!drawer.hidden && !document.activeElement.closest('#rpcSw')) renderRpc(); }, 6000); };

  // ---- open / close ----
  MH.openSettings = () => {
    if (!drawer.hidden) return;
    lastFocus = document.activeElement; MH.closeMenu && MH.closeMenu();
    shell(); drawer.hidden = false; scrim.hidden = false;
    requestAnimationFrame(() => { drawer.classList.add('open'); scrim.classList.add('open'); });
    $('#setClose').focus();
  };
  function close() {
    drawer.classList.remove('open'); scrim.classList.remove('open'); clearInterval(rpcTimer); clearInterval(pollTimer);
    setTimeout(() => { drawer.hidden = true; scrim.hidden = true; }, 260);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden && !MH.$('.menu,.modal')) close(); });
  MH.initIntegrations = async () => { const j = await MH.api('/api/muhae/rpc/status').catch(() => null); MH.rpc.enabled = !!(j && j.rpc && j.rpc.enabled); };
})();
