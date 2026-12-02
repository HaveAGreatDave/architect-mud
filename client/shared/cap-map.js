// A Map that holds at most `max` entries, dropping the one used longest ago (an LRU). For the memo caches in the
// client (a sign's canvas, a room's mesh, a person's look) that rebuild what they don't have: without a cap they kept
// every one ever made, and a long walk through a big building ran the tab out of memory (2026-11-25).
// A get moves the entry to the newest end; a set past the cap drops the oldest. Only use it where a miss rebuilds.
export function capMap(map, max) {
  const get = map.get.bind(map), set = map.set.bind(map), del = map.delete.bind(map);
  map.get = (k) => {
    if (!map.has(k)) return undefined;
    const v = get(k);
    del(k); set(k, v);
    return v;
  };
  map.set = (k, v) => {
    del(k); set(k, v);
    while (map.size > max) del(map.keys().next().value);
    return map;
  };
  return map;
}
