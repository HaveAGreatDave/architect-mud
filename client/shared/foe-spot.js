// Where on its tile a placed enemy stands, and the token its street figure is keyed and dressed by. One answer for
// the server (plugins/streetfoes measures the walker's distance from it) and the client (windshield draws it there).
// A pure function of the instance id.

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  // murmur3's finaliser: FNV alone clusters ids that differ in a last digit
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

// An offset within the tile, up to 0.3 of a tile either way: off the middle, never off the tile.
export function foeSpot(id) {
  const h = fnv(String(id));
  return { ox: ((h & 0xffff) / 0xffff - 0.5) * 0.6, oy: ((h >>> 16) / 0xffff - 0.5) * 0.6 };
}

// 'f' and base 36, so it never collides with a person's token (client/shared/person-token.js), which has no prefix.
export function foeToken(id) { return 'f' + fnv(String(id)).toString(36); }
