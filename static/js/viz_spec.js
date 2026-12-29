(function () {
  'use strict';
  // Audio visualizer settings: one table drives the defaults, clamping, presets and the settings page (viz_ui.js) and the renderer (viz.js).
  const MH = window.MH, S = MH.settings;
  const STYLES = [['aura', 'Aura blob'], ['bars', 'Bars ring'], ['wave', 'Smooth wave ring'], ['pulse', 'Glow pulse'], ['halo', 'Spectrum halo'], ['ripple', 'Ripple rings'], ['orbit', 'Orbit particles'], ['flame', 'Flame'], ['mirror', 'Mirror bars']];
  const R = (k, g, l, s, min, max, step, d, u) => ({ k, g, t: 'range', l, s, min, max, step, d, u: u ?? '%' });
  const O = (k, g, l, s, o, d) => ({ k, g, t: 'select', l, s, o, d });
  const W = (k, g, l, s, d) => ({ k, g, t: 'switch', l, s, d });
  const C = (k, g, l, s, d) => ({ k, g, t: 'color', l, s, d });
  const SPEC = [
    O('vizStyle', 'Style', 'Visualizer style', 'Aura blob is a soft layered glow. Bars ring and Mirror bars are equalizers, Spectrum halo is radial spikes, Ripple rings pulse with the bass, Orbit particles circle the cover, Flame licks outward.', STYLES, 'aura'),
    R('vizImpact', 'Reactivity', 'Intensity and impact', 'Overall size of the movement and glow. Above 100% the visualizer overshoots on purpose.', 0, 200, 5, 130),
    R('vizSens', 'Reactivity', 'Sensitivity', 'How strongly the visualizer reacts to quiet and loud music.', 20, 200, 5, 70),
    R('vizBass', 'Reactivity', 'Bass boost', 'Raise or lower the low frequencies (kick drum, bass).', 0, 200, 5, 130),
    R('vizTreble', 'Reactivity', 'Treble boost', 'Raise or lower the high frequencies (hats, vocals, air).', 0, 200, 5, 100),
    R('vizAttack', 'Reactivity', 'Attack speed', 'How fast it jumps up on a beat. Higher is snappier.', 0, 100, 5, 50),
    R('vizRelease', 'Reactivity', 'Release speed', 'How fast it falls back down. Lower leaves a long, smooth tail.', 0, 100, 5, 50),
    R('vizPunch', 'Reactivity', 'Punch', 'Extra flash and kick on every drum hit: glow flash, ring expansion.', 0, 100, 5, 65),
    R('vizFloor', 'Reactivity', 'Noise floor', 'Ignore sound below this level so faint noise does not move the shape.', 0, 40, 1, 12),
    R('vizSize', 'Geometry', 'Distance from cover', 'How far the visualizer sits from the album cover edge.', 0, 100, 5, 50),
    R('vizThick', 'Geometry', 'Thickness', 'Line, bar, spike and particle thickness.', 1, 100, 1, 50),
    R('vizLayers', 'Geometry', 'Layers', 'Stacked outlines for Aura, Wave, Pulse and Flame. Peak trails for bars and spikes. Lanes for Orbit. Maximum rings for Ripple.', 1, 5, 1, 3, ''),
    O('vizBars', 'Geometry', 'Lobes and bars count', 'Number of bars, spikes, lobes or particles. Auto adapts to your device.', [['auto', 'Auto'], ['16', '16'], ['24', '24'], ['48', '48'], ['72', '72'], ['96', '96']], 'auto'),
    R('vizSpinSpeed', 'Geometry', 'Rotation', 'Turn the visualizer around the cover. Negative values turn the other way. 0 keeps it still.', -100, 100, 5, 0, ''),
    O('vizSym', 'Geometry', 'Symmetry', 'Mirror puts the bass at the top and bottom. Four-way repeats the spectrum in each quarter. None sweeps low to high once around.', [['mirror', 'Mirror (left and right)'], ['quad', 'Four-way'], ['none', 'None (sweep)']], 'mirror'),
    R('vizRound', 'Geometry', 'Shape', 'From a circle (0) to hugging the square cover with its corners (100).', 0, 100, 5, 57),
    R('vizGap', 'Geometry', 'Gap and spread', 'Space between bars, between layers, rings and particle lanes.', 0, 100, 5, 40),
    O('vizColor', 'Color', 'Color source', 'Cover palette follows the album art. Accent uses the app accent. Gradient blends your two colors. Rainbow cycles.', [['cover', 'Cover palette'], ['accent', 'App accent'], ['custom', 'Custom color'], ['gradient', 'Gradient of two colors'], ['rainbow', 'Rainbow cycle'], ['white', 'Mono white']], 'cover'),
    C('vizColA', 'Color', 'Custom color', 'Used by Custom color and as the first gradient color.', '#ff4d8d'),
    C('vizColB', 'Color', 'Second gradient color', 'The other end of the gradient.', '#4dc3ff'),
    R('vizOpacity', 'Color', 'Opacity', 'See-through amount of the whole visualizer.', 20, 100, 5, 100),
    R('vizSat', 'Color', 'Saturation boost', 'Make the colors richer or calmer.', 0, 200, 5, 120),
    R('vizGlow', 'Color', 'Glow amount', 'Soft light bleeding around the shape. Brightens with the beat.', 0, 100, 5, 60),
    R('vizSoft', 'Color', 'Blur and softness', 'Blur the glow and fill layer. Not used on Balanced and Lite.', 0, 100, 5, 25),
    O('vizBlend', 'Color', 'Blend mode', 'Screen and Add brighten the background. Normal simply paints over it.', [['screen', 'Screen'], ['plus-lighter', 'Add (brightest)'], ['normal', 'Normal']], 'screen'),
    O('vizFill', 'Color', 'Fill or outline', 'Fill is a soft gradient, Outline is only lines, Both combines them.', [['both', 'Both'], ['fill', 'Fill'], ['outline', 'Outline']], 'both'),
    W('vizIdle', 'Behaviour', 'Idle breathing', 'A gentle breathing motion while the music is quiet or between beats.', true),
    R('vizCoverReact', 'Behaviour', 'Cover reacts', 'The album cover swells slightly with the bass and every hit.', 0, 100, 5, 35),
    R('vizBgReact', 'Behaviour', 'Background reacts', 'The full-screen background glows and brightens with the bass.', 0, 100, 5, 40),
    O('vizFps', 'Performance', 'Visualizer frame rate', 'Cap for the visualizer only. Never above the global frame rate or the performance mode.', [['auto', 'Auto'], ['30', '30 fps'], ['60', '60 fps'], ['90', '90 fps'], ['120', '120 fps'], ['144', '144 fps'], ['165', '165 fps']], 'auto'),
    O('vizRes', 'Performance', 'Resolution', 'Sharpness of the drawing. Lower is lighter on the GPU.', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], 'medium'),
    W('vizReduce', 'Performance', 'Reduce on low-end devices', 'Use fewer points at 30 fps on Balanced and turn the visualizer off in Lite.', true),
    // Nation ring (nation.js). Defaults follow caseif/js.nation where it has the same setting.
    W('nation', 'Nation', 'Nation ring', 'Trap Nation look in the full-screen player: round cover, layered spectrum and particles. Replaces the visualizer above while on.', false),
    R('nationSize', 'Nation', 'Nation: cover size', 'Size of the round cover inside the ring.', 30, 75, 1, 75),
    R('nationHeight', 'Nation', 'Nation: bar height', 'How tall the spectrum spikes grow.', 20, 250, 5, 100),
    R('nationSens', 'Nation', 'Nation: sensitivity', 'Higher reacts to quieter bass.', 50, 200, 5, 100),
    R('nationSmooth', 'Nation', 'Nation: smoothing over time', 'Higher makes the spikes move more slowly.', 0, 90, 5, 10),
    R('nationSpatial', 'Nation', 'Nation: shape smoothing', 'Rounds off the back layers. 0 keeps every spike sharp.', 0, 300, 10, 100),
    R('nationLayers', 'Nation', 'Nation: layers', 'Number of stacked colour layers.', 1, 8, 1, 8, ''),
    R('nationDelay', 'Nation', 'Nation: layer delay', 'How far each layer lags behind the one above it.', 0, 100, 1, 21, ' ms'),
    R('nationGlow', 'Nation', 'Nation: glow', 'Soft light around the layers. Full performance mode only.', 0, 200, 5, 100),
    R('nationPulse', 'Nation', 'Nation: bass pulse', 'How much the centre grows with the bass.', 0, 200, 5, 100),
    R('nationShake', 'Nation', 'Nation: shake', 'Light shake on heavy bass. 0 turns it off.', 0, 200, 5, 100),
    R('nationSpin', 'Nation', 'Nation: rotation', 'Turn the ring. 0 keeps it still.', -100, 100, 5, 0, ''),
    R('nationParticles', 'Nation', 'Nation: particle amount', 'Fewer are drawn on Balanced and Lite.', 0, 300, 10, 100),
    R('nationPSize', 'Nation', 'Nation: particle size', 'Size of each particle.', 25, 300, 5, 100),
    R('nationPSpeed', 'Nation', 'Nation: particle speed', 'How fast particles drift out. They speed up with the bass.', 25, 300, 5, 100),
    W('nationCover', 'Nation', 'Nation: match album cover colors', 'Layers 2 to 8 take their colors from the current cover. The custom colors below are not used while this is on.', true),
    R('nationCoverSpin', 'Nation', 'Nation: cover rotation', 'Spins the round cover like a record. 0 keeps it still.', -100, 100, 5, 0, ''),
    R('nationRange', 'Nation', 'Nation: dynamic range', 'Lower shows only the loudest peaks, higher lets quiet sounds move the ring.', 6, 40, 1, 10, ' dB'),
    R('nationBassStart', 'Nation', 'Nation: lowest frequency', 'Where the ring starts listening. Low is deep bass.', 2, 60, 1, 8, ''),
    R('nationSpan', 'Nation', 'Nation: frequency width', 'How much of the spectrum goes around the ring.', 50, 600, 10, 100),
    R('nationSharp', 'Nation', 'Nation: peak sharpness', 'Higher makes thinner, pointier peaks.', 50, 200, 5, 100),
    R('nationReach', 'Nation', 'Nation: rear layer reach', 'How much further the back layers stretch than the front one.', 0, 250, 5, 100),
    R('nationGap', 'Nation', 'Nation: layer spacing', 'Forces a rim around the layer in front. 0 is the original js.nation look.', 0, 300, 10, 0),
    R('nationOpacity', 'Nation', 'Nation: layer opacity', 'Lower makes the layers see-through.', 10, 100, 5, 100),
    O('nationStyle', 'Nation', 'Nation: layer style', 'Solid shapes or outlines only.', [['fill', 'Filled'], ['line', 'Outline']], 'fill'),
    R('nationLine', 'Nation', 'Nation: outline width', 'Used by the outline style.', 1, 12, 1, 3, ' px'),
    R('nationPBoost', 'Nation', 'Nation: particle bass boost', 'How much heavy bass speeds the particles up. 0 keeps them steady.', 0, 300, 10, 100),
    R('nationPOpacity', 'Nation', 'Nation: particle opacity', 'Brightness of the particles.', 10, 100, 5, 100),
    C('nationPColor', 'Nation', 'Nation: particle color', 'Color of the particles.', '#ffffff'),
    C('nationC1', 'Nation', 'Nation: layer 1 color', 'Front layer.', '#ffffff'),
    C('nationC2', 'Nation', 'Nation: layer 2 color', 'Color of layer 2.', '#ffff00'),
    C('nationC3', 'Nation', 'Nation: layer 3 color', 'Color of layer 3.', '#ff0000'),
    C('nationC4', 'Nation', 'Nation: layer 4 color', 'Color of layer 4.', '#ff66ff'),
    C('nationC5', 'Nation', 'Nation: layer 5 color', 'Color of layer 5.', '#333399'),
    C('nationC6', 'Nation', 'Nation: layer 6 color', 'Color of layer 6.', '#0000ff'),
    C('nationC7', 'Nation', 'Nation: layer 7 color', 'Color of layer 7.', '#33ccff'),
    C('nationC8', 'Nation', 'Nation: layer 8 color', 'Rearmost layer.', '#00ff00'),
  ];
  const DEF = {}; SPEC.forEach((s) => { DEF[s.k] = s.d; });
  const BY = {}; SPEC.forEach((s) => { BY[s.k] = s; });
  // Presets set the look; they never touch the master switch or the Performance group. Colors are only in presets that need them.
  const P = (o) => o;
  const PRESETS = [
    ['subtle', 'Subtle', P({ vizStyle: 'aura', vizImpact: 70, vizSens: 60, vizBass: 100, vizTreble: 90, vizAttack: 40, vizRelease: 35, vizPunch: 15, vizFloor: 14, vizSize: 45, vizThick: 40, vizLayers: 2, vizBars: 'auto', vizSpinSpeed: 0, vizSym: 'mirror', vizRound: 57, vizGap: 40, vizColor: 'cover', vizOpacity: 80, vizSat: 100, vizGlow: 35, vizSoft: 35, vizBlend: 'normal', vizFill: 'both', vizIdle: true, vizCoverReact: 8, vizBgReact: 10 })],
    ['balanced', 'Balanced', P({ vizStyle: 'aura', vizImpact: 100, vizSens: 70, vizBass: 110, vizTreble: 100, vizAttack: 50, vizRelease: 50, vizPunch: 40, vizFloor: 12, vizSize: 50, vizThick: 50, vizLayers: 3, vizBars: 'auto', vizSpinSpeed: 0, vizSym: 'mirror', vizRound: 57, vizGap: 40, vizColor: 'cover', vizOpacity: 100, vizSat: 110, vizGlow: 45, vizSoft: 25, vizBlend: 'screen', vizFill: 'both', vizIdle: true, vizCoverReact: 18, vizBgReact: 20 })],
    ['punchy', 'Punchy', P({ vizStyle: 'aura', vizImpact: 130, vizSens: 70, vizBass: 130, vizTreble: 100, vizAttack: 50, vizRelease: 50, vizPunch: 65, vizFloor: 12, vizSize: 50, vizThick: 50, vizLayers: 3, vizBars: 'auto', vizSpinSpeed: 0, vizSym: 'mirror', vizRound: 57, vizGap: 40, vizColor: 'cover', vizOpacity: 100, vizSat: 120, vizGlow: 60, vizSoft: 25, vizBlend: 'screen', vizFill: 'both', vizIdle: true, vizCoverReact: 35, vizBgReact: 40 })],
    ['bass', 'Bass', P({ vizStyle: 'aura', vizImpact: 170, vizSens: 70, vizBass: 200, vizTreble: 40, vizAttack: 90, vizRelease: 40, vizPunch: 100, vizFloor: 18, vizSize: 50, vizThick: 50, vizLayers: 3, vizBars: 'auto', vizSpinSpeed: 0, vizSym: 'mirror', vizRound: 57, vizGap: 40, vizColor: 'cover', vizOpacity: 100, vizSat: 120, vizGlow: 75, vizSoft: 25, vizBlend: 'screen', vizFill: 'both', vizIdle: true, vizCoverReact: 75, vizBgReact: 80 })],
    ['extreme', 'Extreme', P({ vizStyle: 'halo', vizImpact: 190, vizSens: 110, vizBass: 180, vizTreble: 140, vizAttack: 85, vizRelease: 70, vizPunch: 100, vizFloor: 8, vizSize: 65, vizThick: 70, vizLayers: 4, vizBars: '96', vizSpinSpeed: 25, vizSym: 'mirror', vizRound: 45, vizGap: 30, vizColor: 'rainbow', vizOpacity: 100, vizSat: 160, vizGlow: 100, vizSoft: 40, vizBlend: 'plus-lighter', vizFill: 'both', vizIdle: true, vizCoverReact: 70, vizBgReact: 80 })],
    ['minimal', 'Minimal', P({ vizStyle: 'wave', vizImpact: 60, vizSens: 60, vizBass: 100, vizTreble: 100, vizAttack: 45, vizRelease: 40, vizPunch: 0, vizFloor: 15, vizSize: 35, vizThick: 30, vizLayers: 1, vizBars: '48', vizSpinSpeed: 0, vizSym: 'mirror', vizRound: 57, vizGap: 0, vizColor: 'white', vizOpacity: 70, vizSat: 100, vizGlow: 0, vizSoft: 0, vizBlend: 'normal', vizFill: 'outline', vizIdle: false, vizCoverReact: 0, vizBgReact: 0 })],
    ['neon', 'Neon', P({ vizStyle: 'bars', vizImpact: 150, vizSens: 80, vizBass: 140, vizTreble: 130, vizAttack: 70, vizRelease: 55, vizPunch: 70, vizFloor: 10, vizSize: 55, vizThick: 45, vizLayers: 2, vizBars: '72', vizSpinSpeed: 10, vizSym: 'mirror', vizRound: 50, vizGap: 55, vizColor: 'gradient', vizColA: '#00f0ff', vizColB: '#ff2bd6', vizOpacity: 100, vizSat: 160, vizGlow: 90, vizSoft: 35, vizBlend: 'screen', vizFill: 'both', vizIdle: true, vizCoverReact: 25, vizBgReact: 45 })],
  ];

  const clampKey = (k, v) => {
    const sp = BY[k]; if (!sp) return v;
    if (sp.t === 'range') { v = +v; return isFinite(v) ? Math.min(sp.max, Math.max(sp.min, v)) : sp.d; }
    if (sp.t === 'select') { v = String(v); return sp.o.some((o) => o[0] === v) ? v : sp.d; }
    if (sp.t === 'color') return /^#[0-9a-f]{6}$/i.test(v) ? v : sp.d;
    return v === undefined ? sp.d : !!v;
  };
  // Old builds stored vizSpin (on/off) and a narrower sensitivity range: keep the owner's values.
  const fix = (s) => {
    if (s.vizSpin === true && s.vizSpinSpeed === undefined) s.vizSpinSpeed = 15;
    // once per revision: saved Nation values return to the defaults (the on/off switch stays). Rev 3 changed only two of them.
    if (s.nationRev !== 3) { SPEC.forEach((sp) => { if (sp.g === 'Nation' && sp.k !== 'nation' && (s.nationRev !== 2 || sp.k === 'nationSize' || sp.k === 'nationCover')) delete s[sp.k]; }); s.nationRev = 3; }
    SPEC.forEach((sp) => { const v = s[sp.k]; s[sp.k] = v === undefined ? sp.d : clampKey(sp.k, v); });
    return s;
  };
  Object.assign(MH.DEFAULTS, DEF);
  const mig = MH.migrateSettings; MH.migrateSettings = (raw) => fix(mig(raw));
  fix(S);

  const preset = () => { const hit = PRESETS.find((p) => Object.keys(p[2]).every((k) => S[k] === p[2][k])); return hit ? hit[0] : 'custom'; };
  MH.VIZ = { SPEC, BY, DEF, PRESETS, STYLES, clamp: clampKey, preset, get: (k) => clampKey(k, S[k]) };
})();
