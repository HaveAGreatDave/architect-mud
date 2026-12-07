// THE INTERIOR MINIMAP: a building's floor drawn from its bake (scripts/map/floorplan-bake.mjs →
// assets/plan/floors.json), the indoor counterpart of the aerial plan. Rooms are their real rectangles from
// the Building Stage's plan, so a whole-floor flat of four rooms reads as one flat, and the floor gets one
// label, not one per room. The player's dot is the middle of their room. A building with no bake, or a room
// that isn't in it, falls back to the cell grid (renderFloorplan returns false).

const URL_FLOORS = new URL('../../assets/plan/floors.json', import.meta.url);
const S = { data: null, loading: null, failed: false, byZone: new Map() };
let _onReady = null;

function load() {
  if (S.data || S.failed || S.loading) return;
  S.loading = fetch(URL_FLOORS).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then((j) => {
    for (const [mapId, b] of Object.entries(j.buildings || {})) {
      for (const f of b.floors) for (const r of f.rooms) S.byZone.set(r[0], { mapId, b, f, r });
    }
    S.data = j;
    if (_onReady) _onReady();
  }).catch(() => { S.failed = true; });
}

// fn: re-render once the bake arrives (the first payload inside a building comes before it)
export function floorplanReady(fn) { _onReady = fn; load(); }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function floorplanSvg(current) {
  if (!current || current.map_id === 'map_world') return null;
  load();
  const hit = S.byZone.get(current.id);
  if (!hit) return null;
  const { f, b } = hit;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of f.rooms) { x0 = Math.min(x0, r[2]); x1 = Math.max(x1, r[3]); z0 = Math.min(z0, r[4]); z1 = Math.max(z1, r[5]); }
  // square view with room for the label; screen y is -z (north up)
  const pad = 1.2, span = Math.max(x1 - x0, z1 - z0) + pad * 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const vx = cx - span / 2, vy = -cz - span / 2, sw = span / 90;
  const parts = [];
  for (const r of f.rooms) {
    const mine = r[0] === current.id;
    parts.push(`<rect class="mmf-room${mine ? ' mmf-here' : ''}" x="${r[2]}" y="${-r[5]}" width="${(r[3] - r[2]).toFixed(2)}" height="${(r[5] - r[4]).toFixed(2)}" stroke-width="${(sw * 1.6).toFixed(3)}"><title>${esc(r[1])}</title></rect>`);
  }
  for (const [x, z, kind] of f.doors) {
    const k = kind === 'front' ? 0.55 : kind === 'door' ? 0.42 : 0.5;
    parts.push(`<rect class="mmf-door mmf-${kind}" x="${(x - k).toFixed(2)}" y="${(-z - k).toFixed(2)}" width="${2 * k}" height="${2 * k}" rx="${kind === 'door' ? 0.1 : 0.25}"/>`);
  }
  const here = f.rooms.find((r) => r[0] === current.id);
  const px = (here[2] + here[3]) / 2, pz = -(here[4] + here[5]) / 2;
  parts.push(`<circle class="mmf-you" cx="${px.toFixed(2)}" cy="${pz.toFixed(2)}" r="${(span / 32).toFixed(2)}" stroke-width="${sw.toFixed(3)}"/>`);
  const fs = (span / 11).toFixed(2);
  parts.push(`<text class="mmf-label" x="${(vx + span / 40).toFixed(2)}" y="${(vy + span / 40 + +fs).toFixed(2)}" font-size="${fs}">${esc(f.label)}</text>`);
  return `<svg class="mm-floor" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${span.toFixed(2)} ${span.toFixed(2)}" role="img" aria-label="${esc(b.name || 'Floor plan')}, floor ${esc(f.label)}">${parts.join('')}</svg>`;
}
