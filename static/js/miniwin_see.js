// See-through glass of the mini window: webview_app.py puts the screen behind the window into shared memory, a small shader bends it.
// MiniSee.frame(box) redraws, MiniSee.set({ blur, refraction, bevel, chroma }), MiniSee.stop(). Calls onlight(true) over a bright screen.
(function () {
  'use strict';
  const FS = `#version 300 es
precision highp float; out vec4 o; uniform sampler2D t; uniform vec4 b; uniform float H, r, blur, push, bevel, ca, tone; uniform vec2 T;
vec3 at(vec2 p) { return texture(t, p / T).bgr; }
void main() {
  vec2 p = vec2(gl_FragCoord.x, H - gl_FragCoord.y), q = p - b.zw * .5, e = abs(q) - (b.zw * .5 - r), c = max(e, 0.);
  float len = length(c), d = r - len - min(max(e.x, e.y), 0.);
  vec2 n = len > 0. ? sign(q) * c / len : e.x > e.y ? vec2(sign(q.x), 0.) : vec2(0., sign(q.y));
  float m = pow(clamp(1. - d / bevel, 0., 1.), 2.4);                       // how steep the edge of the glass is here
  vec3 s = vec3(0.); vec2 k = p + b.xy, z = n * m * push;
  for (int i = 0; i < 20; i++) {
    float a = float(i) * 2.39996, f = sqrt((float(i) + .5) / 20.) * blur; vec2 j = k + vec2(cos(a), sin(a)) * f;
    s += vec3(at(j - z * (1. + ca)).r, at(j - z).g, at(j - z * (1. - ca)).b);
  }
  s /= 20.; s = mix(vec3(dot(s, vec3(.2126, .7152, .0722))), s, 1.45);
  s = mix(mix(s, vec3(.05, .05, .07), .5), mix(s, vec3(.97), .46), tone);   // dark glass under white words, bright glass under black ones
  s += m * m * .3 * abs(dot(n, normalize(vec2(-.6, -.8))));                // light caught by the edge
  o = vec4(s, 1.);
}`;
  const VS = '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }';
  const cv = document.getElementById('see'); let W = 560, H = 260;         // css px: grows with the card
  const M = window.MiniSee = { ready: false, light: false, onlight: null, onready: null };
  let gl = null, u = {}, mem = null, size = null, cfg = {}, raf = 0, tone = 0, last = null, fresh = null, prev = 0;

  function init() {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' }); if (!gl) return false;
    const pr = gl.createProgram();
    for (const [k, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const s = gl.createShader(k); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); }
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { gl = null; return false; }
    gl.useProgram(pr); ['t', 'b', 'H', 'r', 'blur', 'push', 'bevel', 'ca', 'tone', 'T'].forEach((n) => { u[n] = gl.getUniformLocation(pr, n); });
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size.w, size.h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, size.w);
    cv.width = Math.round(W * devicePixelRatio); cv.height = Math.round(H * devicePixelRatio); return true;
  }
  M.set = (c) => { cfg = c; M.frame(); };
  M.frame = () => { if (M.ready && !raf) raf = requestAnimationFrame(draw); };
  M.stop = () => { cancelAnimationFrame(raf); raf = 0; M.ready = false; mem = null; };
  // Average brightness behind the card, with a margin so that it does not flicker between the two looks.
  function look(x, y, w, h, base) {
    let sum = 0, n = 0;
    for (let j = y + 4; j < y + h; j += 11) for (let i = x + 4; i < x + w; i += 13) { const k = base + (j * size.w + i) * 4; sum += mem[k] * 0.07 + mem[k + 1] * 0.72 + mem[k + 2] * 0.21; n++; }
    const v = n ? sum / n / 255 : 0, light = v > (M.light ? 0.5 : 0.6);
    if (light !== M.light) { M.light = light; if (M.onlight) M.onlight(light); }
  }
  function draw(now) {
    raf = 0; if (!M.ready || !mem) return;
    if (fresh) {
      const [slot, x, y, w, h] = fresh, base = slot * size.w * size.h * 4; fresh = null;
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, mem, base); look(x, y, w, h, base);
    }
    const k = devicePixelRatio, b = document.getElementById('box').getBoundingClientRect(), key = [b.left, b.top, b.width, b.height].join(), dt = Math.min(50, now - prev); prev = now;
    if (b.width > W || b.height > H) { W = Math.max(W, Math.ceil(b.width)); H = Math.max(H, Math.ceil(b.height)); cv.style.width = W + 'px'; cv.style.height = H + 'px'; cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
    const goal = M.light ? 1 : 0; tone += (goal - tone) * (1 - Math.exp(-dt / 70)); if (Math.abs(goal - tone) < 0.01) tone = goal;
    const w = b.width * k, h = b.height * k, cs = getComputedStyle(cv.parentNode), r = Math.min(parseFloat(cs.borderTopLeftRadius) * (+cs.zoom || 1) * k, w / 2, h / 2);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.uniform4f(u.b, b.left * k, b.top * k, w, h); gl.uniform1f(u.H, cv.height); gl.uniform1f(u.r, r); gl.uniform2f(u.T, size.w, size.h);
    gl.uniform1f(u.blur, (cfg.blur || 0) * 0.85 * k); gl.uniform1f(u.push, (cfg.refraction || 0) * 30 * k); gl.uniform1f(u.bevel, Math.min((cfg.bevel || 20) * 0.7 * k, h / 2)); gl.uniform1f(u.ca, cfg.chroma || 0); gl.uniform1f(u.tone, tone);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (key !== last || tone !== goal) { last = key; M.frame(); }           // still changing shape or shade
  }
  const host = window.chrome && window.chrome.webview;
  if (host) {
    host.addEventListener('sharedbufferreceived', (e) => { size = e.additionalData; mem = new Uint8Array(e.getBuffer()); last = null; });
    host.addEventListener('message', ({ data: m }) => {
      if (!Array.isArray(m) || m.length !== 5 || !mem) return;
      if (!gl && !init()) return M.stop();
      fresh = m; if (!M.ready) { M.ready = true; if (M.onready) M.onready(); } M.frame();
    });
  }
  cv.addEventListener('webglcontextlost', () => { M.stop(); if (M.onready) M.onready(); });
})();
