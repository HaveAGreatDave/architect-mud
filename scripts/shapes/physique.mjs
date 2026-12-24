// EACH PERSON'S OWN MUSCLE (client/shared/physique.js): the roll, what moves it, and that it reaches the figure's key
// the same way on every screen. Held to:
//
//   - most people are low to middling: a clerk isn't a bodybuilder, and few men are past 0.7 on tone
//   - people differ: the roll isn't one number for everybody
//   - what somebody is moves it: a docker over a clerk, a wiry man toned and not bulky, a soft-bellied one neither
//   - the same id is the same body in the room and on the street, and a settled value beats the roll
//   - a player's untouched slider is the middle, and a step up is never a step down
//   - an enemy keeps the tone its recipe was shaped at, on the street as on the bestiary page
//   - every NPC in content/ gets a value in range
//
//   node scripts/shapes/physique.mjs
//
// No DOM, no GL, no figure is built.
import { readdirSync, readFileSync } from 'node:fs';
import { figureLooks } from '../../client/game/js/panels/gl/room-people.js';
import { npcFigure } from '../../client/shared/figure-text.js';
import { physiqueRoll, physiqueOfWords, physiqueOfWork, PHYSIQUE_TRADES } from '../../client/shared/physique.js';
import { TRADES } from '../../client/shared/work-wear.js';
import { playerFigure } from '../../client/shared/player-figure.js';
import { bodyShape } from '../../client/shared/morphex-catalog.js';

let fails = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { fails++; console.log('  FAIL ' + what); } };
const key = (id, sex, figure = null) => figureLooks({ id, sculpt: true, sex, figure })[0].key ?? figureLooks({ id, sculpt: true, sex, figure })[0];
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const crowd = (sex, figure = null, n = 400) => Array.from({ length: n }, (_, i) => key('p-' + i, sex, figure));

// ── the town ──
for (const sex of ['male', 'female']) {
  const K = crowd(sex), tone = K.map((k) => k.def), mass = K.map((k) => k.mass);
  check(tone.every((v) => v >= 0 && v <= 1) && mass.every((v) => v >= 0 && v <= 1), `${sex}: a value outside 0 to 1`);
  check(mean(tone) > 0.25 && mean(tone) < 0.5, `${sex}: the average tone should be low to middling, not ${mean(tone).toFixed(2)}`);
  check(mean(mass) > 0.3 && mean(mass) < 0.5, `${sex}: the average muscle should be low to middling, not ${mean(mass).toFixed(2)}`);
  const cut = tone.filter((v) => v >= 0.7).length / tone.length;
  check(cut > 0.03 && cut < 0.2, `${sex}: ${(cut * 100).toFixed(0)}% are cut, where a few should be`);
  check(new Set(tone).size >= 5 && new Set(mass).size >= 4, `${sex}: people should differ`);
  console.log(`  ${sex}: tone ${mean(tone).toFixed(2)}, muscle ${mean(mass).toFixed(2)}, ${(cut * 100).toFixed(0)}% cut`);
}

// ── what moves it ──
const of = (lean) => { const K = crowd('male', { text: 1, ...(lean ? { physique: lean } : {}) }); return { t: mean(K.map((k) => k.def)), m: mean(K.map((k) => k.mass)) }; };
const dock = of(physiqueOfWork('dock')), office = of(physiqueOfWork('office')), slab = of(physiqueOfWords('A slab-armed man with a cleaver')), wiry = of(physiqueOfWords('A wiry stevedore')), soft = of(physiqueOfWords('A huge, soft-bellied man'));
check(dock.t > office.t + 0.3 && dock.m > office.m + 0.2, 'a docker should have more tone and muscle than a clerk');
check(slab.t > 0.65 && slab.m > 0.65, `a slab-armed man should be big and cut (${slab.t.toFixed(2)}, ${slab.m.toFixed(2)})`);
check(wiry.t > 0.6 && wiry.m < 0.45, `a wiry man should be cut and not bulky (${wiry.t.toFixed(2)}, ${wiry.m.toFixed(2)})`);
check(soft.t < 0.15, `a soft-bellied man should have next to no tone (${soft.t.toFixed(2)})`);
check(physiqueOfWords('A heavy, soft-spoken man in soft clothes') === null, 'soft-spoken and soft clothes say nothing of a body');
check(physiqueOfWords("A thin man in a docker's coat")?.[1] < 0, 'a thin man in a docker\'s coat is thin');
for (const t of PHYSIQUE_TRADES) check(TRADES.includes(t), `${t} isn't a trade in work-wear.js`);
{
  const R = (n) => ((n * 2654435761) % 1000) / 1000, young = physiqueRoll(R, { lean: [0.5, 0.5] }), old = physiqueRoll(R, { lean: [0.5, 0.5], age: 1 });
  check(old.muscle < young.muscle && old.mass <= young.mass, 'the old should have less than the young');
}

// ── a settled look ──
{
  const k = key('settled', 'male', { muscle: 0.3 });
  check(k.def === 0.3 && k.mass === null, 'a look that names only its tone keeps the amount its weight has');
  const m = key('settled', 'male', { muscle: 0.3, mass: 0.8 });
  check(m.def === 0.3 && m.mass === 0.8, 'a look\'s muscle and mass should both reach the key');
  const n = { id: 'n', description: 'A slab of a man.', flags: { figure: { cut: 'suit', muscle: 0.2 } } };
  check(npcFigure(n) === n.flags.figure, 'a look that names its muscle stands as it was written');
  const o = { id: 'o', description: 'A slab of a man.', flags: { figure: { cut: 'suit' } } };
  check(npcFigure(o).physique && npcFigure(o).cut === 'suit' && npcFigure(o) === npcFigure(o), 'a look that doesn\'t takes the lean of their words, and is the one object each time');
}

// ── a player ──
for (const sex of ['male', 'female']) {
  const at = (v) => key('player', sex, playerFigure({ sex, shape: v ? { muscle: v } : {} }));
  const seen = [-5, -1, 0, 1, 5].map(at);
  check(seen.every((k, i) => i === 0 || (k.def > seen[i - 1].def && k.mass > seen[i - 1].mass)), `${sex} player: each step of the slider should be more than the last (${seen.map((k) => k.def + '/' + k.mass).join(' ')})`);
  check(seen[2].def === 0.5 && seen[2].mass === 0.5, `${sex} player: untouched should be the middle`);
}
check(bodyShape({}).muscle === 0.5, 'an untouched slider says so outright');

// ── the enemies ──
{
  const { BESTIARY } = await import('../../client/game/js/panels/gl/bestiary.js');
  const folk = Object.entries(BESTIARY).filter(([, r]) => r.figure);
  check(folk.length > 20, 'the bestiary should have figures in it');
  for (const [id, r] of folk) check(r.figure.muscle != null, `${id}: a recipe should say its own tone, or every one of them rolls a different body`);
}

// ── everybody in content/ ──
{
  const dir = new URL('../../content/npcs/', import.meta.url), T = [];
  for (const f of readdirSync(dir)) {
    const n = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), k = key(n.id, n.sex === 'female' ? 'female' : 'male', npcFigure(n));
    check(k.def >= 0 && k.def <= 1 && (k.mass === null || (k.mass >= 0 && k.mass <= 1)), `${f}: tone ${k.def}, muscle ${k.mass}`);
    T.push(k.def);
  }
  console.log(`  ${T.length} NPCs: tone ${mean(T).toFixed(2)}, ${T.filter((v) => v >= 0.7).length} cut, ${T.filter((v) => v <= 0.2).length} soft`);
}

console.log(`physique: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
