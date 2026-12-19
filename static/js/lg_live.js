/* lg_live.js - liquid glass LIVE: refraksi + chromatic aberration lewat filter SVG pada backdrop-filter.
   Dikomposit GPU oleh browser sehingga selalu hidup (ikut scroll, video, animasi) tanpa rekam ulang halaman.
   Peta lensa dibuat dari signed-distance rounded rectangle sesuai ukuran elemen. Hanya Chromium (WebView2/Chrome/Edge).

   const h = LGLive.attach(el, { blur, refraction, bevel, chroma, saturation, brightness, radius });
   h.update({ ... }); h.destroy();  LGLive.supported  */
(function () {
    'use strict';
    const NS = 'http://www.w3.org/2000/svg';
    const DEF = { blur: 6, refraction: 0.7, bevel: 22, chroma: 0.35, saturation: 1.5, brightness: 1.0, radius: 0 };
    const supported = (() => { try { return CSS.supports('backdrop-filter', 'url(#x)') || CSS.supports('-webkit-backdrop-filter', 'url(#x)'); } catch (_) { return false; } })();
    let svg = null, seq = 0;
    const handles = new Set();

    function host() {
        if (svg) return svg;
        svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
        svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
        svg.appendChild(document.createElementNS(NS, 'defs'));
        document.body.appendChild(svg);
        return svg;
    }

    /* peta perpindahan: R,G = 128 + arah normal (ke dalam) x kekuatan lensa pada pita tepi selebar `bevel` */
    function lensMap(w, h, radius, bevel) {
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
        const r = Math.max(1, Math.min(radius, w / 2, h / 2)), hw = w / 2, hh = h / 2;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const px = x + 0.5 - hw, py = y + 0.5 - hh;
                const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
                const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
                const outside = Math.hypot(ox, oy);
                const sd = outside + Math.min(Math.max(qx, qy), 0) - r;          // < 0 di dalam; 0 di tepi
                const depth = -sd;                                                // jarak ke tepi, >= 0
                let nx = 0, ny = 0;
                if (outside > 0) { nx = Math.sign(px) * ox / outside; ny = Math.sign(py) * oy / outside; }
                else if (qx > qy) { nx = Math.sign(px); } else { ny = Math.sign(py); }
                const t = Math.min(Math.max(1 - depth / bevel, 0), 1);
                const m = t * t * (3 - 2 * t);                                    // smoothstep: kuat di tepi, 0 di tengah
                const i = (y * w + x) * 4;
                d[i] = 128 - nx * m * 127; d[i + 1] = 128 - ny * m * 127; d[i + 2] = 128; d[i + 3] = 255;
            }
        }
        g.putImageData(img, 0, 0);
        return c.toDataURL('image/png');
    }

    function build(id, uri, w, h, s, chroma) {
        const f = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
        const filter = f('filter', { id, x: '0', y: '0', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' });
        const im = f('feImage', { href: uri, x: '0', y: '0', width: w, height: h, preserveAspectRatio: 'none', result: 'map' });
        filter.appendChild(im);
        const ch = [['r', s * (1 + chroma), '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0'],
                    ['g', s, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0'],
                    ['b', s * (1 - chroma), '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0']];
        ch.forEach(([n, scale, mat]) => {
            filter.appendChild(f('feDisplacementMap', { in: 'SourceGraphic', in2: 'map', scale: scale.toFixed(2), xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + n }));
            filter.appendChild(f('feColorMatrix', { in: 'd' + n, type: 'matrix', values: mat, result: 'c' + n }));
        });
        filter.appendChild(f('feBlend', { in: 'cr', in2: 'cg', mode: 'screen', result: 'rg' }));
        filter.appendChild(f('feBlend', { in: 'rg', in2: 'cb', mode: 'screen' }));
        return filter;
    }

    function attach(el, opts) {
        if (!supported) return { update() {}, destroy() {}, supported: false };
        const id = 'lgl-' + (++seq);
        let cfg = { ...DEF, ...(opts || {}) }, filter = null, ro = null, w = 0, h = 0, raf = 0;
        const apply = () => {
            raf = 0;
            const r = el.getBoundingClientRect(); const nw = Math.round(r.width), nh = Math.round(r.height);
            if (nw < 8 || nh < 8) return;
            w = nw; h = nh;
            const radius = cfg.radius || Math.min(nh / 2, 40);
            const s = cfg.refraction * 70;                                        // piksel perpindahan maksimum di tepi
            const next = build(id, lensMap(w, h, radius, cfg.bevel), w, h, s, cfg.chroma);
            const defs = host().firstChild;
            if (filter) defs.replaceChild(next, filter); else defs.appendChild(next);
            filter = next;
            const bf = `blur(${cfg.blur}px) url(#${id}) saturate(${cfg.saturation}) brightness(${cfg.brightness})`;
            el.style.setProperty('-webkit-backdrop-filter', bf); el.style.setProperty('backdrop-filter', bf);
        };
        const schedule = () => { if (!raf) raf = requestAnimationFrame(apply); };
        ro = new ResizeObserver(schedule); ro.observe(el);
        schedule();
        const handle = {
            supported: true,
            update(o) { cfg = { ...cfg, ...o }; schedule(); },
            destroy() {
                ro && ro.disconnect(); cancelAnimationFrame(raf);
                if (filter) filter.remove();
                el.style.removeProperty('backdrop-filter'); el.style.removeProperty('-webkit-backdrop-filter');
                handles.delete(handle);
            },
        };
        handles.add(handle);
        return handle;
    }
    window.LGLive = { attach, supported, DEFAULTS: DEF };
})();
