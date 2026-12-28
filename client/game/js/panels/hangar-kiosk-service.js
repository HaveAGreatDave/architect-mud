// SERVICE ON A HANGAR'S DISPLAY (room-hangar-kiosk.js): every job there is on one of your aircraft, done at the glass.
// Repair, fuel, the tune, the kits, the paint, the inside, the load, the bay and the sale. Until 2026-12-27 SERVICE shut
// the room and opened the old maintenance bench in its place.
//
// It holds which page is up and what you're trying on, and says what's on the page (`view`), which hangar-kiosk-bench.js
// paints. It decides nothing: the numbers and prices are the server's (flight/hangars.js pushHangarBay), each key is a
// verb a player could type, and the page only says a thing is done when the server's own answer comes back. The rules it
// shares with the bench on the cockpit are hangar-bench.js.
//
// ⚠ NOTHING IS CHARGED TILL APPLY. A colour or a look you pick goes on the machine turning on the glass (`look`) and
// nowhere else, so stepping back from the page throws it away.
import { fuelName, fuelList, fmtFuel } from '../../../shared/fuels.js';
import { hex2hsv, hsv2hex } from './color-picker.js';
import { armedOf, TUNE_KEYS, PERF_LABELS, hex2, prettySlot, slotRgb, partSlots, looksOf, wearLook, hullVerdict,
  computeAxesClient, paintsetCmd, tunesetCmd, plateText, plateDefaultOf } from './hangar-bench.js';

// how long an answer may take before the page says there wasn't one, ms
const ANSWER_MS = 7000;
// how much of each fits on a page
const LOOKS_PAGE = 6, PARTS_PAGE = 10, SAVED_PAGE = 4, KITS_PAGE = 3, CANS_PAGE = 2;
// the shelf of colours, before you mix your own
const SHELF = ['#f4f1ea', '#c9ced4', '#7d868f', '#3a4048', '#15181c', '#5a3a22', '#8a1a14', '#d62828', '#ff5a1f', '#f77f00', '#fcbf49', '#ffe45e',
  '#a7c957', '#4f8a2b', '#1f4d2b', '#1f9e89', '#2ec4e6', '#2f7bff', '#1d3a8a', '#12203f', '#7b2cbf', '#b388ff', '#ff3ccf', '#f4a6c0'];

const money = (n) => Math.round(Number(n) || 0).toLocaleString() + '₵';
const kg = (n) => Math.round(Number(n) || 0).toLocaleString() + ' kg';
const tone = (pct) => (pct < 25 ? 'bad' : pct < 60 ? 'warn' : 'ok');
const plain = (html) => {
  const s = String(html || '').replace(/<br\s*\/?>|\n/g, ' ');
  try { return new DOMParser().parseFromString(s, 'text/html').body.textContent.replace(/\s+/g, ' ').trim(); } catch { return s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }
};

/**
 * One display's service desk. `send(cmd)` types a verb; `mesh(c)` is the model file of an aircraft (its paints and
 * schemes); `closed()` is told when the desk shuts itself (she was sold, or she isn't here any more).
 */
export function createKioskService({ send, mesh = () => null, closed = null }) {
  let D = null, id = null, on = false, job = 'repair', sub = {}, page = {}, W = null, tune = null, kit = null, name = '', saved = null;
  let colour = null, ask = null, note = null, wait = null, after = null, changed = false, sold = false;

  const all = () => (D?.craft || []).filter((c) => !c.wreck);
  const craft = () => all().find((c) => String(c.id) === String(id)) || null;
  const cat = () => D?.catalog || {};
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const paintDirty = (c) => !!W && !!c?.livery && Object.keys({ ...W, ...c.livery }).some((k) => !same(W[k], c.livery[k]));
  const tuneDirty = (c) => !!tune && TUNE_KEYS.some((k) => Math.abs((tune[k] || 0) - ((c.tune || {})[k] || 0)) > 0.001);
  const cash = () => Number(D?.credits) || 0;
  const reset = () => { const c = craft(); W = c ? { ...c.livery } : null; tune = c ? { ...(c.tune || {}) } : null; kit = null; colour = null; ask = null; saved = null; name = ''; };

  // ── the jobs she has ──
  function jobs(c) {
    if (!c) return [];
    const own = !c.rental;
    return [
      { id: 'repair', label: 'REPAIR', tone: c.hullPct >= 98 ? null : tone(c.hullPct) },
      { id: 'fuel', label: 'FUEL', tone: c.fuelPct >= 98 ? null : tone(c.fuelPct) },
      own && { id: 'tune', label: 'TUNING', tone: tuneDirty(c) ? 'warn' : null },
      own && c.kitCatalog?.length && { id: 'kits', label: 'KITS' },
      c.paintable && { id: 'paint', label: 'PAINT', tone: paintDirty(c) ? 'warn' : null },
      c.paintable && { id: 'inside', label: 'INSIDE' },
      (c.hopperCap > 0 || c.configurable) && { id: 'load', label: 'LOAD' },
      { id: 'keep', label: c.rental ? 'RETURN' : D.hasBay || D.bayRent ? 'BAY / SELL' : 'SELL' },
    ].filter(Boolean);
  }
  const subs = (c) => (job === 'paint' ? [['looks', 'LOOKS'], ['colours', 'COLOURS'], ['parts', 'PARTS'], ['saved', 'SAVED']]
    : job === 'load' ? [c.hopperCap > 0 && ['hopper', 'HOPPER'], c.configurable && ['cabin', 'CABIN']].filter(Boolean) : []);
  function subOf(c) {
    const list = subs(c);
    if (!list.length) return null;
    if (!list.some(([k]) => k === sub[job])) sub[job] = list[0][0];
    return sub[job];
  }
  // one page of a long list, and the row that turns it
  function paged(key, list, n) {
    const pages = Math.max(1, Math.ceil(list.length / n)), i = page[key] = Math.max(0, Math.min(pages - 1, page[key] || 0));
    return { part: list.slice(i * n, i * n + n), rows: pages > 1 ? [{ t: 'pager', id: 'page:' + key, i, n: pages }] : [] };
  }

  // ── what's on each page: rows for the panel, keys for the foot ──
  const applyKeys = (c) => {
    const d = paintDirty(c), short = d && cash() < c.paintCost;
    return [{ id: 'paint', label: 'APPLY', price: money(c.paintCost), main: true, off: !d || short, why: d ? null : 'NOTHING CHANGED' }, ...(d ? [{ id: 'unpaint', label: 'PUT IT BACK' }] : [])];
  };
  const swatch = (k, label) => ({ id: 'colour:' + k, label, hex: colourOf(k) });
  function colourOf(k) {
    if (!k.startsWith('part:')) return W?.[k] || '#808080';
    const s = k.slice(5);
    return W?.parts?.[s] || hex2(slotRgb(mesh(craft()), s, W?.variant));
  }
  const choice = (id, label, list, key) => ({ t: 'step', id: 'pick:' + id, label, value: (list.find((o) => o.id === W[key]) || list[0])?.label || 'None' });
  const PAGES = {
    repair(c) {
      const pct = Math.max(0, Math.min(100, c.hullPct)), rows = [{ t: 'gauge', label: 'HULL', pct, tone: tone(pct) }, { t: 'say', text: hullVerdict(pct) }];
      if (c.rental) { rows.push({ t: 'say', dim: true, text: 'Maintenance is in the hire.' }); return { rows, acts: [{ id: 'fix', label: 'SQUARE HER AWAY', main: true, off: pct >= 98 }] }; }
      if (pct >= 98) return { rows, acts: [] };
      rows.push({ t: 'say', dim: true, text: 'The shop puts all of it right. Your own hands cost less, and can botch it.' });
      return { rows, acts: [{ id: 'shopfix', label: 'SHOP REPAIR', price: money(c.shopCost), main: true, off: cash() < c.shopCost },
        { id: 'fix', label: 'DO IT YOURSELF', price: money(c.diyCost), off: cash() < c.diyCost }] };
    },
    fuel(c) {
      const pct = Math.max(0, Math.min(100, c.fuelPct)), pumps = D.fuelStocks || [], rows = [{ t: 'gauge', label: fuelName(c.fuelType).toUpperCase(), pct, tone: tone(pct) },
        { t: 'say', text: pct === 0 ? 'Bone dry. She is not going anywhere.' : pct >= 98 ? 'Brimmed.' : `${c.fuelNow} of ${fmtFuel(c.fuelType, c.fuelCap)} aboard.` }];
      if (!pumps.length) rows.push({ t: 'say', dim: true, text: 'No pumps at this field.' });
      else if (!pumps.includes(c.fuelType)) rows.push({ t: 'say', dim: true, text: `This field supplies ${fuelList(pumps)}. She runs on ${fuelName(c.fuelType)}.` });
      return { rows, acts: pct < 98 && pumps.includes(c.fuelType) ? [{ id: 'fill', label: 'FILL HER UP', price: money(c.fillCost), main: true }] : [] };
    },
    tune(c) {
      const r = c.tuneRange || 1, ax = computeAxesClient(c, tune || {}), d = tuneDirty(c);
      return { rows: [
        ...(D.tuneParams || []).filter((p) => TUNE_KEYS.includes(p.id)).map((p) => ({ t: 'slider', id: 'dial:' + p.id, label: p.label || p.id, lo: p.lo, hi: p.hi, min: -r, max: r, step: 0.05, value: tune?.[p.id] || 0,
          text: ((tune?.[p.id] || 0) > 0 ? '+' : '') + (tune?.[p.id] || 0).toFixed(2), mid: true })),
        { t: 'bars', rows: PERF_LABELS.map((a) => ({ label: a.label, v: ax[a.id], from: 50 })) },
      ], acts: [{ id: 'dial', label: 'APPLY THE TUNE', main: true, off: !d }, ...(TUNE_KEYS.some((k) => tune?.[k]) ? [{ id: 'stock', label: 'BACK TO STOCK' }] : [])] };
    },
    kits(c) {
      const list = c.kitCatalog || [], sel = list.find((k) => k.id === kit) || list.find((k) => !k.owned) || list[0];
      kit = sel?.id || null;
      const P = paged('kits', list, KITS_PAGE), f = sel && !sel.owned ? c.kitStats?.[sel.id] : null, now = f?.now || Object.values(c.kitStats || {})[0]?.now;
      return { rows: [{ t: 'cards', cols: 1, h: 40, items: P.part.map((k) => ({ id: 'kit:' + k.id, label: k.name, side: k.owned ? 'FITTED' : money(k.price), on: k.id === kit })) }, ...P.rows,
        ...(sel ? [{ t: 'say', px: 17, lines: P.rows.length ? 2 : 4, text: sel.blurb }] : []),
        ...(now ? [{ t: 'bars', rows: (c.kitAxes || []).map((a) => ({ label: a.label, v: (f?.with || now)[a.id], from: now[a.id] })) }] : [])],
      acts: sel ? [sel.owned ? { id: 'fit', label: 'ALREADY FITTED', main: true, off: true } : { id: 'fit', label: 'INSTALL IT', price: money(sel.price), main: true, off: cash() < sel.price }] : [] };
    },
    paint(c, s) {
      const m = mesh(c);
      if (s === 'looks') {
        const P = paged('looks', looksOf(c, cat(), W, m).cards, LOOKS_PAGE);
        return { rows: [P.part.length ? { t: 'cards', cols: 2, h: 78, items: P.part.map((q) => ({ id: `wear:${q.kind}:${q.id}`, label: q.name, sub: q.tag, band: q.band, on: q.on, star: q.star })) }
          : { t: 'say', text: 'No looks made for her yet. Mix your own on the next pages.' }, ...P.rows], acts: applyKeys(c) };
      }
      if (s === 'colours') {
        const two = W.pattern !== 'jazz' && (W.finish === 'pearl' || W.finish === 'chameleon');
        const sw = [swatch('base', 'Base'), swatch('trim', 'Trim'), ...(W.pattern === 'jazz' ? [swatch('accent', 'Accent'), swatch('ground', 'Ground')] : two ? [swatch('accent', W.finish === 'pearl' ? 'Pearl' : 'Shift to')] : [])];
        return { rows: [{ t: 'swatches', items: sw }, choice('pattern', 'Pattern', cat().patterns || [], 'pattern'), choice('finish', 'Finish', cat().finishes || [], 'finish'), choice('decal', 'Nose art', cat().decals || [], 'decal'),
          ...(W.pattern === 'factory' || W.pattern === 'bare' ? [{ t: 'say', dim: true, px: 17, text: 'This pattern shows the maker\'s own paint. Pick another to see your base and trim.' }] : [])], acts: applyKeys(c) };
      }
      if (s === 'parts') {
        const list = partSlots(m), P = paged('parts', list, PARTS_PAGE), own = W.parts || {};
        return { rows: [list.length ? { t: 'swatches', items: P.part.map((k) => ({ ...swatch('part:' + k, prettySlot(k)), own: !!own[k] })) } : { t: 'say', text: 'She has no parts to paint by themselves.' }, ...P.rows],
          acts: [...applyKeys(c), ...(Object.keys(own).length ? [{ id: 'unparts', label: 'CLEAR EVERY PART' }] : [])] };
      }
      const P = paged('saved', looksOf(c, cat(), W, m).mine, SAVED_PAGE), d = paintDirty(c);
      return { rows: [{ t: 'cards', cols: 1, h: 44, items: P.part.map((q) => ({ id: 'wear:mine:' + q.id, label: q.name, band: q.band, on: saved === q.id, drop: { id: 'forget:' + q.id, label: 'Delete ' + q.name } })) },
        ...(P.part.length ? [] : [{ t: 'say', text: 'None saved yet. Paint her, then name the look here and keep it.' }]), ...P.rows,
        { t: 'field', id: 'name', label: 'Name this look', value: name, max: 16 }, ...(d ? [{ t: 'say', dim: true, px: 17, text: 'Apply your paint first, then save it.' }] : [])],
      acts: d ? applyKeys(c) : [{ id: 'save', label: 'SAVE THIS LOOK', main: true, off: !name.trim() }] };
    },
    inside(c) {
      const T = (cat().cabinTrims || {})[c.class], P = plateDefaultOf(c, cat(), W);
      return { rows: [...(T ? [choice('itrim', 'Trim', T, 'itrim')] : []), { t: 'swatches', items: [swatch('cabin', 'Cabin')] }, choice('uphol', 'Seats', cat().uphol || [], 'uphol'),
        ...(P != null ? [{ t: 'field', id: 'plate', label: 'Nameplate', value: W.plate || '', hint: P, max: cat().plateMax || 16 }] : [])], acts: applyKeys(c) };
    },
    load(c, s) {
      if (s === 'cabin') {
        const opt = (id, label, seats) => ({ id: 'rig:' + id, label, side: `${seats} seat${seats === 1 ? '' : 's'}`, on: seats === c.seatsNow });
        return { rows: [{ t: 'say', text: `She carries ${kg(c.loadoutBudget)}, split between seats and hold. Now it's ${c.seatsNow} seat${c.seatsNow === 1 ? '' : 's'} and ${kg(c.cargoCapNow)} of hold${c.cargoLoaded ? `, with ${kg(c.cargoLoaded)} in it` : ''}.` },
          { t: 'cards', cols: 1, h: 48, items: [opt('passenger', 'Passenger', c.maxSeats), opt('combi', 'Combi', c.seats), opt('freight', 'Freight', 1)] }], acts: [] };
      }
      const cap = c.hopperCap || 1, amt = Math.max(0, Math.min(cap, c.hopperAmount || 0)), pct = Math.round(amt / cap * 100), cans = D.chemCans || [], P = paged('cans', cans, CANS_PAGE);
      return { rows: [{ t: 'gauge', label: 'HOPPER', pct, tone: tone(pct) }, { t: 'say', text: amt ? `${amt} of ${cap} units of ${c.hopperFluid || 'fluid'} aboard.` : 'Dry. Nothing to lay down.' },
        ...(pct >= 98 ? [] : cans.length ? [{ t: 'cards', cols: 1, h: 46, items: P.part.map((k) => { const clash = amt > 0 && c.hopperFluid && k.fluid !== c.hopperFluid;
          return { id: 'pour:' + k.name, label: k.name + (k.count > 1 ? ` ×${k.count}` : ''), side: clash ? `${k.fluid}: she holds ${c.hopperFluid}` : `${k.amount} of ${k.fluid}`, off: clash }; }) }, ...P.rows]
          : [{ t: 'say', dim: true, text: "You've nothing holding liquid. Fill a container at a tap or a water source, then come back." }])], acts: [] };
    },
    keep(c) {
      const rows = [{ t: 'say', text: c.location === 'hangar' ? 'She\'s in your bay, behind a locked door.' : 'She\'s out on the ramp.' }];
      const bay = D.hasBay && !c.rental ? [c.location === 'hangar' ? { id: 'pull', label: 'ROLL HER OUT' } : { id: 'store', label: 'PUT HER IN YOUR BAY' }]
        : D.bayRent && !c.rental ? [{ id: 'bay', label: 'RENT A BAY', price: money(D.bayRent), off: cash() < D.bayRent }] : [];
      if (c.rental) return { rows: [...rows, { t: 'say', dim: true, text: 'Handing her back ends the hire. There\'s nothing back on the fee.' }], acts: [{ id: 'return', label: 'HAND HER BACK' }] };
      rows.push({ t: 'say', dim: true, text: 'The dealer buys at half the list price, and less for a hurt hull.' });
      return { rows, acts: [{ id: 'sell', label: 'SELL HER', price: money(c.sellValue) }, ...bay] };
    },
  };
  // mixing a colour: the shelf, and three bars
  function mixing() {
    const { h, s, v } = colour.hsv, hex = colourOf(colour.key), part = colour.key.startsWith('part:');
    return { rows: [{ t: 'head', text: colour.label, hex }, { t: 'shelf', cols: 8, items: SHELF.map((q) => ({ id: 'shelf:' + q, hex: q, on: q === hex })) },
      { t: 'slider', id: 'mix:h', label: 'Colour', min: 0, max: 359, step: 1, value: h, stops: [0, 60, 120, 180, 240, 300, 359.9].map((q) => hsv2hex(q, 1, 1)) },
      { t: 'slider', id: 'mix:s', label: 'Strength', min: 0, max: 1, step: 0.01, value: s, stops: [hsv2hex(h, 0, v), hsv2hex(h, 1, v)] },
      { t: 'slider', id: 'mix:v', label: 'Light', min: 0, max: 1, step: 0.01, value: v, stops: ['#000000', hsv2hex(h, s, 1)] }],
    acts: [{ id: 'mixed', label: 'KEEP IT', main: true }, { id: 'unmix', label: 'NEVER MIND' }, ...(part && W.parts?.[colour.key.slice(5)] ? [{ id: 'bare', label: 'BACK TO THE LOOK' }] : [])] };
  }

  /** What the page says: hangar-kiosk-bench.js paints it. */
  function view() {
    const c = craft();
    if (!c) return { reading: true, jobs: [], subs: [], rows: [], acts: [], line: wait || !D ? null : { text: 'She isn\'t parked at this field.', bad: true } };
    const js = jobs(c);
    if (!js.some((j) => j.id === job)) job = js[0].id;
    const s = subOf(c), P = colour ? mixing() : PAGES[job](c, s);
    return { tail: c.tail, type: c.typeName + (c.rental ? ' · ON HIRE' : ''), cash: money(cash()), many: all().length > 1, mixing: !!colour,
      jobs: js.map((j) => ({ ...j, on: j.id === job })), subs: colour ? [] : subs(c).map(([k, label]) => ({ id: 'sub:' + k, label, on: k === s })), rows: P.rows,
      acts: ask ? [{ id: 'yes', label: ask.yes, pick: true }, { id: 'no', label: 'NO', pick: true }] : wait ? [] : P.acts, ask: !!ask,
      line: ask ? { text: ask.text, ask: true } : wait ? { text: wait.say, busy: true } : note };
  }

  // ── a verb goes, and the page waits for the server's answer ──
  // `again`: this one doesn't send the bay back by itself, so it's asked for once the verb has answered
  function run(cmd, say, { again = false, was = null, then = null } = {}) {
    note = null; ask = null; after = null; changed = true;
    wait = { say, again, was, then, at: performance.now() };
    send(cmd);
  }
  function goTo(d) { const js = jobs(craft()), i = js.findIndex((j) => j.id === job); if (js.length) { job = js[(i + d + js.length) % js.length].id; colour = null; ask = null; note = null; } }
  function other(d) {
    const a = all(), i = a.findIndex((c) => String(c.id) === String(id));
    if (a.length < 2) return;
    id = a[(i + d + a.length) % a.length].id; reset(); note = null;
  }
  function putColour(k, hex) {
    if (k.startsWith('part:')) { const parts = { ...(W.parts || {}) }; if (hex) parts[k.slice(5)] = hex; else delete parts[k.slice(5)]; W = { ...W, parts }; } else W = { ...W, [k]: hex };
  }
  const listFor = { pattern: 'patterns', finish: 'finishes', decal: 'decals', uphol: 'uphol' };
  function pick(key, d) {
    const c = craft(), list = key === 'itrim' ? (cat().cabinTrims || {})[c.class] || [] : cat()[listFor[key]] || [], i = Math.max(0, list.findIndex((o) => o.id === W[key]));
    if (list.length) W = { ...W, [key]: list[(i + d + list.length) % list.length].id };
  }

  /** A key on the page was pressed. */
  function press(k) {
    const c = craft();
    if (k === 'prev') return other(-1);
    if (k === 'next') return other(1);
    if (!c || (wait && k !== 'no')) return;
    const [verb, ...rest] = k.split(':'), arg = rest.join(':');
    const act = view().acts.find((a) => a.id === k);
    if (act?.off) return;
    if (verb !== 'yes' && verb !== 'no') ask = null;
    note = null;
    switch (verb) {
      case 'job': job = arg; colour = null; break;
      case 'sub': sub[job] = arg; break;
      case 'page': page[rest[0]] = (page[rest[0]] || 0) + (rest[1] === 'back' ? -1 : 1); break;
      case 'no': ask = null; break;
      case 'yes': if (ask) { const q = ask; sold = !!q.sale; run(q.cmd, q.busy, { again: !!q.again }); } break;
      case 'shopfix': run(`repair ${c.id} hangar`, 'The shop has her', { again: true }); break;
      case 'fix': run(`repair ${c.id}`, c.rental ? 'The desk has her' : 'You get the panels off', { again: true }); break;
      case 'fill': run(`refuel ${c.id}`, 'Pumping', { again: true }); break;
      case 'dial': run(tunesetCmd(c.id, tune), 'Setting the dials', { was: ['tune', JSON.stringify(c.tune || {})] }); break;
      case 'stock': tune = Object.fromEntries(TUNE_KEYS.map((q) => [q, 0])); break;
      case 'kit': kit = arg; break;
      case 'fit': run(`installkit ${c.id} ${kit}`, 'Fitting it'); break;
      case 'wear': { const [kind, ...n] = rest; W = wearLook(W, c, cat(), kind, n.join(':')); saved = kind === 'mine' ? n.join(':') : null; break; }
      case 'paint': run(paintsetCmd(c.id, W), 'In the paint shop', { was: ['paint', JSON.stringify(c.livery)] }); break;
      case 'unpaint': W = { ...c.livery }; saved = null; break;
      case 'unparts': W = { ...W, parts: {} }; break;
      case 'save': run(`scheme ${c.id} save ${name.trim()}`, 'Writing it down', { then: () => { name = ''; } }); break;
      case 'forget': ask = { cmd: `scheme ${c.id} delete ${arg}`, yes: 'YES, DELETE IT', text: `Delete the look "${arg}"?`, busy: 'Tearing it up' }; break;
      case 'colour': { const lab = arg.startsWith('part:') ? prettySlot(arg.slice(5)) : { base: 'Base', trim: 'Trim', accent: 'Accent', ground: 'Ground', cabin: 'Cabin' }[arg]; colour = { key: arg, label: lab, was: W, hsv: hex2hsv(colourOf(arg)) }; break; }
      case 'shelf': colour.hsv = hex2hsv(arg); putColour(colour.key, arg); break;
      case 'mixed': colour = null; break;
      case 'unmix': W = colour.was; colour = null; break;
      case 'bare': putColour(colour.key, null); colour = null; break;
      case 'pick': pick(rest[0], rest[1] === 'back' ? -1 : 1); break;
      case 'pour': run(`loadhopper ${c.id} ${arg}`, 'Pouring', { again: true }); break;
      case 'rig': run(`loadout ${c.id} ${arg}`, 'Shifting the seats', { again: true }); break;
      case 'bay': ask = { cmd: 'hangar rent', again: true, yes: 'YES, RENT IT', text: `Rent a bay here for ${money(D.bayRent)}?`, busy: 'Finding you a bay' }; break;
      case 'store': run(`hangaract store ${c.id}`, 'Towing her in'); break;
      case 'pull': run(`hangaract pull ${c.id}`, 'Rolling her out'); break;
      case 'sell': ask = { sale: true, cmd: `sell ${c.id}`, yes: 'YES, SELL HER', text: `Sell ${c.tail} for ${money(c.sellValue)}? There's no undoing it.`, busy: 'Signing her over' }; break;
      case 'return': ask = { sale: true, cmd: `cancelrental ${c.id}`, yes: 'YES, HAND HER BACK', text: `Hand ${c.tail} back?`, busy: 'Signing her in' }; break;
      default: break;
    }
  }
  /** A bar was moved to `v`. */
  function slide(k, v) {
    const [verb, key] = k.split(':'), c = craft(), n = Number(v);
    if (!c || wait || !Number.isFinite(n)) return;
    note = null;
    if (verb === 'dial') { const r = c.tuneRange || 1; tune = { ...tune, [key]: Math.round(Math.max(-r, Math.min(r, Math.abs(n) < 0.03 ? 0 : n)) * 100) / 100 }; }
    else if (verb === 'mix' && colour) { colour.hsv = { ...colour.hsv, [key]: n }; putColour(colour.key, hsv2hex(colour.hsv.h, colour.hsv.s, colour.hsv.v)); }
  }
  /** What was typed in a field; the answer is what it may say. */
  function typed(k, v) {
    if (k === 'plate') { const p = plateText(v, cat()); W = { ...W, plate: p }; return p; }
    return (name = String(v).replace(/[<>]/g, '').slice(0, 16));
  }
  /** Left or right on the row you're on: true when it's one that moves. */
  function nudge(k, d) {
    if (!k || wait) return false;
    if (k.startsWith('dial:')) { slide(k, (tune?.[k.slice(5)] || 0) + d * 0.1); return true; }
    if (k.startsWith('mix:') && colour) { const q = k.slice(4); slide(k, q === 'h' ? (colour.hsv.h + d * 6 + 360) % 360 : Math.max(0, Math.min(1, colour.hsv[q] + d * 0.05))); return true; }
    if (k.startsWith('pick:')) { pick(k.split(':')[1], d); note = null; return true; }
    if (k.startsWith('page:')) { press(`page:${k.split(':')[1]}:${d < 0 ? 'back' : 'on'}`); return true; }
    return false;
  }

  /** The bay as the server has it (`hangar_bay_open`). */
  function data(d) {
    const had = craft();
    D = d || null;
    if (!on) return;
    if (id == null) { id = d?.select || all()[0]?.id || null; reset(); }
    const c = craft(), w = wait;
    // still the answer to an earlier question: a verb that's waiting to ask for the bay again hasn't been answered yet
    if (w && w.again) return;
    wait = null;
    if (w && !w.reading) after = { till: performance.now() + 1500, again: !!w.asked };   // its line may still be on the way
    if (!c) { if (had || w || sold) { shut(sold ? note : { text: 'She isn\'t parked at this field.', bad: true }); } return; }
    sold = false;
    w?.then?.();
    // what you were trying on stays while it's still only on the glass: a job elsewhere on the bench, or a refusal
    if (!W || (w?.was?.[0] === 'paint' && JSON.stringify(c.livery) !== w.was[1])) { W = { ...c.livery }; saved = null; } else if (!had || same(W, had.livery)) W = { ...c.livery };
    if (!tune || (w?.was?.[0] === 'tune' && JSON.stringify(c.tune || {}) !== w.was[1]) || !had || TUNE_KEYS.every((k) => (tune[k] || 0) === ((had.tune || {})[k] || 0))) tune = { ...(c.tune || {}) };
  }
  /** A line the server said in the log. While a job is on, it's that job's answer, and the page says it too. */
  // (the room talks too, and one of its lines can come first: a job's own answer, which says what you got, takes its place)
  function said(html) {
    const now = performance.now(), late = !wait && after && now < after.till;
    if ((!wait || wait.reading) && !late) return;
    const text = plain(html), sure = /item-grant/.test(String(html));
    if (!text || (note?.sure && !sure) || (late && note && !sure)) return;
    note = { text, sure };
    if (late) { if (after.again) { after = null; send('hangar'); } return; }
    if (wait.again) { wait = { ...wait, again: false, asked: true }; send('hangar'); }
    else if (!wait.told) wait = { ...wait, told: now };
  }
  /** Each frame at the glass. True when the page has something new to say. */
  function tick(now) {
    if (!wait) return false;
    // a verb that was turned down says so and sends nothing after it
    if (wait.told && now - wait.told > 1500 && !wait.reading) { wait = null; return true; }
    if (now - wait.at < ANSWER_MS) return false;
    wait = null; note ||= { text: 'No answer from the desk. The log may say why.', bad: true };
    return true;
  }

  function open(want, { fresh = false } = {}) {
    on = true; id = want || null; note = null; wait = null; after = null; changed = false; sold = false;
    if (!craft()) id = want || all()[0]?.id || null;
    job = 'repair'; page = {}; reset();
    if (!fresh) { if (!craft()) wait = { say: 'Reading her sheet', at: performance.now(), reading: true }; send('hangar'); }
  }
  function shut(last = null) {
    if (!on) return;
    on = false; colour = null; ask = null; wait = null;
    closed?.({ note: last, changed, sold, id });
  }

  return {
    open, shut, data, said, tick, view, press, slide, typed, nudge, goTo,
    /** One step back: out of a question, out of the colours. False when there's nothing left to step out of. */
    back() { if (ask) { ask = null; return true; } if (colour) { press('unmix'); return true; } return false; },
    /** The machine as you have it on the glass, for the turntable. */
    look() { const c = craft(); return c ? { id: c.id, look: { cls: c.class, armed: armedOf(c), livery: W || c.livery } } : null; },
    get on() { return on; }, get asking() { return !!ask; }, get craft() { return craft(); },
  };
}
