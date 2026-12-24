// What a MORPHEX menu edits, shared by the pod (room-morphex.js, the Clone Facility's iron maiden) and the podium
// (room-podium.js, the In Between's): the choices, their swatches, a draft of a look and the typed `morphex …` lines
// that make the draft real. The values are the ones plugins/cosmetic-machine accepts (client/shared/morphex-catalog.js).
// Nothing here decides anything: the server charges, refuses and sends back the body you end up with.

import { FACE, FACE_TUNE, FACE_PAINT, SKIN_RGB, TATTOO_PLACES, TATTOO_INKS, MIS_TUNE, BODY_TUNE } from '../../../shared/morphex-catalog.js';

export const HAIR_COLORS = ['black', 'dark brown', 'brown', 'auburn', 'dirty blonde', 'blonde', 'red', 'grey', 'white', 'silver', 'dyed blue', 'dyed green', 'dyed purple', 'dyed red'];
export const HAIR_LENGTHS = ['shaved', 'short', 'medium', 'long', 'very_long'];
export const EYE_COLORS = ['brown', 'dark brown', 'blue', 'light blue', 'green', 'hazel', 'grey', 'amber'];
export const SWATCH = {
  black: '#181412', 'dark brown': '#30201a', brown: '#563a24', auburn: '#78341e', 'dirty blonde': '#967a4e', blonde: '#ceb070', red: '#963218',
  grey: '#8c8a86', white: '#dedcd6', silver: '#bec2c8', 'dyed blue': '#2850c8', 'dyed green': '#28a050', 'dyed purple': '#6e32aa', 'dyed red': '#c81e28',
  'light blue': '#78aadc', blue: '#3c6eb4', green: '#468246', hazel: '#786432', amber: '#be8228',
};
const hexOf = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
for (const [k, v] of Object.entries(SKIN_RGB)) SWATCH['skin:' + k] = hexOf(v);
for (const [k, v] of Object.entries(TATTOO_INKS)) SWATCH['ink:' + k] = hexOf(v);

export const label = (s) => String(s).replace(/_/g, ' ');
// the face and hair a sex starts from when you pick it, so you modify from a plain default rather than a random one
export const SEX_DEFAULT = {
  male: { hair_color: 'brown', hair_style: 'side part', hair_length: 'short', eye_color: 'brown',
    face: { shape: 'standard', eyeshape: 'natural', skin: 'light', brows: 'natural', facial: 'stubble', age: 'none', wear: 'clean' } },
  female: { hair_color: 'brown', hair_style: 'long waves', hair_length: 'long', eye_color: 'brown',
    face: { shape: 'oval', eyeshape: 'almond', skin: 'light', brows: 'thin', facial: 'clean', age: 'none', wear: 'clean' } },
};
export function applySexDefault(draft, sex) {
  const d = SEX_DEFAULT[sex];
  if (!d) return;
  Object.assign(draft, { hair_color: d.hair_color, hair_style: d.hair_style, hair_length: d.hair_length, eye_color: d.eye_color });
  draft.face = { ...d.face };
}

// the look as a menu holds it: nested parts copied so a draft never writes into the look it started from
export const copyLook = (l) => ({ ...l, face: { ...(l.face || {}) }, tattoos: { ...(l.tattoos || {}) }, ink: l.ink || 'black', shape: { ...(l.shape || {}) }, ...(l.body ? { body: { ...l.body } } : {}) });

// a choice's key: a column ('hair_color'), a face part ('face.shape'), a tattoo place ('tat.cheek'), 'ink', or a
// mature-layer slider ('mis.nipple', only on a look that carries `body`, which only an MIS player's does)
// ('shape.frame' is a name, the frame's sort, where the rest of `shape` is sliders)
export const draftGet = (draft, k) => (k === 'shape.frame' ? draft.shape?.frame || 'none' : k.startsWith('shape.') ? Number(draft.shape?.[k.slice(6)]) || 0 : k.startsWith('mis.') ? Number(draft.body?.[MIS_TUNE[k.slice(4)]?.key]) || 0 : k.startsWith('face.') ? draft.face[k.slice(5)] : k.startsWith('tat.') ? draft.tattoos[k.slice(4)] || 'none' : draft[k]);
export function draftSet(draft, k, v) {
  if (k === 'shape.frame') { draft.shape = draft.shape || {}; if (v && v !== 'none') draft.shape.frame = v; else delete draft.shape.frame; }
  else if (k.startsWith('shape.')) { draft.shape = draft.shape || {}; if (Number(v)) draft.shape[k.slice(6)] = Number(v); else delete draft.shape[k.slice(6)]; }
  else if (k.startsWith('mis.')) { if (draft.body && MIS_TUNE[k.slice(4)]) draft.body[MIS_TUNE[k.slice(4)].key] = Number(v); }
  else if (k.startsWith('face.')) draft.face[k.slice(5)] = v;
  else if (k.startsWith('tat.')) { if (v === 'none') delete draft.tattoos[k.slice(4)]; else draft.tattoos[k.slice(4)] = v; }
  else draft[k] = v;
}
// what makes the draft real: the typed verbs, one a change
export function draftOrders(draft, was0) {
  const out = [];
  // the sex first: the server gives a new sex a fresh look (cosmetic-machine), so everything else goes on after it,
  // all of it, as if from nothing, so the look you chose is the one you get
  let was = was0;
  if (draft.sex && was0.sex && draft.sex !== was0.sex) { out.push(`morphex sex ${draft.sex}`); was = { face: {}, tattoos: {}, ink: '' }; }
  const COL = { hair_color: 'hair color', hair_length: 'hair length', hair_style: 'hair style', eye_color: 'eye color', height_cm: 'height', weight_kg: 'weight' };
  for (const [k, verb] of Object.entries(COL)) if (draft[k] !== was[k]) out.push(`morphex ${verb} ${draft[k]}`);
  for (const k of Object.keys(FACE)) if (draft.face[k] && draft.face[k] !== was.face[k]) out.push(`morphex face ${k} ${draft.face[k]}`);
  for (const p of Object.keys(TATTOO_PLACES)) { const a = draft.tattoos[p] || 'none', b = was.tattoos[p] || 'none'; if (a !== b) out.push(`morphex tattoo ${p} ${a}`); }
  for (const k of [...Object.keys(FACE_TUNE), ...Object.keys(FACE_PAINT)]) { const a = Number(draft.face[k]) || 0; if (a !== (Number(was.face[k]) || 0)) out.push(`morphex face ${k} ${a}`); }
  for (const k of Object.keys(BODY_TUNE)) { const a = Number(draft.shape?.[k]) || 0; if (a !== (Number(was.shape?.[k]) || 0)) out.push(`morphex shape ${k} ${a}`); }
  { const a = draft.shape?.frame || 'none'; if (a !== (was.shape?.frame || 'none')) out.push(`morphex shape frame ${a}`); }
  if (draft.ink !== was.ink) out.push(`morphex ink ${draft.ink}`);
  if (draft.body) for (const [k, T] of Object.entries(MIS_TUNE)) {
    if (T.sex && T.sex !== draft.body.sex) continue;
    const a = Number(draft.body[T.key]) || 0;
    if (a !== (Number(was.body?.[T.key]) || 0)) out.push(`morphex body ${k} ${a}`);
  }
  return out;
}
