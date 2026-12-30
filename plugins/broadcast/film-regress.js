// The regress case for a film that carries its whole picture (sequences.js reelFor, film-reel.js reelGraph): Hard
// Landing, driven a second at a time as the station's tick drives it. Run by regress.js, and never loaded in production.
import { readFileSync, readdirSync } from 'node:fs';
import { reelFor } from './sequences.js';
import { reelGraph } from '../../client/shared/film-reel.js';
import { _test } from './index.js';
import { getEnvironmentState } from '../../server/engine/environment.js';

const rd = (p) => JSON.parse(readFileSync(new URL(`../../content/${p}`, import.meta.url), 'utf8'));

export default async function filmRegress({ check }) {
  const BID = 'bc_hard_landing', graphics = new Map();
  for (const f of readdirSync(new URL('../../content/media_graphics/', import.meta.url))) if (/^(seq|set|tpl)_/.test(f)) { const r = rd(`media_graphics/${f}`); graphics.set(r.id, r); }
  const reel = reelFor(graphics, BID);
  check('film: the reel is found with every set it plays on', !!reel && reel.seq.beats.every((b) => !b.set || reel.sets[b.set]), reel?.id);
  if (!reel) return;
  check('film: a broadcast with no reel has none', reelFor(graphics, 'bc_nothing') === null);
  check('film: the same rows give the same revision, so a set that has the film isn\'t sent it again', reelFor(graphics, BID).rev === reel.rev);
  check('film: what only the server reads stays off the wire', !reel.seq.beats.some((b) => b.node || b.node2));

  const raw = rd(`media_broadcasts/${BID}.json`).broadcast_graph, script = typeof raw === 'string' ? JSON.parse(raw) : raw, nodes = {}, edges = [];
  for (const [id, n] of Object.entries(script.nodes)) { const { type, next, _vine, ...data } = n; void _vine; nodes[id] = { type, data }; if (next) edges.push({ fromNode: id, fromPort: 'next', toNode: next }); }
  const graph = Object.assign(reelGraph({ ...script, nodes, edges }, reel.reel), { _broadcastId: BID });
  const fresh = () => ({ channelType: 'entertainment', scheduleMode: 'daily', graphBlackboard: { currentNode: null, waitUntil: null, activeBroadcastId: null }, playlist: [], studioZoneId: null });
  const T = 1e12, beats = reel.reel.beats, due = new Map(), st = fresh();
  let lines = 0, faults = 0, over = 0;
  for (let i = 0; i < 2400 && !over; i++) for (let k = 0; k < 24; k++) {
    const r = _test.tickBroadcastGraph('film_regress', graph, st, T + i * 1000);
    if (!r) break;
    if (/techdiff-err/.test(r.key)) faults++;
    if (r.overlay?.cue) { if (due.has(r.overlay.cue)) { over = i; break; } due.set(r.overlay.cue, i * 1000 + (r.overlay.wait || 0)); }
    if (r.speech || r.vo) lines++;
    if (!r.free) break;
  }
  const got = [...due.keys()], out = beats.findIndex((b, i) => got[i] !== b.id);
  check('film: every beat is cued once, in order', got.length === beats.length && out < 0, out < 0 ? `${got.length} of ${beats.length}` : `${beats[out]?.id} came as ${got[out]}`);
  check('film: every line in the script is spoken, the narrator\'s too', lines === beats.filter((b) => b.say).length, `${lines} lines`);
  check('film: nothing in it is a fault card', faults === 0, `${faults}`);
  // the set runs from a line, or the first shot after a card, on through the silent shots by itself, and waits for the
  // next: so each of those runs has to have the time its shots take
  const runs = beats.map((b, i) => (i === 0 || b.say || b.gate ? i : -1)).filter((i) => i >= 0);
  const short = runs.slice(0, -1).filter((i, n) => due.get(beats[runs[n + 1]].id) - due.get(beats[i].id) < beats.slice(i, runs[n + 1]).reduce((a, b) => a + b.secs, 0) * 1000 - 60);
  check('film: no shot is cut short', short.length === 0, short.slice(0, 4).map((i) => beats[i].id).join(', '));
  // a song has no beat of its own: it goes out with whatever it starts under, a line or a silent shot, and with the cue
  {
    const cue = { free: true, style: 'overlay', overlay: { cue: 'x' }, key: 'k1' }, song = { free: true, style: 'music', song: { id: 's' }, text: '', key: 'k2' }, line = { style: 'raw', text: 'Hello.', key: 'k3' };
    const out = async (...q) => _test.withFreeBeats({ lastMsgKey: '' }, async () => q.shift() || null);
    const a = await out(cue, song, line), b = await out(song, cue), c = await out(cue, song), d = await out(cue);
    check('film: a song goes out with the line it starts under', a.text === 'Hello.' && a.song?.id === 's' && a.before?.length === 1);
    check('film: a song goes out with the silent shot it starts under', b.style === 'overlay' && b.overlay?.cue === 'x' && b.song?.id === 's' && !b.before);
    check('film: a cue before a song is sent once', c.song?.id === 's' && c.before?.length === 1 && c.before[0].cue === 'x' && !c.overlay);
    check('film: a cue with no song is as it was', d.overlay?.cue === 'x' && !d.song && !d.before);
  }
  // In its slot. The world's clock moves on once a minute, so a film whose reel ran out before its length did was still
  // on by the clock, and it started again and was cut off (KSAB, 2026-12-28). It goes to the adverts and stays there.
  {
    const row = rd(`media_broadcasts/${BID}.json`), secs = row.override_duration, lap = _test.graphLapSec(graph);
    check('film: the length it\'s given holds the whole reel', secs >= lap, `${secs} s for ${Math.round(lap)}`);
    const env = getEnvironmentState(), DAY = 86400, now = env.minutes * 60, from = Math.floor(lap) - 20, ad = { id: 'bc_reg_ad', name: 'Ad', messages: ['BUY ACID COLA'], message_interval: 5, duration: 5 };
    const s = { ...fresh(), channelId: 'film_regress', commercialBroadcasts: [ad], playlist: [{ broadcastId: BID, broadcastName: 'Reg', playback_mode: 'film', broadcastGraph: graph, filmRuntime: secs, filmRunStart: (now - from * (env.timeScale || 1) + DAY) % DAY, startTime: 0, duration: DAY, days: 127, messages: [], slotType: 'broadcast' }] };
    const cues = [];
    let sold = 0;
    for (let i = 0; i < 60; i++) for (let k = 0; k < 24; k++) {
      const r = await _test.getCurrentMessage(s, T + i * 1000);
      if (r?.overlay?.cue) cues.push(r.overlay.cue);
      if (/ACID COLA/.test(r?.text || '')) sold++;
      if (!r?.free) break;
    }
    check('film: once it\'s over it doesn\'t start again', !cues.some((id) => got.indexOf(id) < got.length / 2), cues.join(', '));
    check('film: what\'s left of its slot is adverts', sold > 0, `${sold}`);
  }
  for (const s of [300, 1400]) {
    const v = fresh();
    _test.tickBroadcastGraph('film_regress', graph, v, T, s);
    const at = v.graphBlackboard.reelCue, want = got.filter((id) => due.get(id) <= s * 1000).pop(), near = [want, got[got.indexOf(want) - 1], got[got.indexOf(want) + 1]];
    check(`film: a set turned on ${s} s in is given the beat that's playing`, near.includes(at?.id), `${at?.id}, wanted ${want}`);
  }
}
