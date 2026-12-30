// plugins/yacht/wheel.js: who has the wheel in her bridge, and what their hands are asking for.
//
// One person at a time stands at the console (client/shared/helm-console.js) and works the wheel, the telegraphs and the
// thruster. What reaches the server is ORDERS ({ rud, port, stbd, thr }), never where she is: ship.js runs her from them,
// under the same watch as a standing order, and everybody's page runs her from the knot that sends.
//
// RAM only. A wheel nobody's holding is nobody's: letting go, leaving the bridge and dropping off the game all come
// through `drop`, and she carries on as she was going (ship.js letGo) with no hand on anything.
//
// It knows no zones and no message types. index.js gives it what it needs, so the regress suite and ship-passage's kind
// of harness can drive it.
const GAP_MS = 170;       // orders are taken this often at most, and the last one always is

const num = (x, m) => { const n = Number(x); return Number.isFinite(n) ? Math.max(-m, Math.min(m, n)) : 0; };
export const cleanHands = (q) => ({ rud: Math.round(num(q?.rud, 35)), port: +num(q?.port, 1).toFixed(3), stbd: +num(q?.stbd, 1).toFixed(3), thr: +num(q?.thr, 1).toFixed(2) });

// `ship()` is her; `may(player)` null, or why they can't give an order; `castOff(player, was)` hears that hands moved her;
// `cold(player)` that what they asked for wants an engine that isn't running; `changed()` that the wheel's in somebody else's hands; `letGo(how)` how she was left ({ kn }, { stopping } or null)
export function createWheel({ ship, may, castOff, cold = () => {}, changed, letGo, now = () => Date.now() }) {
  let who = null, rung = null;   // `rung`: what's been asked of cold engines, and given again when they're up

  function put(player, want) {
    const S = ship(), was = !!S.underway, r = S.conn(want);
    rung = r.why === 'cold' ? want : null;
    if (rung) cold(player);
    if (!r.why && S.underway) castOff(player, was);
    return r;
  }
  return {
    get holder() { return who && { id: who.id, name: who.name }; },
    has: (id) => who?.id === id,
    // null when it's theirs now, else whose it is
    take(player) {
      if (who && who.id !== player.id) return who.name;
      const fresh = !who;
      who ||= { id: player.id, name: player.handle, at: 0, timer: null, want: null };
      if (fresh) changed();
      return null;
    },
    // Hands on it. Held keys send a stream, so what comes too fast waits and only the newest is given.
    hands(player, q) {
      if (who?.id !== player?.id || may(player)) return false;
      const want = cleanHands(q), wait = GAP_MS - (now() - who.at), go = () => { who.timer = null; who.at = now(); put(player, who.want); };
      who.want = want;
      if (who.timer) return true;
      if (wait <= 0) go(); else { const w = who; w.timer = setTimeout(() => { if (who === w) go(); }, wait); w.timer.unref?.(); }
      return true;
    },
    // One order said out loud (`helm half ahead`): laid over what she's been told already
    say(player, part) {
      const S = ship(), o = S.job?.hands ? S.knot.o : rung && !S.underway ? rung : { port: S.underway ? S.state.port : 0, stbd: S.underway ? S.state.stbd : 0, rud: 0, thr: 0 };
      return put(player, cleanHands({ ...o, ...part }));
    },
    // The engines are up: what was rung for them is asked again. Whether there was anything.
    again(player) { if (!rung) return false; put(player, rung); return true; },
    forget() { rung = null; },
    drop(id) {
      if (!who || who.id !== id) return false;
      if (who.timer) { clearTimeout(who.timer); ship()?.conn(who.want); }
      who = null;
      letGo(ship()?.letGo?.() || null);
      changed();
      return true;
    },
  };
}
