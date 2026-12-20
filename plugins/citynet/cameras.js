// CAMERAS ON A NODE: a node with `cameras: "warden"` lists the WARDEN plate cameras (client/shared/warden-sites.js)
// and shows any one of them as a live feed: GLASS's picture from the pole, the corner, the time, which way the lens is pointing (warden.js, the
// same sweep GLASS draws), and who's in shot, read from the world's live Maps. No query; nothing written.
// This is the first piece of the city net's Reach (docs/proposals/city-net.md, phase 5).

import { getZone, getZonePlayers, getZoneNpcs, getZoneEnemies } from '../../server/engine/world.js';
import { WARDEN_SITES } from '../../client/shared/warden-sites.js';
import { wardenScan, wardenAim } from '../../client/shared/warden.js';
import { push, rule, wrap, COLS } from './screen.js';
import { mapWindow, skylineNear, skyState, farRoadsNear, FAR_ROAD_R, nearbyRegions } from '../flight/state.js';
import { streetActors } from '../../server/engine/street-actors.js';

const SYSTEMS = { warden: WARDEN_SITES };
export const camerasOf = (node) => SYSTEMS[node?.cameras] || null;
export const PAGE = 9;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
// a pan in the plan (x east, y south) as a compass point
const bearing = (a) => { const deg = (Math.atan2(Math.cos(a), -Math.sin(a)) * 180 / Math.PI + 360) % 360; return COMPASS[Math.round(deg / 45) % 8]; };

const where = (site) => String(getZone(site.zone)?.name || site.zone).toUpperCase();
const tag = (site) => site.id.replace(/^warden_/, '').replace('_', '-');

// The directory, a page of nine
export function paintDirectory(buf, list, page) {
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  push(buf, `WARDEN DIRECTORY  PAGE ${page + 1}/${pages}`);
  push(buf, rule());
  list.slice(page * PAGE, page * PAGE + PAGE).forEach((s, i) => buf.push(`[${i + 1}] ${tag(s)} ${where(s)}`.slice(0, COLS)));
  push(buf, rule());
  push(buf, `[#] VIEW${pages > 1 ? '  [N] NEXT PAGE' : ''}  [Q] BACK`);
}

// ENHANCE. A feed opens at the lowest resolution and [E] steps it up: a blocky picture and a count at first, then
// shapes, then names you can half read, then the lot. The picture is GLASS's own, painted on the player's machine from
// the pole's lens (client/game/js/panels/warden-shot.js) into the rows this leaves blank (`cam.row`, `cam.rows`), so
// the server sends only which pole, the level and the world round it, once per paint of the screen.
export const ENHANCE_MAX = 3;
export const PIC_ROWS = 12;          // the picture's rows on the 40 by 25 screen
const PIC_R = 4;                     // tiles of map round the pole: a camera on a junction sees a block or two
const LEVEL = ['320X200', '640X400', '1280X800', 'FULL'];

function h32(str) { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

// The world round the pole, in the shape every GLASS view takes (plugins/roomstage outlookPayload, smaller)
function camWorld(site) {
  const gx = site.x, gy = site.y;
  return { map: mapWindow({ grid_x: gx, grid_y: gy }, PIC_R), skyline: skylineNear(gx, gy, PIC_R), sky: skyState(gx, gy),
    roads: farRoadsNear(gx, gy, FAR_ROAD_R), regions: nearbyRegions(gx, gy), actors: streetActors(gx, gy, PIC_R) };
}

// A name as well as this level can read it: nothing, then a few letters, then most, then all
function readName(name, level) {
  if (level >= ENHANCE_MAX) return name;
  const keep = [0, 0.25, 0.6][level];
  return [...String(name)].map((c, i) => (c === ' ' || h32(name + i) < keep ? c : '#')).join('');
}

// One camera, now, at an enhance level
export function paintFeed(buf, site, nowMs = Date.now(), level = 0) {
  const t = nowMs / 1000, scan = wardenScan(site.id, wardenAim(site), t);
  const d = new Date(nowMs), hms = [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  buf.push(`WARDEN ${tag(site)}  ${hms}  ${scan.lit ? '*REC' : ' REC'}`.slice(0, COLS));
  push(buf, where(site));
  buf.push(`LOOKING ${bearing(scan.pan)}  RES ${LEVEL[level]}`.slice(0, COLS));
  const seen = [
    ...getZonePlayers(site.zone).map((p) => p.handle || p.name),
    ...getZoneNpcs(site.zone).map((n) => n.name),
    ...getZoneEnemies(site.zone).map((e) => e.name),
  ].filter(Boolean);
  const row = buf.length;
  for (let i = 0; i < PIC_ROWS; i++) buf.push('');
  if (!seen.length) push(buf, 'NOBODY IN SHOT.');
  else if (level === 0) push(buf, `${seen.length} ${seen.length === 1 ? 'SHAPE' : 'SHAPES'}. ENHANCE TO READ.`);
  else {
    push(buf, `IN SHOT: ${seen.length}`);
    for (const n of seen.slice(0, 5)) buf.push((' ' + readName(n.toUpperCase(), level)).slice(0, COLS));
    if (seen.length > 5) push(buf, ` AND ${seen.length - 5} MORE.`);
  }
  push(buf, rule());
  push(buf, `${level < ENHANCE_MAX ? '[E] ENHANCE  ' : ''}[R] REFRESH  [N] NEXT  [Q] BACK`);
  return { id: site.id, row, rows: PIC_ROWS, level, ...camWorld(site) };
}
