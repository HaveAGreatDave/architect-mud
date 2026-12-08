// The WARDEN plate cameras in GLASS (docs/proposals/specter-patrols.md): each pole near the eye, posed this frame as
// records for gl/street-beasts.js (the pieces are gl/warden-model.js). It scans from the clock (client/shared/warden.js),
// follows the walker when its window says so, and on the server's `warden_alarm` locks on, strobes red and blue and
// sounds its two-tone alarm from the pole.
import { WARDEN_SITES } from '../../../shared/warden-sites.js';
import { WARDEN, wardenScan, wardenTrackWindow, wardenAim } from '../../../shared/warden.js';
import { TILE_M } from '../../../shared/world-scale.js';
import { WARDEN_DIM as D } from './gl/warden-model.js';

const VIEW_M = 100;          // poles further than this from the eye aren't drawn
const LENS_M = 45;           // the lens is its own draw, so only near enough to see it move
const TRACK_NEAR_M = 22;     // a walker this close to a pole may be picked up
const HEAR_M = 90;           // the alarm is heard this far
const TURN = 3.2;            // how fast the head turns to a target, radians a second
const alarms = new Map();    // site id -> { until (performance.now ms), px, py }
const state = new Map();     // site id -> { pan, tilt, zoom, t, track: { win, from } | null, horn }

// plugins/patrol `warden_alarm`: { id, px, py, s }
export function wardenAlarm(msg) {
  if (!msg?.id) return;
  const a = alarms.get(msg.id) || {};
  alarms.set(msg.id, { ...a, until: performance.now() + 1000 * (msg.s || WARDEN.ALARM_S), px: +msg.px, py: +msg.py });
}

const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
function ease(cur, want, k) { return cur + wrap(want - cur) * k; }

// The records for this frame. `eye` is the walker's place in absolute tiles, `me` their id for the tracking window,
// `wcx, wcy` the window's centre the records are placed about, `light` { lum, lx, ly }.
export function wardenRecords(eye, me, wcx, wcy, now, light, play) {
  const out = [];
  if (!eye) return out;
  const tSec = Date.now() / 1000;
  for (const s of WARDEN_SITES) {
    const px = s.x + s.ox, py = s.y + s.oy;
    const dm = Math.hypot(px - eye.x, py - eye.y) * TILE_M;
    if (dm > VIEW_M) continue;
    const aim = wardenAim(s);
    let st = state.get(s.id);
    if (!st) { const sc = wardenScan(s.id, aim, tSec); st = { pan: sc.pan, tilt: sc.tilt, zoom: sc.zoom, t: now, track: null }; state.set(s.id, st); }
    const dt = Math.min(0.1, Math.max(0, (now - st.t) / 1000)); st.t = now;
    const al = alarms.get(s.id), alarmed = !!al && now < al.until;
    // what it wants to look at: the suspect, the walker it picked up, or its sweep
    const scan = wardenScan(s.id, aim, tSec);
    let want = scan.pan, tilt = scan.tilt, zoom = scan.zoom, lit = scan.lit ? 'lit' : null;
    if (alarmed) {
      want = Math.atan2(al.py - py, al.px - px);
      tilt = Math.atan2(D.HEAD_Y - 1.4, Math.max(2, Math.hypot(al.px - px, al.py - py) * TILE_M));
      zoom = 1; lit = 'amber';
    } else if (me && dm < TRACK_NEAR_M) {
      const w = wardenTrackWindow(s.id, me, tSec);
      if (w && (!st.track || st.track.win !== w.win)) st.track = { win: w.win, from: now };
      if (st.track && w && st.track.win === w.win && now - st.track.from < WARDEN.TRACK_S * 1000) {
        want = Math.atan2(eye.y - py, eye.x - px);
        tilt = Math.atan2(D.HEAD_Y - 1.5, Math.max(2, dm));
        zoom = Math.min(1, (now - st.track.from) / 1500); lit = 'amber';
      }
    }
    // it turns to a target at a motor's pace; the sweep's own easing already is one
    st.pan = ease(st.pan, want, Math.min(1, TURN * dt * 2));
    st.tilt += (tilt - st.tilt) * Math.min(1, 4 * dt);
    st.zoom += (zoom - st.zoom) * Math.min(1, 3 * dt);
    const base = { beast: 1, k: 1, a: 1, lum: light.lum, lx: light.lx, ly: light.ly };
    const at = (x, y, zM, hd, rear, tp) => ({ ...base, tp, id: s.id + tp, x: x - wcx, y: y - wcy, z: zM / TILE_M, hd, p: { rear } });
    out.push(at(px, py, 0, aim, 0, 'warden_pole'));
    const hx = px + Math.cos(aim) * D.ARM / TILE_M, hy = py + Math.sin(aim) * D.ARM / TILE_M;
    out.push(at(hx, hy, D.HEAD_Y, st.pan, -st.tilt, lit ? 'warden_head_' + lit : 'warden_head'));
    const r = D.LENS + st.zoom * D.RACK, fw = Math.cos(st.tilt) * r;
    if (dm < LENS_M || alarmed) out.push(at(hx + Math.cos(st.pan) * fw / TILE_M, hy + Math.sin(st.pan) * fw / TILE_M, D.HEAD_Y - Math.sin(st.tilt) * r, st.pan, -st.tilt, 'warden_lens'));
    // the bar: red and blue in turn while it's alarmed; dark, it's part of the pole
    const ph = Math.floor(now / 160) % 4;
    const bar = ph < 2 ? 'warden_bar_red' : 'warden_bar_blue';
    if (alarmed) out.push(at(px + Math.cos(aim) * 0.04 / TILE_M, py + Math.sin(aim) * 0.04 / TILE_M, D.BAR_Y, aim, 0, bar));
    if (alarmed && play && dm < HEAR_M) horn(st, now, px, py, dm, play);
  }
  return out;
}

// the two-tone alarm, a hi-lo pair every 1.1 s from the pole, falling off with distance
const HORN_MS = 1100;
const hornCue = (hi) => ({
  id: 'sfx_warden_alarm', name: 'sfx_warden_alarm', category: 'sfx', priority: 4,
  config: { duration: 0.55, layers: [
    { waveform: 'square', freq: hi ? 960 : 720, filter: { type: 'bandpass', freq: hi ? 1400 : 1100, q: 1.2 }, adsr: { a: 0.01, d: 0.05, s: 0.8, r: 0.06 }, gain: 0.32 },
    { waveform: 'sawtooth', freq: hi ? 480 : 360, filter: { type: 'lowpass', freq: 2200, q: 0.7 }, adsr: { a: 0.01, d: 0.05, s: 0.6, r: 0.06 }, gain: 0.18 },
  ] },
});
function horn(st, now, px, py, dm, play) {
  if (now - (st.horn || 0) < HORN_MS / 2) return;
  st.hi = !st.hi; st.horn = now;
  play(hornCue(st.hi), Math.max(0.05, 1 - dm / HEAR_M), px, py, D.HEAD_Y / TILE_M);
}
