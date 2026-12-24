// Writes KSAB5's two highlight shows, Dead Reckoning (Deadball) and The Sin Bin (Cluster Puck),
// as media_graphics rows of kind 'magazine'. The shows' conversations and charts are booth/dead-reckoning.mjs
// and booth/sin-bin.mjs; the `booth.*` pools here are the narrator's lines during a game. Edit them and run:
//   node scripts/content/build-highlight-shows.mjs [--check]
// then `npm run content:import`. The show builder is plugins/broadcast/sports/highlight-show.js.
//
// A `booth.*` pool is a list of threads. A thread is a plain string (the host says it) or a list of turns,
// [role, text], role 'h' the host, 'c' the co-host. Tokens are in braces.
import { readFileSync, writeFileSync } from 'node:fs';
import { talkFromText, GFX } from '../../client/shared/sequence.js';
import { CARDS as DR_CARDS, POOLS as DEAD_RECKONING } from './booth/dead-reckoning.mjs';
import { CARDS as SB_CARDS, POOLS as SIN_BIN } from './booth/sin-bin.mjs';

const CHECK = process.argv.includes('--check');
let bad = 0;
// a show's conversations, read and checked: a tag nobody knows or a card the show hasn't got stops the build
function talk(pools, cards) {
  for (const [k, c] of Object.entries(cards)) for (const g of c.gfx) if (!GFX[g.kind]) { console.error(`card ${k}: no graphic called ${g.kind}`); bad++; }
  return Object.fromEntries(Object.entries(pools).map(([key, text]) => {
    const list = talkFromText(text);
    list.forEach((t, i) => {
      const say = (m) => { console.error(`${key} ${i + 1}: ${m}`); bad++; };
      if (t.card && !cards[t.card]) say(`no card called ${t.card}`);
      for (const u of t.turns) {
        if (!'hcg'.includes(u.role) || !u.role) say(`nobody says "${u.text}"`);
        if (u.unknown) say(`don't know ${u.unknown.join(', ')}`);
      }
    });
    return [key, list];
  }));
}

const T = (...turns) => turns;
// a guest who's no NPC, dressed for the desk: a suit and its trousers
const suit = (sex, f) => ({ sex, figure: { cut: 'suit', legs: f.top, trim: f.top, hat: '', scarf: '', bottoms: '', boots: 'dress', shoes: [24, 22, 24], gear: { belt: true, strap: false, pouch: false, pads: false, gloves: false }, ...f } });

const DEADBALL = {
  kind: 'magazine', format: 1, id: 'mag_dead_reckoning', name: 'Dead Reckoning', sport: 'baseball', cards: DR_CARDS,
  broadcast: 'bc_1783289744953', colour: '#d8a040', accent: '#f4ead2',
  tagline: 'Every run. Every body. Every grudge.',
  hosts: { host: '{announcer}', cohost: '{analyst}' },
  guests: [{ name: 'Joan Dempsey', role: 'KSAB5 Sports' }, { name: 'Lou Ferraro', role: 'KSAB5 Sports' }],
  formers: [
    { name: 'Augie Fenwright', role: 'Former slugger, 212 home runs', look: suit('male', { build: 'older', age: 0.75, weight: 0.7, top: [70, 74, 62], shirt: [236, 232, 214], tie: [150, 60, 30], hair: [210, 208, 204], hair_style: 22, facial: 'moustache' }) },
    { name: 'Ruthie Stalworth', role: 'Former catcher, nine seasons', look: suit('female', { build: 'woman', age: 0.55, top: [96, 30, 44], shirt: [240, 236, 228], hair: [120, 70, 40], hair_style: 3 }) },
    { name: 'Moose Gallimore', role: 'Former pitcher, two Curtain Calls', look: suit('male', { age: 0.5, weight: 0.8, top: [48, 60, 88], shirt: [230, 234, 240], tie: [190, 150, 50], hair: [60, 44, 34], hair_style: 1, facial: 'stubble' }) },
  ],
  pools: {
    ...talk(DEAD_RECKONING, DR_CARDS),
    'booth.leader': [
      T(['c', "Watch {player} tonight. {stat}, {rank} in the league."]),
      T(['h', "{player} is in the line-up."], ['c', "{stat}. Pitch around him if you've got any sense."]),
    ],
    'booth.around': [
      T(['h', "While we stretch, around the league. {games} other games today."]),
      T(['h', "Seventh-inning stretch. Let's see how everybody else did today."]),
    ],
    'booth.score': [
      T(['h', "{winner} beat {loser}, {score}."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "Good win."]),
      T(['h', "{loser} lost to {winner}, {score}."]),
    ],
    'booth.elsewhere': [
      T(['c', "Something else worth knowing about."]),
      T(['h', "Elsewhere in the league."]),
    ],
    'booth.next': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "Series is {aw} to {hw}."]),
      T(['h', "{when}, {away} visit {home}. Right here on KSAB5."]),
    ],
    'booth.next.first': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "First time they've met this month."]),
      T(['h', "{when}, {away} visit {home} for the first time this month."]),
    ],
    'booth.end.series.level': [
      T(['c', "That squares the season series with {other}, {n} apiece."]),
    ],
    'booth.end.extend': [
      T(['c', "That's {n} straight for {club}."]),
      T(['c', "{club} keep rolling. {n} in a row now."]),
    ],
    'booth.end.snapWin': [
      T(['c', "And {club} finally win one. That's {n} straight losses over."]),
      T(['c', "{club} needed that. The losing streak ends at {n}."]),
    ],
    'booth.end.snapLoss': [
      T(['c', "{other} snap {club}'s run at {n}."]),
    ],
    'booth.end.series': [
      T(['h', "{club} lead the season series with {other}, {aw} to {bw}."]),
      T(['c', "That makes it {aw} to {bw} between these two this month."]),
    ],
    'booth.end.race': [
      T(['c', "Big result at the top of the table. {club} gain ground on {other}."]),
    ],
    'booth.end.plug': [
      T(['h', "Every run from today is on {show}, right here between games."]),
      T(['h', "Full highlights on {show}, coming up on KSAB5."]),
    ],
    'booth.hot': ["{club} come in having won {n} straight."],
    'booth.cold': ["{club} have lost {n} in a row. They need this."],
    'booth.surge': ["{club} have won {w5} of their last five. They're a different club lately."],
    'booth.slide': ["{club} have won just {w5} of their last five. Something's off with them."],
    'booth.race': ["{club} and {other} are {gap} {unit} apart at the top. Every game counts now."],
    'booth.runaway': ["{club} are {gap} {unit} clear. Everybody else is playing for second."],
    'booth.basement': ["{club} have {wins} wins this month. They're playing for pride now."],
    'booth.rivalry': ["{club} and {other} have met {met} times this month, {aw} wins to {bw}. They don't like each other."],
    'booth.upset': ["Remember {club} beat {other} {score} not long ago. Nobody expected that."],
  },
};

const PUCK = {
  kind: 'magazine', format: 1, id: 'mag_sin_bin', name: 'The Sin Bin', sport: 'hockey', cards: SB_CARDS,
  broadcast: 'bc_cluster_puck', colour: '#40c8ff', accent: '#e8f6ff',
  tagline: 'Goals, fights, and the body count.',
  hosts: { host: '{announcer}', cohost: '{analyst}' },
  guests: [{ name: 'Lou Ferraro', role: 'KSAB5 Sports' }, { name: 'Joan Dempsey', role: 'KSAB5 Sports' }],
  formers: [
    { name: 'Bones McTavish', role: 'Former enforcer, 400 penalty minutes', look: suit('male', { build: 'older', age: 0.6, weight: 0.6, top: [36, 38, 42], shirt: [222, 222, 226], tie: [40, 90, 60], hair: [150, 84, 44], hair_style: 1, facial: 'stubble' }) },
    { name: 'Ingrid Vasko', role: 'Former goaltender, three Cups', look: suit('female', { build: 'woman', age: 0.45, top: [40, 78, 92], shirt: [238, 240, 240], hair: [222, 200, 150], hair_style: 3 }) },
    { name: 'Lefty Doucette', role: 'Former winger, died twice on the ice', look: suit('male', { age: 0.55, top: [104, 88, 66], shirt: [40, 44, 60], tie: [196, 60, 50], hair: [52, 40, 32], hair_style: 33, facial: 'moustache' }) },
  ],
  pools: {
    ...talk(SIN_BIN, SB_CARDS),
    'booth.leader': [
      T(['c', "Keep an eye on {player} tonight. {stat}, {rank} in the league."]),
      T(['h', "{player} dresses tonight."], ['c', "{stat}. Somebody needs to stand on him."]),
    ],
    'booth.around': [
      T(['h', "While they clean the ice, around the league. {games} other games today."]),
      T(['h', "Let's look at the rest of the league while the Zamboni's out."]),
    ],
    'booth.score': [
      T(['h', "{winner} beat {loser}, {score}."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "Two points they'll take."]),
      T(['h', "{loser} dropped one to {winner}, {score}."]),
    ],
    'booth.elsewhere': [
      T(['c', "One more thing from around the league."]),
      T(['h', "Elsewhere in the CPhL."]),
    ],
    'booth.next': [
      T(['h', "Next on the slate, {when}, {away} at {home}."], ['c', "Season series {aw} to {hw}."]),
      T(['h', "{when}, {away} visit {home}. Right here on KSAB5."]),
    ],
    'booth.next.first': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "First time they've met this month."]),
      T(['h', "{when}, {away} visit {home} for the first time this month."]),
    ],
    'booth.end.series.level': [
      T(['c', "That squares the season series with {other}, {n} apiece."]),
    ],
    'booth.end.extend': [
      T(['c', "{n} straight for {club} now."]),
      T(['c', "{club} keep winning. That's {n} in a row."]),
    ],
    'booth.end.snapWin': [
      T(['c', "{club} finally get one. The skid ends at {n}."]),
    ],
    'booth.end.snapLoss': [
      T(['c', "{other} end {club}'s streak at {n}."]),
    ],
    'booth.end.series': [
      T(['h', "{club} lead the season series with {other}, {aw} to {bw}."]),
    ],
    'booth.end.race': [
      T(['c', "Big two points at the top. {club} gain on {other}."]),
    ],
    'booth.end.plug': [
      T(['h', "Every goal from today is on {show}, right here between games."]),
      T(['h', "Full highlights and the fights on {show}, coming up on KSAB5."]),
    ],
    'booth.hot': ["{club} come in on {n} straight wins."],
    'booth.cold': ["{club} have lost {n} straight. They need this one."],
    'booth.surge': ["{club} have won {w5} of their last five. They've turned it round."],
    'booth.slide': ["{club} have taken just {w5} of their last five. They're sliding."],
    'booth.race': ["{club} and {other} are {gap} {unit} apart at the top. Points matter now."],
    'booth.runaway': ["{club} are {gap} {unit} clear at the top. It's theirs to lose."],
    'booth.basement': ["{club} have {wins} wins this month. Long season for them."],
    'booth.rivalry': ["{club} and {other} have met {met} times, {aw} wins to {bw}. There's history here now."],
    'booth.upset': ["{club} beat {other} {score} not long ago. Don't count them out."],
  },
};

const now = String(Math.floor(Date.now() / 1000));
if (bad) process.exit(1);
for (const def of [DEADBALL, PUCK]) {
  const file = new URL(`../../content/media_graphics/${def.id}.json`, import.meta.url), was = JSON.parse(readFileSync(file, 'utf8')), content = JSON.stringify(def, null, 1);
  if (was.content === content) { console.log(`${def.id} is up to date`); continue; }
  if (CHECK) { console.log(`${def.id} would change`); continue; }
  const row = {
    content, created_at: was.created_at || now, description: `${def.name}: KSAB5's ${def.sport === 'hockey' ? 'Cluster Puck' : 'Deadball'} highlight show between games.`,
    id: def.id, name: def.name, tags: ['ksab5', 'sports'], type: 'magazine', updated_at: now,
  };
  writeFileSync(file, JSON.stringify(row, null, 2) + '\n');
  console.log(`wrote content/media_graphics/${def.id}.json`);
}
