/**
 * botwatch regress: the two signals on synthetic timings, and the staff gate on
 * the route. Uses its own player ids, so the live tracks are left alone.
 */
import { _test, routeHandler } from './index.js';

export default async ({ check }) => {
  const { record, stats, tracks, MIN_SAMPLES, AWAKE_FLAG_MS } = _test;
  const t0 = 1_000_000_000_000;

  const bot = { id: 'bw_test_bot', handle: 'Clock' };
  for (let i = 0; i <= MIN_SAMPLES + 5; i++) record(bot, t0 + i * 2000);
  const b = stats(tracks.get(bot.id), t0 + (MIN_SAMPLES + 5) * 2000);
  check('botwatch: an even 2 s loop is flagged metronome', b.flags.includes('metronome'));

  const human = { id: 'bw_test_human', handle: 'Person' };
  let at = t0;
  for (let i = 0; i <= MIN_SAMPLES + 5; i++) { at += 800 + ((i * 7919) % 9000); record(human, at); }
  check('botwatch: irregular gaps are not flagged', stats(tracks.get(human.id), at).flags.length === 0);

  const grinder = { id: 'bw_test_grind', handle: 'Grind' };
  at = t0;
  while (at - t0 <= AWAKE_FLAG_MS + 60_000) { record(grinder, at); at += 60_000 + ((at / 1000) % 50) * 1000; }
  check('botwatch: four hours with no break is flagged no_rest', stats(tracks.get(grinder.id), at).flags.includes('no_rest'));

  record(grinder, at + 10 * 60_000);
  check('botwatch: a long break resets the streak', !stats(tracks.get(grinder.id), at + 10 * 60_000).flags.includes('no_rest'));

  const denied = await routeHandler('/botwatch', 'GET', null, { role: 'player' });
  check('botwatch: route refuses a player', denied?.status === 403);
  const ok = await routeHandler('/botwatch', 'GET', null, { role: 'dev' });
  check('botwatch: route answers staff', ok?.status === 200 && Array.isArray(ok.body.players));

  for (const id of [bot.id, human.id, grinder.id]) tracks.delete(id);
};
