(function () {
  'use strict';
  // Lyric card: up to five neighbouring lines as a 1080 px PNG in the colours of the cover.
  const MH = window.MH, L = MH.lyrics, S = MH.settings, esc = MH.esc;
  const W = 1080, PAD = 84, MAX = 5, TALL = 1350, RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
  const seg = new Intl.Segmenter(undefined, { granularity: 'word' }), chars = new Intl.Segmenter();
  const load = (src) => new Promise((ok) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer'; im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });

  // White text has to stay readable on any cover: darken until the contrast is at least 5:1.
  function shade(str) {
    let c = str.split(',').map(Number);
    const lum = () => c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    while (1.05 / (lum() + 0.05) < 5) c = c.map((v) => v * 0.94);
    return `rgb(${c.map(Math.round).join(',')})`;
  }
  function wrapAt(ctx, parts, max) {
    const out = []; let cur = '';
    parts.forEach((p) => {
      if (cur && ctx.measureText((cur + p).trimEnd()).width > max) { out.push(cur.trimEnd()); cur = p.trimStart(); } else cur += p;
      while (ctx.measureText(cur.trimEnd()).width > max) {         // one word wider than the card
        const g = [...chars.segment(cur)].map((x) => x.segment); let n = g.length;
        while (n > 1 && ctx.measureText(g.slice(0, n).join('')).width > max) n--;
        if (n >= g.length) break;
        out.push(g.slice(0, n).join('')); cur = g.slice(n).join('');
      }
    });
    if (cur.trim()) out.push(cur.trimEnd());
    return out;
  }
  function wrap(ctx, text, max) {
    const parts = [];                                              // words with the punctuation that follows them, so no row starts with a comma
    [...seg.segment(text.replace(/\s+/g, ' ').trim())].forEach((x) => { if (parts.length && !x.isWordLike && !/^[(\[{\u300c\u300e\uff08"\u201c]/.test(x.segment)) parts[parts.length - 1] += x.segment; else parts.push(x.segment); });
    let rows = wrapAt(ctx, parts, max);
    if (rows.length > 1) for (let m = max - 24; m > max * 0.5; m -= 24) { const r = wrapAt(ctx, parts, m); if (r.length > rows.length) break; rows = r; }   // even rows, no lone last word
    return rows;
  }
  function draw(cv, t, cover, logo, lines) {
    const ctx = cv.getContext('2d'), fam = getComputedStyle(document.body).fontFamily, max = W - PAD * 2, HEAD = 168;
    const font = (w, px) => { ctx.font = `${w} ${px}px ${fam}`; };
    const top = PAD + HEAD + 76, foot = 176;
    let fs = 76, rows, h;
    for (;; fs -= 4) {                                             // the largest text that keeps the card at 4:5 or shorter
      rows = []; h = 0;
      lines.forEach((l, i) => {
        if (i) h += fs * 0.62;
        [[l.text, 800, fs, 1], [l.sub, 600, Math.max(26, fs * 0.48), 0.72], [l.tr, 600, Math.max(26, fs * 0.48), 0.72]].forEach(([s, w, px, a], k) => {
          if (!s) return;
          font(w, px); if (k) h += px * 0.3;
          wrap(ctx, s, max).forEach((r) => { h += px * 1.26; rows.push({ s: r, w, px, a, y: h - px * 0.3, rtl: RTL.test(s), right: RTL.test(l.text) }); });
        });
      });
      if (top + h + foot <= TALL || fs <= 40) break;
    }
    cv.width = W; cv.height = Math.max(W, Math.ceil(top + h + foot));
    const H = cv.height, p = MH.palette || { rgb: '70,70,76', deep: '20,20,24' }, g = ctx.createLinearGradient(0, 0, W * 0.5, H);
    g.addColorStop(0, shade(p.rgb)); g.addColorStop(1, shade(p.deep)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    let x = PAD;
    if (cover) {
      const s = Math.min(cover.naturalWidth, cover.naturalHeight);
      const box = () => { ctx.beginPath(); ctx.roundRect(PAD, PAD, HEAD, HEAD, 22); };
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 12; box(); ctx.fill(); ctx.restore();
      ctx.save(); box(); ctx.clip(); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(cover, (cover.naturalWidth - s) / 2, (cover.naturalHeight - s) / 2, s, s, PAD, PAD, HEAD, HEAD); ctx.restore();
      x += HEAD + 36;
    }
    ctx.textBaseline = 'alphabetic'; ctx.fillStyle = '#fff';
    const one = (s, y, w, px, a) => { font(w, px); ctx.globalAlpha = a; let q = s; const g2 = [...s]; while (g2.length > 1 && ctx.measureText(q).width > W - PAD - x) { g2.pop(); q = g2.join('').trimEnd() + '\u2026'; } ctx.fillText(q, x, y); };
    one(t.title || '', PAD + 78, 700, 42, 1); one(t.artist || '', PAD + 128, 500, 33, 0.72);
    const y0 = top + Math.max(0, H - top - foot - h) / 2;           // a short card keeps its lines centred
    rows.forEach((r) => { font(r.w, r.px); ctx.globalAlpha = r.a; ctx.direction = r.rtl ? 'rtl' : 'ltr'; ctx.textAlign = r.right ? 'right' : 'left'; ctx.fillText(r.s, r.right ? W - PAD : PAD, y0 + r.y); });
    ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    if (logo) ctx.drawImage(logo, PAD, H - PAD - 34, 44, 44);
    ctx.globalAlpha = 0.72; font(700, 30); ctx.fillText('MuHae', PAD + (logo ? 58 : 0), H - PAD); ctx.globalAlpha = 1;
  }

  MH.lyricCard = (line) => {
    const t = MH.player.cur, items = L.items.filter((x) => x.type === 'line' && x.text);
    if (!t || !items.length) return;
    const now = MH.$('#audio').currentTime - L.offset() - L.cfg('offG');
    let from = line ? items.indexOf(line) : L.sync === 'plain' ? 0 : items.findLastIndex((x) => x.s <= now + 0.12);
    from = Math.max(0, from); let to = from;
    const has = { rom: items.some(L.romanOf), tr: items.some(L.trOf) }, on = { rom: S.lyMode !== 'orig', tr: !!S.lyTr };
    const sw = (k, label) => (has[k] ? `<label class="lc-opt"><input type="checkbox" data-k="${k}"${on[k] ? ' checked' : ''}>${label}</label>` : '');
    MH.modal(`<h3>Share lyric card</h3><div class="lc"><div class="lc-pv"><canvas role="img"></canvas></div>
      <div class="lc-side"><p>Pick up to ${MAX} lines in a row</p><div class="lc-lines">${items.map((l, i) => `<button type="button" data-n="${i}" dir="auto">${esc(l.text)}</button>`).join('')}</div>
      ${sw('rom', 'Romanization')}${sw('tr', 'Translation')}</div></div>
      <div class="modal-act"><button class="btn" data-v="">Close</button><button class="btn" data-v="save">Save image</button><button class="btn primary" data-v="copy">Copy image</button></div>`);
    const o = MH._modal, cv = MH.$('canvas', o), btns = MH.$$('[data-n]', o); let cover = null, logo = null;
    o.classList.add('lc-modal'); o.card.setAttribute('aria-label', 'Share lyric card');
    const paint = () => {
      const pick = items.slice(from, to + 1);
      btns.forEach((b, i) => { const v = i >= from && i <= to; b.classList.toggle('on', v); b.setAttribute('aria-pressed', v); });
      cv.setAttribute('aria-label', 'Lyric card: ' + pick.map((l) => l.text).join(' / '));
      draw(cv, t, cover, logo, pick.map((l) => ({ text: l.text, sub: on.rom && L.romanOf(l), tr: on.tr && L.trOf(l) })));
    };
    paint(); btns[from].scrollIntoView({ block: 'center' }); MH.$('button.primary', o).focus();
    Promise.all([load(MH.thumb(t.thumbnail, 544)), load('/static/icons/icon-192.png'), document.fonts.ready]).then(([c, l]) => { cover = c; logo = l; paint(); });
    const blob = () => new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('empty image'))), 'image/png'));
    async function save() {
      const name = `${t.title || 'Lyrics'} - ${t.artist || 'MuHae'}`.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '') + '.png';
      const url = URL.createObjectURL(await blob()), l = document.createElement('a');
      l.href = url; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);   // the shell asks where to save it
    }
    o.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k) { on[k] = e.target.checked; paint(); } });
    o.addEventListener('click', async (e) => {
      const n = e.target.closest('[data-n]'), b = e.target.closest('[data-v]');
      if (n) {
        const i = +n.dataset.n, room = to - from + 1 < MAX;
        if (i === from - 1 && room) from = i; else if (i === to + 1 && room) to = i;
        else if (i === from && to > from) from++; else if (i === to && to > from) to--; else from = to = i;
        return paint();
      }
      if (!b) return;
      const v = b.dataset.v; if (!v) return o.done(null);
      try {
        if (v === 'save') return await save();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]); MH.toast('Image copied');
      } catch (_) { MH.toast(v === 'copy' ? 'Could not copy the image' : 'Could not save the image', 'err'); }
    });
  };
})();
