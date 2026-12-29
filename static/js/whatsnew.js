// Release notes as cards (update popup, About) and the "What's new" screen after an update. The text ships in static/whatsnew.md: it is also the GitHub release text.
(function () {
  'use strict';
  const MH = window.MH, S = MH.settings, { esc, ic } = MH, ICONS = { new: 'spark', improved: 'sliders', fixed: 'check' };
  const inline = (t) => esc(t).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  // "**New**" or "## New" starts a group, "- text" is an item, any other line is a sentence.
  MH.notesHtml = (md) => {
    const groups = [];
    for (const raw of (md || '').split(/\r?\n/)) {
      const l = raw.trim(), h = l.match(/^(?:#{1,4}\s+(.+)|\*\*([^*]+)\*\*:?)$/), li = l.match(/^[-*]\s+(.+)$/);
      if (!l) continue;
      if (h) { groups.push({ t: (h[1] || h[2]).trim(), rows: [] }); continue; }
      if (!groups.length) groups.push({ t: '', rows: [] });
      groups[groups.length - 1].rows.push(li ? `<li>${inline(li[1])}</li>` : `<li class="p">${inline(l)}</li>`);
    }
    return groups.filter((g) => g.rows.length).map((g) => `<section class="nt">${g.t ? `<h4>${ic(ICONS[g.t.toLowerCase().split(' ')[0]] || 'info')}${esc(g.t)}</h4>` : ''}<ul>${g.rows.join('')}</ul></section>`).join('');
  };

  MH.whatsNew = async () => {
    const md = await fetch('/static/whatsnew.md').then((r) => (r.ok ? r.text() : '')).catch(() => ''), m = md.match(/^# (\S+)\s*\n([\s\S]*)$/), was = MH.store.get('lastVersion', '');
    const notes = m && m[1] === MH.VERSION ? MH.notesHtml(m[2]) : '';
    const closed = MH.modal(`<header class="wn-h"><img src="${esc(S.appLogo || MH.DEFAULT_ICON)}" alt=""><h2>Welcome to MuHae ${esc(MH.VERSION)}</h2><p>${was && was !== MH.VERSION ? `Updated from ${esc(was)}. ` : ''}Here is what changed.</p></header>
      <div class="nts" tabindex="-1">${notes || '<p class="nt-none">The full list of changes is on GitHub.</p>'}</div>
      <div class="modal-act"><a class="btn ghost" href="https://github.com/fxra2heyj/MuHae/releases/tag/v${encodeURIComponent(MH.VERSION)}" target="_blank" rel="noopener">View on GitHub</a><button class="btn primary" data-ok>Start listening</button></div>`);
    const o = MH._modal; o.classList.add('note-modal', 'wn'); o.card.setAttribute('aria-label', "What's new in MuHae");
    o.querySelector('[data-ok]').addEventListener('click', () => o.done(true));
    await closed; MH.store.set('lastVersion', MH.VERSION);
  };
  // Older builds never stored a version: someone who finished the first-run tour but has none has just updated. New installs only get the tour.
  const last = MH.store.get('lastVersion', '');
  if (last === MH.VERSION) return;
  if (last || S.onboarded) setTimeout(MH.whatsNew, 900); else MH.store.set('lastVersion', MH.VERSION);
})();
