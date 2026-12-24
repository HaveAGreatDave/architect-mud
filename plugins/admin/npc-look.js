// An NPC's look, for staff: what the Tablet Admin app's NPCs tab edits (the Brand New You screen,
// client/game/js/panels/npc-look.js) and `sysop look` types. The look is the NPC's flags.figure
// (docs/flags-keys.md `figure`), the settled close-up look gl/room-people.js draws over the id's roll.
//
// Only the keys in EDITABLE are written. Anything else on the figure (eye stalks, props, cues, a
// neckline) is kept as it was, so the editor never strips a hand-written look of what it can't show.
// A figure carrying `text: 1` keeps the clothes read off the NPC's description under it
// (client/shared/figure-text.js npcFigure); an NPC with no figure gets one with `text: 1`, so a first
// edit changes what you touched and leaves the rest as the words had it.
//
// The write goes through updateNpc (DB and the live NPC together), then the content file on a local
// DB (syncEntityFile is a no-op on prod), then the room's viewers get the people again.
import { world, getZoneNpcs, updateNpc } from '../../server/engine/world.js';
import { logActivity } from '../../server/models/db.js';
import { syncEntityFile } from '../../server/api/content-sync.js';
import { figureFromText, physiqueOf, wearsOf, frameOf, stoopOf } from '../../client/shared/figure-text.js';
import { wornLayers } from '../../client/shared/work-wear.js';

const RGB = 'rgb', UNIT = 'unit';
// key → what it holds. `off` allows false (none); `range` is [lo, hi]; `int` rounds.
export const EDITABLE = {
  skin: { t: RGB }, hair: { t: RGB }, iris: { t: RGB },
  top: { t: RGB }, legs: { t: RGB }, shoes: { t: RGB }, shirt: { t: RGB }, trim: { t: RGB }, tie: { t: RGB }, hat_col: { t: RGB },
  glasses: { t: RGB, off: true },
  head: { t: 'num', range: [0, 14], int: true }, hair_style: { t: 'num', range: [0, 63], int: true },
  weight: { t: UNIT }, bust: { t: UNIT }, butt: { t: UNIT }, muscle: { t: UNIT }, mass: { t: UNIT }, age: { t: UNIT }, grit: { t: UNIT },
  spikes: { t: UNIT }, fan: { t: UNIT }, smile: { t: UNIT },
  brow: { t: 'num', range: [0, 2] }, height: { t: 'num', range: [1.4, 2.2] },
  // what a player's Legs, Torso and Mouth sliders and Frame set (client/shared/morphex-catalog.js bodyShape, player-figure.js)
  leg_length: { t: 'num', range: [0.85, 1.25] }, torso_length: { t: 'num', range: [0.85, 1.15] }, mouth: { t: 'num', range: [0.8, 1.2] }, frame: { t: 'name' },
  // freckles, moles and makeup (client/game/js/panels/face-marks.js)
  freckles: { t: UNIT }, moles: { t: 'num', range: [0, 3], int: true }, makeup: { t: 'name' },
  cut: { t: 'name' }, facial: { t: 'name' }, build: { t: 'name' },
  fabric_top: { t: 'name' }, fabric_legs: { t: 'name' }, fabric_shoes: { t: 'name' },
  bottoms: { t: 'name', off: true }, hat: { t: 'name', off: true }, scarf: { t: 'name', off: true },
  boots: { t: 'name', off: true }, gear: { t: 'off' },
  tune: { t: 'pairs', re: /^[a-z]+:-?[1-5](,[a-z]+:-?[1-5])*$/ },
  shape: { t: 'pairs', re: /^[a-z]:-?[1-5](,[a-z]:-?[1-5])*$/ },
};
const SEXES = ['male', 'female'];

function clean(key, v) {
  const S = EDITABLE[key];
  if (v === false && S.off) return false;
  if (S.t === 'off') return v === false ? false : undefined;
  if (S.t === RGB) return Array.isArray(v) && v.length === 3 && v.every((c) => Number.isFinite(+c)) ? v.map((c) => Math.max(0, Math.min(255, Math.round(+c)))) : undefined;
  if (S.t === UNIT || S.t === 'num') {
    const n = +v, [lo, hi] = S.range || [0, 1];
    if (v === null || v === '' || !Number.isFinite(n)) return undefined;
    const c = Math.max(lo, Math.min(hi, n));
    return S.int ? Math.round(c) : Math.round(c * 100) / 100;
  }
  if (S.t === 'name') return typeof v === 'string' && /^[a-z_ ]{1,32}$/.test(v) ? v : undefined;
  if (S.t === 'pairs') return typeof v === 'string' && (v === '' || S.re.test(v)) ? v || undefined : undefined;
  return undefined;
}

// The figure the draft makes, laid over the NPC's own: every editable key from the draft (or gone when
// the draft hasn't one), every other key as it was.
export function mergeLook(own, draft) {
  const out = {};
  for (const [k, v] of Object.entries(own || {})) if (!(k in EDITABLE) && k !== 'text') out[k] = v;
  for (const k of Object.keys(EDITABLE)) {
    if (!(k in (draft || {}))) continue;
    const v = clean(k, draft[k]);
    if (v !== undefined) out[k] = v;
  }
  if (draft?.text) out.text = 1;
  return out;
}

const live = (n) => n && !n._dead && !n.player_id;
// Somebody here first (by id, then whole name, then part of it), then anybody in the world.
export function findNpc(player, who) {
  const w = String(who || '').trim().toLowerCase();
  if (!w) return null;
  const pick = (list) => list.find((n) => String(n.id).toLowerCase() === w)
    || list.find((n) => n.name?.toLowerCase() === w)
    || list.find((n) => n.name?.toLowerCase().includes(w));
  return pick(getZoneNpcs(player?.current_zone).filter(live)) || pick([...world.npcs.values()].filter(live));
}

export function npcsHere(player) {
  return getZoneNpcs(player?.current_zone).filter(live).sort((a, b) => a.name.localeCompare(b.name));
}

export function searchNpcs(q, limit = 24) {
  const w = String(q || '').trim().toLowerCase();
  if (!w) return [];
  return [...world.npcs.values()].filter((n) => live(n) && (n.name?.toLowerCase().includes(w) || String(n.id).toLowerCase() === w))
    .sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
}

// What the editor opens on: the NPC's own figure, and the look their words give them (`base`), which a
// figure with `text` sits on. `physique` is what their words or work say of their muscle, which the roll of it
// leans on until `muscle` is set (client/shared/physique.js), and `wears` the work they dress for (client/shared/outfit-rules.js). RAM only.
export function lookOf(npc) {
  const own = npc.flags?.figure || null;
  let base = null;
  if (!own || own.text) { try { base = figureFromText(npc.description || '', wornLayers(npc), npc.sex) || null; } catch { base = null; } }
  return { id: npc.id, name: npc.name, sex: SEXES.includes(npc.sex) ? npc.sex : 'male', figure: own, base, physique: physiqueOf(npc), wears: wearsOf(npc), frame: frameOf(npc), stoop: stoopOf(npc), zone: npc.zone_id || null };
}

async function written(player, npc, cols, note) {
  await updateNpc(npc.id, cols);
  try { await syncEntityFile('npcs', npc.id); } catch (e) { console.warn('[admin] look file sync:', e.message); }
  try {
    const rs = await import('../roomstage/index.js');
    const z = npc.zone_id && rs.mainOf(npc.zone_id);
    if (z) rs.peopleChanged(z);
  } catch { /* no Stage, nothing to repaint */ }
  logActivity('sysop_look', npc.id, player.name, note);
}

// Save a whole draft from the editor: { figure, sex }.
export async function saveLook(player, npc, draft = {}) {
  if (!npc) return { ok: false, error: 'No such NPC.' };
  const own = npc.flags?.figure || null;
  const figure = mergeLook(own, draft.figure || {});
  const cols = { flags: { ...(npc.flags || {}), figure } };
  if (SEXES.includes(draft.sex) && draft.sex !== npc.sex) cols.sex = draft.sex;
  if (JSON.stringify(own || {}) === JSON.stringify(figure) && !cols.sex) return { ok: true, message: `Nothing changed on ${npc.name}.` };
  await written(player, npc, cols, `look saved${cols.sex ? `, sex ${cols.sex}` : ''}`);
  return { ok: true, message: `${npc.name} has a new look.${cols.sex ? ` Now ${cols.sex}.` : ''} Content file updated on a local DB; commit it when you're happy.` };
}

// One key, typed: `sysop look <npc> set <key> <value>`. A colour is r,g,b or #rrggbb; `none` is false; `roll` takes it off.
export async function setLookKey(player, npc, key, raw) {
  if (!npc) return { ok: false, error: 'No such NPC.' };
  const k = String(key || '').toLowerCase();
  if (k === 'sex') return SEXES.includes(raw) ? saveLook(player, npc, { figure: npc.flags?.figure || { text: 1 }, sex: raw }) : { ok: false, error: 'Sex: male or female.' };
  if (!(k in EDITABLE)) return { ok: false, error: `Not a look key. Keys: sex, ${Object.keys(EDITABLE).join(', ')}.` };
  const s = String(raw ?? '').trim();
  const own = npc.flags?.figure || { text: 1 };
  const draft = { ...own };
  if (s === 'roll' || s === '') delete draft[k];
  else if (s === 'none' || s === 'false') draft[k] = false;
  else if (EDITABLE[k].t === RGB) {
    const hex = s.match(/^#?([0-9a-f]{6})$/i);
    draft[k] = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : s.split(/[,\s]+/).map(Number);
  } else draft[k] = EDITABLE[k].t === 'name' || EDITABLE[k].t === 'pairs' ? s : Number(s);
  if (draft[k] !== undefined && clean(k, draft[k]) === undefined) return { ok: false, error: `"${s}" isn't a value for ${k}.` };
  return saveLook(player, npc, { figure: draft });
}

// Back to the roll: the figure goes (what the editor can't show goes with it, so it asks first).
export async function clearLook(player, npc) {
  if (!npc) return { ok: false, error: 'No such NPC.' };
  if (!npc.flags?.figure) return { ok: true, message: `${npc.name} has no settled look; they're already the roll.` };
  const flags = { ...(npc.flags || {}) };
  delete flags.figure;
  await written(player, npc, { flags }, 'look cleared');
  return { ok: true, message: `${npc.name}'s look is cleared: their words and the roll dress them now.` };
}

export function lookText(npc) {
  const f = npc.flags?.figure;
  if (!f) return `<b>${npc.name}</b> (${npc.id}, ${npc.sex || 'male'}): no settled look. Their description and the roll dress them.`;
  const show = (v) => (Array.isArray(v) ? `#${v.map((c) => (+c).toString(16).padStart(2, '0')).join('')}` : JSON.stringify(v));
  const keys = Object.keys(f).sort();
  return `<b>${npc.name}</b> (${npc.id}, ${npc.sex || 'male'})${f.text ? ', over their description' : ''}:<br>` + keys.filter((k) => k !== 'text').map((k) => `<span class="text-dim">${k}</span> ${show(f[k])}`).join(' · ');
}
