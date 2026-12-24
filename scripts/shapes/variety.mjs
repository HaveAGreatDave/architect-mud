// PEOPLE WHO LOOK LIKE DIFFERENT PEOPLE (docs/proposals/hd-figure.md "Clothes that go together"). Held to:
//
//   clothes (client/shared/outfit-rules.js)
//   - nothing rolled is ever a banned pair: two patterns, shorts or tool gear under a tailored top, pads on bare
//     legs, a belt round a suit, a hard hat off site, two strong colours side by side
//   - what the words name is never changed, and a settled look isn't touched at all
//   - everybody in content/npcs passes, and the room and the street dress them alike
//
//   frames (client/shared/frame.js)
//   - every sort of figure turns up, the thin have fewer curves than the heavy, and no two sorts are one shape
//   - age bends the back forward, thins the limbs and slackens the throat, by degrees, and their words can say stooped or not
//   - words pick the sort and work leans on it; a settled look, a player and a crowd's shared body have no frame
//   - built at the far end of every sort, light and heavy, the arm still caps the shoulder and no ledge stands out
//     under the armpit (figure-fitted.mjs holds the same of the bodies nobody has a frame on)
//
//   node scripts/shapes/variety.mjs
//
// No DOM, no GL.
import { readdirSync, readFileSync } from 'node:fs';
import { figureLook, figurePeople, streetLook } from '../../client/game/js/panels/gl/room-people.js';
import { FIG_SLOT, FIG_FABRIC, FIGURE_CUTS, FIGURE_BOTTOMS, FIGURE_HATS, FIGURE_SCARVES, figureGear, figureKey, buildFigure, SCULPT_BUILDS } from '../../client/game/js/panels/figure.js';
import { npcFigure, figureFromText } from '../../client/shared/figure-text.js';
import { outfitOf, outfitFaults, clash, wearsOfWords, wearsOfWork, WEARS, WEARS_TRADES } from '../../client/shared/outfit-rules.js';
import { TRADES, setWorkWear } from '../../client/shared/work-wear.js';
import { frameRoll, framedBuild, framedPose, frameOfWords, stoopOfWords, frameNamed, readFrame, FRAMES, FRAME_TRADES, FRAME_STEPS } from '../../client/shared/frame.js';
import { playerFigure } from '../../client/shared/player-figure.js';
import { headMid } from '../../client/game/js/panels/seat-eye.js';
import { token } from '../../server/engine/street-actors.js';

let fails = 0, checks = 0;
const check = (ok, what) => { checks++; if (!ok) { fails++; if (fails < 40) console.log('  FAIL ' + what); } };
// figureLook, not figurePeople: that one builds every mesh to find the feet, two minutes of it
const person = (id, sex, figure = null, more = {}) => figureLook({ id, sculpt: true, sex, figure, ...more });
const CLOTH = Object.keys(FIG_FABRIC);
const worn = (r) => ({ cut: r.key.cut, bottoms: r.key.bottoms || '', hat: r.key.hat || '', scarf: r.key.scarf || '', gear: r.key.gear || {}, fabric_top: CLOTH[r.fab[FIG_SLOT.top]], fabric_legs: CLOTH[r.fab[FIG_SLOT.legs]] });
const NPCS = readdirSync(new URL('../../content/npcs/', import.meta.url)).map((f) => JSON.parse(readFileSync(new URL('../../content/npcs/' + f, import.meta.url), 'utf8')));
const sexOf = (n) => (n.sex === 'female' ? 'female' : 'male');

// ── the rules, on outfits picked blind ──────────────────────────────────────────────────────────────
{
  let s = 7;
  const rnd = () => { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; };
  const any = (l) => l[Math.floor(rnd() * l.length)], rgb = () => [0, 1, 2].map(() => Math.floor(rnd() * 240));
  const cuts = Object.keys(FIGURE_CUTS), bottoms = ['', ...Object.keys(FIGURE_BOTTOMS)], hats = ['', ...Object.keys(FIGURE_HATS)], scarves = ['', ...Object.keys(FIGURE_SCARVES)];
  const keys = ['bottoms', 'hat', 'scarf', 'boots', 'top', 'legs', 'shoes', 'shirt', 'fabric_top', 'fabric_legs', 'fabric_shoes'];
  for (let i = 0; i < 6000; i++) {
    const R = (k) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
    const o = { cut: any(cuts), bottoms: any(bottoms), hat: any(hats), scarf: any(scarves), boots: undefined, top: rgb(), legs: rgb(), shoes: rgb(), shirt: rgb(), fabric_top: any(CLOTH), fabric_legs: any(CLOTH), fabric_shoes: any(CLOTH), gear: figureGear(R) };
    const c = { wears: any([null, ...WEARS]), female: rnd() < 0.5, age: rnd(), occasion: any(['', '', '', 'home', 'sleep', 'out']) };
    const f = outfitFaults(outfitOf(R, o, c), c);
    check(!f.length, `a rolled outfit came out with ${f.join(', ')} (${JSON.stringify(o)} for ${c.wears})`);
    const named = new Set(keys.filter(() => rnd() < 0.4)), out = outfitOf(R, o, { ...c, named: (k) => named.has(k) });
    check([...named].every((k) => out[k] === o[k]), `a named piece was changed: ${[...named].filter((k) => out[k] !== o[k])}`);
    check(outfitOf(R, o, { ...c, carries: { pads: true, gloves: 'full' } }).gear.pads === true, 'gear the look names stays on');
  }
  check(clash([168, 36, 34], [52, 110, 60]) && !clash([168, 36, 34], [34, 34, 38]) && !clash([52, 110, 60], [98, 66, 42]), 'red clashes with green, and neither with black or brown');
}

// ── what they dress for ─────────────────────────────────────────────────────────────────────────────
for (const t of WEARS_TRADES) check(TRADES.includes(t) && WEARS.includes(wearsOfWork(t)), `${t} isn't a trade in work-wear.js, or dresses for nothing`);
check(wearsOfWords('A welder with forearms like bridge cable') === 'tools' && wearsOfWords('Halcyon Insurance adjuster') === 'desk' && wearsOfWords('A woman with forearms like a dockhand') === null, 'the work is read off the words, and not off a likeness');
{
  const suit = figureFromText('', ['a new grey suit with the shop creases still in it', 'a shirt buttoned to the neck', 'boxer shorts with four-leaf clovers on them'], 'male');
  check(suit.cut === 'suit' && !suit.bottoms, 'boxer shorts are underwear, not what he goes out in');
  check(figureFromText('', ['a tan jacket', 'khaki shorts'], 'male').bottoms === 'shorts', 'shorts are shorts');
  const kit = figureFromText('', ['a canvas jacket', 'a tool belt worn low', 'fingerless gloves', 'black trainers'], 'male');
  check(kit.gear?.pouch && kit.gear.gloves === true && kit.boots === 'trainer', `a named tool belt, gloves and trainers are worn (${JSON.stringify(kit)})`);
}

// ── everybody ───────────────────────────────────────────────────────────────────────────────────────
let looked = 0, settled = 0;
const wearing = {};
for (const shift of [false, true]) {
  setWorkWear({ onDuty: () => shift, hasJob: () => true });
  for (const n of NPCS) {
    const fig = npcFigure(n), sex = sexOf(n), r = person(n.id, sex, fig), o = worn(r);
    if (fig && !fig.text) {
      // a settled look's own rolls are as they were before there were rules
      settled++;
      if (!('gear' in fig)) check(o.gear.belt !== undefined && o.gear.pouch !== undefined, `${n.id}: a settled look's gear`);
      check(!fig.wears, `${n.id}: a settled look has no work to dress for`);
      continue;
    }
    looked++;
    if (!shift) wearing[fig?.wears || 'nothing said'] = (wearing[fig?.wears || 'nothing said'] || 0) + 1;
    const said = (k) => fig && fig[k] != null, G = fig?.gear && typeof fig.gear === 'object' ? fig.gear : {};
    // leave out what they were written in: that's the words' to say
    const f = outfitFaults({ ...o, gear: Object.fromEntries(Object.entries(o.gear).filter(([k]) => !(k in G))), hat: said('hat') ? '' : o.hat, bottoms: said('bottoms') ? '' : o.bottoms }, { wears: fig?.wears, age: r.age })
      .filter((w) => !(said('fabric_top') && said('fabric_legs') && / on (?:plaid|camo|rag)$/.test(w)));
    check(!f.length, `${n.id}${shift ? ' at work' : ''}: ${f.join(', ')}`);
    if (!shift) check(streetLook(token(n.id), sex === 'female', fig).cut === r.key.cut, `${n.id}: the street and the room dress them differently`);
  }
}
setWorkWear({});
console.log(`  clothes: ${looked / 2} rolled looks and ${settled / 2} settled, ${Object.entries(wearing).map(([k, v]) => `${v} ${k}`).join(', ')}`);

// ── frames ──────────────────────────────────────────────────────────────────────────────────────────
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const randOf = (i) => (k) => { let x = Math.imul((i * 7919) ^ (k * 0x9E3779B1), 0x85EBCA6B) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xC2B2AE35) >>> 0; x ^= x >>> 16; return (x >>> 0) / 4294967296; };
const crowd = (opts, n = 1500) => Array.from({ length: n }, (_, i) => frameRoll(randOf(i + 1), opts));
for (const sex of ['female', 'male']) {
  const female = sex === 'female', by = (w) => crowd({ female, weight: w });
  for (const w of [0.1, 0.5, 0.9]) {
    const C = by(w), n = {};
    for (const f of C) n[f.sort] = (n[f.sort] || 0) + 1;
    const top = Math.max(...Object.values(n)) / C.length;
    check(top < 0.4, `${sex} at ${w}: ${(top * 100).toFixed(0)}% are one sort`);
    check(Object.keys(n).length >= FRAMES[sex].length - 2, `${sex} at ${w}: only ${Object.keys(n)}`);
    console.log(`  ${sex} at weight ${w}: ${Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round((v / C.length) * 100)}%`).join(', ')}`);
  }
  const all = [0, 0.3, 0.5, 0.7, 1].flatMap(by);
  check(FRAMES[sex].every((s) => all.some((f) => f.sort === s)), `${sex}: a sort nobody has`);
  check(new Set(all.map((f) => f.frame)).size > 500, `${sex}: too few frames for the city`);
  check(all.every((f) => { const o = readFrame(f.frame); return Object.keys(o).every((k) => Number.isInteger(o[k]) && Math.abs(o[k]) <= FRAME_STEPS[k]); }), `${sex}: a frame out of range`);
  check(new Set(FRAMES[sex].map((s) => frameNamed(s, female))).size === FRAMES[sex].length, `${sex}: two sorts are one shape`);
}
{
  const thin = crowd({ female: true, weight: 0.1 }), big = crowd({ female: true, weight: 0.9 }), H = (l) => mean(l.map((f) => readFrame(f.frame).h));
  check(H(thin) < H(big) - 0.5 && mean(thin.map((f) => f.bust)) < mean(big.map((f) => f.bust)) - 0.15, 'a thin woman has fewer curves than a heavy one');
  check(big.concat(thin).every((f) => f.bust >= 0.1 && f.bust <= 1 && f.butt >= 0 && f.butt <= 1), 'a bust or a seat out of range');
  check(frameOfWords('A broad-shouldered woman in a hi-vis tabard', true) === 'broad' && frameOfWords('A statuesque woman with an hourglass figure', true) === 'hourglass' && frameOfWords('A round face at the window', true) === null, 'the words pick the sort');
  const dock = crowd({ female: true, weight: 0.5, lean: 'dock' }), any = crowd({ female: true, weight: 0.5 }), broad = (l) => l.filter((f) => f.sort === 'broad').length;
  check(broad(dock) > broad(any) * 1.6, 'a docker is broad more often than most');
  for (const t of FRAME_TRADES) check(TRADES.includes(t), `${t} isn't a trade in work-wear.js`);
}
{
  // a man's: a pot belly on a thin man, a bigger head and neither narrow shoulders nor a belly on a strong one
  const M = (weight, mass, lean) => crowd({ weight, mass, lean }), k = (l) => mean(l.map((f) => readFrame(f.frame).k)), share = (l, ...s) => l.filter((f) => s.includes(f.sort)).length / l.length;
  check(share(M(0.1, 0.3), 'potbelly') > 0.08, 'no thin man has a belly');
  check(share(M(0.5, 0.8), 'narrow', 'potbelly') < 0.12 && share(M(0.5, 0.3), 'narrow', 'potbelly') > 0.15, "a well muscled man isn't often narrow");
  check(k(M(0.5, 0.9)) > k(M(0.5, 0.3)) + 2 && k(M(1, 0.4)) > k(M(0.5, 0.4)) + 1, "the biggest men's heads don't come up with them");
  const necks = M(0.5, 0.4).map((f) => readFrame(f.frame).n);
  check(Math.max(...necks) >= 3 && Math.min(...necks) <= -3, 'the necks are all one length');
  for (const [words, sort] of [['A big, slope-shouldered man of about sixty', 'sloping'], ['A lanky young man', 'lanky'], ['A narrow, dry man of about sixty', 'narrow'], ['A barrel-chested man in his forties', 'barrel'], ['A block of a man in body armour', 'block'], ['A broad, watchful man', 'broad'], ['A thin man with a pot belly', 'potbelly'], ['in a room four feet wide, a broad smile', null]]) check(frameOfWords(words, false) === sort, `"${words}" is read as ${frameOfWords(words, false)}`);
  check(framedPose('') === null && framedPose('t:4').drop > 0.02 && framedPose('n:3').neck > 0 && framedPose('k:4').head > 1.03, 'the posed bones take the slope, the neck and the head');
}
{
  const Bd = SCULPT_BUILDS.woman;
  check(framedBuild(Bd, '') === Bd, 'no frame is the build itself');
  const K = { cut: 'tee', sculpt: true, build: 'woman' };
  check(figureKey({ ...K, frame: 's:2' }) !== figureKey(K) && figureKey({ ...K, frame: '' }) === figureKey(K), "the key carries the frame, and says nothing where there's none");
  const settledLook = person('v1', 'female', { cut: 'tee', bust: 0.4 }), player = person('v1', 'female', playerFigure({ sex: 'female', shape: { hips: 3 } }));
  check(!settledLook.key.frame && !player.key.frame, 'a settled look and a player keep the body they had');
  check(person('v1', 'female', { cut: 'tee', frame: 'pear' }).key.frame === frameNamed('pear', true), 'a settled look can name its frame');
  let framed = 0;
  for (const n of NPCS) {
    const fig = npcFigure(n), k = person(n.id, sexOf(n), fig).key;
    if (fig && !fig.text) check(!!k.frame === !!fig.frame, `${n.id}: a settled look rolled a frame`);
    else { framed++; check(streetLook(token(n.id), sexOf(n) === 'female', fig).hd.id === '#' + token(n.id) && person('#' + token(n.id), sexOf(n), fig).key.frame === k.frame, `${n.id}: another body on the street`); }
  }
  console.log(`  frames: ${framed} people in content/npcs`);
}
// ── age ─────────────────────────────────────────────────────────────────────────────────────────────
{
  const at = (age, more = {}) => crowd({ weight: 0.4, age, ...more }).map((f) => readFrame(f.frame)), M = (l, k) => mean(l.map((o) => o[k]));
  const A = [0, 0.6, 0.85, 1].map((a) => at(a)), up = (k, sign) => A.every((l, i) => !i || sign * (M(l, k) - M(A[i - 1], k)) > 0.1);
  check(up('o', 1) && up('j', 1) && up('a', -1) && up('l', -1), 'the stoop, the slack throat and the thin limbs come on by degrees');
  check(M(A[0], 'o') === 0 && M(A[0], 'j') === 0, "nobody young is stooped or slack");
  const old = A[3].map((o) => o.o);
  check(Math.min(...old) <= 1 && Math.max(...old) >= 4, 'some old people are straight and some bent');
  check(at(1, { stoop: 0 }).every((o) => o.o === 0) && at(0, { stoop: 1 }).every((o) => o.o >= 3), 'the words decide the stoop');
  for (const [words, want] of [['A tall, stooped man in a paper hat', 1], ['with a careful stoop from a lifetime of doorways', 1], ['A small, upright woman of about seventy', 0], ['a man who stands dead straight', 0], ['sat at an upright piano', null], ['standing on the stoop', null]]) check(stoopOfWords(words) === want, `"${words}" is read as ${stoopOfWords(words)}`);
  for (const [words, age] of [['A narrow man of about sixty in a cardigan', 0.75], ['A tall, stooped man of about seventy', 0.85], ['somewhere past eighty in a quilted housecoat', 1], ['A lanky young man of about twenty', undefined]]) check(figureFromText(words)?.age === age, `"${words}" is aged ${figureFromText(words)?.age}`);
  // and it bends them forward, not back: the head's middle against an upright man's, in front being +z
  const L = { world: (a, b, h) => [a, h, b], r: [1, 0, 0], f: [0, 0, 1], baseAt: () => 0 };
  const headZ = (stoop) => headMid(figurePeople(L, [{ id: 'bent', sculpt: true, sex: 'male', figure: { text: 1, stoop }, at: [0, 0], yaw: 0, pose: 'stand', clip: 'idle', phase: 0, snap: true }], 0, { level: 'lite' })[0].rows)[2];
  const lean = headZ(1) - headZ(0);
  check(lean > 0.02, `a stooped man's head is ${(lean * 100).toFixed(1)} cm further forward than an upright one's`);
}
// built at the far ends
{
  const BARE = { top: false, legs: false, shoes: false };
  const half = (F, name, y) => {
    const p = F.parts.find((q) => q.name === name);
    let w = 0;
    for (let t = p.start; t < p.start + p.count; t += 3) for (let e = 0; e < 3; e++) {
      const a = F.I[t + e] * 3, b = F.I[t + ((e + 1) % 3)] * 3, ya = F.P[a + 1], yb = F.P[b + 1];
      if ((ya < y) !== (yb < y)) w = Math.max(w, Math.abs(F.P[a] + ((F.P[b] - F.P[a]) * (y - ya)) / (yb - ya)));
    }
    return w;
  };
  let built = 0;
  for (const sex of ['female', 'male']) for (const sort of FRAMES[sex]) for (const [weight, end] of [[0, -1], [0.5, 1], [1, 1]]) {
    // the sort with its own roll all the way out
    const { frame, bust, butt } = frameRoll((k) => (k >= 181 && k <= 187 ? (end > 0 ? 0.999 : 0) : 0.5), { female: sex === 'female', weight, lean: sort, age: end < 0 ? 1 : 0 }); // (the thin ones old)
    const F = buildFigure({ cut: 'tee', level: 'lite', sculpt: true, build: sex === 'female' ? 'woman' : 'average', weight, bust, butt, frame, wear: BARE, anat: 1 }), name = `${sort} ${sex} at ${weight} (${frame})`;
    built++;
    check(F.P.every(Number.isFinite), `${name}: a point that isn't a number`);
    for (const y of [1.3, 1.35]) { const a = half(F, 'armL', y), t = half(F, 'torso', y); check(a - t > 0.025, `${name}: at ${y} m the arm is out to ${a.toFixed(3)} and the torso ${t.toFixed(3)}, past the shoulder`); }
    let last = null;
    for (let y = 1.15; y < 1.38; y += 0.01) { const w = half(F, 'torso', y); if (last !== null) check(w - last < 0.0135, `${name}: a ledge of ${((w - last) * 100).toFixed(1)} cm under the armpit at ${y.toFixed(2)} m`); last = w; }
  }
  console.log(`  built ${built} bodies at the far ends`);
}

console.log(`variety: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
