// What an eruption does to an aircraft: its ash gets in the engines, and its bombs are in the air with you.
//
// Both are worked out from the mountain's clock and the day's wind (client/shared/fallout.js), which is what the canopy
// draws them from, so the cloud and the bomb that catch you are ones you could see and fly round. Called once a tick from
// rollHazards (hazards.js), airborne only.
//
// THE ASH. An engine takes in more of it the harder it's working, so easing the throttle is what buys you time, as it does
// in a real one. Past CHOKED it stops, and you glide. It clears itself in clean air and relights: there's no verb.
import { landforms, BAND_Z, landformBands } from '../../client/shared/wildlands.js';
import { eruptionAt } from '../../client/shared/eruption.js';
import { ASH_WORD, BOMB_HIT, bombPath, bombsUp, clearOf } from '../../client/shared/fallout.js';
import { altitudeTiles } from '../../client/shared/flight-height.js';
import { getAshAtGrid, getDayWind } from '../../server/engine/environment.js';
import { crash, syncEngineTemp, toOccupants } from './state.js';

export const CHOKED = 4, CLEAR = 2;   // ash in the engine that stops it, and that lets it start again
const FIRED = landforms().filter((l) => l.eruption && l.peakTiers);
const WAYS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const wayOf = (dx, dy) => WAYS[Math.round(((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360) / 45) % 8];
const where = (live) => {
  const near = (f, g) => (Number.isFinite(f) && Math.abs(f - g) <= 1 ? f : g);
  return { x: near(live.fx, live.row.grid_x), y: near(live.fy, live.row.grid_y), z: altitudeTiles(live.cont?.altitude ?? 0) };
};
const heat = (live, n) => { if (live.engines?.length) { for (const e of live.engines) e.temp += n; syncEngineTemp(live); } else live.row.engine_temp += n; };

/** One tick of it. True when it brought her down. `now` and `ash` are for the regress suite. */
export async function rollVolcano(live, now = Date.now(), ash = null) {
  if (!FIRED.length) return false;
  const at = where(live), a = live.row;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
  const was = live._volcanoAt; live._volcanoAt = { ...at, ms: now };

  // ── the ash ──
  const k = ash ?? getAshAtGrid(at.x, at.y), motors = live.type?.fuel_type === 'charge';
  if (k >= ASH_WORD) {
    live.ashIn = (live.ashIn || 0) + k * (live.flameout ? 0.2 : 0.35 + 0.65 * (a.throttle || 0) / 100);
    a.damage = Math.min(1, a.damage + 0.008 * k);
    heat(live, 9 * k);
    if (!live._ashTicks) {
      const l = FIRED.reduce((p, q) => (Math.hypot(q.x - at.x, q.y - at.y) < Math.hypot(p.x - at.x, p.y - at.y) ? q : p)), c = clearOf(l, at.x, at.y, getDayWind());
      toOccupants(live, `<span class="text-amber">⚠ ASH: the sky goes brown and the glass starts to frost over with scratches. Ease the throttle, because the ${motors ? 'motors are' : 'engine is'} breathing it. Clear air is nearest to the ${wayOf(c.x, c.y)}.</span>`);
    } else if (live._ashTicks % 5 === 0 && !live.flameout) toOccupants(live, `<span class="text-amber">⚠ Ash is packing the intakes and the temp's climbing. Hull ${Math.round((1 - a.damage) * 100)}%.</span>`);
    live._ashTicks = (live._ashTicks || 0) + 1;
    if (a.damage >= 1) { await crash(live, 'ash'); return true; }
  } else {
    live._ashTicks = 0;
    if (live.ashIn) live.ashIn = Math.max(0, live.ashIn - 0.5);
  }
  if (!live.flameout && live.ashIn >= CHOKED) {
    live.flameout = true;
    toOccupants(live, `<span class="text-red">⚠ ENGINE OUT: ${motors ? 'the motors choke on ash and trip out' : 'the engine bangs twice and stops, choked with ash'}. Glide for clear air and it should relight.</span>`);
  } else if (live.flameout && live.ashIn < CLEAR) {
    live.flameout = false;
    toOccupants(live, `<span class="text-green">The ${motors ? 'motors clear and spin' : 'engine coughs, spits grit and catches'}. You have power again.</span>`);
  }

  // ── the bombs ── both of you moved since the last tick, so the pair is stepped along together
  if (!was || now - was.ms > 10_000 || now <= was.ms) return false;
  for (const l of FIRED) {
    if (Math.hypot(at.x - l.x, at.y - l.y) > (l.solidRadius || l.radius) * 1.3) continue;
    const z0 = l.peakTiers * BAND_Z * (l.craterFloor ?? 0.7) + 1, steps = Math.ceil((now - was.ms) / 100);
    for (let i = 1; i <= steps; i++) {
      const q = i / steps, ms = was.ms + (now - was.ms) * q, x = was.x + (at.x - was.x) * q, y = was.y + (at.y - was.y) * q, z = was.z + (at.z - was.z) * q;
      for (const b of bombsUp(l, eruptionAt(l.eruption, ms))) {
        if (b.up > b.T) continue;
        const p = bombPath(l, b, b.up, z0, landformBands(b.x, b.y) * BAND_Z);
        if (Math.hypot(p.x - x, p.y - y, p.z - z) > BOMB_HIT) continue;
        const key = b.i + ':' + Math.round((ms / 1000 - b.up) / 5);
        if (live._bombHit === key) continue;   // the same one, still beside you
        live._bombHit = key;
        a.damage = Math.min(1, a.damage + 0.34);
        heat(live, 25);
        toOccupants(live, '<span class="text-red">⚠ LAVA BOMB: a rock the size of a car, still glowing, takes a piece out of her on its way past.</span>');
        if (a.damage >= 1) { await crash(live, 'bomb'); return true; }
      }
    }
  }
  return false;
}
