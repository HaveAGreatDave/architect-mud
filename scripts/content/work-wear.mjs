// Work clothes (client/shared/work-wear.js, docs/npc-clothing.md "Work clothes"): the table is sound, the switch
// changes people on shift and back, and every NPC's `flags.trade` is a trade the table knows.
//
//   node scripts/content/work-wear.mjs
//
// Pure: no database, no server. Exits 1 on any failure.

import fs from 'fs';
import { WORK_WEAR, TRADES, WORK_PIECE, setWorkWear, wornLayers, workLayers, offDutyLayers, dressedForWork } from '../../client/shared/work-wear.js';
import { figureFromText, npcFigure } from '../../client/shared/figure-text.js';
import { FIGURE_CUTS } from '../../client/game/js/panels/figure.js';

const fails = [];
const check = (ok, what) => { if (!ok) fails.push(what); };
const STAGE_CUTS = new Set(['stagelace', 'stagehex', 'bikini', 'corset', 'longline', 'slip', 'cutout', 'hexsuit', 'bodysuit', 'strapwrap', 'gown', 'boxers', 'briefs', 'plunge']);
const UNDER = /\b(?:bra|bralette|panties|knickers|briefs|boxers?|thong|g-string|bandeau|hotpants|bands round the hips)\b/i;

// 1. the table
for (const [trade, t] of Object.entries(WORK_WEAR)) {
  check(t.change === 'home' || t.change === 'work', `${trade}: change is 'home' or 'work'`);
  for (const sex of ['male', 'female']) {
    check(Array.isArray(t[sex]) && t[sex].length, `${trade}.${sex}: has outfits`);
    for (const [i, v] of (t[sex] || []).entries()) {
      const id = `${trade}.${sex}[${i}]`;
      check(Array.isArray(v.layers) && v.layers.length && v.layers.every((l) => typeof l === 'string' && l.trim()), `${id}: layers are strings`);
      check(!v.layers.some((l) => /—|–/.test(l)), `${id}: no dashes in the words`);
      check(!v.layers.some((l) => /`/.test(l)), `${id}: no backticks`);
      const cut = v.figure?.cut || figureFromText('', v.layers, sex)?.cut;
      check(cut && FIGURE_CUTS[cut], `${id}: the figure has a cut it knows (${cut})`);
      if (trade === 'dancer') {
        check(v.layers.length >= 2, `${id}: a cover-up and the costume`);
        check(UNDER.test(v.layers[v.layers.length - 1]), `${id}: the last thing to go is underwear ("${v.layers[v.layers.length - 1]}")`);
        // a cover-up drawn over the set (stagerobe) names the stage cut under it in `under`
        check(STAGE_CUTS.has(v.figure?.under || v.figure?.cut), `${id}: a stage cut (${v.figure?.under || v.figure?.cut})`);
        if (v.figure?.under) check(FIGURE_CUTS[v.figure.cut] && v.figure.cut !== v.figure.under, `${id}: its cover-up is a cut of its own (${v.figure.cut} over ${v.figure.under})`);
      }
    }
  }
}
check(WORK_WEAR.dancer.female.length >= 16 && WORK_WEAR.dancer.male.length >= 6, 'dancers: a variety of costumes');

// 2. the switch
let onShift = false;
setWorkWear({ onDuty: () => onShift, hasJob: () => true });
const copper = { id: 'npc_t_copper', name: 'Pat Test', sex: 'female', flags: { trade: 'police', clothing_layers: ['a red wool coat', 'black jeans', 'a plain bra and panties'] } };
const barman = { id: 'npc_t_barman', name: 'Lou Test', sex: 'male', flags: { trade: 'bartender', clothing_layers: ['a worn leather bar-apron', 'a tight black tee', 'black briefs'] } };
const dancer = { id: 'npc_t_dancer', name: 'Dee Test', sex: 'female', flags: { stripper: true, work_variant: 1, clothing_layers: ['a long black wool coat', 'a grey marl hoodie', 'black jeans and trainers', 'a plain bra and briefs'] } };
check(wornLayers(copper) === copper.flags.clothing_layers, 'off shift: the copper in her own clothes');
check(!dressedForWork(copper), 'off shift: not dressed for work');
onShift = true;
const on = wornLayers(copper);
check(/POLICE/.test(on[0]) && on[on.length - 1] === 'a plain bra and panties', 'on shift: the uniform over her own underwear');
check(wornLayers(copper) === on, 'on shift: the same array every ask');
check(['uniform', 'stabvest'].includes(npcFigure(copper)?.cut), `on shift: the figure is in uniform (${npcFigure(copper)?.cut})`);
{ // SPECTER-PD is black over purple (client/shared/pd-colours.js): written the other way round, the lettering's colour goes on the vest
  const jailer = npcFigure({ id: 'npc_t_jailer', name: 'Jo Test', sex: 'male', flags: { clothing_layers: ['a black stab vest with DETENTION across it in purple', 'a deep purple uniform shirt', 'black uniform trousers and black boots', 'grey briefs'] } });
  const purple = (c) => !!c && c[2] > c[1] * 1.5 && c[2] > 60, dark = (c) => !!c && Math.max(...c) < 60;
  check(jailer?.cut === 'stabvest' && dark(jailer.top) && purple(jailer.shirt), `a detention officer: a black vest over purple (${jailer?.cut}, ${jailer?.top}, ${jailer?.shirt})`);
}
check(workLayers(barman) === barman.flags.clothing_layers, 'a barman written in his apron works in it');
onShift = false;
const off = offDutyLayers(barman);
check(!off.some((l) => WORK_PIECE.test(l)) && off.includes('a tight black tee') && off.includes('black briefs'), `off shift: the apron comes off, the rest stays (${off.join('; ')})`);
check(off.some((l) => /\b(?:jeans|joggers|cords|trousers|skirt|leggings)\b/.test(l)), 'off shift: something on the legs');
check(wornLayers(dancer) === dancer.flags.clothing_layers, 'a dancer off shift in her street clothes');
onShift = true;
check(wornLayers(dancer)[0] === WORK_WEAR.dancer.female[1].layers[0], 'a dancer on shift in her costume');
check(STAGE_CUTS.has(npcFigure(dancer)?.under || npcFigure(dancer)?.cut) && npcFigure(dancer).hat === false, 'a dancer on shift: the stage look under her cover-up, nothing of her own coat');
setWorkWear({ onDuty: () => true, hasJob: () => false });
// nobody without a shift: as written
const noJob = { id: 'npc_t_nojob', name: 'Nat Test', sex: 'male', flags: { trade: 'police', clothing_layers: ['a patched patrol jacket with a dulled badge', 'issue boxer shorts'] } };
setWorkWear({ onDuty: () => false, hasJob: () => false });
check(wornLayers(noJob) === noJob.flags.clothing_layers, 'no shift: an officer with no post stays as written');
setWorkWear({});
check(wornLayers(copper) === copper.flags.clothing_layers, 'no clock: as written');

// 3. the content
for (const f of fs.readdirSync('content/npcs')) {
  const n = JSON.parse(fs.readFileSync('content/npcs/' + f, 'utf8')), fl = n.flags || {};
  if (fl.trade != null) check(TRADES.includes(fl.trade), `${f}: flags.trade "${fl.trade}" is in WORK_WEAR`);
  if (fl.work_layers != null) check(Array.isArray(fl.work_layers) && fl.work_layers.every((l) => typeof l === 'string'), `${f}: flags.work_layers is a list of strings`);
  if (fl.work_variant != null) check(Number.isInteger(fl.work_variant) && fl.work_variant >= 0, `${f}: flags.work_variant is a whole number`);
}

if (fails.length) { console.error(`work-wear: ${fails.length} failure(s)\n  ` + fails.join('\n  ')); process.exit(1); }
