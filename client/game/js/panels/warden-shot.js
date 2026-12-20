// A WARDEN POLE'S PICTURE ON THE CITY NET (plugins/citynet/cameras.js). The board leaves rows of the 40 by 25 screen
// blank and says which pole; this paints GLASS from that pole's lens into them, live, a few times a second, and cuts it
// down to the C64's sixteen colours, blockier at the lower enhance levels. The pole's pan, tilt and zoom are the same
// sweep the pole in the street turns through (client/shared/warden.js), so the picture moves as the camera does.
//
// ⚠ ITS OWN GLASS VIEW, ON ITS OWN CANVAS (as glass/outlook.js paints the city out of a high window): a hidden
// windshield id, painted at a small size and copied off. `stopShot` disposes it, or its GL context stays for the page.
import { loadWindshield, paintWindshield, disposeWindshield, ensureWindshieldStyles, viewFocal, viewLatFocal } from './windshield-lazy.js';
import { lensOf } from './room-view.js';
import { WARDEN_SITES } from '../../../shared/warden-sites.js';
import { wardenScan, wardenAim } from '../../../shared/warden.js';
import { m2t } from '../../../shared/world-scale.js';
import { WARDEN_DIM as D } from './gl/warden-model.js';

// the C64's palette (Pepto's), which every picture is cut down to
const C64 = [[0, 0, 0], [255, 255, 255], [104, 55, 43], [112, 164, 178], [111, 61, 134], [88, 141, 67], [53, 40, 121], [184, 199, 111],
  [111, 79, 37], [67, 57, 0], [154, 103, 89], [68, 68, 68], [108, 108, 108], [154, 210, 132], [108, 94, 181], [149, 149, 149]];
// the picture's pixels across, by enhance level: the 320 by 200 screen's own and coarser
const ACROSS = [64, 120, 200, 320];
const PAINT_MS = 250;            // four frames a second: a camera feed, not a game
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

let cur = null;   // { key, id, el, out, msg, at, ready, failed }

const near = (r, g, b) => {
  let best = 0, bd = Infinity;
  for (let i = 0; i < 16; i++) { const p = C64[i], d = (p[0] - r) ** 2 * 0.3 + (p[1] - g) ** 2 * 0.59 + (p[2] - b) ** 2 * 0.11; if (d < bd) { bd = d; best = i; } }
  return C64[best];
};

// The view from the pole now: the head out on its arm, the lens on the sweep
function viewNow(msg, W, H) {
  const site = WARDEN_SITES.find((s) => s.id === msg.id);
  if (!site) return null;
  const aim = wardenAim(site), scan = wardenScan(site.id, aim, Date.now() / 1000);
  const x = site.ox + Math.cos(aim) * m2t(D.ARM), y = site.oy + Math.sin(aim) * m2t(D.ARM);
  // a zoomed lens is narrower: 70 degrees wide open, 38 racked in
  const { k } = lensOf(viewLatFocal(1000, null) / 500, viewFocal(1000, 1) / 1000, W, H, 70 - 32 * (scan.zoom || 0));
  const sky = msg.sky || {};
  return {
    external: true, hideOwnShip: true, bare: true, noWxBadge: true, still: true, phase: 'cruise', worldBlend: 1, resFloor: 1,
    heading: 0, height: 0, speed: 0, hour: Math.floor((sky.hour ?? new Date().getHours()) * 20) / 20, moon: sky.moon, weather: sky.weather, wxField: sky.field, wxGround: sky.ground, event: sky.event || null,
    map: msg.map, skyline: msg.skyline, mapCenter: { x: site.x, y: site.y }, mapOffset: { x: 0, y: 0 },
    acX: site.x, acY: site.y, airport: 'default', actors: msg.actors || [], contacts: null, roads: msg.roads, regions: msg.regions,
    // pan is in the plan (x east, y south, 0 east); GLASS's yaw is a compass heading
    freeCam: { x, y, z: m2t(D.HEAD_Y - 0.15), yaw: ((scan.pan * 180) / Math.PI + 90 + 360) % 360, pitch: -(scan.tilt || 0), roll: 0, fov: k },
    nearStill: true,
  };
}

// Paint the pole's picture if it's due, and hand back the canvas to draw (the last good frame between paints), or null
// while nothing has been painted yet. `msg` is the screen's `cam`.
export function wardenShot(msg) {
  if (!msg?.id || !Array.isArray(msg.map)) { stopShot(); return null; }
  const key = msg.id;
  if (!cur || cur.key !== key) {
    stopShot();
    const id = 'warden-shot-' + Math.random().toString(36).slice(2, 8);
    const el = document.createElement('canvas');
    el.id = id; el.width = 320; el.height = 200;
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, { position: 'fixed', left: '-10000px', top: '0', width: '320px', height: '200px', visibility: 'hidden', pointerEvents: 'none' });
    document.body.appendChild(el);
    const out = document.createElement('canvas'); out.width = 320; out.height = 200;
    cur = { key, id, el, out, msg, at: 0, ready: false, failed: false, shown: false };
    const me = cur;
    loadWindshield().then(() => { ensureWindshieldStyles(); me.ready = true; }).catch((e) => { me.failed = true; console.warn('[warden-shot] no GLASS for the feed:', e?.message); });
  }
  cur.msg = msg;
  const now = performance.now();
  if (cur.ready && !cur.failed && now - cur.at >= PAINT_MS) {
    cur.at = now;
    try {
      const v = viewNow(msg, 320, 200);
      if (v) { paintWindshield(cur.id, v); grab(cur, msg.level | 0); cur.shown = true; }
    } catch (e) { cur.failed = true; console.warn('[warden-shot] the feed failed:', e?.message); }
  }
  return cur.shown ? cur.out : null;
}

// GLASS's frame, down to the level's pixels and the C64's colours, ordered-dithered, stretched back to 320 by 200
function grab(c, level) {
  const across = ACROSS[Math.max(0, Math.min(3, level))], down = Math.round(across * 200 / 320);
  const small = c.small && c.small.width === across ? c.small : (c.small = Object.assign(document.createElement('canvas'), { width: across, height: down }));
  const sg = small.getContext('2d', { willReadFrequently: true });
  sg.imageSmoothingEnabled = true;
  sg.drawImage(c.el, 0, 0, across, down);
  const img = sg.getImageData(0, 0, across, down), d = img.data;
  for (let y = 0; y < down; y++) for (let x = 0; x < across; x++) {
    const i = (y * across + x) * 4, t = (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 40;
    const p = near(d[i] + t, d[i + 1] + t, d[i + 2] + t);
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255;
  }
  sg.putImageData(img, 0, 0);
  const g = c.out.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(small, 0, 0, 320, 200);
}

// The feed's gone off the screen
export function stopShot() {
  if (!cur) return;
  const c = cur; cur = null;
  try { disposeWindshield(c.id); } catch { /* never loaded */ }
  c.el.remove();
}
