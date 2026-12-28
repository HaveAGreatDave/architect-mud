// THE MAINTENANCE BENCH'S OWN RULES, with nothing drawn: what each look is and how it's put on, the words for a hull, the
// tuning sums, and how the bench's verbs are spelled. Two screens draw a bench from this: the one docked on the cockpit
// (hangar-bay.js) and the hangar's display (hangar-kiosk-service.js). The numbers are the server's (flight/hangars.js
// buildCards); a sum here only previews a dial while it moves, and the server's own answer replaces it.
import { liveriesFor } from '../../../shared/livery-sets.js';

export const armedOf = (c) => c.class === 'heli' && c.hardpoints > 0;
export const LOOK_KEYS = ['base', 'trim', 'accent', 'pattern', 'finish', 'cabin', 'uphol'];
export const CABIN_KEYS = ['cabin', 'uphol', 'itrim', 'plate'];
export const TUNE_KEYS = ['mixture', 'pitch', 'boost', 'cg'];

// ── colours ──
export const hex2 = (c) => '#' + c.map(v => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, '0')).join('');
export function colourDist(a, b) { const p = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }
export const prettySlot = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
// A slot's colour as the model shows it now: the scheme picked in the work copy over the file's paint.
export function slotRgb(mesh, slot, variant) {
  const sch = (variant && variant !== 'stock' && mesh?.schemes?.[variant]) || {};
  return (sch[slot] || mesh?.paints?.[slot] || {}).rgb || [128, 128, 128];
}
// A scheme's band: up to six distinct colours, in the order the file lists them.
export function meshBand(mesh, variant) {
  const out = [];
  for (const k of Object.keys(mesh?.paints || {})) {
    if (/^(lens|lamp|pupil|eye|grille|gun|chrome|flag)/.test(k)) continue;
    const h = hex2(slotRgb(mesh, k, variant));
    if (!out.some(o => colourDist(o, h) < 40)) out.push(h);
    if (out.length >= 6) break;
  }
  return out;
}
/** Every part of the model a pilot can paint by itself. */
export const partSlots = (mesh) => Object.keys(mesh?.paints || {}).filter(k => !/^(lens|lamp|pupil)/.test(k));

// ── looks ──
const variantsOf = (c, cat) => (cat.trims || {})[c.liveryModel || c.class] || (cat.trims || {})[c.class] || [];
/**
 * Every look a pilot can try on: the model's own editions and the livery sets they've unlocked, as
 * `{ kind: 'variant' | 'set', id, name, tag, band, on, star }`, and their own saved ones (`kind: 'mine'`).
 */
export function looksOf(c, cat, W, mesh) {
  const cards = [], specials = variantsOf(c, cat);
  const special = (v) => specials.some(t => t.id === v && t.id !== 'stock' && /special/i.test(t.label));
  const noParts = !W.parts || !Object.keys(W.parts).length;
  // A factory edition that a livery set wears gets that set's card and no card of its own, or the
  // booth shows it twice. Every authored set counts, locked ones too, so a locked set's edition
  // doesn't come back free as a bare edition card.
  const setVariants = new Set(liveriesFor('aircraft', c.liveryModel || c.class).map(s => s.exterior?.variant).filter(Boolean));
  if (mesh && specials.length) for (const t of specials) {
    if (setVariants.has(t.id)) continue;
    const [name, sub] = t.label.split(' · ');
    cards.push({ kind: 'variant', id: t.id, name, tag: t.id === 'stock' ? 'the original' : sub || 'factory edition', band: meshBand(mesh, t.id),
      on: (W.variant || 'stock') === t.id && W.pattern === 'bare' && noParts, star: special(t.id) });
  }
  // The livery sets this pilot has unlocked for the class (content/liveries/). A set on the factory
  // pattern wears the mesh file's own scheme, so its band is that scheme's colours.
  for (const st of (c.sets || [])) {
    const star = special(st.look.variant);
    const band = mesh && st.look.pattern === 'factory' ? meshBand(mesh, st.look.variant)
      : [st.look.base, st.look.trim, st.look.pattern === 'jazz' && st.look.accent].filter(Boolean);   // only jazz paints the accent
    cards.push({ kind: 'set', id: st.id, name: st.name, tag: st.factory ? 'factory' : star ? 'special edition' : 'livery set', band,
      on: LOOK_KEYS.every(k => st.look[k] == null || W[k] === st.look[k]) && (W.variant || 'stock') === (st.look.variant || 'stock'), star });
  }
  const mine = (c.schemes || []).map(sc => ({ kind: 'mine', id: sc.name, name: sc.name, tag: 'yours', on: false,
    band: [sc.base, sc.trim, sc.accent, ...Object.values(sc.parts || {})].filter(Boolean).filter((h, i, a) => a.findIndex(x => colourDist(x, h) < 30) === i).slice(0, 6) }));
  return { cards, mine };
}
/** The work copy with one of those looks on. */
export function wearLook(W, c, cat, kind, id) {
  if (kind === 'variant') {
    // A factory edition is the mesh file's own paint, so it shows bare (no pattern over it) and drops
    // any per-part colours; the cabin follows it when the model has a cabin of that name.
    const cab = ((cat.cabinTrims || {})[c.class] || []).some(t => t.id === id);
    return { ...W, variant: id, pattern: 'bare', parts: {}, ...(cab ? { itrim: id } : {}) };
  }
  if (kind === 'set') { const st = (c.sets || []).find(x => x.id === id); return st ? { ...W, parts: {}, ...st.look } : W; }
  const sc = (c.schemes || []).find(x => x.name === id);
  if (!sc) return W;
  const next = { ...W, parts: {}, ...(sc.look || sc) };
  delete next.name; delete next.look;
  return next;
}

// ── the words for a hull ──
export const hullVerdict = (pct) => (pct >= 98 ? 'Factory-tight. Nothing on the docket.'
  : pct >= 80 ? 'Cosmetic scuffing and a few popped rivets. Flies fine.'
  : pct >= 55 ? 'Working cracks in the skin. She rattles above cruise.'
  : pct >= 25 ? 'Structural. Something is going to let go.'
  : 'Held together by paint and optimism.');

// ── tuning ──
export const PERF_LABELS = [
  { id: 'speed', label: 'SPEED', desc: 'Cruise speed vs. stock, coarser pitch and more boost push this up; a leaner mixture trims it back a little.' },
  { id: 'economy', label: 'ECON', desc: 'Fuel burn vs. stock, a leaner mixture stretches your range; boost and a heavy load both drink more.' },
  { id: 'range', label: 'RANGE' },
  { id: 'cool', label: 'COOL', desc: 'Heat margin vs. stock, rich mixture and boost both run hotter; an intercooler kit tempers it.' },
  { id: 'agility', label: 'AGILITY' },
];
export const STOCK_AXES = { speed: 50, economy: 50, range: 50, cool: 50, agility: 50 };
// These mirror flight/state.js computeStats and perfAxes, so the graph moves as the dial does.
export function computeStatsClient(c, tune) {
  const b = c.perfBase || { cruise: 1, burn: 1, maxTOW: 300, pace: 1 };
  const mix = tune.mixture || 0, pitch = tune.pitch || 0, boost = tune.boost || 0;
  const loadFrac = (c.cargoNow || 0) / (b.maxTOW || 300);
  const cool = (c.kitsInstalled || []).includes('kit_intercooler') ? 0.6 : 1;
  return {
    burn: b.burn * (1 - mix * 0.12 + boost * 0.06) * (1 + loadFrac * 0.5),
    cruise: b.cruise * b.pace * (1 + pitch * 0.12 + boost * 0.10 - mix * 0.03),
    heatBias: (mix * 13 + Math.abs(boost) * 11) * cool,
  };
}
export function computeAxesClient(c, tune) {
  const cur = computeStatsClient(c, tune), stk = computeStatsClient(c, {});
  const cl = v => Math.max(2, Math.min(100, Math.round(v)));
  const rng = s => s.cruise / s.burn;
  const cg = tune.cg || 0, pitch = tune.pitch || 0, loadFrac = (c.cargoNow || 0) / ((c.perfBase?.maxTOW) || 300);
  return {
    speed: cl(50 + (cur.cruise / stk.cruise - 1) * 300),
    economy: cl(50 + (stk.burn / cur.burn - 1) * 300),
    range: cl(50 + (rng(cur) / rng(stk) - 1) * 260),
    cool: cl(50 - cur.heatBias * 1.6),
    agility: cl(50 + cg * 16 - pitch * 8 - loadFrac * 22),
  };
}

// ── the verbs, spelled ──
/** `paintset`: the whole look in order. The nameplate is one token, '-' for the trim's own name; so are the parts. */
export const paintsetCmd = (id, W) => `paintset ${id} ${W.base} ${W.trim} ${W.pattern} ${W.finish} ${W.cabin} ${W.uphol} ${W.decal || 'none'} ${W.accent || '#c22b8c'} ${W.ground || '#eee7d6'} ${W.variant || 'stock'} ${W.itrim || 'stock'} ${(W.plate || '').trim().replace(/ +/g, '_') || '-'} ${Object.entries(W.parts || {}).map(([k, v]) => k + ':' + v).join(',') || '-'}`;
export const tunesetCmd = (id, t = {}) => `tuneset ${id} ${TUNE_KEYS.map((k) => (t[k] || 0).toFixed(2)).join(' ')}`;
/** What a nameplate may say, off what was typed. */
export const plateText = (s, cat = {}) => [...String(s || '').toUpperCase()].filter(ch => (cat.plateChars || 'ABCDEFGHIKLMNOPQRSTUVW ').includes(ch)).join('').slice(0, cat.plateMax || 16);
/** What her nameplate reads when it's left blank, or null for a class with none. */
export function plateDefaultOf(c, cat, W) {
  if (!(cat.plateDefault || {})[c.class]) return null;
  return ((cat.cabinTrims || {})[c.class] || []).find(t => t.id === W.itrim)?.plate || cat.plateDefault[c.class];
}
