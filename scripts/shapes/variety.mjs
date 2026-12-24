// PEOPLE WHO LOOK LIKE DIFFERENT PEOPLE (docs/proposals/hd-figure.md "Clothes that go together"). Held to:
//
//   clothes (client/shared/outfit-rules.js)
//   - nothing rolled is ever a banned pair: two patterns, shorts or tool gear under a tailored top, pads on bare
//     legs, a belt round a suit, a hard hat off site, two strong colours side by side
//   - what the words name is never changed, and a settled look isn't touched at all
//   - everybody in content/npcs passes, and the room and the street dress them alike
//
//   node scripts/shapes/variety.mjs
//
// No DOM, no GL.
import { readdirSync, readFileSync } from 'node:fs';
import { figureLook, streetLook } from '../../client/game/js/panels/gl/room-people.js';
import { FIG_SLOT, FIG_FABRIC, FIGURE_CUTS, FIGURE_BOTTOMS, FIGURE_HATS, FIGURE_SCARVES, figureGear } from '../../client/game/js/panels/figure.js';
import { npcFigure, figureFromText } from '../../client/shared/figure-text.js';
import { outfitOf, outfitFaults, clash, wearsOfWords, wearsOfWork, WEARS, WEARS_TRADES } from '../../client/shared/outfit-rules.js';
import { TRADES, setWorkWear } from '../../client/shared/work-wear.js';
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
    const f = outfitFaults({ ...o, gear: Object.fromEntries(Object.entries(o.gear).filter(([k]) => !(k in G))), hat: said('hat') ? '' : o.hat, bottoms: said('bottoms') ? '' : o.bottoms }, { wears: fig?.wears })
      .filter((w) => !(said('fabric_top') && said('fabric_legs') && / on (?:plaid|camo|rag)$/.test(w)));
    check(!f.length, `${n.id}${shift ? ' at work' : ''}: ${f.join(', ')}`);
    if (!shift) check(streetLook(token(n.id), sex === 'female', fig).cut === r.key.cut, `${n.id}: the street and the room dress them differently`);
  }
}
setWorkWear({});
console.log(`  clothes: ${looked / 2} rolled looks and ${settled / 2} settled, ${Object.entries(wearing).map(([k, v]) => `${v} ${k}`).join(', ')}`);

console.log(`variety: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
