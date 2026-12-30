// NOBODY'S STAND-IN IN THE INK (client/game/js/panels/gl/actors.js drawDepth, gl/context.js ssaoPass). Whoever the street
// draws close up (gl/street-hd.js) has a crowd body too, which the main pass leaves out. The ink's depth pass drew it all the
// same, and its outline was laid on the ground: under somebody standing it was hidden, but passed out on the ground the two
// bodies are in different poses, and she had loose black lines round her arms, hat and boots (note 83, 2026-12-28).
//
//   - the crowd's depth pass leaves out whoever is close up when it's told to, and draws them when it isn't, bodies and heads;
//   - the main pass and the mirror are as they were: left out only when the close-up level has drawn;
//   - context.js hands the depth pass what the last main pass did.
//
//   node scripts/shapes/ink-stand-in.mjs
//
// A recording GL, no browser.
import { readFileSync } from 'node:fs';
import { createActorLayer } from '../../client/game/js/panels/gl/actors.js';
import { actorBake } from '../../client/game/js/panels/actor3d.js';

const bad = [];
let set = [], draws = 0;
const name = new Map();
const gl = new Proxy({ drawingBufferWidth: 800, drawingBufferHeight: 600 }, {
  get(t, k) {
    if (k in t) return t[k];
    if (typeof k !== 'string') return undefined;
    if (/^[A-Z0-9_]+$/.test(k)) return 1;
    if (k === 'getUniformLocation') return (p, n) => { const o = {}; name.set(o, n); return o; };
    if (k === 'getAttribLocation') return () => 1;
    if (k === 'getShaderParameter' || k === 'getProgramParameter' || k === 'checkFramebufferStatus') return () => 1;
    if (k === 'getParameter') return () => 16384;
    if (k === 'getExtension') return () => null;
    if (k === 'getShaderInfoLog' || k === 'getProgramInfoLog') return () => '';
    if (k === 'uniform1f') return (o, v) => { if (name.get(o) === 'uHideHD') set.push(v); };
    if (/^draw/.test(k)) return () => { draws++; };
    return () => ({});
  },
});
const bake = actorBake(), rec = { actor: 1, close: 1, x: 0, y: 5, z: 0, s: 0.05, hd: 0, clip: 'die', ph: 0.99, clip2: null, ph2: 0, mix: 0, lum: 1, a: 1, lod: 0, hl: 1,
  o: { coat: [80, 80, 80], legs: [60, 60, 60], skin: [180, 140, 110], hair: [40, 30, 20], shoes: [20, 20, 20], mat: null, body: null, silhouette: 0 } };
const layer = createActorLayer(gl), cam = { W: 800, H: 600, FL: 500, depth: 500, horizonY: 300, near: 0.05, EH: 0.1, back: 0, sinh: 0, cosh: 1, fx: 0, fy: 0 }, VP = new Float32Array(16);
try { layer.upload([rec], bake); } catch (e) { bad.push(`the crowd wouldn't take one person: ${e.message}`); }
const pass = (what, f, want) => { set = []; draws = 0; f(); if (!draws || !set.length) bad.push(`${what}: drew nothing, so this checked nothing`); else if (set.some((v) => v !== want)) bad.push(`${what}: uHideHD is ${set.join(', ')}, not ${want}`); };
pass('the ink\'s depth with the close-up level up', () => layer.drawDepth(VP, cam, true), 1);
pass('the ink\'s depth before it\'s up', () => layer.drawDepth(VP, cam, false), 0);
pass('the main pass with the close-up level up', () => layer.draw(cam, 600, { vp: VP, hideHD: true }), 1);
pass('the mirror', () => layer.draw(cam, 600, { vp: VP }), 0);
const ctx = readFileSync(new URL('../../client/game/js/panels/gl/context.js', import.meta.url), 'utf8');
if (!/actorLayer\(\)\.drawDepth\(vp, cam, hidHD\)/.test(ctx) || !/opts\.hideHD = hidHD = /.test(ctx)) bad.push('context.js no longer tells the ink\'s depth pass who the main pass left out');

if (bad.length) { console.error(`ink-stand-in: ${bad.length} problem(s)\n  ` + bad.join('\n  ')); process.exit(1); }
console.log('ink-stand-in: ok (whoever is drawn close up is out of the ink\'s depth)');
