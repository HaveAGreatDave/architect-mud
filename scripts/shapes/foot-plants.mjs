// The plants round a walker stay put (note 120, 2026-12-29: "cactuses appear and disappear a lot").
//
// Painted headless in the scrub by the Coyote's Rest, on the street view's own camera, with a clock that runs at 25 fps so
// the frame governor falls to its bottom. Every plant and rock sent on the first frame has to be sent on every one after
// it. The same view without the walker's dial has to lose some, or the clock never moved the governor and the run proved
// nothing. Then a walk up to one cactus: whole to a metre off, gone by half that, and never back up again on the way.
import { openScene } from '../perf/scene.mjs';
import { FOOT_TUNE, FPS_EYE, FOOT_NEAR } from '../../client/game/js/panels/foot-tune.js';

const AT = [914, 1045], TILE_M = 18, fails = [];
const check = (name, ok, detail) => { if (!ok) fails.push(`${name} — ${detail}`); };
const S = await openScene({ record: false });
S.ws.RENDER_TUNE.pixel = 16;   // the floor isn't what's tested, and it's a per-texel raster under the stub
let t = 1e6;
globalThis.performance = { ...globalThis.performance, now: () => t };
const view = (tune, x = 0, y = 0, pitch = 0) => S.view(AT, 'foot', { tune, external: true, hideOwnShip: true, deckOverhead: true, airport: 'default',
  nearMax: FOOT_NEAR, heading: 180, freeCam: { x, y, z: FPS_EYE, yaw: 180, pitch, roll: 0, fov: 1 } });
const plants = (s) => s.scatter.filter((r) => /^(fl|ws|rock)\|/.test(String(r.key)));
const names = (s) => new Set(plants(s).map((r) => r.key + '@' + r.x.toFixed(3) + ',' + r.y.toFixed(3)));
// Stand still for three seconds at 25 fps: how many there were at first, how many ever went, and where the governor ended.
const stand = (tune) => {
  const v = view(tune);
  t += 60000; S.ws.disposeWindshield?.('__perf');
  let first = null, lost = new Set(), gov = 1;
  for (let i = 0; i < 75; i++) { t += 40; const n = names(S.paint(v)); if (!first) first = n; else for (const k of first) if (!n.has(k)) lost.add(k); gov = Math.min(gov, globalThis.window?.__wsGov ?? 1); }
  return { n: first.size, lost: lost.size, gov };
};
const foot = stand({ ...FOOT_TUNE }), other = stand({ ...FOOT_TUNE, scatterThin: 1 });
check('the clock brings the governor down', foot.gov === 0, `it stopped at ${foot.gov}`);
check('there are plants to lose', foot.n > 60, `${foot.n} sent`);
check('a walker keeps every plant as the governor falls', foot.lost === 0, `${foot.lost} of ${foot.n} went`);
check('without the dial some go', other.lost > 20, `${other.lost} of ${other.n} went, so this proved nothing`);

S.ws.RENDER_TUNE.govern = 0;
const target = plants(S.paint(view({ ...FOOT_TUNE }))).filter((r) => r.key.startsWith('fl|') && r.y > 1 && r.y < 4).sort((a, b) => a.y - b.y)[0];
check('a plant ahead to walk up to', !!target, 'none within four tiles');
if (target) for (const pitch of [0, -0.2]) {
  let was = 1, bad = '';
  for (const m of [4, 3, 2.2, 1.9, 1.5, 1.1, 0.9, 0.75, 0.6, 0.45, 0.2]) {
    const q = plants(S.paint(view({ ...FOOT_TUNE }, target.x, target.y - m / TILE_M, pitch))).find((r) => Math.hypot(r.x - target.x, r.y - target.y) < 1e-3), a = q ? q.alpha : 0;
    if ((m > 1.05 && a < 0.99) || (m < 0.5 && a > 0) || a > was + 1e-6) bad += ` ${m} m ${a.toFixed(2)}`;
    was = a;
  }
  check(`walking up to one, pitch ${pitch}`, !bad, bad);
}
S.close();
if (fails.length) { console.error('✗ foot plants:\n  ' + fails.join('\n  ')); process.exit(1); }
console.log(`✓ foot plants: ${foot.n} plants and rocks, none lost with the governor at ${foot.gov} (${other.lost} without the dial)`);
