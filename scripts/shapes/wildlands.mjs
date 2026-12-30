// Gate for the wildlands (client/shared/wildlands.js): the ground between the placed regions.
//
// What it holds, each of which fails silently in the picture:
//   1. the baked field is fresh against content/zones and content/map (a moved region otherwise
//      leaves every halo, and the coast, where the region used to be);
//   2. every biome it answers is in the ground palette, and every terrain is a real terrain —
//      an unknown biome paints as the fallback colour and nobody notices;
//   3. the coast is continuous: a row north of the coast line is sea right across the map;
//   4. each region's halo biome is what you find just outside it;
//   5. every landform's cone falls away from its crater;
//   6. it is a pure function: the same tile asked twice gives the same answer;
//   9. the carved relief shipped, flat under every placed tile, with the volcano still a mountain;
//  10. the flora shipped, every species is drawable and found somewhere, and the plants are pure.
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { BIOME_GROUND } from '../../client/shared/ground-palette.js';
import { wildlandsAt, wildlandsRect, landforms, landformHeight, coneAt, flowAt, landformTile, reliefAt, groundZ, rangeHeight, decodeCarve, BAND_Z } from '../../client/shared/wildlands.js';
import { buildRange } from '../../client/game/js/panels/gl/volcano.js';
import { WILDLANDS_FIELD as F } from '../../client/shared/wildlands-field.js';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? ' — ' + detail : ''}`); };

// 1. fresh
try { execFileSync(process.execPath, ['scripts/content/bake-wildlands.mjs', '--check'], { stdio: 'pipe' }); }
catch (e) { check('field is fresh', false, String(e.stderr || e.message).trim()); }

// 2. vocabulary
const terrains = new Set(Object.keys(JSON.parse(readFileSync('content/map/terrain.json', 'utf8')).terrains));
const r = wildlandsRect();
const badBiome = new Set(), badTerrain = new Set();
for (let y = r.y0; y <= r.y1; y += 3) for (let x = r.x0; x <= r.x1; x += 3) {
  const at = wildlandsAt(x, y);
  for (const [b] of at.blend) if (!BIOME_GROUND[b]) badBiome.add(b);
  if (!terrains.has(at.terrain)) badTerrain.add(at.terrain);
}
check('every biome is in the ground palette', !badBiome.size, [...badBiome].join(', '));
check('every terrain is a real terrain', !badTerrain.size, [...badTerrain].join(', '));

// 3. coast
let dry = 0;
for (let x = r.x0; x <= r.x1; x++) if (!wildlandsAt(x, F.coastY - 16).sea) dry++;
check('the sea runs the whole way along the coast', dry === 0, `${dry} dry tiles on row ${F.coastY - 16}`);

// 4. halos: ring each region 6 tiles out and ask what the ground is
for (const [id, h] of Object.entries(F.halo)) {
  const c = F.centres[id]; if (!c) { check(`halo ${id}`, false, 'region has no tiles'); continue; }
  let hit = 0, n = 0;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 24) {
    // walk out from the centre until the region's own distance plane says 6 tiles
    for (let d = 1; d < 200; d++) {
      const x = Math.round(c[0] + Math.cos(a) * d), y = Math.round(c[1] + Math.sin(a) * d);
      const at = wildlandsAt(x, y);
      if (at.edge || at.sea || at.landform) continue;
      if (d > 4) { n++; if (at.blend.some(([b, w]) => b === h.biome && w > 0.3)) hit++; break; }
    }
  }
  check(`${id}'s ${h.biome} shows round it`, n && hit / n > 0.5, `${hit}/${n}`);
}

// 5. landforms
for (const l of landforms().filter((q) => q.kind === 'range')) {
  // Every summit and pass on the spine stands near the height the content gives it, the ground is flat
  // off the end of it, and it's one answer to the tile.
  let low = 0, tall = 0;
  for (const [x, y, h] of l.spine) {
    let best = 0;
    for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) { const c = coneAt(x + dx, y + dy); if (c) best = Math.max(best, c.bands); }
    if (best < h * l.peakTiers * 0.55) low++;
    tall = Math.max(tall, best);
  }
  check(`${l.name}: its summits stand up`, low === 0 && tall > l.peakTiers * 0.75, `${low} low, tallest ${tall.toFixed(1)} of ${l.peakTiers}`);
  check(`${l.name}: nothing outside its box`, !coneAt(l.box.x0 - 1, l.y) || coneAt(l.box.x0 - 1, l.y).id !== l.id);
  const [sx, sy] = l.spine[Math.floor(l.spine.length / 2)];
  check(`${l.name}: the map calls it by name`, !!wildlandsAt(sx, sy).landform);
  // It's been carved (scripts/content/range-carve.mjs), and the carving kept inside the outline the highways are clear of.
  const c = F.carve?.[l.id];
  check(`${l.name}: it's been carved`, !!c);
  if (c) {
    const grew = [];
    for (let y = Math.floor(l.box.y0); y <= l.box.y1; y++) for (let x = Math.floor(l.box.x0); x <= l.box.x1; x++) if (coneAt(x, y)?.id === l.id && !(rangeHeight(x, y) > 0)) grew.push(`${x},${y}`);
    check(`${l.name}: no tile of it stands outside its outline`, !grew.length, `${grew.length} do: ${grew.slice(0, 4).join(' ')}`);
    // Water runs off it: a hollow with no way out is a pit the erosion never makes.
    const v = decodeCarve(c); let pits = 0, on = 0;
    for (let y = 1; y < c.h - 1; y++) for (let x = 1; x < c.w - 1; x++) {
      const k = y * c.w + x; if (!v[k]) continue; on++;
      if ([1, -1, c.w, -c.w, c.w + 1, c.w - 1, 1 - c.w, -c.w - 1].every((d) => v[k + d] > v[k])) pits++;
    }
    check(`${l.name}: its valleys drain`, on > 5000 && pits / on < 0.01, `${pits} pits in ${on} cells`);
    // What's drawn is what's hit: the mesh against coneAt, between its points as well as on them.
    const g = buildRange(l, coneAt, BAND_Z); let r; do r = g.next(); while (!r.done);
    const { verts, idx } = r.value, S = 10; let worst = 0, at = '';   // 10 is volcano.js STRIDE
    for (let t = 0; t < idx.length; t += 3 * 7) {
      const m = [0, 1, 2].map((q) => (verts[idx[t] * S + q] + verts[idx[t + 1] * S + q] + verts[idx[t + 2] * S + q]) / 3), k = coneAt(m[0], m[1]);
      if (!k || k.id !== l.id || k.bands * BAND_Z < 1) continue;   // the foot goes under the ground, and Cinder stands over some of it
      const d = Math.abs(m[2] - k.bands * BAND_Z); if (d > worst) { worst = d; at = `${m[0].toFixed(1)},${m[1].toFixed(1)}`; }
    }
    check(`${l.name}: the mesh is the ground you hit`, worst < 0.5, `${worst.toFixed(2)} off at ${at}`);
  }
}
for (const l of landforms()) if (l.kind === 'volcano') {
  if (l.runs && l.peakTiers) {
    // The flows: every one starts and stops on the cone, live ones are lava there and cold ones aren't,
    // and none runs over the ledge an aircraft lands on.
    const span = l.solidRadius - l.crater, bad = [];
    for (const q of l.runs) {
      const r = l.crater + (Math.max(0.02, q.from) + q.reach) / 2 * span, f = flowAt(l, q, r), at = f && coneAt(f.x, f.y);
      if (q.reach >= 1 || !f || !at || (at.part === 'lava') === q.cold && at.cold > 0) bad.push(`${q.seed}${q.cold ? ' cold' : ''}${q.lobe ? ' lobe' : ''}`);
    }
    check(`${l.name}: its flows lie on the cone`, !bad.length, bad.join(', '));
    if (l.ledge) {
      let over = 0;
      for (let a = 0; a < 6.28; a += 0.3) for (let r = 0; r <= l.ledge.r; r += 1) { const c = coneAt(l.ledge.x + Math.cos(a) * r, l.ledge.y + Math.sin(a) * r); if (c && Math.min(c.flow ?? 99, c.cold ?? 99) < 1.5) over++; }
      check(`${l.name}: no flow crosses the ledge`, over === 0, `${over} points`);
    }
  }
  if (l.runs && l.peakTiers && l.runs.some((q) => q.falls)) {
    // A fall drops, and the flow never runs uphill to reach one or to leave it.
    const { buildFlows } = await import('../../client/game/js/panels/gl/volcano.js');
    for (const q of l.runs) for (const f of q.falls || []) {
      const at = (r) => { const p = flowAt(l, q, r); return coneAt(p.x, p.y).bands; };
      let up = 0; for (let r = f.r - 5; r < f.r + 5; r += 0.25) if (at(r + 0.25) > at(r) + 0.05) up++;
      check(`${l.name}: the fall at ${f.r.toFixed(1)} tiles is downhill all the way`, up === 0, `${up} rises`);
      check(`${l.name}: the fall at ${f.r.toFixed(1)} tiles is a cliff`, at(f.r - 0.3) - at(f.r + 0.3) > f.drop * 0.8, `${(at(f.r - 0.3) - at(f.r + 0.3)).toFixed(1)} bands`);
    }
    // A flow's clock counts from a multiple of 128 so an eruption's surge can tell them apart.
    const g = buildFlows(l, coneAt, 0.42, flowAt); let s = g.next(); while (!s.done) s = g.next();
    const v = s.value.verts, live = new Set(); let longest = 0;
    for (let i = 0; i < v.length; i += 10) if (v[i + 9] < 9.995) { live.add(Math.floor(v[i + 7] / 128)); longest = Math.max(longest, v[i + 7] % 128); }
    check(`${l.name}: every live flow has its own clock, under 128 long`, live.size === l.runs.filter((q) => !q.cold).length && longest < 120, `${live.size} clocks, the longest ${longest.toFixed(0)}`);
    check(`${l.name}: its flows are whole`, v.every(Number.isFinite));
  }
  if (l.eruption) {
    const { eruptionAt, eruptionSlot, eruptionShape, moodAt, quakesIn, KINDS, BUILD, SLIDES, SLIDE_RUN } = await import('../../client/shared/eruption.js');
    const e = l.eruption, bad = [], kinds = {}, great = [];
    for (let n = 1996800; n < 1996800 + 2400; n++) {
      const q = eruptionSlot(e, n), t0 = q.start / 1000 - n * e.every;
      kinds[q.kind] = (kinds[q.kind] || 0) + 1; if (q.kind === 'blast' && q.size === 1) great.push(q.start / 1000 + BUILD);
      if (t0 < 0 || t0 + q.last + 95 > e.every + 0.01 || !(q.size >= 0.65 && q.size <= 1)) bad.push(n);
      if (eruptionAt(e, q.start + (BUILD + 5) * 1000).power < 0.3 * KINDS[q.kind].loud || eruptionAt(e, q.start - 1000).power > 0) bad.push(n);
    }
    check(`${l.name}: every eruption fits its slot, and goes off when it says`, !bad.length, `${bad.length} don't`);
    check(`${l.name}: an eruption starts and ends at nothing`, eruptionShape(e, 0).power === 0 && eruptionShape(e, e.last).power < 1e-6);
    // Every part of every kind is at nothing at both ends, and none of them steps in between.
    const jump = [];
    for (const kind of Object.keys(KINDS)) { let p = eruptionShape(e, 0, 1, kind); for (let t = 0; t <= e.last * KINDS[kind].last + 96; t += 0.1) { const s = eruptionShape(e, t, 1, kind); for (const k of ['power', 'fire', 'ash', 'steam', 'lake']) if (Math.abs(s[k] - p[k]) > 0.25 || !(s[k] >= 0)) jump.push(`${kind} ${k} at ${t.toFixed(1)}`); p = s; } }
    // What it does to people: the bombs the server hurts them with are the ones drawn, as bits of one int.
    const F = await import('../../client/shared/fallout.js'), all = Array.from({ length: F.BOMBS }, (_, i) => F.bombOf(l, i)), camp = l.camp;
    check(`${l.name}: every bomb leaves inside its round and comes down on the mountain`, F.BOMBS < 31 && all.every((b) => b.late >= 0 && b.late < F.ROUND && Math.hypot(b.x - l.x, b.y - l.y) < (l.solidRadius || l.radius)));
    if (camp) check(`${l.name}: and none on the camp at its foot`, all.every((b) => Math.hypot(b.x - camp.x, b.y - camp.y) > camp.r + F.BOMB_HIT));
    const wind = { dir: 90, kph: 20 }, D = F.driftOf(wind, l), cloud = (t) => [{ t, size: 1, reach: F.ashReach(1) }], at = (a, o, t = 200 + a / D.u) => F.ashFrom(l, cloud(t), l.x + a, l.y + o, D);
    check(`${l.name}: its ash thins down the wind and to the sides, and none goes up it`, at(20, 0) > at(80, 0) && at(80, 0) > at(180, 0) && at(80, 0) > at(80, 15) && at(-30, 0) === 0 && at(80, 60) === 0, [20, 80, 180].map((a) => at(a, 0).toFixed(2)).join(' '));
    check(`${l.name}: ash gets there when the wind has carried it`, at(100, 0, BUILD + 100 / D.u - 5) === 0 && at(100, 0, BUILD + 100 / D.u + 200) > 0.2);
    check(`${l.name}: no kind of eruption steps`, !jump.length, jump.slice(0, 3).join('; '));
    check(`${l.name}: a blast's avalanches are down before it's over`, SLIDES.every((s) => BUILD + s + SLIDE_RUN < e.last * KINDS.blast.last + 95));
    if (e.cycle) {
      check(`${l.name}: all four kinds happen, and a great blast each cycle`, Object.keys(KINDS).every((k) => kinds[k] > 100) && Math.abs(great.length - 2400 / e.cycle) <= 1, `${JSON.stringify(kinds)}, ${great.length} great`);
      const at = (s) => moodAt(e, s * 1000), near = great.slice(1, 40), quakes = (a, b) => near.reduce((n, g) => n + quakesIn(e, (g + a) * 1000, (g + b) * 1000).length, 0) / near.length;
      check(`${l.name}: it's restless before a great blast and quiet after`, near.every((g) => at(g - 300).unrest > 0.8 && at(g - 7200).unrest < at(g - 3600).unrest && at(g + 3600).unrest < 0.05));
      check(`${l.name}: with quakes in the hour before and none in the hour after the next`, quakes(-3600, 0) > 5 && quakes(3600, 7200) < 0.5, `${quakes(-3600, 0)} and ${quakes(3600, 7200)}`);
      check(`${l.name}: ash lies after it, and is gone by the next`, near.every((g) => at(g + 600).fall > 0.7 && at(g - 60).fall < 0.01));
    }
  }
  if (l.breach && l.peakTiers) {
    // The breach shows the lake: down its middle nothing stands above the crater's floor.
    const b = l.breach.bearing * Math.PI / 180, floor = (l.craterFloor ?? 0.7) * l.peakTiers;
    let over = 0; for (let d = 3; d < l.solidRadius; d += 0.5) { const c = coneAt(l.x + Math.cos(b) * d, l.y + Math.sin(b) * d); if (c && c.id === l.id && c.bands > floor * 1.04) over++; }
    check(`${l.name}: the breach is open to the lake`, over === 0, `${over} points stand in it`);
  }
  if (l.ledge) check(`${l.name}: its landing bench is flat, and low enough to land on`, (() => {
    const at = [[0, 0], [l.ledge.r - 0.5, 0], [0, l.ledge.r - 0.5], [-l.ledge.r + 0.5, 0]].map(([dx, dy]) => coneAt(l.ledge.x + dx, l.ledge.y + dy));
    return at.every((c) => c?.part === 'ledge' && Math.abs(c.bands - at[0].bands) < 0.01) && at[0].bands * 0.42 < 6 && landformTile(l.ledge.x, l.ledge.y)?.part === 'ledge';
  })());
  check(`${l.name}: the crater is at its centre`, wildlandsAt(l.x, l.y).landform?.part === 'crater');
  let prev = Infinity, rises = 0;
  for (let d = l.crater + 2; d < l.radius - 4; d += 4) { const h = landformHeight(l.x + d, l.y); if (h > prev + 0.05) rises++; prev = h; }
  check(`${l.name}: the cone falls away from the crater`, rises === 0, `${rises} rises`);
}

// 7. the network (content/map/voids.json + routes.json): every connection from both ends, every
//    pair numbered, and each region's fork turns a different way for each road.
for (const [from, v] of Object.entries(F.voids || {})) {
  const dirs = new Set();
  for (const d of v.dests) {
    const back = (F.voids[d.region]?.dests || []).some((e) => e.region === from);
    check(`${from} → ${d.region} runs both ways`, back);
    const k = [from, d.region].sort().join('~');
    check(`${k} has a route number`, !!F.routes?.[k]?.number);
    check(`${from}'s fork turns ${d.dir} once`, !dirs.has(d.dir), d.key);
    dirs.add(d.dir);
  }
}

// 8. highway types: every route names a real type, and every type carries what the road reads.
for (const [k, r] of Object.entries(F.routes || {})) {
  check(`${k}'s type ${r.type || 'branch'} is a highway type`, !r.type || !!F.hwTypes?.[r.type]);
}
for (const [name, t] of Object.entries(F.hwTypes || {})) {
  check(`highway type ${name} has a half-width and 1-6 lanes`, t.half > 0 && t.half <= 1.6 && t.lanes >= 1 && t.lanes <= 6, JSON.stringify(t));
}

// 6. pure
const a1 = JSON.stringify(wildlandsAt(900, 1000)), a2 = JSON.stringify(wildlandsAt(900, 1000));
check('wildlandsAt is a pure function', a1 === a2);

// 9. the relief (docs/proposals/wildlands-relief.md): it shipped, every terrain it answers is real,
//    the ground is flat under every placed tile (the city, the airfields and the regions don't move),
//    and the volcano is still a mountain: it rises from its foot to its rim and has its crater.
let reliefOk = !!F.relief;
check('the relief is in the field', reliefOk);
if (reliefOk) {
  const badRelief = new Set();
  for (let y = r.y0; y <= r.y1; y += 3) for (let x = r.x0; x <= r.x1; x += 3) {
    const at = wildlandsAt(x, y); if (at.sea) continue;
    const rf = reliefAt(x, y, at);
    if (!terrains.has(rf.terrain)) badRelief.add(rf.terrain);
  }
  check('every relief terrain is a real terrain', !badRelief.size, [...badRelief].join(', '));
  // Flat under every placed tile is held by the bake itself (it has the tiles), so check 1 covers it.
  for (const l of landforms().filter((q) => q.kind === 'volcano')) {
    const rim = groundZ(l.x + l.crater + 2, l.y), mid = groundZ(l.x + (l.radius + l.crater) / 2, l.y), foot = groundZ(l.x + l.radius + 12, l.y);
    check(`${l.name}: the ground rises from its foot to its rim`, rim > mid && mid > foot, `foot ${foot.toFixed(2)}, flank ${mid.toFixed(2)}, rim ${rim.toFixed(2)}`);
    check(`${l.name}: the crater sits below its rim`, groundZ(l.x, l.y) < rim);
  }
  const p1 = JSON.stringify(reliefAt(1000, 1010)), p2 = JSON.stringify(reliefAt(1000, 1010));
  check('reliefAt is a pure function', p1 === p2);
}

// 11. the ground out there (wildGroundAt): the one answer the floor's colour, the corridor's verge and
//     the walked void share. Every ground it names is in the palette, every terrain it gives is real
//     and passable (a verge or a walker on a cliff is stranded), and it is pure.
{
  const { wildGroundAt, groundColour } = await import('../../client/shared/wildlands.js');
  const impassable = new Set(Object.entries(JSON.parse(readFileSync('content/map/terrain.json', 'utf8')).terrains)
    .filter(([, t]) => t.props && t.props.passable === false).map(([k]) => k));
  const noPalette = new Set(), unreal = new Set(), blocked = new Set();
  for (let y = r.y0; y <= r.y1; y += 3) for (let x = r.x0; x <= r.x1; x += 3) {
    const g = wildGroundAt(x, y);
    if (g.ground && !BIOME_GROUND[g.ground]) noPalette.add(g.ground);
    if (!terrains.has(g.terrain)) unreal.add(g.terrain);
    if (!wildlandsAt(x, y).sea && impassable.has(g.terrain)) blocked.add(g.terrain);
  }
  check('every wild ground is in the ground palette', !noPalette.size, [...noPalette].join(', '));
  check('every wild ground terrain is a real terrain', !unreal.size, [...unreal].join(', '));
  check('no wild ground is impassable', !blocked.size, [...blocked].join(', '));
  check('wildGroundAt is a pure function', JSON.stringify(wildGroundAt(1009, 928)) === JSON.stringify(wildGroundAt(1009, 928)));
  const c = groundColour(1009, 928, BIOME_GROUND);
  check('groundColour is a colour', c.length === 3 && c.every((v) => v >= 0 && v <= 255), String(c));
}

// 10. the flora (client/shared/flora.js, content/map/flora.json): it shipped in the field; every
//     species names a growth form the renderer draws and grows only on ground the habitat rules can
//     answer; every species is found somewhere (a habitat no tile satisfies is a species nobody will
//     ever see, and nothing else would say so); each line is one plain sentence with no em dash; the
//     plants are a pure function of the tile, at most three to a tile and inside it.
const FLORA = F.flora;
check('the flora is in the field', !!FLORA?.species);
if (FLORA?.species) {
  const { FLORA_FORMS, floraAt, floraLine, floraSpecies, floraPlaced, FLORA_PLACED_BIOMES, FLORA_PLACED_GROUNDS } = await import('../../client/shared/flora.js');
  const { FLORA_DRAWN_FORMS } = await import('../../client/game/js/panels/glass/flora-draw.js');
  const { RELIEF_BIOMES } = await import('../../client/shared/relief-rules.js');
  // A placed tile's own habitat (a region's marsh) is ground too, though no relief reading names it.
  const grounds = new Set([...RELIEF_BIOMES.filter(Boolean), 'plateau', ...FLORA_PLACED_GROUNDS]);
  for (const f of FLORA_FORMS) check(`growth form ${f} has a drawer`, FLORA_DRAWN_FORMS.includes(f));
  for (const k of Object.keys(FLORA.density)) check(`flora density ground ${k} is a habitat`, grounds.has(k));
  for (const [id, s] of Object.entries(FLORA.species)) {
    check(`${id}: form ${s.form} is a growth form`, FLORA_FORMS.includes(s.form));
    for (const g of Object.keys(s.where || {})) check(`${id}: grows on ${g}, which no tile is`, grounds.has(g) && g in FLORA.density);
    check(`${id}: has a line`, typeof s.line === 'string' && s.line.length > 0 && s.line.length <= 120 && !s.line.includes('—'), s.line);
    check(`${id}: rgb is a colour`, Array.isArray(s.rgb) && s.rgb.length === 3);
  }
  const seen = new Set();
  let over = 0, outside = 0;
  for (let y = r.y0; y <= r.y1; y += 2) for (let x = r.x0; x <= r.x1; x += 2) {
    for (const top of [false, true]) {
      const p = floraAt(x, y, top);
      if (p.length > 3) over++;
      for (const q of p) { seen.add(q.id); if (Math.abs(q.ox) > 0.5 || Math.abs(q.oy) > 0.5) outside++; }
    }
  }
  // …and on a region's placed ground, which is where a marsh plant lives.
  for (const b of FLORA_PLACED_BIOMES) for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) for (const q of floraPlaced(x, y, b)) seen.add(q.id);
  const unseen = floraSpecies().map((s) => s.id).filter((id) => !seen.has(id));
  check('every species grows somewhere', !unseen.length, unseen.join(', '));
  check('at most three plants a tile', !over, `${over} tiles`);
  check('every plant stands inside its tile', !outside, `${outside} plants`);
  const f1 = JSON.stringify(floraAt(1009, 928)), f2 = JSON.stringify(floraAt(1009, 928));
  check('floraAt is a pure function', f1 === f2);
  check('a planted flat has a line for the walker', typeof floraLine(1009, 928) === 'string');
}

if (fails.length) { console.error('✗ wildlands:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log(`✓ wildlands: fresh field, ${Object.keys(F.halo).length} halos, ${landforms().length} landform(s), a continuous coast, a closed vocabulary, and ${Object.keys(F.flora?.species || {}).length} species of flora.`);
