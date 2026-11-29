// Cards regression. The budget ladder is the thing under test: a clause ladder
// that silently starts truncating is exactly the regression a text card cannot
// survive, and it has to hold for all three subject types (an enemy row with a
// 900-character description is the case that breaks it).
import * as SA from './sports-action.js';
import { query } from '../../server/models/db.js';
import { insertFurniture } from '../../server/engine/world.js';
import { getGameDateTime } from '../../server/engine/environment.js';
import { slotsFor, slotLeft, fullestSlot, takeFromSlot, baseStock, sleeveSeed } from './machine.js';
import {
  ladder, wholeSentences, pickQuote, BUDGET, SILENCE, rollSleeve, RANKS,
  splitVoice, narration, quoteOrNothing, visibleLayers,
  buildNpcCard, buildEnemyCard, enemyRarity, conditionBand, mulberry32,
  isHotSeed, HOT_RANK_WEIGHT, RANK_WEIGHT, fieldMarks, combatMarks,
  buildPlayerCard, poseFor, disciplineClause, anatomyLine,
} from './builder.js';

export default async function regress({ run, check, getPlayer }) {
  const player = getPlayer();
  const saved = player.current_zone;
  const Z = 'zone_cards_regress';
  const FURN_MINT = 'furn_cards_regress_mint';
  const FURN_MACH = 'furn_cards_regress_mach';

  try {
    // ── budgets: nothing is ever cut mid-clause ──────────────────────────────
    const long = 'x'.repeat(400);
    check('ladder drops an over-budget clause entirely',
      ladder(['short one.', long], 40) === 'short one.',
      JSON.stringify(ladder(['short one.', long], 40)));

    check("ladder returns null when a REQUIRED clause can't fit",
      ladder([long], 40, 1) === null, 'expected null');

    const built = ladder(['aaa.', 'bbb.', 'ccc.'], 9);
    check('ladder stops rather than skipping around a clause', built === 'aaa. bbb.', String(built));

    const enemyProse = ladder([`${'A rot-hound. '.repeat(80)}`.trim()], BUDGET.lastSeen, 1);
    check('a 900-char enemy description yields null, never a slice', enemyProse === null, String(enemyProse));

    check('wholeSentences takes whole sentences only',
      wholeSentences('One. Two. Three.', 9) === 'One. Two.',
      wholeSentences('One. Two. Three.', 9));
    check('wholeSentences never returns a partial fragment',
      wholeSentences('A single enormous unbroken run of words with no stop at all', 10) === '',
      wholeSentences('A single enormous unbroken run of words with no stop at all', 10));

    // ── the quote is never edited to fit ─────────────────────────────────────
    check('pickQuote skips an over-length line and takes the next that fits',
      pickQuote(['Q'.repeat(200), 'Short enough']) === 'Short enough',
      pickQuote(['Q'.repeat(200), 'Short enough']));
    check('pickQuote falls back to silence copy', pickQuote([]) === SILENCE, pickQuote([]));
    check('pickQuote rejects command-looking text', pickQuote(['/say hi', 'Real speech']) === 'Real speech',
      pickQuote(['/say hi', 'Real speech']));
    // Combat cries and dialogue carry substitution tokens; a card is printed once
    // and never re-rendered against a scene, so a token would sit there forever.
    check('pickQuote rejects templated lines', pickQuote(['$enemy lunges at $player', 'Clean line']) === 'Clean line',
      pickQuote(['$enemy lunges at $player', 'Clean line']));
    // NPC chitchat is third-person stage direction with speech quoted inside it.
    check('pickQuote lifts the speech out of an action line',
      pickQuote(['She leans in. "Hold still."']) === 'Hold still.',
      pickQuote(['She leans in. "Hold still."']));
    check('pickQuote skips pure stage direction',
      pickQuote(['drags his rebar along the ground']) === SILENCE,
      pickQuote(['drags his rebar along the ground']));
    // ⚠ …AND THAT TEST IS ONLY ABOUT OVERHEARD CHITCHAT. The same line WRITTEN by
    // a player is a card quote, and refusing it was the whole of the reported
    // "censor" — one capital letter, reported as "The press will not take that
    // line", which explains nothing.
    check('⚠ an authored line starting lowercase is printed, not refused',
      pickQuote([{ text: 'i have made a terrible mistake', authored: true }]) === 'i have made a terrible mistake',
      pickQuote([{ text: 'i have made a terrible mistake', authored: true }]));
    check('…and an authored line keeps its own quotation marks rather than being unwrapped',
      pickQuote([{ text: 'She said "hold still" and I did', authored: true }]) === 'She said "hold still" and I did');
    // The rules that are about the PRINT rather than about who is talking still
    // apply to a written line — this is one gate, not a laxer second path.
    check('an authored line is still refused for length, tokens and command shape',
      pickQuote([{ text: 'Q'.repeat(200), authored: true }]) === SILENCE
      && pickQuote([{ text: '$enemy lunges', authored: true }]) === SILENCE
      && pickQuote([{ text: '/say hi', authored: true }]) === SILENCE);

    // ── sleeves ──────────────────────────────────────────────────────────────
    let sawSize = new Set(), allSorted = true, allGuaranteed = true;
    for (let i = 0; i < 400; i++) {
      const ranks = rollSleeve();
      sawSize.add(ranks.length);
      for (let j = 1; j < ranks.length; j++) {
        if (RANKS.indexOf(ranks[j]) < RANKS.indexOf(ranks[j - 1])) allSorted = false;
      }
      if (ranks[ranks.length - 1] === 'common') allGuaranteed = false;
    }
    check('sleeve size varies', sawSize.size > 1, [...sawSize].join(','));
    check('sleeve is always sorted worst-to-best', allSorted, 'reveal order broken');
    check('the last card is never Common (the guarantee)', allGuaranteed, 'an all-common sleeve got through');

    // A pool that can't fill a rolled rank must never quietly pay out a Common in
    // the hit slot — that would make the every-sleeve guarantee a lie.
    const { pickAtRank } = await import('./index.js');
    const thinPool = [{ id: 1, rarity: 'common' }, { id: 2, rarity: 'rare' }];
    check('an unfillable Epic steps DOWN to the best available',
      pickAtRank(thinPool, 'epic').rarity === 'rare', String(pickAtRank(thinPool, 'epic')?.rarity));
    const commonOnly = [{ id: 1, rarity: 'common' }, { id: 3, rarity: 'legendary' }];
    check('the hit slot steps UP rather than paying out a Common',
      pickAtRank(commonOnly, 'uncommon', 1).rarity === 'legendary',
      String(pickAtRank(commonOnly, 'uncommon', 1)?.rarity));

    // ── derived rarity + condition bands ─────────────────────────────────────
    check('a single-zone max_count=1 enemy is legendary',
      enemyRarity({ spawn_weight: 100, max_count: 1, zones: 1 }) === 'legendary',
      enemyRarity({ spawn_weight: 100, max_count: 1, zones: 1 }));
    check('a common spawn stays common',
      enemyRarity({ spawn_weight: 100, max_count: 6, zones: 9 }) === 'common',
      enemyRarity({ spawn_weight: 100, max_count: 6, zones: 9 }));
    check('condition bands map as durability documents', conditionBand(1) === 'pristine' && conditionBand(0.05) === 'failing',
      `${conditionBand(1)}/${conditionBand(0.05)}`);

    // ── builders survive thin rows ───────────────────────────────────────────
    const thinNpc = buildNpcCard({ id: 'npc_x', name: 'Nobody', description: 'A person.', flags: {}, sex: 'female' });
    check('an unauthored NPC still builds a card', thinNpc.rarity === 'common' && !!thinNpc.text_blocks.last_seen,
      JSON.stringify(thinNpc.text_blocks));
    // ⚠ TWO PROSE REGIONS AND ONE SPOKEN ONE, AND THE SPOKEN ONE IS ALLOWED TO BE
    // EMPTY. Nothing on a card is ever set as speech unless somebody said it.
    check("an NPC with nothing to say prints no quote region at all, and doesn't crash",
      thinNpc.text_blocks.quote === '' && thinNpc.text_blocks.origin === '',
      JSON.stringify({ q: thinNpc.text_blocks.quote, o: thinNpc.text_blocks.origin }));
    // The draw. Struck enough times, a talker with several lines must produce more
    // than one card — that IS the feature, and a "random" pick that always returns
    // the first element would pass every other check in this file.
    const talker = { id: 'npc_t', name: 'Talker', description: 'A person.', flags: {}, sex: 'male',
      chitchat: ['Door holds.', 'Long shift.', 'Mind the step.', 'You again.'] };
    const drawn = new Set();
    for (let i = 0; i < 60; i++) drawn.add(buildNpcCard(talker).text_blocks.quote);
    check("⚠ an NPC with several lines doesn't print the same one on every card", drawn.size > 1,
      [...drawn].join(' | ').slice(0, 120));
    check('…and every draw is one of the lines they actually have',
      [...drawn].every(d => talker.chitchat.includes(d)), [...drawn].join(' | ').slice(0, 120));
    check('an authored card_note still wins over the draw',
      buildNpcCard({ ...talker, flags: { card_note: 'The line I chose.' } }).text_blocks.origin === 'The line I chose.');

    // ── SPEECH AND STAGE DIRECTION GO TO DIFFERENT REGIONS ───────────────────
    // The half of an NPC's chitchat that is action used to be thrown away, and
    // whatever survived was set as a quotation whether anybody had said it or not.
    // Both halves are kept now and neither is ever set as the other.
    const mixed = splitVoice(['thumbs the radio. "Weather\u2019s clear."', 'wipes down a coolant line', '"Keep walking."']);
    check('splitVoice sends speech one way and action the other',
      mixed.speech.length === 2 && mixed.stage.length === 2
      && mixed.speech.includes('Keep walking.') && mixed.stage.includes('wipes down a coolant line'),
      JSON.stringify(mixed));
    check("⚠ a line that's BOTH gives up both halves rather than losing one",
      mixed.stage.includes('thumbs the radio.') && mixed.speech.some(s => /Weather/.test(s)),
      JSON.stringify(mixed));
    const doer = buildNpcCard({ id: 'npc_d', name: 'Vesper Kade', description: 'A person.', flags: {}, sex: 'female',
      chitchat: ['counts the till twice and writes nothing down'], vendor_shop_name: 'Nuts to That' });
    check('a stage direction becomes DESCRIPTION, not a quote',
      /counts the till/.test(doer.text_blocks.origin) && doer.text_blocks.quote === '',
      JSON.stringify(doer.text_blocks));
    check('…and a shop-runner\u2019s card says where they stood',
      /Nuts to That/.test(doer.text_blocks.origin), doer.text_blocks.origin);
    // ⚠ THE REGION IS SET AT RENDER, NOT AT STRIKE, so every card ever minted gets
    // the rule — including the ones in binders. narration() is that one place.
    check("⚠ narration never returns a quoted string, whatever it's handed",
      !/^["\u201C]/.test(narration('Vesper Kade', 'A tall woman in a wet coat.'))
      && !/^["\u201C]/.test(narration('Vesper Kade', '"A tall woman in a wet coat."')),
      narration('Vesper Kade', '"A tall woman in a wet coat."'));
    check('…and gives a subjectless fragment its given name, never the full one',
      narration('Vesper Kade', 'counts the till twice') === 'Vesper counts the till twice',
      narration('Vesper Kade', 'counts the till twice'));
    // ⚠ 25 of the roster are unnamed — 'a Guardian battery technician' — and token
    // one of that is the article, which printed 'a wipes down a coolant line'.
    check('⚠ …and an unnamed NPC gets the definite article, not its first word',
      narration('a Guardian battery technician', 'wipes down a coolant line')
        === 'The Guardian battery technician wipes down a coolant line',
      narration('a Guardian battery technician', 'wipes down a coolant line'));
    // ⚠ A CAMERA CANNOT SEE UNDER A COAT — the player card's rule, applied to the
    // list that was breaking it. Boots and an ocular sit in the same innermost slot
    // as the underwear and both of them show, so this is a word test, never a slice.
    check('⚠ underwear never reaches a card, and everything else in that slot does',
      JSON.stringify(visibleLayers(['a long duster', 'a work shirt', 'boxers']))
        === JSON.stringify(['a long duster', 'a work shirt'])
      && visibleLayers(['a vats-white coverall', 'steel-toed boots worn to the metal']).length === 2,
      JSON.stringify(visibleLayers(['a long duster', 'a work shirt', 'boxers'])));
    check('…and somebody wearing nothing else keeps what they have on',
      visibleLayers(['a black g-string']).length === 1, JSON.stringify(visibleLayers(['a black g-string'])));
    // ⚠ THE SILENCE COPY IS FOR THE MINT, NEVER FOR A FACE.
    check('⚠ quoteOrNothing keeps the silence copy off a card', quoteOrNothing([]) === '',
      JSON.stringify(quoteOrNothing([])));

    const enemyCard = buildEnemyCard({ id: 'en_x', name: 'Thing', description: "It's a thing.", hp_max: 40, hit: 3, dodge: 2, weapon: [{ min: 1, max: 5 }] }, { spawn_weight: 100, max_count: 4, zones: 3 });
    // ⚠ `body` is VESTIGIAL — it selected a silhouette for the portrait face, which
    // was deleted on 2026-09-02. The column and this check stay because the value is
    // still written at mint and a NULL for enemies is still the honest answer; if you
    // ever drop the column, drop this with it.
    check('an enemy card has no silhouette body', enemyCard.body === null, String(enemyCard.body));
    check('enemy power derives from combat numbers', enemyCard.power > 0, String(enemyCard.power));
    // ⚠ A THING THAT DOES NOT TALK IS NOT TOLD OFF FOR IT. The silence copy on a
    // rot-hound read as a card that failed to fill; it now gets its anatomy and
    // the description keeps the room the quote would have taken.
    check('a silent enemy prints no quote region', enemyCard.text_blocks.quote === '', enemyCard.text_blocks.quote);
    const winged = buildEnemyCard({ id: 'en_w', name: 'Drifter', description: 'It circles.', hp_max: 30, hit: 2, dodge: 2,
      body_parts: [{ part: 'head', weight: 10 }, { part: 'left_wing', weight: 20 }, { part: 'right_wing', weight: 20 },
        { part: 'talons', weight: 16 }, { part: 'breast', soak: { energy: 2 }, weight: 26 }] }, { spawn_weight: 100 });
    check("…and says what it's made of instead", /wing/.test(winged.text_blocks.anatomy || ''), winged.text_blocks.anatomy);
    check('⚠ a matched pair is one plural, not "a left wing and a right wing"',
      /wings/.test(winged.text_blocks.anatomy || '') && !/left wing/.test(winged.text_blocks.anatomy || ''),
      winged.text_blocks.anatomy);
    check('…and ordinary human parts are never listed', !/head/.test(winged.text_blocks.anatomy || ''),
      winged.text_blocks.anatomy);
    check('…and the heaviest soak becomes the armour clause', /energy/.test(winged.text_blocks.anatomy || ''),
      winged.text_blocks.anatomy);
    check('an enemy WITH cries keeps its quote and gets no anatomy line', (() => {
      const c = buildEnemyCard({ id: 'en_c', name: 'Unit', description: 'It complies.', hp_max: 30, hit: 2, dodge: 2,
        flags: { battle_cries: ['"COMPLY."'] } }, { spawn_weight: 100 });
      return c.text_blocks.quote === 'COMPLY.' && !c.text_blocks.anatomy;
    })());
    check('a body with nothing unusual about it adds no anatomy line',
      anatomyLine([{ part: 'head', weight: 10 }, { part: 'torso', weight: 40 }]) === '',
      anatomyLine([{ part: 'head', weight: 10 }, { part: 'torso', weight: 40 }]));

    // ── the pose ─────────────────────────────────────────────────────────────
    check('a weapon becomes a pose, not a kit line',
      /shoulder/.test(poseFor('pipe', 'clubs')) && !/carried/.test(poseFor('pipe', 'clubs')),
      poseFor('pipe', 'clubs'));
    check('an unknown weapon_skill still poses rather than going missing',
      poseFor('oddity', 'nonsense').length > 0, poseFor('oddity', 'nonsense'));
    check('empty hands are a pose too', /empty/.test(poseFor(null, null)), poseFor(null, null));
    check('a natural weapon poses INSTEAD of nothing, and a held one still wins',
      /claws/.test(poseFor(null, null, 'claws')) && /pipe/.test(poseFor('pipe', 'clubs', 'claws')),
      `${poseFor(null, null, 'claws')} | ${poseFor('pipe', 'clubs', 'claws')}`);

    // ── the discipline clause ────────────────────────────────────────────────
    // ⚠ THE DENIABILITY LAW. Below Seer the plugin must never hand this builder
    // `psionic`, and this asserts the builder's own half: nothing it prints for a
    // psion claims a mechanism. See docs/systems-psionics.md.
    const psiLine = disciplineClause({ psionic: true });
    check('the psionic clause names no mechanism',
      !!psiLine && !/psi|psychic|telekin|mind|power/i.test(psiLine), psiLine);
    check('nothing carried, nothing said', disciplineClause({}) === '', disciplineClause({}));
    check('a lot of chrome is summarised, never listed out',
      /more hardware/.test(disciplineClause({ chrome: ['a', 'b', 'c'] })),
      disciplineClause({ chrome: ['a', 'b', 'c'] }));

    // ── a card is a photograph ───────────────────────────────────────────────
    // The whole point of the covered-layer rule: a camera cannot see under a coat,
    // so neither can the card. Nothing here needs real item rows — an unequipped
    // body still has to build a complete face.
    const bare = buildPlayerCard({
      player: { id: 'p_x', handle: 'Nobody', stat_brawn: 3, player_kills: 0 },
      physLine: 'Nobody is a tall lean man with short cropped black hair and grey eyes.',
      dossier: { xp: 1200, skills: [{ name: 'Blades', level: 4 }], alignment: 'The Long Watch', kills: 2 },
    });
    check('an unequipped player still gets a pose rather than a blank card',
      /hands empty/.test(bare.text_blocks.last_seen), bare.text_blocks.last_seen);
    check('the record replaces the manifest',
      !bare.spec.manifest && bare.spec.record?.alignment === 'The Long Watch',
      JSON.stringify(bare.spec.record));

    // ── field marks ──────────────────────────────────────────────────────────
    // Marks are LIFTED from the author's description, never invented, and that is
    // the property under test: a card that states a physical fact its subject's
    // own prose doesn't support is worse than a card with no marks at all.
    check('marks are lifted from the description',
      fieldMarks('A tall man with a scarred jaw and a chrome arm.') === 'tall · scarred · chromed',
      fieldMarks('A tall man with a scarred jaw and a chrome arm.'));
    check('a description with nothing physical in it yields no marks',
      fieldMarks('He is waiting for someone.') === '', fieldMarks('He is waiting for someone.'));
    // "a piercing shriek" / "piercing eyes" are everywhere in the roster. A mark
    // table that fires on them invents a nose ring for half the world.
    check("common prose doesn't trip a false mark",
      fieldMarks('Her piercing gaze follows you across the room.') === '',
      fieldMarks('Her piercing gaze follows you across the room.'));
    check('marks never exceed their budget, and never cut one in half',
      (() => {
        const m = fieldMarks('A towering, scarred, chromed, limping, filthy, bald, mutated wreck of a man.');
        return m.length <= BUDGET.marks && !m.endsWith('·') && !m.endsWith(' ');
      })(), fieldMarks('A towering, scarred, chromed, limping, filthy, bald, mutated wreck of a man.'));
    check('no mark carries a gendered pronoun',
      !/\b(him|her|his|hers|he|she)\b/i.test(fieldMarks('A filthy, scarred, stooped, rasping man.')),
      fieldMarks('A filthy, scarred, stooped, rasping man.'));
    // An enemy's physique is its stat line, so its numbers lead its marks.
    check("an enemy's marks lead with its combat shape",
      combatMarks({ hp_max: 80, dodge: 0, hit: 5 }, 20).join('|') === 'takes a beating|slow, and knows it',
      combatMarks({ hp_max: 80, dodge: 0, hit: 5 }, 20).join('|'));
    check('a fast, fragile enemy reads as one',
      combatMarks({ hp_max: 10, dodge: 6, hit: 3 }, 6).join('|') === 'goes down easy|hard to lay hands on',
      combatMarks({ hp_max: 10, dodge: 6, hit: 3 }, 6).join('|'));
    check('all three subject types can carry marks',
      typeof buildNpcCard({ id: 'n', name: 'N', description: 'A bald, stooped woman.', flags: {} }).text_blocks.marks === 'string'
      && typeof buildEnemyCard({ id: 'e', name: 'E', description: 'A rotting thing.', hp_max: 30, hit: 2, dodge: 2, weapon: [] }, {}).text_blocks.marks === 'string',
      'a builder dropped the marks region');

    // ── verbs route, and gate on furniture ───────────────────────────────────
    player.current_zone = 'zone_cards_regress_empty';
    let r = await run('mint');
    check('mint with no terminal errors cleanly', r?.type === 'error', JSON.stringify(r)?.slice(0, 120));
    r = await run('buypack');
    check('buypack with no machine errors cleanly', r?.type === 'error', JSON.stringify(r)?.slice(0, 120));

    await insertFurniture({
      id: FURN_MINT, name: 'test mint', description: 'a test mint terminal', object_type: 'terminal',
      zone_id: Z, flags: JSON.stringify({ card_mint: true, click_cmd: 'mint' }),
    }, 'ON CONFLICT (id) DO UPDATE SET flags=EXCLUDED.flags, zone_id=EXCLUDED.zone_id');
    await insertFurniture({
      id: FURN_MACH, name: 'test card machine', description: 'a test card machine', object_type: 'fixture',
      zone_id: Z, flags: JSON.stringify({ vends_packs: 1, click_cmd: 'buypack' }),
    }, 'ON CONFLICT (id) DO UPDATE SET flags=EXCLUDED.flags, zone_id=EXCLUDED.zone_id');

    player.current_zone = Z;

    // ── the machine's window: on examine, not welded into the room ───────────
    // Both halves matter. A room description carrying a block of cabinet art is
    // the clutter this moved to fix; and the control has to be a `cmd` link,
    // because the click handler bails on an empty data-target and the BUY button
    // silently did nothing for as long as it was one.
    const look = await run('look');
    check("the machine doesn't paint a panel into the room description",
      !/cardmach/.test(look?.message || ''), (look?.message || '').slice(0, 160));
    // The click is the way in: every shipped machine carries
    // `flags.click_cmd: buypack`, so its room-list entry opens the machine's
    // real face instead of printing a second drawing of the cabinet into the
    // log. The engine seam itself is covered in tests/regress.js (layer 2) —
    // this fixture zone isn't in the world map, so `look` can't be read here.
    r = await run('examine test card machine');
    check('examining the machine no longer redraws the product window',
      !/cardmach-win/.test(r?.message || ''), JSON.stringify(r)?.slice(0, 200));
    check('the BUY control sends a verb, not an empty target',
      /data-action="cmd"\s+data-cmd="buypack"/.test(r?.message || '') &&
      !/data-target=""/.test(r?.message || ''), (r?.message || '').slice(0, 300));

    r = await run('examine test mint');
    check('examining the mint offers PREVIEW as a cmd link',
      /data-action="cmd"\s+data-cmd="mint"/.test(r?.message || ''), (r?.message || '').slice(0, 300));

    r = await run('mint');
    check('mint previews before charging anything', r?.type === 'card_mint_open' && /mint confirm/i.test(r.message || ''),
      JSON.stringify(r)?.slice(0, 160));
    check('the preview carries the record as well as the press',
      typeof r?.face === 'string' && r.face.length > 0 && typeof r?.message === 'string' && r.message.length > 0,
      JSON.stringify(Object.keys(r || {})));
    // The preview path must not touch credits — the whole point of previewing
    // first is that nobody pays before seeing the card.
    const before = Number(player.credits) || 0;
    await run('mint');
    check('previewing costs nothing', (Number(player.credits) || 0) === before,
      `${before} -> ${player.credits}`);

    // ── the written quote ────────────────────────────────────────────────────
    // A composed line is held to the SAME gate as an overheard one. These four
    // cases are the gate: nothing is silently trimmed, nothing token-bearing
    // gets through, and a refusal happens BEFORE any money moves.
    r = await run(`mintquote ${'x'.repeat(200)}`);
    check('an over-budget quote is refused, not trimmed', r?.type === 'error' && /characters/.test(r.message || ''),
      JSON.stringify(r)?.slice(0, 160));
    r = await run('mintquote Hold still, $enemy.');
    check('a quote carrying a substitution token is refused', r?.type === 'error',
      JSON.stringify(r)?.slice(0, 160));
    r = await run('mintquote I have made a terrible mistake and I would do it again.');
    check('a good quote is accepted', r?.type === 'output' && /will read/.test(r.message || ''),
      JSON.stringify(r)?.slice(0, 160));
    r = await run('mint');
    check('the written quote lands on the previewed card',
      /I would do it again/.test(r?.face || ''), (r?.face || '').slice(0, 200));
    check('and the panel reports it as written rather than overheard', r?.quoteIsWritten === true,
      JSON.stringify({ q: r?.quote, w: r?.quoteIsWritten }));
    // ⚠ END TO END, on the line that was actually being refused. `mintquote` and
    // the mint itself both run pickQuote, so this has to pass BOTH: accepted at
    // the desk and still on the card afterwards. Relaxing only the first would be
    // worse than the bug — the player would see their line confirmed, pay, and get
    // somebody else's overheard remark printed instead.
    r = await run('mintquote sometimes the machine is right');
    check('⚠ a lowercase written line is accepted by the press', r?.type === 'output' && /will read/.test(r.message || ''),
      JSON.stringify(r)?.slice(0, 160));
    r = await run('mint');
    check("…and it's the line on the card", /sometimes the machine is right/.test(r?.face || ''),
      (r?.face || '').slice(0, 200));
    r = await run('mintquote clear');
    check('a quote can be cleared', r?.type === 'output' && /cleared/i.test(r.message || ''),
      JSON.stringify(r)?.slice(0, 120));
    r = await run('mint');
    check('cleared, the card stops carrying it', !/I would do it again/.test(r?.face || ''),
      (r?.face || '').slice(0, 200));

    // ── the price floor ──────────────────────────────────────────────────────
    // Scrap is the floor under the pack price: a near-complete shelf pulls mostly
    // duplicates, so a sleeve's worst case is `size × SCRAP_VALUE` straight back
    // out. If that ever reaches the price, buying packs forever becomes the
    // correct play and the machine is a money printer. The 9-card mis-cut is the
    // fattest sleeve the roller can produce, so it is the case to test.
    const { _test: cardConsts } = await import('./index.js');
    check('a full-dupe sleeve can never pay for itself, even at max size',
      9 * cardConsts.SCRAP_VALUE < cardConsts.PACK_PRICE,
      `9 × ₵${cardConsts.SCRAP_VALUE} = ₵${9 * cardConsts.SCRAP_VALUE} vs ₵${cardConsts.PACK_PRICE}`);

    // ── the machine is a panel, and buying is a separate act ─────────────────
    // `buypack` used to charge and reveal in one breath. It now opens the
    // terminal, which must cost nothing — the panel is the thing you read the
    // price off, so a player who opens it and walks away has to be untouched.
    const creditsBefore = Number(player.credits) || 0;
    r = await run('buypack');
    check('buypack opens the machine panel rather than transacting',
      r?.type === 'cardmach_panel', JSON.stringify(r)?.slice(0, 160));
    check('opening the machine costs nothing', (Number(player.credits) || 0) === creditsBefore,
      `${creditsBefore} -> ${player.credits}`);
    check('the panel carries the price, balance and pool it renders',
      r?.price > 0 && r?.credits != null && r?.pool && typeof r.pool.total === 'number',
      JSON.stringify(r)?.slice(0, 200));

    // ── the coils ────────────────────────────────────────────────────────────
    // Picking a slot is the machine's whole sense of control, so the contract is
    // that the panel ships REAL stock, an empty coil refuses, and the refusal is
    // free. A slot that could be clicked but not bought — or bought but not
    // clicked — is the bug this covers.
    const mach = { id: FURN_MACH };
    check('the panel ships nine coils with counts',
      Array.isArray(r?.slots) && r.slots.length === 9 && r.slots.every(s => s.code && typeof s.left === 'number'),
      JSON.stringify(r?.slots)?.slice(0, 200));
    check('a machine is never entirely bare on a fresh day',
      (r?.slots || []).some(s => s.left > 0), JSON.stringify(r?.slots)?.slice(0, 200));

    const day = getGameDateTime().date;
    check('stock is DERIVED, so two reads of the same machine/day agree',
      JSON.stringify(slotsFor(mach, day)) === JSON.stringify(slotsFor(mach, day)), 'stock drifted between reads');
    check('a different machine gets a different face',
      JSON.stringify(slotsFor(mach, day)) !== JSON.stringify(slotsFor({ id: 'furn_other_mach' }, day)),
      'every machine looks identical');

    // An empty coil must refuse BEFORE any money moves. This is the one ordering
    // that matters: charge-then-check would sell a sleeve out of a bare column.
    const empty = slotsFor(mach, day).find(s => s.left === 0);
    if (empty) {
      const cr = Number(player.credits) || 0;
      r = await run(`buypack confirm ${empty.code}`);
      check('an empty coil refuses', r?.type === 'error', JSON.stringify(r)?.slice(0, 140));
      check('a refused coil costs nothing', (Number(player.credits) || 0) === cr, `${cr} -> ${player.credits}`);
    }
    r = await run('buypack confirm ZZ9');
    check('a nonsense coil code falls back rather than crashing',
      r?.type === 'cardmach_vend' || r?.type === 'error', JSON.stringify(r)?.slice(0, 140));

    // The offer to tear it NOW has to reach a player who bought by TYPING — they
    // never see the cabinet's buttons, so a panel-only offer is half a feature.
    // It must stay an offer: a vend that opened the sleeve itself would destroy
    // the only reason the roll happens at the tear.
    if (r?.type === 'cardmach_vend') {
      check('the vend offers to open it, clickably',
        /data-cmd="openpack"/.test(String(r.message || '')), String(r.message || '').slice(0, 200));
      check('...but vending never opens the sleeve itself',
        r.type !== 'cardpack_open' && !r.cards, JSON.stringify(r)?.slice(0, 140));
    }

    // ── the coil decides the sleeve ──────────────────────────────────────────
    // This is the property the whole feature rests on: a sleeve's contents are
    // fixed when it is loaded, so the player's physical choice has real input on
    // the result. If a seed ever stopped reproducing its sleeve, choosing would
    // silently go back to being decorative and nothing would look broken.
    const seedA = sleeveSeed('furn_seed_mach', '2026-01-01', 'A1', 0);
    check('the same coil, same depth, gives the same seed',
      seedA === sleeveSeed('furn_seed_mach', '2026-01-01', 'A1', 0), `${seedA}`);
    check('a different coil gives a different seed',
      seedA !== sleeveSeed('furn_seed_mach', '2026-01-01', 'B2', 0), 'coils share an outcome');
    check('the next sleeve down the same coil is a different sleeve',
      seedA !== sleeveSeed('furn_seed_mach', '2026-01-01', 'A1', 1), 'a coil pays out identically forever');

    const seeded = rollSleeve(mulberry32(seedA));
    check('a seed rebuilds its sleeve exactly',
      JSON.stringify(seeded) === JSON.stringify(rollSleeve(mulberry32(seedA))), JSON.stringify(seeded));
    // A sleeve is only a SORTED list of ranks, so two unrelated seeds landing on
    // the same list is ordinary, not suspicious — comparing one seed against its
    // neighbour is a coin flip and used to go red on its own. What actually has
    // to hold is that the seed still drives the outcome across the range, so we
    // count distinct sleeves over a fixed span: constant or near-constant output
    // is the failure, and a fixed span means this can never flake.
    const spread = new Set();
    for (let i = 0; i < 200; i++) spread.add(JSON.stringify(rollSleeve(mulberry32(seedA + i))));
    check('...and the seed still drives the sleeve across a span of them',
      spread.size >= 20, `only ${spread.size} distinct sleeves in 200 seeds`);
    // A seeded roller has to obey every guarantee an unseeded one does, or a
    // bought sleeve could break the rules a typed one can't.
    let seededSorted = true, seededGuaranteed = true;
    for (let i = 0; i < 300; i++) {
      const rr = rollSleeve(mulberry32(sleeveSeed('m', 'd', 'A1', i)));
      for (let j = 1; j < rr.length; j++) if (RANKS.indexOf(rr[j]) < RANKS.indexOf(rr[j - 1])) seededSorted = false;
      if (rr[rr.length - 1] === 'common') seededGuaranteed = false;
    }
    check('a seeded sleeve is still sorted worst-to-best', seededSorted, 'reveal order broken under a seed');
    check('a seeded sleeve still never ends on a Common', seededGuaranteed, 'the guarantee broke under a seed');
    // ── the hot run ──────────────────────────────────────────────────────────
    // Occasional, seeded, and INVISIBLE until the tear. The two things that can
    // break it silently: hotness drifting for a seed (so the same sleeve is hot
    // one day and not the next), and asking whether a sleeve is hot perturbing
    // the sleeve it then rolls — which would make the question part of the answer.
    check('hotness is fixed by the seed', isHotSeed(seedA) === isHotSeed(seedA), 'a sleeve changed its mind');
    const beforeAsk = rollSleeve(mulberry32(seedA));
    isHotSeed(seedA); isHotSeed(seedA);
    check("asking whether a sleeve is hot doesn't change the sleeve",
      JSON.stringify(rollSleeve(mulberry32(seedA))) === JSON.stringify(beforeAsk), 'the question moved the answer');

    let hotCount = 0;
    for (let i = 0; i < 4000; i++) if (isHotSeed(sleeveSeed('m2', 'd2', 'A1', i))) hotCount++;
    check('a hot run is occasional, not rare-to-the-point-of-myth or common',
      hotCount / 4000 > 0.04 && hotCount / 4000 < 0.13, `${(hotCount / 4000 * 100).toFixed(1)}%`);
    check('hot weights triple epic and legendary and touch nothing else',
      HOT_RANK_WEIGHT.epic === RANK_WEIGHT.epic * 3 && HOT_RANK_WEIGHT.legendary === RANK_WEIGHT.legendary * 3
      && HOT_RANK_WEIGHT.common === RANK_WEIGHT.common && HOT_RANK_WEIGHT.rare === RANK_WEIGHT.rare,
      JSON.stringify(HOT_RANK_WEIGHT));

    // The point of a hot sleeve is that it actually pays better. Measured, not
    // assumed — a weights table that never reached the roller would look right.
    const topRate = (weights) => {
      let top = 0, cards = 0;
      for (let i = 0; i < 3000; i++) {
        for (const r of rollSleeve(mulberry32(sleeveSeed('m3', 'd3', 'B2', i)), weights)) {
          cards++; if (r === 'epic' || r === 'legendary') top++;
        }
      }
      return top / cards;
    };
    const cold = topRate(RANK_WEIGHT), warm = topRate(HOT_RANK_WEIGHT);
    check('a hot sleeve really does pay epic/legendary far more often',
      warm > cold * 2, `${(cold * 100).toFixed(2)}% -> ${(warm * 100).toFixed(2)}%`);
    check('...and still never ends on a Common',
      Array.from({ length: 300 }, (_, i) => rollSleeve(mulberry32(sleeveSeed('m4', 'd4', 'C3', i)), HOT_RANK_WEIGHT))
        .every(r => r[r.length - 1] !== 'common'), 'the guarantee broke on a hot sleeve');

    check('takeFromSlot hands back the identity the row has to store',
      (() => { const t = takeFromSlot({ id: 'furn_seed_take' }, day, fullestSlot({ id: 'furn_seed_take' }, day));
        return t && t.coil && typeof t.seed === 'number' && typeof t.depth === 'number'; })(),
      'a taken sleeve came back without its seed');

    // Taking from a coil has to actually deplete it, or the stack drawn behind
    // the glass is decoration and "3 LEFT" is a lie. Run on a machine id nothing
    // else in this suite buys from — the assertion is about ONE coil moving, so
    // it can't share a ledger with the purchases above.
    const stockMach = { id: 'furn_cards_regress_stock' };
    const target = fullestSlot(stockMach, day);
    const beforeLeft = slotLeft(stockMach, day, target);
    takeFromSlot(stockMach, day, target);
    check('taking a sleeve depletes that coil', slotLeft(stockMach, day, target) === beforeLeft - 1,
      `${beforeLeft} -> ${slotLeft(stockMach, day, target)}`);
    check('and leaves the other coils alone',
      slotsFor(stockMach, day).filter(s => s.code !== target)
        .every(s => s.left === baseStock(stockMach.id, day, s.code)), 'a neighbouring coil moved');

    // The sleeve is an inventory row, and the roll happens at the TEAR. With no
    // sleeve there is nothing to roll, and nothing may be granted.
    await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [player.id, 'card_foil_sleeve']).catch(() => {});
    const shelfBefore = await query('SELECT COUNT(*)::int AS n FROM card_holdings WHERE player_id=$1', [player.id]).catch(() => ({ rows: [{ n: 0 }] }));
    r = await run('openpack');
    check('openpack with no sleeve errors cleanly', r?.type === 'error', JSON.stringify(r)?.slice(0, 140));
    const shelfAfter = await query('SELECT COUNT(*)::int AS n FROM card_holdings WHERE player_id=$1', [player.id]).catch(() => ({ rows: [{ n: 0 }] }));
    check('a failed openpack grants nothing', shelfAfter.rows[0].n === shelfBefore.rows[0].n,
      `${shelfBefore.rows[0].n} -> ${shelfAfter.rows[0].n}`);

    r = await run('cards');
    check('cards reads an empty shelf without throwing', r?.type === 'output', JSON.stringify(r)?.slice(0, 120));

    r = await run('scrap');
    check('scrap with no dupes answers cleanly', r?.type === 'output', JSON.stringify(r)?.slice(0, 120));

    // ── the Archideck: every card's photograph, rolled once ───────────────────
    {
      const AD = await import('../../client/shared/archideck.js');
      const PH = await import('./photo.js');
      const { renderCard: RC } = await import('./index.js');
      const a1 = AD.rollPhoto({ kind: 'enemy', ref: 'enemy_scav' }, { rarity: 'rare', seed: 'enemy:enemy_scav' });
      const a2 = AD.rollPhoto({ kind: 'enemy', ref: 'enemy_scav' }, { rarity: 'rare', seed: 'enemy:enemy_scav' });
      check("a card's photograph is the same every time it's rolled from its seed", JSON.stringify(a1) === JSON.stringify(a2));
      const clips = new Set(Array.from({ length: 24 }, (_, i) => AD.rollPhoto({ kind: 'figure', id: 'x' }, { seed: 's' + i }).pose.clip));
      check('people are posed differently from card to card', clips.size >= 6, [...clips].join(','));
      const armed = AD.rollPhoto({ kind: 'figure', id: 'x' }, { seed: 'q', weapon: 'firearms' }).pose.clip;
      check('an armed subject stands as a gun holds them', ['guard', 'guardScan', 'holdup', 'point'].includes(armed), armed);
      check('the top of the ladder is shot with a tipped horizon', AD.rollPhoto({ kind: 'figure', id: 'x' }, { seed: 'q', rarity: 'legendary' }).cam.roll !== 0
        && AD.rollPhoto({ kind: 'figure', id: 'x' }, { seed: 'q', rarity: 'common' }).cam.roll === 0);
      // a player is printed in what they had on at the terminal
      const { rows: torso } = await query(`SELECT id FROM items WHERE tags->>'slot' = 'torso' AND tags->>'layer' IS DISTINCT FROM 'underwear' LIMIT 1`);
      const bare = PH.playerPhoto({ id: 'p1', biological_sex: 'male' }, [], 'common', 'p1:1');
      const dressed = torso[0] ? PH.playerPhoto({ id: 'p1', biological_sex: 'male' }, [{ item_id: torso[0].id, layer: 2 }], 'common', 'p1:1') : null;
      check("a player's photograph carries their body and their clothes", bare.subject.kind === 'figure' && !!bare.subject.figure && bare.subject.figure.wear?.top === false
        && (!dressed || dressed.subject.figure.wear?.top === true), JSON.stringify(dressed?.subject.figure?.wear));
      const np = PH.npcPhoto({ id: 'npc_regress', sex: 'female', name: 'N', description: 'A tall woman in a red raincoat.', flags: {} }, 'rare');
      check("an NPC's photograph is keyed on their id, as ROOM rolls them", np.subject.kind === 'figure' && np.subject.id === 'npc_regress' && np.subject.sex === 'female');
      check("a pet's photograph is the cat in its coat", PH.npcPhoto({ id: 'npc_pet_x', flags: { animal: true } }, 'common', { look: { coat: { base: '#123456' } } }).subject.look.base === '#123456');
      check("an enemy's photograph names its bestiary recipe", PH.enemyPhoto({ id: 'enemy_scav' }, 'common').subject.ref === 'enemy_scav');
      // the face: two sides, the photo spec escaped into its attribute, the old face untouched without one
      const row = { series: 1, serial: 7, subject_type: 'npc', subject_ref: 'n', subject_name: 'Dee "Two" <Moss>', rarity: 'epic', power: 9,
        spec: { photo: np }, text_blocks: { epithet: 'Fixer', last_seen: 'Seen.' } };
      const f = RC(row);
      check('an Archideck card has a front with its photo and a back with its prose', f.includes('archi-front') && f.includes('data-archi="') && f.includes('archi-back') && f.includes('card-narration'));
      check("the photo's spec and the name are escaped on the face", !f.includes('"subject"') && f.includes('&quot;subject&quot;') && !f.includes('<Moss>'));
      const old = RC({ ...row, spec: {} });
      check('a card with no photograph keeps the one-sided face', !old.includes('archi') && old.includes('card-handle'));
    }

    // ── catalogues: pockets come off the shelf and go back on it ───────────────
    {
      const { _test: T } = await import('./index.js');
      const { giveItemById } = await import('../../server/engine/inventory.js');
      const FURN_TABLE = 'furn_cards_regress_table';
      const card = await T.insertCard({ subject_type: 'npc', subject_ref: 'regress_catalogue', subject_name: 'Regress Catalogue Subject', body: 'male', rarity: 'common', power: 1, spec: {}, text_blocks: {} }, { poolWeight: 0 });
      try {
        await T.grant(player.id, card.id);
        await query(`DELETE FROM player_inventory WHERE player_id=$1 AND item_id='card_catalogue'`, [player.id]);
        await giveItemById(player.id, 'card_catalogue', 1, { stack: false, customData: { cards: [] } });
        let c = await run('catalogue add Regress Catalogue Subject');
        const held = await query('SELECT qty FROM card_holdings WHERE player_id=$1 AND card_id=$2', [player.id, card.id]);
        const inv = await query(`SELECT custom_data FROM player_inventory WHERE player_id=$1 AND item_id='card_catalogue'`, [player.id]);
        check('slotting a card takes it off the shelf and into a pocket', c?.type === 'output' && !held.rows.length && (inv.rows[0]?.custom_data?.cards || []).includes(card.id), JSON.stringify(c)?.slice(0, 160));
        c = await run('thumb mine');
        check('thumbing a catalogue opens it on its own cards', c?.type === 'card_catalogue' && c.cards?.length === 1 && c.cards[0].id === card.id && !!c.message, JSON.stringify(c)?.slice(0, 160));
        player.current_zone = Z;
        c = await run('catalogue set');
        check('a catalogue with no table to lie on stays in your hands', c?.type === 'error', JSON.stringify(c)?.slice(0, 120));
        await insertFurniture({ id: FURN_TABLE, name: 'test coffee table', description: 'a low table', object_type: 'furniture', zone_id: Z, flags: JSON.stringify({}) });
        c = await run('catalogue set on coffee table');
        const out = await query(`SELECT id, flags FROM furniture WHERE zone_id=$1 AND flags ? 'card_catalogue'`, [Z]);
        const gone = await query(`SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id='card_catalogue'`, [player.id]);
        check('set out, a catalogue is a placed piece on the table, its pockets with it', c?.type === 'output' && out.rows.length === 1 && out.rows[0].flags.on === 'test coffee table'
          && out.rows[0].flags.cards.includes(card.id) && out.rows[0].flags.look?.drawn === false && !gone.rows.length, JSON.stringify(c)?.slice(0, 160));
        c = await run('thumb');
        check('anybody in the room can thumb one that lies out', c?.type === 'card_catalogue' && c.cards?.length === 1, JSON.stringify(c)?.slice(0, 160));
        c = await run('catalogue pickup');
        const back = await query(`SELECT custom_data FROM player_inventory WHERE player_id=$1 AND item_id='card_catalogue'`, [player.id]);
        const left = await query(`SELECT 1 FROM furniture WHERE zone_id=$1 AND flags ? 'card_catalogue'`, [Z]);
        check('picked up, it is an item again with its cards in it', c?.type === 'output' && !left.rows.length && (back.rows[0]?.custom_data?.cards || []).includes(card.id), JSON.stringify(c)?.slice(0, 160));
        c = await run('catalogue remove regress catalogue');
        const shelf = await query('SELECT qty FROM card_holdings WHERE player_id=$1 AND card_id=$2', [player.id, card.id]);
        check('taking a card out puts it back on the shelf', c?.type === 'output' && shelf.rows[0]?.qty === 1, JSON.stringify(c)?.slice(0, 160));
      } finally {
        await query(`DELETE FROM player_inventory WHERE player_id=$1 AND item_id='card_catalogue'`, [player.id]).catch(() => {});
        const W = await import('../../server/engine/world.js');
        await W.deleteFurnitureWhere(`DELETE FROM furniture WHERE id=$1 OR (zone_id=$2 AND flags ? 'card_catalogue')`, [FURN_TABLE, Z]).catch(() => {});
        await query('DELETE FROM cards WHERE id=$1', [card.id]).catch(() => {});
        T.invalidatePool();
      }
    }

    // ── sports cards: a league, its editions, a sleeve ───────────────────────
    // A fake league through the real leagueNow, so the rules are tested without a season.
    const SP = await import('./sports.js');
    const teams = ['Reds', 'Blues'];
    const men = ['Abe', 'Bo', 'Cy', 'Dee', 'Eli', 'Fen', 'Gus', 'Hal', 'Ike', 'Jo', 'Kip', 'Lou'];
    const rosters = { Reds: men.slice(0, 6), Blues: men.slice(6, 12) };
    const fake = (extra) => async ({ type }) => (type === 'broadcast.getSportsLeague'
      ? { sport: extra.sport, teams, players: men, clubs: {}, rosters: extra.sport === 'hockey' ? rosters : null }
      : type === 'sportsleague.getStandings' ? { rows: [{ team: 'Reds', wins: 3, losses: 1, otl: 0, points: 6 }], ...extra.x }
      : { seasonNo: 2 });
    const H = await SP.leagueNow('hockey', {
      dispatch: fake({ sport: 'hockey', x: { players: { Bo: { gp: 4, g: 3, a: 1, sog: 20 } }, goalies: {}, toll: { Bo: { hurt: 1, died: 0 } } } }),
      npcs: [{ flags: { cphl: { player: 'Cy', club: 'Reds', role: 'captain' } } }, { flags: { cphl: { player: 'Abe', club: 'Reds', role: 'star' } } }],
      date: '2087-03-12',
    });
    const ed = (name, e) => H.specials.some(s => s.name === name && s.edition === e);
    check('a bound NPC captain is his club\'s captain', ed('Cy', 'captain') && !ed('Bo', 'captain'));
    check('a club with no bound captain gives it to its centre', ed('Hal', 'captain'));
    check('every club\'s net-minder gets a goalie edition', ed('Fen', 'goalie') && ed('Lou', 'goalie'));
    check('a bound star is a rising star', ed('Abe', 'star'));
    check('the card number is the rink\'s', H.men.get('Bo').num === SP.sweaterNumber('hockey', 'Bo') && H.men.get('Bo').num >= 2 && H.men.get('Bo').num <= 98);
    const bo = SP.snapshotCard(H, H.men.get('Bo'));
    check('a skater\'s back carries his season', JSON.stringify(bo.stats).includes('["PTS",4]') && bo.record === '3-1-0, 6 pts', JSON.stringify(bo));
    check('a carried-off man says so on the back', bo.notes.some(n => /Carried off once/.test(n)), JSON.stringify(bo.notes));
    let allFive = true, noTwice = true, specialLast = true, sawSpecial = false;
    for (let s = 1; s <= 60; s++) {
      const sl = SP.rollSportsSleeve(H, mulberry32(s));
      if (sl.length !== SP.SPORTS_PACK_SIZE) allFive = false;
      if (new Set(sl.map(c => c.name + c.edition)).size !== sl.length || new Set(sl.slice(0, 4).map(c => c.name)).size !== 4) noTwice = false;
      if (sl.slice(0, -1).some(c => c.edition !== 'base')) specialLast = false;
      if (sl.at(-1).edition !== 'base') sawSpecial = true;
    }
    check('a sports sleeve is five cards', allFive);
    check('no man twice among a sleeve\'s base cards', noTwice);
    check('only the last card can be a special edition', specialLast);
    check('special editions turn up', sawSpecial);
    // action shots: every card in a sleeve, at its edition's rank, drawn in the man's role
    let actions = 0, cardsSeen = 0;
    for (let s = 1; s <= 60; s++) for (const c of SP.rollSportsSleeve(H, mulberry32(s * 7))) { cardsSeen++; if (c.art === 'action') actions++; }
    check('every sports card is an action shot', actions === cardsSeen, `${actions}/${cardsSeen}`);
    const act = SP.snapshotCard(H, H.men.get('Fen'), 'base', 'action');
    check('an action shot reveals at its edition rank',
      SP.rarityOf(act) === 'common' && SP.rarityOf({ ...act, edition: 'captain' }) === 'legendary' && SP.rarityOf(bo) === 'common');
    check('a goalie\'s action shot is one of a goalie\'s', SA.HOCKEY_POSES.G.includes(act.pose), act.pose);
    check('a man is always caught the same way', SP.snapshotCard(H, H.men.get('Fen'), 'base', 'action').pose === act.pose);
    const actFace = SP.renderSportsCard(act, {});
    check('an action shot draws the man in action, without saying so', actFace.includes('spc-action') && !actFace.includes('IN ACTION') && !/action shot/i.test(actFace));
    check('an action shot has his face small on the back', actFace.includes('spc-bface') && actFace.includes('&quot;art&quot;:&quot;portrait&quot;'));
    const face = SP.renderSportsCard(bo, {});
    check('a sports face has a front, a back and a way to turn it', face.includes('spc-front') && face.includes('spc-back') && face.includes('data-spc-flip'));
    check('a stamped back says the day it was printed', face.includes('12 Mar 2087'));
    // the photo slot carries what the client needs to shoot him (card-photo.js)
    const spec = JSON.parse(SP.photoSpec(act, { colours: ['#111', '#222', '#333'] }));
    check('a card\'s photo names the man, his trade and his club for the 3-D shot',
      actFace.includes('data-photo=') && spec.name === act.name && spec.pos === act.pos && spec.art === 'action' && spec.pose === act.pose && spec.club?.colours?.length === 3);
    check('league words name the league', SP.leagueOfWord('puck') === 'hockey' && SP.leagueOfWord('Deadball') === 'baseball' && SP.leagueOfWord('confirm') === null);

    // Deadball: no fixed rosters, so a man's club and position come off the season fold.
    const pos = (n) => ({ C: n });
    const D = await SP.leagueNow('baseball', {
      dispatch: fake({ sport: 'baseball', x: {
        ledger: {
          bats: new Map([['Abe', { name: 'Abe', team: 'Blues', g: 9, pos: { SS: 6, LF: 3 }, clubs: { Reds: 6, Blues: 3 }, ab: 30, hits: 9, hr: 1, rbi: 4, sb: 0 }],
            ['Bo', { name: 'Bo', team: 'Reds', g: 4, pos: pos(4), clubs: { Reds: 4 }, ab: 12, hits: 2, hr: 0, rbi: 1, sb: 1 }],
            ['Dee', { name: 'Dee', team: 'Blues', g: 8, pos: { CF: 8 }, clubs: { Blues: 8 }, ab: 28, hits: 7, hr: 2, rbi: 5, sb: 2 }]]),
          arms: new Map([['Cy', { name: 'Cy', team: 'Blues', g: 3, pos: { P: 3 }, clubs: { Blues: 3 }, w: 2, l: 1, outs: 50, er: 6, k: 20 }]]),
        },
        batters: [{ name: 'Bo' }], strikeouts: [{ name: 'Cy' }],
      } }),
    });
    check('a Deadball man plays for the club he turned out for most', D.men.get('Abe').team === 'Reds' && D.men.get('Abe').pos === 'SS');
    check('the club\'s captain is the man with the most games for it', D.specials.some(s => s.name === 'Abe' && s.edition === 'captain'));
    check('the batting and strikeout leaders are rising stars', D.specials.some(s => s.name === 'Cy' && s.edition === 'star'));
    check('Deadball has no goalie edition', !D.specials.some(s => s.edition === 'goalie'));
    // With season squads, a man's club and position are his squad's, and the captain has been there longest.
    const sq = (team, list) => list.map(([name, pos, since]) => ({ name, pos, since }));
    const DS = await SP.leagueNow('baseball', {
      dispatch: async (q) => (q.type === 'broadcast.getSportsLeague'
        ? { sport: 'baseball', teams, players: men, clubs: {}, rosters: { Reds: sq('Reds', [['Abe', 'CF', 5], ['Bo', 'P', 2], ['Cy', 'UT', 4]]), Blues: sq('Blues', [['Dee', 'SS', 3]]) } }
        : q.type === 'sportsleague.getStandings' ? { rows: [], batters: [], strikeouts: [] } : { seasonNo: 1 }),
    });
    check('a squad man carries his squad\'s club and position', DS.men.get('Cy').team === 'Reds' && DS.men.get('Cy').pos === 'UT' && DS.men.get('Bo').pos === 'P');
    check('the longest-serving man is his club\'s captain', DS.specials.some(s => s.name === 'Bo' && s.edition === 'captain') && !DS.specials.some(s => s.name === 'Abe' && s.edition === 'captain'));
    const cy = SP.snapshotCard(D, D.men.get('Cy'));
    check('a pitcher\'s back is a pitching line', JSON.stringify(cy.stats).includes('["IP","16.2"]') && JSON.stringify(cy.stats).includes('["ERA","3.24"]'), JSON.stringify(cy.stats));
  } finally {
    player.current_zone = saved;
    await query('DELETE FROM furniture WHERE id = ANY($1)', [[FURN_MINT, FURN_MACH]]).catch(() => {});
  }
}
