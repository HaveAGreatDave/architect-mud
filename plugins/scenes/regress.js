// scenes regression suite: when a scene is sent, what it says with no room drawn, and that a finished one stays seen.
import { _test } from './index.js';
import { checkScene, parseScene, sceneMarks, sceneTimeline, scenePoses } from '../../client/shared/room-scene.js';

const ZONE = 'zone_regress_scenes', NPC = 'npc_regress_scenes';
const DOC = {
  kind: 'scene', id: 'scene_regress', name: 'Regress', zone: ZONE, trigger: { npc: NPC, once: true },
  roles: { host: { npc: NPC, mark: 'a' }, you: { you: true, mark: '@you' } },
  marks: { a: { at: [2, 6], yaw: 0 }, b: { at: [0, 4], yaw: 180 } },
  cameras: { c1: { at: [0, 1], h: 1.6 } },
  beats: [
    { id: 'b1', shot: { cam: 'c1', frame: 'wide', on: ['host'] }, hold: 2, act: { host: 'stoop' }, text: 'Somebody is busy at the back.' },
    { id: 'b2', shot: { cam: 'c1', frame: 'medium', on: ['host'] }, say: { role: 'host', lines: ['You took your time.'] }, to: { host: 'b' } },
  ],
};

export default async function regress({ check, run, getPlayer }) {
  check('a well-formed scene has nothing wrong with it', checkScene(DOC).length === 0, JSON.stringify(checkScene(DOC)));
  check('…and a scene that names a mark it hasn\'t got does', checkScene({ ...DOC, beats: [{ id: 'x', to: { host: 'nowhere' }, hold: 1 }] }).some((p) => /nowhere/.test(p)));
  check('a row\'s JSON is read as a scene', parseScene(JSON.stringify(DOC))?.id === 'scene_regress' && parseScene('{"kind":"sequence"}') === null);

  // the walk: half way there half way through, and the beat held long enough to arrive
  const marks = sceneMarks(DOC, { at: [0, 1], yaw: 0 }), tl = sceneTimeline(DOC, marks, { cast: { host: { name: 'Host' } } });
  const walk = tl[1], d = Math.hypot(2, 2);
  check('a walk\'s beat lasts as long as the walk', walk.dur >= d / 1.15);
  const mid = scenePoses(DOC, marks, tl, walk.t0 + d / 1.15 / 2).host;
  check('…and the walker is part way along it', mid.walking && Math.abs(mid.at[0] - 1) < 0.05 && Math.abs(mid.at[1] - 5) < 0.05, JSON.stringify(mid));
  const end = scenePoses(DOC, marks, tl, walk.t0 + walk.dur - 0.01).host;
  check('…and there at the end, facing the mark\'s way', !end.walking && end.at[0] === 0 && Math.abs(Math.abs(end.yaw) - 180) < 1, JSON.stringify(end));
  check('the one talking looks at you', scenePoses(DOC, marks, tl, walk.t0 + 0.1).host.look === 'you');

  // the trigger: the npc has to be here and awake, and it plays once
  _test.byId.set(DOC.id, DOC); _test.byZone.set(ZONE, [DOC]);
  const me = (flags = []) => ({ id: 'regress_scenes_p', handle: 'Tester', current_zone: ZONE, _flags: new Map(flags.map((k) => [k, 'seen'])) });
  const host = { id: NPC, name: 'Host Regress', sex: 'male' };
  check('walking in on them sends the scene', _test.sceneFor(me(), ZONE, [host])?.id === DOC.id);
  check('…not with them out', _test.sceneFor(me(), ZONE, []) === null);
  check('…not with them asleep', _test.sceneFor(me(), ZONE, [{ ...host, _ai: { homeSleeping: true } }]) === null);
  check('…not once you\'ve seen it', _test.sceneFor(me([_test.flagOf(DOC.id)]), ZONE, [host]) === null);
  check('…and not for somebody whose flags aren\'t loaded, since that would mean a query', _test.sceneFor({ id: 'x', current_zone: ZONE }, ZONE, [host]) === null);
  _test.sentAt.set(`regress_scenes_p|${DOC.id}`, Date.now());
  check('…nor again while the first one\'s still unanswered', _test.sceneFor(me(), ZONE, [host]) === null);
  _test.sentAt.delete(`regress_scenes_p|${DOC.id}`);

  // with no room drawn it's told as prose
  const prose = _test.sceneText({ ...DOC, zone: 'zone_regress_scenes_nobody' }, me());
  check('told as prose: the beat\'s own words', /busy at the back/.test(prose), prose);
  check('…and the line said', /You took your time/.test(prose), prose);

  // the client's answer through dispatch
  const out = await run(`scenedone ${DOC.id} text`);
  check('scenedone text tells it', /You took your time/.test(JSON.stringify(out)), JSON.stringify(out).slice(0, 200));
  const p = getPlayer();
  check('…and marks it seen', !(p._flags instanceof Map) || p._flags.has(_test.flagOf(DOC.id)));
  const none = await run('scenedone scene_nothing_here');
  check('an unknown scene is nothing', !/error/i.test(JSON.stringify(none?.type || '')));
  const re = await run('rewatch');
  check('rewatch with nothing seen here says so', /worth watching|everyone/i.test(JSON.stringify(re)), JSON.stringify(re));

  _test.byId.delete(DOC.id); _test.byZone.delete(ZONE);
}
