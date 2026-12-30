// WORKING A SHIP'S HELM IN HER BRIDGE (docs/systems-helm.md "The helm in the room"): what your hands do at the console
// client/shared/helm-console.js lays out, and what it shows while nobody's at it.
//
// It decides nothing. Hands on the wheel, the telegraphs and the thruster go to the server as orders (`helm_hands`, a few
// a second while they're moving), every key on the worktop is a typed `helm` verb, and what the levers and the displays
// show is what she's been told and where client/shared/ship-motion.js has her. For about a second after you touch
// something it's your own hands that are drawn, so a lever doesn't wait for the server to come round and agree with it;
// after that it's her orders again, and an order she was refused goes back by itself.
//
//   createRoomHelm({ ship, host, send(cmd), raw(msg), sound(name), leave(), project([a, y, c]) → { x, y } (0..1) or null })
//     place(L, p)      where the console stands, again whenever the room's laid out again
//     tick(now, s)     s = { map, gx, gy, plot, plant }: poses what moves and paints what's changed
//     key(e, k, down)  a key while you're at the wheel: true when it was the helm's
//     press / hover    the pointer, in the picture (0..1): true, or the control under it
//     batch, ver, decals   what hangs on the room (gl/room-helm.js, helm-screens.js)
import { shipPose, shipKnot } from './glass/ships.js';
import { helmBatch, helmScreens } from './gl/room-helm.js';
import { createHelmScreens, askedOf } from './helm-screens.js';
import { WHEEL, consoleOf, helmControls, notchOf, valueOf, ringTo, bellName } from '../../../shared/helm-console.js';
import { consoleStrip, controlAt } from './room-console.js';

const MINE_MS = 1200;          // how long after you've touched it the levers are drawn as your hands left them
const SEND_MS = 120;           // orders go this often while your hands are moving, and once more when they stop
const SPIN = 110;              // rudder degrees a second the drawn wheel catches up at
const NUDGE_MS = 900;          // a click on the thruster is a push this long
const LAMP = { on: '#7ee0a2', warn: '#ffb04a', horn: '#fff2cf' };
const clamp = (v, m) => Math.max(-m, Math.min(m, v));
export const handsMsg = (h) => ({ type: 'helm_hands', rud: Math.round(h.rud), port: +h.port.toFixed(3), stbd: +h.stbd.toFixed(3), thr: +h.thr.toFixed(2) });

// What the console stands at with nobody's hands on it: by hand, what was last asked; under the autopilot, what it's doing
export function standing(pose, o, way) {
  const d = { orders: o }, hand = askedOf(d, 'port') != null;
  if (hand && !way?.stopping) return { rud: o.rud || 0, port: o.port || 0, stbd: o.stbd || 0, thr: o.thr || 0, hand };
  return { rud: pose.rud || 0, port: valueOf(notchOf(pose.port || 0)), stbd: valueOf(notchOf(pose.stbd || 0)), thr: 0, hand: false };
}

export function createRoomHelm({ ship, host, send, raw, sound = () => {}, leave = () => {}, project = () => null }) {
  let C = consoleOf('shiphelm'), CONTROLS = helmControls(C), screens = createHelmScreens(C.screens);
  let L = null, p = null, batch = null, ver = 0, sig = '', decals = null, held = false, was = 0, sum = null;
  // your hands: what they've asked for, when they last moved, what's down, and what's gone to the server
  let hands = null, touched = -1e9, sentAt = -1e9, unsent = false, drawn = null, hornTill = 0, thrTill = 0, now0 = 0;
  const down = new Map();   // key (or strip button) -> { act, by }

  const touch = () => { hands ||= { ...(sum || { rud: 0, port: 0, stbd: 0, thr: 0 }) }; touched = now0; unsent = true; return hands; };
  const engine = (id, v) => { const h = touch(); if (Math.abs(h[id] - v) > 1e-3) { h[id] = v; return true; } return false; };
  const order = (cmd) => { hands = null; unsent = false; touched = -1e9; send(cmd); };
  const DO = {
    wheel: (by) => { const h = touch(); h.rud = clamp(Math.round((h.rud + by * WHEEL.click) / WHEEL.click) * WHEEL.click, WHEEL.max); },
    midships: () => { touch().rud = 0; },
    ring: (by) => { const h = touch(), a = engine('port', ringTo(h.port, by)), b = engine('stbd', ringTo(h.stbd, by)); if (a || b) sound('bell'); },
    lever: (_, c) => { if (engine(c.side, c.v)) sound('bell'); },
    thrust: (by) => { touch().thr = by; thrTill = now0 + NUDGE_MS; },
    stop: () => { sound('bell'); order('helm stop'); }, auto: () => order('helm auto'), berth: () => order('helm berth'),
    horn: () => { hornTill = now0 + 1500; send('helm horn'); }, gangway: () => send('dock'), chase: () => { api.letGo(); send('helm chase'); }, leave: () => leave(),
  };
  const act = (what, by, c) => DO[what]?.(by, c);

  const strip = consoleStrip({ host, act, down });
  let over = null;   // the control under the pointer
  const at = (x, y, w, h) => controlAt(CONTROLS, project, x, y, w, h);

  const api = {
    get batch() { return batch; }, get ver() { return ver; }, get decals() { return decals; }, get held() { return held; }, get hands() { return hands; },
    place(L1, p1) {
      if (L === L1 && p === p1) return;
      const D = consoleOf(p1.form);
      if (D !== C) { C = D; CONTROLS = helmControls(C); screens = createHelmScreens(C.screens); }
      L = L1; p = p1; sig = '';
      decals = helmScreens(L, p).map((S) => ({ key: 'helm:' + S.id, id: S.id, src: screens.canvases[S.id], oneSided: true, holo: 1, opaque: true, quad: S.quad, n: S.n, fresh: true }));
    },
    take() { held = true; down.clear(); over = null; strip.show(C); },
    letGo() { if (hands && unsent) raw(handsMsg(hands)); held = false; down.clear(); hands = null; unsent = false; touched = -1e9; over = null; strip.hide(); },
    // the window lost the keyboard: nothing's held down any more, though she goes on doing what she was asked
    release() { if (![...down.values()].some((h) => h.act === 'thrust')) { down.clear(); return; } down.clear(); touch().thr = 0; },
    key(e, k, isDown) {
      const h = C.hands[k];
      if (!h || e.ctrlKey || e.metaKey || e.altKey) return false;
      if (h.hold) { if (isDown) down.set(k, h); else down.delete(k); return true; }
      if (isDown && !e.repeat) act(h.act, h.by);
      return true;
    },
    press(x, y, w, h) { const c = at(x, y, w, h); if (!c) return false; act(c.act, c.by, c); return true; },
    hover(x, y, w, h) { return (over = at(x, y, w, h)); },

    tick(now, s) {
      const dt = Math.min(0.1, Math.max(0, (now - was) / 1000)); was = now; now0 = now;
      const pose = shipPose(ship), kn = shipKnot(ship), way = s.plot?.way || null;
      if (!pose || !L) return;
      sum = standing(pose, kn?.o, way);
      // ── what's held down ──
      let turn = 0, push = 0;
      for (const h of down.values()) { if (h.act === 'wheel') turn += h.by; else if (h.act === 'thrust') push += h.by; }
      if (turn) { const h = touch(); h.rud = clamp(h.rud + Math.sign(turn) * WHEEL.rate * dt, WHEEL.max); }
      if (push) { const h = touch(); h.thr = Math.sign(push); thrTill = 0; } else if (hands?.thr && now > thrTill) touch().thr = 0;
      if (hands && unsent && now - sentAt >= SEND_MS) { sentAt = now; unsent = false; raw(handsMsg(hands)); }
      if (hands && !unsent && !down.size && now - touched > MINE_MS && !hands.thr) hands = null;
      // ── what moves on it ──
      const h = hands || sum, want = h.rud; drawn = drawn == null ? want : drawn + clamp(want - drawn, SPIN * dt);
      const lamps = { gangway: kn?.gw ? LAMP.on : null, berth: way?.to && !way.stopping ? LAMP.on : null, auto: !hands && !way?.to && !way?.stopping && Number.isFinite(kn?.o?.hdg) ? LAMP.on : null, stop: way?.stopping ? LAMP.warn : null, horn: now < hornTill ? LAMP.horn : null, chase: null };
      const show = { rud: Math.round(drawn * 4) / 4, port: h.port, stbd: h.stbd, thr: Math.round(h.thr * 10) / 10, lamps };
      const g = [show.rud, notchOf(show.port), notchOf(show.stbd), show.thr, ...Object.values(lamps)].join('|');
      if (g !== sig) { sig = g; batch = helmBatch(L, p, show); ver++; }
      // ── and what it says ──
      const painted = screens.tick(now, { pose, orders: kn?.o || null, way, plant: s.plant || null, dead: !!s.plot?.dead, wheel: s.plot?.wheel?.name || null, contacts: s.plot?.contacts || [], map: s.map, gx: s.gx, gy: s.gy });
      for (const id of painted) { const d = decals.find((q) => q.id === id); if (d) d.fresh = true; }
      strip.say(over?.tip || lines(h));
    },
    close() { api.letGo(); batch = null; decals = null; },
  };
  return api;
}
// The levers and the wheel in words, for the strip and whoever's reading it
export function lines(h) {
  const said = (v) => (notchOf(v) ? bellName(v) : 'stopped');
  const r = Math.round(h.rud), e = notchOf(h.port) === notchOf(h.stbd) ? `Both engines ${said(h.port)}` : `Port engine ${said(h.port)}, starboard ${said(h.stbd)}`;
  return `${e}. Wheel ${r ? Math.abs(r) + '° to ' + (r < 0 ? 'port' : 'starboard') : 'amidships'}.`;
}
