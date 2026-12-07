/**
 * botwatch: notices command timing a person doesn't produce, and shows it to
 * staff. It decides nothing and does nothing to the player.
 *
 * Two signals, both from the `player.command` event and kept in RAM only:
 *   - metronome: the gaps between typed commands are too even. People are
 *     irregular; a loop with a sleep in it isn't. Measured as the coefficient
 *     of variation (spread / mean) over the last WINDOW gaps.
 *   - no rest: commands keep coming with no break of REST_GAP_MS for longer
 *     than AWAKE_FLAG_MS.
 * Silent commands (the client's own auto-repeat, see the `silent` flag) are
 * skipped, since they're regular by design.
 *
 * GET /api/botwatch (dev and admin) lists everyone online with their numbers,
 * flagged first. Nothing is written to the database; a restart forgets it all.
 */
import { on } from '../../server/engine/events.js';

const WINDOW = 60;                     // gaps kept per player
const MIN_SAMPLES = 40;                // before the metronome signal says anything
const METRONOME_CV = 0.15;             // below this, the gaps are machine-even
const METRONOME_MAX_MEAN_MS = 15_000;  // a slow even pace is a person reading
const REST_GAP_MS = 3 * 60_000;        // a break this long resets the streak
const AWAKE_FLAG_MS = 4 * 60 * 60_000;
const FORGET_MS = 60 * 60_000;         // drop a player idle this long

const tracks = new Map();   // playerId -> { handle, last, gaps[], streakStart, commands }
let lastSweep = 0;

function record(player, now = Date.now()) {
  if (!player?.id) return;
  let t = tracks.get(player.id);
  if (!t) {
    t = { handle: player.handle, last: now, gaps: [], streakStart: now, commands: 1 };
    tracks.set(player.id, t);
  } else {
    const gap = now - t.last;
    if (gap >= REST_GAP_MS) {
      t.streakStart = now;
      t.gaps.length = 0;
    } else {
      t.gaps.push(gap);
      if (t.gaps.length > WINDOW) t.gaps.shift();
    }
    t.last = now;
    t.commands++;
    t.handle = player.handle;
  }
  if (now - lastSweep > 10 * 60_000) {
    lastSweep = now;
    for (const [id, x] of tracks) if (now - x.last > FORGET_MS) tracks.delete(id);
  }
}

function stats(t, now = Date.now()) {
  const n = t.gaps.length;
  const mean = n ? t.gaps.reduce((a, b) => a + b, 0) / n : 0;
  const sd = n ? Math.sqrt(t.gaps.reduce((a, g) => a + (g - mean) ** 2, 0) / n) : 0;
  const cv = mean ? sd / mean : null;
  const awakeMs = now - t.last < REST_GAP_MS ? now - t.streakStart : 0;
  const flags = [];
  if (n >= MIN_SAMPLES && cv !== null && cv < METRONOME_CV && mean < METRONOME_MAX_MEAN_MS) flags.push('metronome');
  if (awakeMs > AWAKE_FLAG_MS) flags.push('no_rest');
  return { samples: n, meanGapMs: Math.round(mean), cv: cv === null ? null : +cv.toFixed(3), awakeMin: Math.round(awakeMs / 60000), flags };
}

on('player.command', ({ player, silent }) => {
  if (silent) return;
  record(player);
});

export async function routeHandler(path, method, _body, auth) {
  if (path !== '/botwatch' || method !== 'GET') return null;
  if (!auth || !['dev', 'admin'].includes(auth.role)) return { status: 403, body: { error: 'Dev or admin access required' } };
  const now = Date.now();
  const rows = [...tracks].map(([id, t]) => ({ id, handle: t.handle, commands: t.commands, ...stats(t, now) }));
  rows.sort((a, b) => b.flags.length - a.flags.length || (a.cv ?? 9) - (b.cv ?? 9));
  return { status: 200, body: { players: rows } };
}

export const _test = { record, stats, tracks, METRONOME_CV, MIN_SAMPLES, AWAKE_FLAG_MS };
