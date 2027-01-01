// Settings, Content: hides songs made with AI. The server cleans Home, Search and radio (it reads the cookie); this file skips the ones left in the queue.
(function () {
  'use strict';
  const MH = window.MH, P = MH.player, S = MH.settings;
  const known = new Map(), kept = new Set();               // known: id -> made with AI; kept: the user wants to hear it anyway
  let busy = false, mode = S.aiSongs;
  const on = () => S.aiSongs !== 'off';
  const cookie = () => { document.cookie = `aiSongs=${S.aiSongs};path=/;max-age=31536000;samesite=strict`; };
  const isAi = (id) => on() && known.get(id) === true && !kept.has(id);
  MH.ai = { skip: isAi };
  async function ask(t) {                                  // false when it could not be checked: the song just plays
    if (!known.has(t.id)) {
      const j = await MH.api('/api/muhae/ai/check', { track: { id: t.id, artists: t.artists } }, { timeout: 15000 }).catch(() => null);
      if (!j || !j.success) return false;
      known.set(t.id, j.ai);
    }
    return isAi(t.id);
  }
  // Looks at the song that plays next, and at the one after it when that one is skipped.
  async function vet() {
    if (!on() || busy || !P.cur || P.needsLoad) return;
    busy = true; const out = [], now = mode;
    try {
      for (let n = 0; n < 10; n++) {
        const t = P.peek(); if (!t || t === P.cur || !await ask(t) || now !== mode) break;
        out.push(t); P.repick();
      }
    } finally { busy = false; if (!P.shuffle || P.queue.length < 2) P.repick(); }
    if (out.length && now === mode) MH.toast(out.length > 1 ? `Skipping ${out.length} songs made with AI` : `Skipping "${out[0].title}": made with AI`, '', { action: { label: 'Keep', fn: () => { out.forEach((t) => kept.add(t.id)); P.repick(); } } });
  }
  let timer = 0;
  MH.on('queue', () => { clearTimeout(timer); timer = setTimeout(vet, 1200); });
  MH.on('track', async () => {                             // a song you picked yourself always plays; you are only told
    const t = P.cur; if (!on() || !t) return;
    await new Promise((r) => setTimeout(r, 2500));
    if (P.cur === t && !P.needsLoad && await ask(t) && P.cur === t) { kept.add(t.id); MH.toast(`"${t.title}" is made with AI`); }
  });
  MH.on('settings', () => {
    if (mode === S.aiSongs) return;
    mode = S.aiSongs; cookie(); known.clear(); kept.clear(); P.repick(true);
    MH.getHome(true).catch(() => {}); vet();
  });
  cookie();
})();
