(function () {
  'use strict';
  // Recovery: safe-mode banner, "repaired" notice and Settings > Recovery. The core logic lives in recovery.js (head) and muhae_recovery.py.
  const MH = window.MH, R = window.MHRecovery || { safe: false, healed: [] }, esc = MH.esc;
  const desk = () => window.pywebview && window.pywebview.api;
  const post = (action, arg) => MH.api('/api/muhae/recovery/action', { action, arg });
  // After the action: restart the desktop shell when it must (WebView2 profile work), otherwise just reload the page.
  const finish = (j) => {
    if (!j || !j.success) return MH.toast((j && j.error) || 'That did not work. Try again.', 'err');
    const a = desk();
    if (j.restart && a && a.restart) a.restart(false); else setTimeout(() => location.reload(), 150);
  };
  const run = (action, arg) => post(action, arg).then(finish).catch(() => MH.toast("Couldn't reach MuHae. Try again.", 'err'));

  document.addEventListener('DOMContentLoaded', () => {
    if (R.healed.length) MH.toast('Some saved data was damaged and has been repaired: ' + R.healed.join(', ') + '.', '', { ms: 9000 });
    if (!R.safe) return;
    const b = document.createElement('div');
    b.className = 'rec-banner'; b.setAttribute('role', 'status');
    b.innerHTML = '<span>Safe mode: some effects are off.</span><button class="rec-b" data-a="exit">Exit safe mode</button><a class="rec-b" href="#/settings/recovery">Open recovery</a><button class="rec-x" aria-label="Hide">&times;</button>';
    b.addEventListener('click', (e) => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.a === 'exit') run('safe_off'); else b.remove();
    });
    document.body.appendChild(b);
  });

  const rows = () => [
    { kind: 'group', title: 'Safe mode' },
    { kind: 'rec', act: R.safe ? 'safe_off' : 'safe_on', icon: 'refresh', title: R.safe ? 'Safe mode is on' : 'Restart in safe mode',
      sum: R.safe ? 'Effects, autoplay, resume and the visualizer are off so the app can run. Your settings are not changed.' : 'Open MuHae with effects, autoplay and your last queue switched off. Use it if the app freezes or crashes.',
      btn: R.safe ? 'Exit safe mode' : 'Restart in safe mode' },
    { kind: 'group', title: 'Fix a problem' },
    { kind: 'rec', act: 'reset_session', icon: 'clock', title: 'Reset session', sum: 'Forget the saved queue, current song and position. Playlists, likes and account stay.', btn: 'Reset session' },
    { kind: 'rec', act: 'reset_appearance', icon: 'sliders', title: 'Reset appearance and performance', sum: 'Theme, visuals, liquid glass, animations, frame rate and visualizer go back to defaults. Playlists, likes and account stay.', btn: 'Reset settings' },
    { kind: 'rec', act: 'clear_caches', icon: 'layers', title: 'Clear caches', sum: 'Lyrics, artist info, covers and the browser cache. MuHae restarts. Nothing of yours is lost.', btn: 'Clear caches' },
    { kind: 'rec', act: 'backups', icon: 'download', title: 'Restore from backup', sum: 'MuHae keeps the last 3 good copies of your settings, session and playlists.', btn: 'Choose backup' },
    { kind: 'rec', act: 'diag', icon: 'info', title: 'Export diagnostics', sum: 'Copy a report without passwords or cookies to send when you ask for help.', btn: 'Copy report' },
    { kind: 'rec', act: 'page', icon: 'monitor', title: 'Open the recovery page', sum: 'A plain page that works even when the app does not load.', btn: 'Open' },
    { kind: 'group', title: 'Start over' },
    { kind: 'rec', act: 'factory_reset', icon: 'trash', title: 'Factory reset', sum: 'Deletes your playlists, likes, hidden songs, settings, sign-in and caches, then restarts. Copy the report first if you want a record. Backups are kept.', btn: 'Factory reset', danger: true },
  ];

  MH.recovery = {
    items: rows,
    html(it, tile) {
      return `<div class="srow rec" data-act="${it.act}">${it.icon ? tile(it.icon) : ''}<div class="srow-t"><b>${esc(it.title)}</b><span>${esc(it.sum)}</span><div class="rec-list" hidden></div></div>
        <div class="srow-c"><button class="btn ${it.danger ? 'danger' : ''}" data-go="${it.act}">${esc(it.btn)}</button></div></div>`;
    },
    bind(root) {
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('button[data-go]'); if (!b) return;
        const a = b.dataset.go, row = b.closest('.rec');
        if (a === 'diag') return MH.care.copyDiagnostics();
        if (a === 'page') { location.href = '/recovery'; return; }
        if (a === 'backups') return listBackups(row);
        if (a === 'factory_reset' || a === 'clear_caches') {            // two clicks: nothing destructive happens on a stray click
          if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Click again to confirm'; setTimeout(() => { delete b.dataset.sure; b.textContent = a === 'factory_reset' ? 'Factory reset' : 'Clear caches'; }, 5000); return; }
        }
        run(a);
      });
    },
  };

  async function listBackups(row) {
    const box = row.querySelector('.rec-list');
    if (!box.hidden) { box.hidden = true; return; }
    const j = await MH.api('/api/muhae/recovery/info').catch(() => null), bk = (j && j.backups) || [];
    box.innerHTML = bk.length ? bk.map((x) => `<div class="rec-bk"><span>${esc(x.label)}</span><button class="btn" data-bk="${esc(x.name)}">Restore</button></div>`).join('') : '<p class="rec-none">No backups yet. One is made a few seconds after MuHae starts working normally.</p>';
    box.hidden = false;
    box.onclick = (e) => { const r = e.target.closest('[data-bk]'); if (r) run('restore_backup', r.dataset.bk); };
  }
})();
