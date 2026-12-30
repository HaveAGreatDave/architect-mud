import { TICKER_WIRE } from './ticker-wire.js';
import { randomUUID } from 'crypto';
import { textRender } from '../../server/engine/minigame.js';
import { query } from '../../server/models/db.js';
import { packedRows } from '../../server/models/boot-pack.js';
import { schedule } from '../../server/engine/scheduler.js';
import { zoneAtTile, world, getZonePlayers, getZone, getZoneNpcs, getZoneEnemies, reloadZone, hasActivePlayers, insertFurniture, updateFurniture, deleteFurnitureWhere, getZoneFurniture, getFurnitureById, resolveLanding, getNpcsByFlag, moveNpcToZone } from '../../server/engine/world.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { sendToPlayer, sendToZone, teachVerb } from '../../server/engine/messaging.js';
import { escAttr } from '../../server/engine/text.js';
import { escapeHtml } from '../../server/engine/html.js';
import { loggedPanelsSync } from '../../server/engine/presentation.js';
import { on, emit } from '../../server/engine/events.js';
import { registerAction, dispatchAction } from '../../server/engine/actions.js';
import { registerCommand, fireHook } from '../../server/engine/plugins.js';
import { apiDeleteZone } from '../../server/api/routes.js';
import { registerViewerChecker, registerNpcScheduleChecker, registerNpcNextShiftLookup, registerNpcStudioZoneLookup, registerZoneWatchedChecker, hasChannelViewers, isNpcScheduledNow, getNpcStudioZone } from '../../server/engine/broadcast-bridge.js';
import { registerAICondition, registerAIAction } from '../../server/engine/ai-behaviour.js';
import { getEnvironmentState, getZonePowerStatus, recomputePower, resyncAllLightingStates, fixZonePowerConnections, fixBuildingPowerConnections, markPowerTopologyDirty, getWeatherTypeAtGrid, getPrecipAtGrid, getWeatherEvent, getForecast, getMoonPhase } from '../../server/engine/environment.js';
import { getSongDefByName, getSfxDefByName, getAmbientDefByName, getSampleDefByName } from '../audio/index.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { awardSkillUse, effectiveSkill } from '../../server/engine/skills.js';
import { hackDifficulty, breachMargin, hasHackDeck, damageHackDeck } from '../../server/engine/hack-gear.js';
import { reloadItem, deleteItemCache, getItem } from '../../server/engine/items-cache.js';
import { sportsRng, sportsHash, sportsPick, sportsFill, sportsShuffle, sportsLexFor } from './rng.js';
// Sport modules. One entry today; the registry shape is what a second sport plugs
// into, so it exists now rather than being retrofitted around hockey later.
import { BASEBALL } from './sports/baseball.js';
import { gamedayLeaders, gamedayPayloads, playsOf } from './sports/baseball-gameday.js';
import { narrateBaseball } from './sports/baseball-narrator.js';
import { skylineAround } from '../../server/engine/skyline.js';
import { HOCKEY, rivalOf, healSlot, reprintSlots, rosterFor } from './sports/hockey.js';
import { bindingOf, whereabouts, seasonLine } from './sports/league-npcs.js';
import { finalPackage, packageText } from './sports/final-package.js';
import { deskSegment, deskOverlay, talkHold, deskStaffed, castOnAir, castStage, withLive, stageSet, roomSet, guestPerson, breakSetFor, breakStage, sceneSetFor, setOfId, volumeSet, trackFor, reelFor, skinForShow, personaSex } from './sequences.js';
import { reelGraph } from '../../client/shared/film-reel.js';
import { applyDress, dressSet } from '../../client/shared/stage-dress.js';
import { npcFigure, figureFromText } from '../../client/shared/figure-text.js';
import { moodSpec } from '../../client/shared/expressions.js';
import { moodOfLine, moodOfSpeech, speakerOf } from '../../client/shared/npc-acts.js';
import { factsAt, watchOf, boothCuts, pickBoothCut, cutFacts } from './sports/facts.js';
import { buildHighlightShow, boothSegments } from './sports/highlight-show.js';
import { candidatesOf } from './sports/highlight-reel.js';
import { gameLore } from './sports/club-lore.js';
import {
  gameshowAiring, gameshowDayBucket, getGameshowGraph, gameshowOpenRound, gameshowResolveRound,
  gameshowTokens, gameshowForgetPlayer, makeGuessCommand, assembleGameshowGraph, gameshowPool,
  gameshowEndPass, gameshowPassIndex,
  parseGuess, scorePrice, scoreOverUnder, scoreLot, scoreShowcase, _gameshowTest,
  getGameshowSubject, gameshowSubjectIds,
} from './gameshow.js';
import { installAudienceGate } from './audience.js';
import { buildTangent, canTangent } from './tangents.js';
import { readSeconds } from '../../client/shared/read-time.js';
import { isCameraLine } from '../../client/shared/sequence.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { findPath } from '../../server/engine/pathfinding.js';
import { registerPurchaseStamp } from '../../server/engine/vendor.js';
import { cmdListen } from '../../server/engine/commands/world.js';

// ── Color helpers (for studio tile coloring) ─────────────────────────────────
function _hexToHsl(hex) {
  const r = parseInt(hex.slice(1,3),16)/255, g = parseInt(hex.slice(3,5),16)/255, b = parseInt(hex.slice(5,7),16)/255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), l = (max+min)/2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d/(2-max-min) : d/(max+min);
  let h = max === r ? (g-b)/d + (g<b?6:0) : max === g ? (b-r)/d+2 : (r-g)/d+4;
  return [h*60, s, l];
}
function _hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2*l-1)) * s, x = c*(1-Math.abs((h/60)%2-1)), m = l - c/2;
  let r,g,b;
  if (h<60){r=c;g=x;b=0;}else if(h<120){r=x;g=c;b=0;}else if(h<180){r=0;g=c;b=x;}
  else if(h<240){r=0;g=x;b=c;}else if(h<300){r=x;g=0;b=c;}else{r=c;g=0;b=x;}
  return '#'+[r+m,g+m,b+m].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');
}
async function _studioTileColor() {
  const ref = getZone('zone_start')?.color;
  const [,s,l] = ref && /^#[0-9a-f]{6}$/i.test(ref) ? _hexToHsl(ref) : [0, 0.55, 0.45];
  const hue = Math.random() * 360;
  return _hslToHex(hue, s, l);
}

// The map_world zone on grid x,y, read off world.zones. `groundOnly` keeps the
// old COALESCE(grid_z,0)=0 filter; without it any layer matches, as the
// create-studio lookup always did. Dev-panel studio routes only, so a scan is fine.
// Transient zones never carry map_world, so they can't answer.
function _worldTileAt(x, y, groundOnly) {
  const gx = Number(x), gy = Number(y);
  for (const z of world.zones.values()) {
    if (z.map_id !== 'map_world' || z.grid_x !== gx || z.grid_y !== gy) continue;
    if (groundOnly && (z.grid_z ?? 0) !== 0) continue;
    return z;
  }
  return null;
}

// ── In-memory state ──────────────────────────────────────────────────────────

// channelRuntime.get(channelId) = {
//   playlist: [{ broadcastId, startTime, duration, playback_mode, messages, message_interval }],
//   totalDuration: seconds,
//   idleBroadcast: { messages, message_interval } | null,
//   channelType: string,
//   newsCategories: string[],
//   lastMsgKey: string,   // "<broadcastId>:<msgIdx>" — avoids re-sending same message
//   loopOriginMs: number, // real-time epoch when the loop "started" (for elapsed calc)
// }
const channelRuntime = new Map();

// Channel 0 is not a station — it's the INPUT on the back of the set that whatever
// deck is under it is plugged into, the same as every television that ever had a
// tape player beneath it. Every VCR in the world therefore points its
// flags.channel_id at the same row, so a schedule authored there would drive every
// deck in Coldwater in lockstep and ejecting a tape in one apartment would delete
// the slots another deck was reading. A deck on an input channel plays what a
// player put IN it (deck_active / deck_cassettes) and answers to no timetable.
const deckInputChannels = new Set();
export function isDeckInputChannel(channelId) {
  return !!channelId && deckInputChannels.has(channelId);
}

// zoneTunings.get(zoneId) = Map<channelId, deviceType>
// Built from furniture rows with flags.tuned_channel set.
const zoneTunings = new Map();

// newsQueue.get(channelId) = [{ text, priority, ts }, ...]
const newsQueue = new Map();

// furnitureChannelIndex.get(furnitureId) = { zoneId, channelId, deviceType }
// For fast invalidation on tune changes.
const furnitureChannelIndex = new Map();

// tvWatchers.get(playerId) = channelId — players who currently have the TV panel open.
const tvWatchers = new Map();
// tabletTuners.get(playerId) = channelId — players watching on the Tablet TV app.
// Deliberately SEPARATE from tvWatchers: the tablet receives with no physical
// device in the zone (see the tablet delivery pass in broadcastTick), and keeping
// its own map lets a player watch the wall set on one channel and the tablet on
// another at the same time.
const tabletTuners = new Map();
// stage3d.get(playerId) = channelId: whose set has the 3-D picture up on it (the client says when it
// goes up and comes down, tv.js tellStage).
const stage3d = new Map();
// Whether everybody watching a channel has its 3-D picture up, so nobody is reading the lines nobody
// says (STAGED_AIR_MS). One set on the text picture and they're held for a reading, for all of them.
function _allIn3d(channelId) {
  if (!stage3d.size) return false;
  let n = 0;
  for (const watching of [tvWatchers, tabletTuners]) for (const [pid, cid] of watching) {
    if (cid !== channelId) continue;
    if (stage3d.get(pid) !== channelId) return false;
    n++;
  }
  return n > 0;
}
// deckWatchers.get(playerId) = channelId — players with the mediadeck preview open.
const deckWatchers = new Map();
// deckRecent.get(channelId) = last few formatted lines, so a freshly-opened deck
// preview shows the current program immediately instead of a blank screen.
const deckRecent = new Map();
const DECK_RECENT_MAX = 8;
// Channels currently signalled as dead air to their deck monitors, so the
// [NO BROADCAST] card fires once per idle transition rather than every tick.
const deckIdleChannels = new Set();
function _recordDeckMessage(channelId, message) {
  if (!channelId || !message) return;
  const ring = deckRecent.get(channelId) || [];
  ring.push(message);
  while (ring.length > DECK_RECENT_MAX) ring.shift();
  deckRecent.set(channelId, ring);
}

on('tv.watch',   ({ playerId, channelId }) => { stage3d.delete(playerId); tvWatchers.set(playerId, channelId); sendCatchUp(playerId, channelId); });
// A quick tap closes the panel — you stop watching, but the set keeps playing and the
// room keeps overhearing it (ambient continues). So a plain unwatch just drops you as a
// viewer; it does NOT switch the set off.
on('tv.unwatch', ({ playerId }) => {
  // A panel close fires this (client/game/js/panels/tv.js sends `tv_unwatch` on
  // shutdown). At the bottom Display Mode rung that close was OURS — switching to
  // `log` shuts the set because it cannot be read there — and the player is meant
  // to keep receiving the broadcast as log lines. Un-registering here would make
  // the ladder silently stop their television.
  //
  // Safe to key on the rung: at `log` a panel is never opened deliberately, and
  // the player's own way to stop is `tv off`, which deletes the registration
  // directly rather than going through this event.
  const p = world.players.get(playerId);
  if (p && loggedPanelsSync(p) && tvWatchers.has(playerId)) return;
  tvWatchers.delete(playerId); catchUpSent.delete(playerId); stage3d.delete(playerId);
});

// Called by the `displaymode` verb when a player changes rung. Dropping to `log`
// shuts a set they can no longer read; the registration survives (see above), so
// the broadcast keeps arriving in the log without them re-tuning.
export function syncDisplayRung(player) {
  if (!player || !loggedPanelsSync(player)) return;
  if (tvWatchers.has(player.id)) sendToPlayer(player.id, { type: 'tv_off' });
}

// ── Overlays, written out ────────────────────────────────────────────────────
// The score bug, the gameday snapshot and the standings flash are `tv_overlay`
// pushes, which a log-rung viewer has no panel to receive. The commentary carries
// most of it in words, so their absence is a degradation rather than a hole — but
// the SCORE is the one thing a viewer is actually tracking, and "what's the score"
// should not require inferring it from a play-by-play line you may have missed.
//
// Sent only when it CHANGES. The bug rides every line so late-tuners catch up
// within a beat, which is right for a persistent on-screen graphic and would be a
// line of spam per beat in a log.
const _lastBugLine = new Map();   // playerId -> last score line sent

function scorebugLine(bug) {
  if (!bug) return null;
  const a = bug.awayAbbr || bug.away, h = bug.homeAbbr || bug.home;
  const outs = bug.outs != null ? ` · ${bug.outs} out` : '';
  return `<span class="text-dim">[</span>${escAttr(a)} <b>${bug.awayScore}</b>`
    + ` <span class="text-dim">:</span> <b>${bug.homeScore}</b> ${escAttr(h)}`
    + `<span class="text-dim"> · ${escAttr(bug.status || '')}${outs}]</span>`;
}

// Standings are a flash card on screen; in the log they are a short table. Rate is
// already slow (STANDINGS_BUG_EVERY_MS), so no extra gating is needed.
function standingsLines(ov) {
  if (!ov?.rows?.length) return null;
  const rows = ov.rows.slice(0, 6).map(r => `  ${escAttr(String(r.team ?? r.name ?? ''))} <span class="text-dim">${escAttr(String(r.record ?? r.value ?? ''))}</span>`);
  return `<span class="text-cyan">${escAttr(ov.title || 'STANDINGS')}</span>\n${rows.join('\n')}`;
}

// One place both tick paths call, so the live loop and the catch-up replay can't
// drift on what a log-rung viewer is told.
function sendOverlayLines(playerId, scorebugOverlay, standingsOverlay, graphic = null) {
  const line = scorebugLine(scorebugOverlay);
  if (line && _lastBugLine.get(playerId) !== line) {
    _lastBugLine.set(playerId, line);
    sendToPlayer(playerId, { type: 'output', message: line });
  }
  const table = standingsLines(standingsOverlay);
  if (table) sendToPlayer(playerId, { type: 'output', message: table });
  const open = pregameLines(graphic) || packageLines(graphic);
  if (open) sendToPlayer(playerId, { type: 'output', message: open });
}

// The TV-guide button asks for the tuned channel's running order + the current time.
on('tv.schedule', ({ playerId, channelId }) => { sendTvSchedule(playerId, channelId); });
// A final crowned: the city sees the champions' fireworks go up from the park's site, the tile its
// venue stands on (plugins/fireworks), as the screen has them over the outfield.
on('sports.champion', async ({ sport }) => {
  const site = (await anySportsScript(sport))?.venue?.site;
  if (!Number.isFinite(site?.x) || !Number.isFinite(site?.y)) return;
  const zone = zoneAtTile('map_world', Math.floor(site.x), Math.floor(site.y));
  if (zone) await dispatchAction({ type: 'fireworks.launch', params: { zoneId: zone.id, seconds: 45 } }).catch(() => null);
});

// The standings button. The league table already flashes up on air as a transient bug,
// but that's server-thrown and auto-dismisses — this is the viewer pulling it up on
// demand and holding it. Same shape either way; refreshStandings is cached, so mashing
// the button costs nothing.
on('tv.standings', ({ playerId }) => {
  sendTvStandings(playerId).catch(err => console.error('[broadcast] sendTvStandings error:', err.message));
});

// A viewer's client asks for a league's club identities (colours, kits, crests) when a
// payload names a revision it hasn't got. Content owns them (sports_pools.clubs); this
// sends the set once and the client keeps it, so payloads only ever carry the stamp.
on('tv.clubs', ({ playerId, sport }) => {
  sendTvClubs(playerId, sport).catch(err => console.error('[broadcast] sendTvClubs error:', err.message));
});
// One club's identity as content has it ({ name, colours, crest, sett }), or null: sync, off the script
// the channels already hold (plugins/stands draws the last champion's crest with it).
export function sportsClubIdentity(sport, name) {
  const clubs = rerunScript(sport)?.clubs;
  if (!clubs || typeof clubs !== 'object' || !name) return null;
  const c = Array.isArray(clubs) ? clubs.find((x) => x?.name === name) : clubs[name];
  if (!c || typeof c !== 'object') return null;
  return { name, colours: Array.isArray(c.colours) ? c.colours.slice(0, 3) : [], ...(c.crest ? { crest: c.crest } : {}), ...(c.sett ? { sett: c.sett } : {}) };
}
async function sendTvClubs(playerId, sport) {
  const id = typeof sport === 'string' && sport ? sport : 'hockey';
  const script = await anySportsScript(id);
  const clubs = script?.clubs && typeof script.clubs === 'object' ? script.clubs : null;
  if (!clubs) return;
  const mod = sportOf(script);
  sendToPlayer(playerId, { type: 'tv_clubs', sport: id, rev: mod.clubsRevOf ? mod.clubsRevOf(clubs) : '', clubs });
}

// The stage for a text show on the TV's 3-D button (client tv-stage.js): the set it's played on
// and the people in it, with their looks. Who's in it is the programme's own cast, and for a show
// performed on its stage, anybody standing there now, so it has who's really there. Asked once a programme.
on('tv.stage', ({ playerId, channel, live, have }) => {
  // the set saying its 3-D picture went up or came down, which isn't a request for one
  if (typeof live === 'boolean') { if (live) stage3d.set(playerId, channel); else stage3d.delete(playerId); return; }
  try {
    const s = stageFor(channel, _runtimeFor(playerId, channel));
    // (a film the set already holds isn't sent twice: `have` is the rev it's got)
    if (s.reel && have && have === s.reel.rev) s.reel = { id: s.reel.id, rev: s.reel.rev };
    // the channel's own off-air slate, shown while the set loads (tv-stage.js coverSlate) in place of a half-built set
    if (s.set) {
      const g = channelRuntime.get(channel)?.offlineGraphicId ? graphicsCache.get(channelRuntime.get(channel).offlineGraphicId) : null;
      if (g?.content && graphicStyle(g) === 'svg') s.slate = g.content;
    }
    sendToPlayer(playerId, s);
  } catch (err) { console.error('[broadcast] stageFor error:', err.message); }
});
// A studio set is a room players can walk into (a set's `zone`): the Room Stage asks for it, and gets the set
// and who's on its floor. While a show is staged there its cast come first, the host on the first mark, as
// the TV's 3-D view seats them; otherwise whoever's in the room, NPCs then players, in the order they're
// listed. The lines said there are the client's own (the room text), so a show staged there plays on it.
on('room.set', ({ playerId, zone }) => {
  try { sendToPlayer(playerId, roomSetFor(typeof zone === 'string' ? zone : '')); } catch (err) { console.error('[broadcast] roomSetFor error:', err.message); }
});
// A line's `blocking` (the talk show's host to the star for the monologue, 'standup', and back, 'seat'): kept
// for the broadcast on air, so stageFor seats a late viewer's picture to match; the studio floor is sent its
// set again now, and the 3-D sets get the overlay this returns with the line (sequence-player.js liveBlock).
function _block(bb, stageZoneId, npcId, to) {
  const bid = bb.activeBroadcastId || null;
  bb.blocking = { bid, at: { ...(bb.blocking?.bid === bid ? bb.blocking.at : {}), [npcId]: to } };
  const floor = stageZoneId ? roomSetFor(stageZoneId) : null;
  if (floor?.set) for (const pl of getZonePlayers(stageZoneId) || []) if (pl?.id) sendToPlayer(pl.id, floor);
  return { overlayType: 'blocking', name: world.npcs.get(npcId)?.name || '', to };
}
// ── THE MOOD A SHOW'S PEOPLE ARE IN ──────────────────────────────────────────────────────────────
// A script's MOOD line holds until that person's next one; a stage direction's feeling ("Gil sighs.") is on their
// next line, unless a MOOD is on them. Kept for the broadcast on air, so the line goes out with the mood it's said
// in and the voice and the face have the same one (docs/proposals/face-performance.md phase 2), and so stageFor
// gives a late viewer the faces as they are now. Keyed by npc id, or by name for a film's cast, who have none.
function _moodsOf(bb) {
  const bid = bb.activeBroadcastId || null;
  if (bb.moods?.bid !== bid) bb.moods = { bid, on: {}, next: {} };
  return bb.moods;
}
function _setMood(bb, who, mood, i) {
  if (!who) return;
  const M = _moodsOf(bb), spec = moodSpec({ m: mood, i });
  delete M.next[who];
  if (spec) M.on[who] = spec; else if (mood === 'neutral') delete M.on[who];
}
// The mood a spoken line goes out in, or null. The words come first, in a script's own show only: a shout from an
// assembled one (its id has the bucket after a ':') is a booth or a newsreader selling a line, not somebody angry.
function _lineMood(bb, raw) {
  const who = bb.npcAnchorId || bb.npcAnchor;
  if (!who) return null;
  const M = _moodsOf(bb), next = M.next[who], said = String(M.bid || '').includes(':') ? null : moodOfSpeech(raw);
  delete M.next[who];
  return moodSpec(said) || M.on[who] || moodSpec(next);
}
// Whether a script dresses its own stage with SCENE lines (stage-dress.js): then it plays on the volume
// stage, and a film's SLUGs don't move it to the backlot. Asked of the same graph object on every line.
const _dressCache = new WeakMap();
function _dressesStage(graph) {
  if (!graph?.nodes) return false;
  if (!_dressCache.has(graph)) _dressCache.set(graph, Object.values(graph.nodes).some((n) => (n.data || n).scene));
  return _dressCache.get(graph);
}
// The looks a script gives its people (the compiler's `look` staging nodes): [{ npc_id | name, dress: { sex, figure } }],
// the figure read from the words by figureFromText, each comma-separated part also a worn layer so
// "green coveralls" reads as clothes without an "in" or "wearing" in front of it. Kept per graph object, so it's worked out once.
const _looksCache = new WeakMap();
function _castLooks(graph) {
  if (!graph?.nodes) return [];
  if (!_looksCache.has(graph)) {
    const out = [];
    for (const n of Object.values(graph.nodes)) {
      const d = n.data || n;
      if (n.type !== 'staging' || !d.look) continue;
      const sex = d.look.sex || '';
      out.push({ ...(d.npc_id ? { npc_id: d.npc_id } : { name: d.name }), dress: { ...(sex ? { sex } : {}), ...(d.look.text ? { figure: figureFromText(d.look.text, String(d.look.text).split(/[,;]/), sex) } : {}) } });
    }
    _looksCache.set(graph, out);
  }
  return _looksCache.get(graph);
}
// The reel a broadcast airs with, by its id on air (a tape's is `deck:<id>`), and its graph as that reel plays it.
const _reelOn = (bid) => reelFor(graphicsCache, String(bid || '').replace(/^deck:/, '').split(':')[0]);
function _withReel(graph, bid) {
  const reel = graph && _reelOn(bid);
  return reel ? reelGraph(graph, reel.reel) : graph;
}
function roomSetFor(zoneId) {
  const none = { type: 'room_set', zone: zoneId, set: null };
  let set = roomSet(graphicsCache, zoneId);
  if (!set) return none;
  let people = [], programName = '';
  for (const state of channelRuntime.values()) {
    const item = _itemOnAir(state);
    const at = item?.broadcastGraph?._locationZone || state.studioZoneId;
    if (!item || at !== zoneId) continue;
    const s = stageFor(state.channelId);
    if (s?.set) set = s.set;
    if (s?.people?.length) { people = s.people; programName = s.programName || ''; }
    break;
  }
  const seen = new Set(people.map((p) => p.id));
  for (const id of world.zones.get(zoneId)?.npcs || []) {
    const n = world.npcs.get(id);
    if (!n || n._dead || n.flags?.camera_droid || seen.has(n.id)) continue;
    seen.add(n.id); people.push({ id: n.id, name: n.name, sex: n.sex, figure: npcFigure(n) });
  }
  for (const pl of getZonePlayers(zoneId) || []) {
    if (!pl || seen.has(pl.id)) continue;
    seen.add(pl.id); people.push({ id: pl.id, name: pl.name, sex: pl.sex || null, figure: null });
  }
  return { ...none, set, programName, people: people.slice(0, 12) };
}
// The playlist item on air. An assembled programme's graph names itself after its broadcast and the night
// (`bc_…:talkshow:<bucket>`, assembleTalkshowGraph and the others), so an exact match found no talk show at
// all: stageFor sent its picture no host, sidekick or guest, and every line was seated as a stranger.
function _itemOnAir(state) {
  const bid = state?.graphBlackboard?.activeBroadcastId;
  const list = state?.playlist || [];
  // The TV asks for the set the moment the programme's name changes, a tick before its graph marks itself
  // active, so between the two the item is the one whose name is on air. Without this the stage got the
  // studio room's default set and stock cast for the whole programme.
  if (!bid) return (state?.currentProgramName && list.find((i) => i.broadcastId && i.broadcastName === state.currentProgramName)) || null;
  return list.find((i) => i.broadcastId === bid) || list.find((i) => i.broadcastId && bid.startsWith(i.broadcastId + ':')) || null;
}
// The stage again, as an overlay riding a line to every TV on the channel: the set changed mid-show.
function _stageSwap(channelId, state) {
  try { const { type, ...rest } = stageFor(channelId, state); return { ...rest, overlayType: 'stage' }; } catch { return null; }
}
// Whether whoever says a line on air is a man or a woman, for their voice: the script's own word (::cast, @look), then
// the NPC they are, by id or by the name on the line, then how a set dresses them, then what the name itself says ("Mr
// Prosser"). '' is nobody's word, and the client goes by the name. Jerry Rosenberg had a woman's voice until 2026-12-27
// because none of this was sent. `id` may be missing; `name` is what the line is attributed to.
function _sexOnAir(graph, id, name) {
  const lc = String(name || '').trim().toLowerCase();
  const look = _castLooks(graph).find((l) => l.dress.sex && ((id && l.npc_id === id) || (lc && l.name?.toLowerCase() === lc)));
  if (look) return look.dress.sex;
  let npc = (id && world.npcs.get(id)) || null;
  if (!npc && lc) for (const n of world.npcs.values()) if (n.name?.toLowerCase() === lc) { npc = n; break; }
  return npc?.sex || (lc && (_namedLook(lc).sex || personaSex({ name }))) || '';
}
// How a set dresses somebody with no NPC (`looks`, keyed by lower-case name): the booth's dressing for an
// announcer, so he's the same man at the desk. { sex, figure } or {}.
function _namedLook(name) {
  const lc = String(name).toLowerCase();
  for (const row of graphicsCache.values()) {
    if (row.type !== 'set') continue;
    const look = setOfId(graphicsCache, row.id)?.looks?.[lc];
    if (look) return { ...(look.sex ? { sex: look.sex } : {}), ...(look.figure ? { figure: look.figure } : {}) };
  }
  return {};
}
function stageFor(channelId, state = channelRuntime.get(channelId)) {
  const none = { type: 'tv_stage', channel: channelId, set: null };
  if (!state) return none;
  const item = _itemOnAir(state);
  const bid = state.graphBlackboard?.activeBroadcastId || item?.broadcastId || null;
  // a game has its own picture; and a slate's game isn't a graph the blackboard names, so ask the runner too
  if (item?.playback_mode === 'sports' || state.currentPlaybackMode === 'sports') return none;
  // an advert inside the show is on its own set, with its own people, until the show comes back
  const brk = state.graphBlackboard?.breakSet;
  if (brk && brk.bid === bid) {
    const b = breakStage(graphicsCache, brk.id, (id) => world.npcs.get(id));
    if (b) return { ...none, set: b.set, broadcast: bid, programName: item?.broadcastName || '', people: b.people, ad: brk.id };
  }
  // a film with its whole picture in a sequence (client/shared/film-reel.js): every set, and the beat it's at
  const reel = _reelOn(bid);
  if (reel) {
    const at = state.graphBlackboard?.reelCue, now = at?.bid === bid ? { cue: at.id, into: Math.max(0, (Date.now() - at.at) / 1000) } : {};
    return { ...none, set: reel.sets[reel.seq.set], broadcast: bid, programName: item?.broadcastName || '', people: [], reel: { id: reel.id, rev: reel.rev, seq: reel.seq, sets: reel.sets }, ...now };
  }
  // a film's scene is on the backlot set its last SLUG named (sceneSetFor), until the next one names another
  const scene = state.graphBlackboard?.sceneSet;
  if (scene && scene.bid === bid) {
    const sset = setOfId(graphicsCache, scene.id);
    // a film's cast have no NPCs; the looks its ::cast gives them are who stands there
    if (sset) return { ...none, set: sset, broadcast: bid, programName: item?.broadcastName || '', people: _castLooks(item?.broadcastGraph).filter((l) => l.name && l.dress.figure).map((l) => ({ id: `cast:${l.name}`, name: l.name, ...l.dress })) };
  }
  const graph = item?.broadcastGraph || null, zone = graph?._locationZone || state.studioZoneId || null;
  // The sports desk between games (assembleSportsMagazine) is no playlist row, so it's found by its graph's
  // id; its hosts are the slate's announcers, display names with no NPC, seated as the set's cast.
  const mag = _magazineCache?.graph;
  if (mag && bid && mag._broadcastId === bid) {
    // of the two highlight shows, the one on now: its own two at the desk, and its guest dressed and out of sight
    // until they speak (`later`), or never seen at all (`heard`, on the phone)
    const sh = highlightShow(mag, (Date.now() / 1000) % Math.max(1, (mag._loopMs || 0) / 1000));
    const guests = (sh?.guests || []).map((g) => {
      if (g.phone) return { id: `cast:${g.name}`, name: g.name, heard: true };
      const n = [...world.npcs.values()].find((x) => x.name === g.name);
      return { ...(n ? { id: n.id, name: n.name, sex: n.sex, figure: npcFigure(n) } : { id: `cast:${g.name}`, name: g.name, ...(g.look || _namedLook(g.name)) }), later: true };
    });
    return { ...none, set: stageSet(graphicsCache, { broadcast: bid, zone, type: 'sports' }), broadcast: bid, programName: sh?.name || MAGAZINE_NAME, supers: !!sh,
      people: [...(sh?.hosts || mag._deskHosts || []).map((name) => ({ id: `cast:${name}`, name, ..._namedLook(name) })), ...guests] };
  }
  // A show assembled from pools names its own cast, the host first so they take the first mark. A talk
  // show seats its host and sidekick and leaves the guest's chair for whoever speaks as the guest,
  // since the guest's lines are a persona's, never the guest NPC's. Anybody else on the floor isn't in
  // it: the box office and the crew stand in that room too.
  const pools = { talkshow: [item?.talkshowScript?.host, item?.talkshowScript?.sidekick], morning: [item?.morningScript?.host, item?.morningScript?.cohost], gameshow: [item?.gameshowScript?.host, item?.gameshowScript?.sidekick], weather: [item?.weatherHost] }[item?.playback_mode];
  const ids = new Set((pools || []).filter(Boolean));
  if (!pools) {
    // otherwise the script's own speakers, and for a show performed on its stage, whoever's there now
    for (const id of item?.npcStaff || []) ids.add(id);
    for (const n of Object.values(graph?.nodes || {})) { const id = n.npc_id || n.data?.npc_id; if (id) ids.add(id); }
    const acted = state.channelType === 'live' || !!graph?._requireHost;
    if (acted) for (const id of world.zones.get(zone)?.npcs || []) ids.add(id);
  }
  // a camera droid is the crew, never the cast
  // where the show has put each of them (_block), so a viewer tuning in mid-monologue sees the host on the star
  const placed = state.graphBlackboard?.blocking?.bid === bid ? state.graphBlackboard.blocking.at : null;
  // A billed actor's lines air as "THE CONTROL VOICE says", so the stage is told the billing too, or it
  // seats a stranger under that name to say them while the actor sits silent on his mark.
  const people = [...ids].map((id) => world.npcs.get(id)).filter((n) => n && !n._dead && !n.flags?.camera_droid).slice(0, 12).map((n) => {
    const billed = _anchorDisplayFor(graph, n.id);
    return { id: n.id, name: n.name, sex: n.sex, figure: npcFigure(n), ...(billed && billed !== n.name ? { billed } : {}), ...(placed?.[n.id] ? { to: placed[n.id] } : {}) };
  });
  // the script's own word on how its people look (::cast's sex and looks, @look): over an NPC's own look,
  // and for a film's cast, who have no NPC, the only look they get
  for (const l of _castLooks(graph)) {
    const p = l.npc_id ? people.find((x) => x.id === l.npc_id) : people.find((x) => x.name === l.name);
    if (p) Object.assign(p, l.dress);
    else if (l.name && l.dress.figure && people.length < 16) people.push({ id: `cast:${l.name}`, name: l.name, ...l.dress });
  }
  // the mood each of them is in now (a script's MOOD lines so far), for a viewer tuning in after they were set
  const feeling = state.graphBlackboard?.moods?.bid === bid ? state.graphBlackboard.moods.on : null;
  if (feeling) for (const p of people) { const m = feeling[p.id] || feeling[p.name]; if (m) p.mood = m; }
  // a sermon's celebrants are display names with no NPC: they stand on the set as its `looks` dress them
  if (item?.playback_mode === 'sermon') {
    for (const c of item.sermonScript?.celebrants || []) {
      if (c?.name && !people.some((p) => p.name === c.name)) people.push({ id: `cast:${c.name}`, name: c.name, ..._namedLook(c.name) });
    }
  }
  // a talk show's guest is tonight's: the persona the day draws, or the townsperson who's come in to do it
  if (item?.playback_mode === 'talkshow' && item.talkshowScript) {
    const persona = talkshowPersonaFor(item.talkshowScript, talkshowDayBucket());
    const guest = guestPerson(persona, talkshowRealGuest(persona, item.talkshowScript.guestNpc));
    if (guest && !people.some((p) => p.name === guest.name)) people.push(guest);
  }
  let set = stageSet(graphicsCache, { broadcast: bid, zone, type: item?.playback_mode || '' });
  // a script that dresses its own stage (SCENE lines) goes on the volume stage unless a set is made for it,
  // and a late viewer gets the stage as it's dressed now
  const own = String(bid || '').split(':')[0];
  if (!(set?.broadcasts || []).includes(own) && _dressesStage(graph)) set = volumeSet(graphicsCache) || set;
  // a show on the room's own set (nobody made one for it) still gets its own colours and name
  set = skinForShow(set, { broadcast: bid, name: item?.broadcastName || '' });
  const dressed = state.graphBlackboard?.dress;
  if (set && dressed?.bid === bid) set = dressSet(set, dressed.dress);
  const screens = state.graphBlackboard?.screens;
  if (set && screens?.bid === bid) set = { ...set, screens: { ...(set.screens || {}), ...screens.screens } };
  // the show's own direction, polished in the Broadcast Studio: a sequence that `airs` this broadcast
  const track = trackFor(graphicsCache, own);
  return { ...none, set, broadcast: bid, programName: item?.broadcastName || '', people, ...(pools ? { kind: item.playback_mode } : {}), ...(track ? { track } : {}),
    // a name super over whoever speaks is a news show's; a sitcom or a talk show never puts one up
    ...(item?.playback_mode === 'news' || state.channelType === 'news' ? { news: true } : {}) };
}

// The same for a league's venue: where its park stands (sports_pools.venue) and the skyline
// round it, which a 3-D view composes its city from (client/shared/city-set.js). About 18 KB
// (5 KB gzipped), sent once a revision; a game's first payload carries `venueRev`.
on('tv.venue', ({ playerId, sport }) => {
  sendTvVenue(playerId, sport).catch(err => console.error('[broadcast] sendTvVenue error:', err.message));
});
async function sendTvVenue(playerId, sport) {
  const id = typeof sport === 'string' && sport ? sport : 'baseball';
  const v = venueFor(await anySportsScript(id));
  if (v) sendToPlayer(playerId, { type: 'tv_venue', sport: id, rev: v.rev, venue: v.venue });
}
// A venue with a site, and its skyline, built from the in-memory world. Kept a few minutes,
// so a run of viewers asking at once walks the world's tiles once; the stamp is a hash of
// what's sent, so a map change reaches the next game's payloads.
const VENUE_REACH = 40;   // tiles round the site
const VENUE_KEEP_MS = 10 * 60 * 1000;
const _venues = new Map();   // site key -> { at, rev, venue }
function venueFor(script) {
  const venue = script?.venue, site = venue?.site;
  if (!Number.isFinite(site?.x) || !Number.isFinite(site?.y)) return null;
  const key = JSON.stringify(venue);
  const hit = _venues.get(key);
  if (hit && Date.now() - hit.at < VENUE_KEEP_MS) return hit;
  const full = { ...venue, skyline: skylineAround(site, { radius: VENUE_REACH }) };
  const str = JSON.stringify(full);
  let x = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) x = Math.imul(x ^ str.charCodeAt(i), 16777619) >>> 0;
  const v = { at: Date.now(), rev: `${str.length.toString(36)}${x.toString(36)}`, venue: full };
  _venues.set(key, v);
  return v;
}

// Press-and-hold on the power button is the deliberate "switch it off" — turns the
// shared set off for the whole room.
on('tv.poweroff', ({ playerId }) => {
  const channelId = tvWatchers.get(playerId);
  tvWatchers.delete(playerId);
  if (channelId) powerOffWatchedTv(playerId, channelId).catch(err => console.error('[broadcast] powerOffWatchedTv error:', err.message));
});

// Switching the TV off (press-and-hold) turns the shared set off for the whole room:
// untune the device so ambient TV lines stop, tell the room, and close any co-watcher's
// still-open panel. Mirrors `tune 0` plus a room announcement.
async function powerOffWatchedTv(playerId, channelId) {
  const player = world.players.get(playerId);
  const zoneId = player?.current_zone;
  if (!zoneId) return;

  // The tuned TV device(s) in this zone on this channel.
  const deviceIds = [];
  for (const [fid, entry] of furnitureChannelIndex) {
    if (entry.zoneId === zoneId && entry.channelId === channelId && entry.deviceType === 'tv') deviceIds.push(fid);
  }
  if (!deviceIds.length) return; // nothing to power off (e.g. player already left the room)

  for (const fid of deviceIds) {
    const device = getFurnitureById(fid);
    if (device) await _applyTuning(device, TV_OFF, zoneId); // power button (hold) — drops the zone from ambient ticks
  }

  // The physical set is now off — close any co-watcher's panel too.
  for (const p of getZonePlayers(zoneId)) {
    if (p.id !== playerId && tvWatchers.get(p.id) === channelId) {
      tvWatchers.delete(p.id);
      sendToPlayer(p.id, { type: 'tv_off' });
    }
  }

  sendToPlayer(playerId, { type: 'output', message: 'You switch off the television.' });
  sendToZone(zoneId, { type: 'zone_event', message: `${player.handle} switches off the television.` }, playerId);
}
on('deck.watch',   ({ playerId, channelId }) => {
  deckWatchers.set(playerId, channelId);
  // If the channel is currently dead air, open straight onto the [NO BROADCAST]
  // card instead of replaying the last program's stale lines.
  if (deckIdleChannels.has(channelId)) {
    sendToPlayer(playerId, { type: 'deck_broadcast', channel: channelId, style: 'no_broadcast' });
    return;
  }
  // Seed the preview with recent lines so it isn't blank until the next tick.
  for (const line of (deckRecent.get(channelId) || []))
    sendToPlayer(playerId, { type: 'deck_broadcast', message: line, channel: channelId, style: 'raw' });
});
on('deck.unwatch', ({ playerId })            => deckWatchers.delete(playerId));

// The Tablet TV app registering/dropping its portable tuner. No furniture, no zone —
// the tablet streams wherever the player is.
on('tablet_tv.watch',   ({ playerId, channelId }) => { if (channelId) { tabletTuners.set(playerId, channelId); sendCatchUp(playerId, channelId); } });
// A receiver that mounts after it was tuned (a seat in the stands loads its view first) missed
// the catch-up sent at the watch, so it asks again once it can draw it.
on('tablet_tv.catchup', ({ playerId }) => {
  const channelId = tabletTuners.get(playerId);
  if (channelId) { catchUpSent.delete(playerId); sendCatchUp(playerId, channelId); }
});
on('tablet_tv.unwatch', ({ playerId })            => { tabletTuners.delete(playerId); catchUpSent.delete(playerId); });

on('player.logout', ({ id })              => { tvWatchers.delete(id); stage3d.delete(id); deckWatchers.delete(id); tabletTuners.delete(id); catchUpSent.delete(id); _lastBugLine.delete(id); gameshowForgetPlayer(id); });

// studioZoneIndex.get(studioZoneId) = channelId
// Enables O(1) lookup in zone.broadcast relay listener.
const studioZoneIndex = new Map();

// cameraZoneStatus.get(zoneId) = true if at least one camera in that zone is
// powered and undamaged. Refreshed alongside loadChannelRuntimes().
const cameraZoneStatus = new Map();

// zoneCameras.get(zoneId) = [{ id, direction, label }, …] — the WORKING cameras
// physically registered in that zone, in a stable order. A camera direction in a
// broadcast graph is not a free-floating instruction: it has to be executed by one
// of these units, and if the zone has none, that shot does not exist. Rebuilt
// alongside cameraZoneStatus.
const zoneCameras = new Map();

// A camera's on-air name. Cameras created by the studio builder are ids like
// `cam_<channel>_3_<ts>`; pull the crew number out of that when it's there, else
// fall back to position in the zone's roster.
function _cameraLabel(camId, idx) {
  const m = /_(\d+)_\d+$/.exec(camId || '');
  return `Camera ${m ? m[1] : idx + 1}`;
}

// ── Cameras that walk ─────────────────────────────────────────────────────────
//
// A studio camera is a `media_cameras` ROW: it is bolted to a room and the room is
// where it stays. A show shot on location cannot work that way — you do not install
// four cameras in a church basement for the afternoon — so the crew that goes out is
// a CAMERA DROID, an ordinary NPC flagged `camera_droid` who is a working camera in
// whatever room it is currently standing in.
//
// The whole integration is this function. `zoneCameras` stays exactly what it was
// (the bolted-down rows, rebuilt on load) and every reader now asks HERE instead,
// so the shot picker, the blackout gate and the surveillance relay all inherit
// walking cameras without one of them being told that such a thing exists. A droid
// that goes home takes the picture with it, which is correct and is also the entire
// reason a location shoot is something you have to STAFF.
//
// The droid is dispatched by the same machinery as any other cast member: it is on
// the programme's `npc_staff`, so the schedule walks it to the location and the
// on-air cast hold keeps it there. Nothing here dispatches anything.
// ── Getting the signal home ───────────────────────────────────────────────────
//
// A studio is wired: its cameras are on the end of a cable that already reaches the
// gallery, which is why nothing ever had to ask this question before. A church
// basement is not wired to anything. So a shoot away from the channel's own studio
// needs a PORTABLE MEDIADECK in the room with it — the case with the aerial that
// everything in that room talks to and that talks back to the studio deck.
//
// It is furniture, deliberately, and that makes it a physical fact of the room
// rather than a property of the show: it can be switched off, carried out, stolen,
// or left behind, and the programme then has cameras and no way home. That failure
// resolves through the path that already exists for a studio with dark cameras
// (tech difficulties, self-healing the moment it comes back) because from the
// viewer's side it is the same event and should not need a second explanation.
// Is there a case standing in this room, plugged in and switched on? The one test,
// shared by the two questions that ask it: can the signal get out of THIS room
// (_uplinkOk, below), and can the channel transmit at all (channelTransmitterLive).
// ⚠ THE POWER TEST HAS TO COME FROM THE ENVIRONMENT, NOT THE ROW. This read
// `f.is_powered !== 0`, and `furniture` has no such column — that lives on
// `media_cameras` and `security_devices`. So it was `undefined !== 0` on every
// furniture object in the game: always true, never once false, a power gate that
// had never been able to fail. Zone power is only ever held in the environment's
// own map, so `getZonePowerStatus` is the one way to ask.
//
// Only an explicit blackout kills it, matching the wired deck: a room whose power
// was never modelled reads 'unpowered' and still works, or every interior nobody
// wired would silently take a channel off air.
//
// TWO KINDS OF DECK SEND A FEED, AND THIS IS THE ONE TEST FOR BOTH. The portable
// case (`portable_mediadeck`) and the outside-broadcast deck wired into a ground's
// pressbox (`ob_deck`) do the same job: they take the picture out of a room that isn't
// the channel's studio. So the test is "a feed deck in this room, bound to THIS
// channel, switched on, in a room that hasn't lost its power". The binding is
// `uplink_channel` (or plain `channel_id`, which the dev panel writes too): KSAB-TV's
// case in a church basement doesn't carry KSAB5's game, and an OB deck patched to
// KSAB5 doesn't carry a cooking show.
//
// The power lookup goes through `_zonePower` so regress can black out one ground
// without booting the environment sim (`_test.setPowerLookup`). Nothing else sets it.
let _powerLookup = getZonePowerStatus;
const _zonePower = (zoneId) => _powerLookup(zoneId);
const _deckBinding = (fl) => fl?.uplink_channel || fl?.channel_id || null;
function _feedDeckLive(zoneId, channelId) {
  if (!zoneId || !channelId) return false;
  if (_zonePower(zoneId) === 'offline') return false;
  const furn = getZoneFurniture(zoneId) || [];
  return furn.some(f => {
    const fl = f?.flags;
    return !!fl && (fl.portable_mediadeck || fl.ob_deck) && !fl.deck_off && _deckBinding(fl) === channelId;
  });
}

// A stage in the channel's own building (Sound Stage B beside KSAB-TV's main floor) is cabled to the same
// gallery, so it's wired like the studio itself; only a room elsewhere needs a feed deck carried in.
function _sameBuilding(a, b) {
  const za = a && getZone(a), zb = b && getZone(b);
  return !!(za && zb && za.map_id && za.map_id === zb.map_id && za.map_id !== 'map_world');
}
function _uplinkOk(state, stageZoneId) {
  if (!stageZoneId || stageZoneId === state.studioZoneId) return true;   // wired, as ever
  if (_sameBuilding(stageZoneId, state.studioZoneId)) return true;
  return _feedDeckLive(stageZoneId, state.channelId);
}

// ── A GROUND'S PICTURE ───────────────────────────────────────────────────────
// A game is played whether or not anybody films it: the standings, the betting, the
// lights and `sports.game` all run off the clock. What KSAB5 gets is a picture, and
// a picture needs two things at the ground: a camera that works in one of the
// venue's `camera_zones`, and the OB deck in its `ob_zone_id` to send it to the
// studio. Either missing and viewers get the lost-picture card instead of the game.
//
// A script whose venue names no `ob_zone_id` has no ground to lose, so it's covered,
// as every sports broadcast was before the grounds were wired.
//
// SYNC AND QUERY-FREE. It runs on the broadcast tick for every channel with a viewer
// and on every look at the KSAB5 monitors, so it reads furniture from the zone cache
// and power from the environment's map, never the database.
//
// A camera is smashed when its `broadcast_camera` furniture (the row whose
// `flags.camera_id` names it) carries `flags.broken` or has no hp left; `media_cameras`
// rows that are unpowered or damaged are already out of `_camerasIn`.
const _furnSmashed = (f) => !!f?.flags?.broken || (f?.hp_max != null && f?.hp != null && f.hp <= 0);
function _groundCameraLive(zoneId) {
  if (!zoneId || _zonePower(zoneId) === 'offline') return false;
  const smashed = new Set();
  for (const f of getZoneFurniture(zoneId) || []) if (f?.flags?.camera_id && _furnSmashed(f)) smashed.add(f.flags.camera_id);
  return _camerasIn(zoneId).some(c => !smashed.has(c.id));
}
// { covered, cause }: cause is null, 'power' (the pressbox, or every camera position,
// is blacked out), 'deck' (no OB deck bound to the channel is running) or 'camera'.
function groundCoverage(script, channelId) {
  const site = script?.venue?.site;
  const ob = site?.ob_zone_id;
  if (!ob) return { covered: true, cause: null };
  if (_zonePower(ob) === 'offline') return { covered: false, cause: 'power' };
  if (!_feedDeckLive(ob, channelId)) return { covered: false, cause: 'deck' };
  const zones = Array.isArray(site.camera_zones) ? site.camera_zones : [];
  if (zones.some(_groundCameraLive)) return { covered: true, cause: null };
  if (zones.length && zones.every(z => _zonePower(z) === 'offline')) return { covered: false, cause: 'power' };
  return { covered: false, cause: 'camera' };
}

// The card KSAB5 puts up when a ground's picture goes: one line from the script's
// `lost_picture` pool, else a plain one naming the ground. Picked by slot, so every
// set showing the game shows the same line.
function _lostPictureLine(script) {
  const pool = script?.pools?.lost_picture;
  const venue = venueSaid(script) || 'the ground';
  if (Array.isArray(pool) && pool.length) {
    const line = pool[sportsHash(sportsSlotIndex(), 7) % pool.length];
    return sportsFill(line, { venue }).trim();
  }
  return sportsFill("We've lost the picture from {venue}. The game's still on, and we'll be back there as soon as we can.", { venue });
}

// One sports beat as it goes to air. The graph is walked either way, so the game stays
// on the clock and the picture comes back at the right moment. While the ground isn't
// covered, the first beat puts the card up and the ones after it only move the score
// bug, so the card isn't read out again every line.
//
// `item.relayedFrom` is the channel the game really comes from: the ch 7 relay airs
// KSAB5's item, and the OB decks are bound to KSAB5, so the relay checks KSAB5's feed
// and shows the same card.
function _sportsOnAir(state, item, r) {
  // A desk segment is performed: with the cast off the stage its lines don't go out (sequences.js).
  if (r?.graphic?.overlayType === 'desk') {
    if (!deskStaffed(r.graphic, (id) => world.npcs.get(id))) return { style: 'live_relay', key: `desk:${r.key}` };
    if (r.graphic.pack) {
      const env = getEnvironmentState();
      r = { ...r, graphic: withLive(r.graphic, { watching: _liveWatchers(state.channelId), weather: String(env.currentWeatherType || env.weatherType || 'still').replace(/_/g, ' '), tempC: Math.round(env.tempC ?? 0), hour: Math.floor((env.minutes ?? 0) / 60) }) };
    }
  }
  const bb = state.graphBlackboard || (state.graphBlackboard = {});
  const cov = groundCoverage(item?.sportsScript, item?.relayedFrom || state.channelId);
  if (cov.covered) { bb.pictureLost = null; bb.lostBug = null; return r; }
  if (!r) return r;   // a hold between lines: nothing new to put up
  // A new game while the picture's still down gets the card again: the last one
  // named the previous game's ground, and its score bug is the previous game's.
  if (bb.lostOn !== bb.activeBroadcastId) { bb.pictureLost = null; bb.lostBug = null; }
  if (r.scorebug) { bb.lostBug = r.scorebug; noteVenuePlay(r.scorebug); }
  const bug = r.scorebug || bb.lostBug || null;
  if (bb.pictureLost !== cov.cause) {
    bb.pictureLost = cov.cause;
    bb.lostOn = bb.activeBroadcastId;
    return {
      text: _lostPictureLine(item.sportsScript), key: `lost:${r.key}`, style: 'raw',
      ...(bug ? { scorebug: bug } : {}), ...(r.duration != null ? { duration: r.duration } : {}),
      programName: r.programName ?? null, lostPicture: cov.cause,
    };
  }
  // The card stays up. A beat with a score moves the bug; one without (the pregame)
  // is a keep-alive, which the tick reads as "on air, nothing new" (see the EBS's
  // note on a beat that repeats its key).
  if (bug) return { style: 'overlay', overlay: { overlayType: 'scorebug', ...bug }, key: `lost:${r.key}`, lostPicture: cov.cause };
  return { style: 'live_relay', key: `lost:${r.key}`, lostPicture: cov.cause };
}

// ── The feed monitors in master control ──────────────────────────────────────
// Furniture flagged `feed_monitors: <channel id>` shows one screen per ground that
// channel's sports rows name (a venue with an `ob_zone_id`): live, dark and why, or no
// game on. Read on examine, from RAM, through the same groundCoverage the air uses, so
// the monitor and the TV can't disagree.
const _DARK_WHY = {
  power: "dark. The power's out at the ground.",
  deck: "dark. The OB deck at the ground isn't sending.",
  camera: 'dark. No camera at the ground is working.',
};
function _feedMonitorLines(channelId) {
  const state = channelRuntime.get(channelId);
  if (!state) return [];
  const seen = new Set();
  const out = [];
  for (const it of state.playlist || []) {
    const script = it.sportsScript;
    const site = script?.venue?.site;
    if (it.playback_mode !== 'sports' || !site?.ob_zone_id || seen.has(site.ob_zone_id)) continue;
    seen.add(site.ob_zone_id);
    const name = script.venue.name || venueSaid(script) || 'A ground';
    if (!sportsAiring(script)) { out.push({ ground: name, status: 'no_game', line: `${name}: no game on.` }); continue; }
    const cov = groundCoverage(script, channelId);
    out.push(cov.covered
      ? { ground: name, status: 'live', line: `${name}: live. The game's on the screen.` }
      : { ground: name, status: 'dark', cause: cov.cause, line: `${name}: ${_DARK_WHY[cov.cause] || 'dark.'}` });
  }
  return out;
}
function _describeFeedMonitors(f) {
  const ch = f?.flags?.feed_monitors;
  if (!ch) return undefined;
  const rows = _feedMonitorLines(ch);
  if (!rows.length) return '<span class="text-dim">Every screen in the bank shows the same test card.</span>';
  return rows.map(r => `<span class="${r.status === 'live' ? 'text-green' : 'text-dim'}">${escapeHtml(r.line)}</span>`).join('\n');
}

function _camerasIn(zoneId) {
  const fixed = zoneCameras.get(zoneId) || [];
  const zone = zoneId && getZone(zoneId);
  if (!zone?.npcs?.size) return fixed;
  const out = fixed.slice();
  for (const npcId of zone.npcs) {
    const npc = world.npcs?.get(npcId);
    if (!npc?.flags?.camera_droid) continue;
    if (npc.hp != null && npc.hp <= 0) continue;           // a downed droid is a dead camera
    if (npc._ai?.dosedOut) continue;                       // ...as is one somebody has jammed
    out.push({
      id: `droid:${npc.id}`,
      direction: 'all',
      label: npc.flags.camera_label || _cameraLabel(npc.id, out.length),
      droid: true,
    });
  }
  return out;
}

// ── A CAMERA DIRECTION IS AN ORDER, AND A DROID IS THE THING THAT OBEYS IT ─────
//
// A bolted-down camera can only ever shoot the room it is screwed to, so a cut to
// a zone with no unit in it has always simply had no source: the shot does not
// exist and the graph moves on. That is still true of fixed units and it is the
// right answer for them.
//
// A droid is different, and this is the whole reason it is an NPC rather than a
// row: it is the physical manifestation of the direction. `CAM 3 FOLLOW to the
// pantry door` is not a rendering instruction, it is a machine being told to go to
// the pantry — so it goes, the room it leaves sees it leave, the room it enters
// sees it arrive, and the shot happens because there is now something there to
// take it. **Assuming it can follow.** No free unit, or no path, and the direction
// is one nobody could execute: the cut has no source exactly as before.
//
// Which unit: the one the script named, if that unit exists. `CAM 2 …` looks for
// the droid billed as Camera 2 before it takes anybody else, because a script that
// numbers its cameras is describing a crew and should get the crew it describes.
// How far a unit will follow a direction: far enough to cross a location, nowhere
// near far enough to leave one.
const MAX_DISPATCH_HOPS = 5;
const SHOT_VERB_RE = /CAM\s*[—-]\s*(\d+)\s*[—-]\s*([A-Z_]+)/;

function _shotOrder(label) {
  const m = SHOT_VERB_RE.exec(String(label || ''));
  return m ? { unit: m[1], verb: m[2].replace(/_/g, ' ').toLowerCase() } : { unit: null, verb: null };
}

// Every droid this channel currently has in the field, wherever it is standing.
function _channelDroids(state) {
  const out = [];
  const seen = new Set();
  for (const item of state.playlist || []) {
    for (const id of item.npcStaff || []) {
      if (seen.has(id)) continue;
      seen.add(id);
      const npc = world.npcs?.get(id);
      if (!npc?.flags?.camera_droid) continue;
      if (npc.hp != null && npc.hp <= 0) continue;
      if (npc._ai?.dosedOut) continue;
      out.push(npc);
    }
  }
  return out;
}

// Send a unit to the room the direction names. Returns true if one is there now.
function _dispatchDroid(zoneId, stageZoneId, label, state) {
  if (!zoneId || !getZone(zoneId)) return false;
  if (_camerasIn(zoneId).length) return true;          // something is already there
  const { unit } = _shotOrder(label);
  const droids = _channelDroids(state);
  if (!droids.length) return false;
  // The named unit first, then anybody standing on the stage, then anybody at all.
  const named = unit ? droids.find(d => String(d.flags?.camera_label || '').endsWith(String.fromCharCode(32) + unit)) : null;
  const pick = named || droids.find(d => d.zone_id === stageZoneId) || droids[0];
  if (!pick || pick.zone_id === zoneId) return !!pick;
  // ⚠ It has to be able to GET there. A direction to a room on the other side of a
  // locked door is a direction nobody could execute, and the honest answer to that
  // is the same as a dark camera: the shot does not exist.
  // ⚠ IT HAS TO BE ABLE TO GET THERE, AND GET THERE FROM A SHOT. The first cut of
  // this was just "is there a path", and the world is connected — so a direction to
  // a room across the city is technically followable and a unit sets off on a
  // twenty-minute walk to the Ascendant shrine in the middle of the programme. A
  // camera direction moves a camera around a LOCATION; anything further is a
  // direction nobody could execute, and gets the same honest answer as a dark
  // camera: the shot does not exist.
  const path = findPath(pick.zone_id, zoneId, pick);
  if (!path || path.length < 2 || path.length > MAX_DISPATCH_HOPS) return false;
  const from = pick.zone_id;
  if (!moveNpcToZone(pick.id, zoneId)) return false;
  _stageLine(from, `<span style="color:var(--text-dim);font-style:italic">${pick.name} pulls back off its mark and trundles out.</span>`);
  _stageLine(zoneId, `<span style="color:var(--text-dim);font-style:italic">${pick.name} rolls in, settles, and brings its head round to face the room.</span>`);
  return true;
}

// Put a line on the studio floor as a physical event in the room. Tagged so the
// studio-camera relay (`zone.broadcast`) doesn't pick the show's own performance
// back up and re-air it — the acting layer already delivers those lines to air by
// its own path. Untagged room events (players talking, things breaking) DO get
// relayed: that's the audience seam.
// A room event rendered for the game log, reduced to the line itself. The log pane
// is an innerHTML surface, so everything the room emits carries markup; a television
// is a `renderMarkup` surface, which escapes. Anything that crosses from the floor to
// the air has to shed the transport on the way — see the `zone.broadcast` relay.
// Entities are decoded because they were only ever an encoding of the character.
const _AIR_ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
function _plainAir(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;|&lt;|&gt;|&quot;|&#39;|&nbsp;/g, m => _AIR_ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();
}

function _stageLine(zoneId, message) {
  if (!zoneId || !message) return;
  sendToZone(zoneId, { type: 'output', message, _fromBroadcast: true });
}

// Assign the next camera in the zone's roster to a shot, round-robin per channel so
// a multi-camera studio visibly cuts between its units instead of parking on one.
function _pickCamera(zoneId, state) {
  const cams = _camerasIn(zoneId);
  if (!cams?.length) return null;
  const seq = state._camSeq = ((state._camSeq || 0) + 1);
  return cams[seq % cams.length];
}

// Default behaviour graph assigned to studio NPCs that don't yet have one:
// start -> CHECK_WORK -> (goToWork) -> GO_TO_WORK -> AT_WORK -> loop back to CHECK_WORK
//                      -> (haveLife) -> HAVE_LIFE -> loop back to CHECK_WORK
function makeDefaultStudioGraph(studioZoneId = null) {
  return {
    _start: 'n_start',
    nodes: {
      n_start:  { type: 'start',  next: 'n_check' },
      n_check:  { type: 'action', action_type: 'CHECK_WORK', goToWork: 'n_work', haveLife: 'n_life' },
      n_work:   { type: 'action', action_type: 'GO_TO_WORK', params: studioZoneId ? { zone_id: studioZoneId } : {}, next: 'n_atwork' },
      n_atwork: { type: 'action', action_type: 'AT_WORK',    next: 'n_check' },
      n_life:   { type: 'action', action_type: 'HAVE_LIFE',  next: 'n_check' },
    },
  };
}
// Backward-compat alias used where no specific studio zone is known yet
const DEFAULT_STUDIO_BEHAVIOUR_GRAPH = makeDefaultStudioGraph();

// The roaming talk-show guest's lifecycle graph. Unlike the resident cast (who just
// commute studio↔home), the guest LIVES OFF-WORLD between episodes in a hidden backstage
// zone, and each night: appears in a random unobserved zone (no players, no cams), walks
// to the studio to perform, then — once the show's over — slips out and vanishes back to
// backstage the moment nobody's watching. TALKSHOW_APPEAR / TALKSHOW_HIDE are engine AI
// actions (ai-behaviour.js) that do the teleport-in / walk-out-and-vanish; between them the
// stock GO_TO_WORK/AT_WORK move it onstage and hold it there for the broadcast.
function makeTalkshowGuestGraph(studioZoneId = null) {
  return {
    _start: 'g_start',
    nodes: {
      g_start:  { type: 'start', next: 'g_sched' },
      g_sched:  { type: 'condition', condition_type: 'IS_BROADCAST_SCHEDULED', ifTrue: 'g_appear', ifFalse: 'g_hide' },
      // On the clock: materialise (if still backstage), commute in, hold onstage.
      g_appear: { type: 'action', action_type: 'TALKSHOW_APPEAR', next: 'g_work' },
      g_work:   { type: 'action', action_type: 'GO_TO_WORK', params: studioZoneId ? { zone_id: studioZoneId } : {}, next: 'g_atwork' },
      g_atwork: { type: 'action', action_type: 'AT_WORK', next: 'g_wait' },
      g_wait:   { type: 'wait', seconds: 12, next: 'g_loop' },
      // Off the clock: walk out and disappear once unobserved.
      g_hide:   { type: 'action', action_type: 'TALKSHOW_HIDE', next: 'g_wait2' },
      g_wait2:  { type: 'wait', seconds: 12, next: 'g_loop' },
      g_loop:   { type: 'loop', next: 'g_start' },
    },
  };
}

// Neutral "off the payroll" graph: just live a random life, no studio commute.
// Used to un-stick an NPC that a scripted show wrongly routed to a studio.
function makeWanderGraph() {
  return {
    _start: 'n_start',
    nodes: {
      n_start: { type: 'start',  next: 'n_life' },
      n_life:  { type: 'action', action_type: 'HAVE_LIFE', next: 'n_loop' },
      n_loop:  { type: 'loop',   next: 'n_start' },
    },
  };
}

// graphicsCache.get(id) = { id, name, type, content }
// Loaded at startup and after any graphics CRUD operation.
const graphicsCache = new Map();
let _deskCast = null;   // who's cast in a show that's on air (sequences.js), read per NPC tick

// Per-channel broadcast log: the graceful-failure events the live runtime hits
// while airing — unknown/unparseable nodes, missing graphics/songs, node errors.
// In-memory ring (clears on restart, like the rest of the runtime), surfaced in
// the dev-panel broadcast debugger. This is the "channel's broadcast log" the
// graceful-failure contract writes to before moving on to the next node.
const broadcastLog = new Map(); // channelId -> [{ ts, level, msg, node }]
const BROADCAST_LOG_MAX = 120;
function logBroadcast(channelId, level, msg, node = null) {
  if (!channelId) return;
  const arr = broadcastLog.get(channelId) || [];
  arr.push({ ts: Date.now(), level, msg, node });
  while (arr.length > BROADCAST_LOG_MAX) arr.shift();
  broadcastLog.set(channelId, arr);
}

// Node types the graph walker knows how to run. Anything else is skipped on air.
const KNOWN_BROADCAST_NODES = new Set([
  'start', 'say', 'music', 'npc_action', 'ticker', 'npc_anchor', 'camera_cut', 'staging',
  'title_card', 'credits', 'overlay', 'show_overlay', 'clear_overlay',
  'tech_difficulties', 'event', 'wait', 'condition', 'loop', 'random',
  'set_flag', 'inject_news', 'break',
]);

// Static day-scan for the dev-panel broadcast debugger: walk every scheduled
// slot's graph and report anything that would make the runtime skip a node or
// drop to technical difficulties on air — missing graphics/songs/NPCs/zones,
// unknown/unparseable nodes — plus the channel-level gaps that black a channel
// out (no transmitter deck, no offline graphic). Read-only; also returns the
// live runtime broadcast log so authoring problems and on-air failures sit
// side by side. Returns null if the channel doesn't exist.
// ── Day-of-week slot masks ───────────────────────────────────────────────────
// A playlist row carries a 7-bit `days` mask (bit 0 = Mon … bit 6 = Sun, matching
// world_clock.day_of_week's 1=Mon..7=Sun). DAYS_ALL is the default, so a schedule
// authored once repeats every day exactly as it always did.
//
// There is ONE schedule, not a weekly mode and a daily mode: exceptions are extra
// rows over the top of the everyday grid. Where two rows both cover the current
// second, the MORE SPECIFIC one wins — fewest days set. That's what lets an author
// lay down a normal week and then drop a Thursday-only slot on 20:00 without
// touching, duplicating, or gapping the everyday row underneath it. `priority` is
// the manual escape hatch and outranks specificity; equal on both, the later
// start_time wins (the slot that most recently began).
const DAYS_ALL = 127;
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// ISO dayOfWeek (1=Mon…7=Sun) → 'Thursday'. The TV guide only ever lists ONE day,
// so it has to say which one out loud.
function _dayName(dayOfWeek) {
  const d = Number(dayOfWeek);
  return DAY_FULL[(Number.isFinite(d) && d >= 1 && d <= 7 ? d : 1) - 1];
}

function _dayMask(days) {
  const n = Number(days);
  // Anything unset/garbage/out-of-range reads as every day. A 0 mask would mean a
  // slot that can never air, which is never what an author meant — and would make
  // a bad write silently black out a channel.
  return Number.isFinite(n) && (n & DAYS_ALL) ? (n & DAYS_ALL) : DAYS_ALL;
}
function _dayBit(dayOfWeek) {
  const d = Number(dayOfWeek);
  return 1 << ((Number.isFinite(d) && d >= 1 && d <= 7 ? d : 1) - 1);
}
function _dayCount(mask) {
  let n = 0;
  for (let m = _dayMask(mask); m; m >>= 1) n += m & 1;
  return n;
}
// Human-readable mask, for the day-scan report and the dev panel: '' when it's
// every day (nothing worth saying), else 'Thu' / 'Mon,Wed,Fri' / 'Sat,Sun'.
function _dayLabel(mask) {
  const m = _dayMask(mask);
  if (m === DAYS_ALL) return '';
  return DAY_ABBR.filter((_, i) => m & (1 << i)).join(',');
}
function _slotAirsOn(item, dayOfWeek) {
  return !!(_dayMask(item?.days) & _dayBit(dayOfWeek));
}
// The one slot on air at `gameSecs` on `dayOfWeek`. Every daily-schedule read goes
// through here so the runner, the NPC shift checker, the "what's on now" panel and
// the viewer's TV guide can never disagree about which slot won.
// A slate item airs only where its sport has a game, and a `month_end` row only on Cup
// day. Both are read against TODAY's in-game day: every caller asks about today.
function _pickDailySlot(playlist, gameSecs, dayOfWeek) {
  let best = null;
  for (const i of playlist || []) {
    if (gameSecs < i.startTime || gameSecs >= i.startTime + i.duration) continue;
    if (!_slotAirsOn(i, dayOfWeek)) continue;
    if (i.calendar === 'month_end' && !isCupDay(slotDay(sportsSlotIndex()))) continue;
    if (i.slotType === 'sports_slate' && _slateOnAirSlot(i.sportsScript, _slotAtGameSecs(gameSecs), gameSecs) == null) continue;
    if (!best) { best = i; continue; }
    const pi = i.priority || 0, pb = best.priority || 0;
    if (pi !== pb) { if (pi > pb) best = i; continue; }
    const di = _dayCount(i.days), db = _dayCount(best.days);
    if (di !== db) { if (di < db) best = i; continue; }
    if (i.startTime > best.startTime) best = i;
  }
  return best;
}

// What a relay item carries: the source channel's own pick at the same moment, as a copy
// named for the relay ("Deadball · via KSAB5"). Sports seek by the shared clock,
// so the relay shows the same moment of the same game as the source. One hop only: a
// relay pointed at its own channel, or at a channel that is itself relaying, carries
// nothing, and nor does one whose source has nothing on; the channel shows its off-air
// card.
function _relayedItem(state, item, gameSecs, dayOfWeek) {
  const src = item?.sourceChannelId ? channelRuntime.get(item.sourceChannelId) : null;
  if (!src || src.channelId === state?.channelId) return null;
  const s = _pickDailySlot(src.playlist, gameSecs, dayOfWeek) || _slateMagazineItem(src.playlist, gameSecs, dayOfWeek);
  if (!s || s.slotType === 'relay') return null;
  return { ...s, broadcastName: `${s.broadcastName || src.name} · via ${src.name}`, relayedFrom: src.channelId };
}

// CALL TIME. How long before a slot opens its cast are already on the clock, expressed in
// REAL minutes and converted to in-game seconds at read time — because the walk is real
// (one tile per 15s AI tick) while the schedule is in-game (at timeScale 3 an in-game hour
// is twenty real minutes). Sized for the longest commute the cast actually make: a Solenne
// or Meridian apartment down to KSAB is 15–25 tiles, so ~6 real minutes of walking, and the
// margin covers a lift, a locked door and the odd detour to a bathroom.
const STAFF_CALL_LEAD_REAL_MIN = 12;
// How long a channel holds the "please stand by" card for a cast who never turned up
// before it gives the slot away to the fallback slate. REAL milliseconds, because the
// wait is one a viewer sits through. Sized off the call lead: the cast were due twelve
// real minutes before the slot opened, so five more minutes past airtime means the walk
// has had well over twice its budget and whatever went wrong is not traffic.
const NO_SHOW_GRACE_MS = 5 * 60 * 1000;
function _staffCallLeadGameSec() {
  const ts = getEnvironmentState()?.timeScale || 1;
  return STAFF_CALL_LEAD_REAL_MIN * 60 * (ts > 0 ? ts : 1);
}
// The slot this NPC is due on within its call window, if any — the run-up counterpart to
// _pickDailySlot. Wraps midnight, because a 06:00 breakfast show calls its couch at 05:00
// (or the previous evening at a fast clock) and yesterday's day-mask is the one that decides
// whether tomorrow's episode airs at all.
function _staffCallSlot(playlist, gameSecs, dayOfWeek, npcId) {
  const DAY = 86400;
  const lead = _staffCallLeadGameSec();
  for (const i of playlist || []) {
    if (!i.npcStaff?.includes(npcId)) continue;
    if (i.slotType === 'commercial_break') continue;
    // Distance forward to this slot's opening, wrapped into [0, DAY).
    const until = ((i.startTime - gameSecs) % DAY + DAY) % DAY;
    if (until === 0 || until > lead) continue;
    // The airing we're walking toward may be tomorrow's — mask against the day it opens on.
    const airsOn = (gameSecs + until >= DAY) ? (dayOfWeek + 1) % 7 : dayOfWeek;
    if (!_slotAirsOn(i, airsOn)) continue;
    return i;
  }
  return null;
}

// Is this playlist row PERFORMED — i.e. does it need bodies standing on the studio floor
// before it can go out? Deliberately the same test recalculateNpcSchedules uses to decide
// what to staff, so the scan can never disagree with the thing it's auditing.
function _isActedItem(channel, item) {
  return channel.channel_type === 'live'
    || !!item.acted
    || ['weather', 'talkshow', 'morning', 'gameshow'].includes(item.playback_mode);
}

// Where this item's cast are called to. Mirrors the staffing pass and the walker's
// `stageZoneId`: the shoot beats the channel studio, and null means the studio. Kept
// here so Channel Check asks about the room the cast are ACTUALLY sent to — without
// it, an acted show on location reports "this channel has no studio zone" and blames
// the transmitter for a programme that is filming perfectly well in a basement.
function _itemStageZone(channel, item) {
  return item.location_zone_id || channel.studio_zone_id || null;
}

function _itemNpcStaff(item) {
  let cond = item.conditions;
  if (typeof cond === 'string') { try { cond = JSON.parse(cond); } catch { cond = null; } }
  return Array.isArray(cond?.npc_staff) ? cond.npc_staff : [];
}

async function scanChannelDay(channelId) {
  const { rows: chRows } = await query('SELECT * FROM media_channels WHERE id=$1', [channelId]);
  if (!chRows.length) return null;
  const ch = chRows[0];
  const issues = [];
  const add = (severity, code, msg, extra = {}) => issues.push({ severity, code, msg, ...extra });

  // Channel-level: the transmitter (media deck). Without a powered one, dark.
  const chDeck = _channelDeck(channelId);
  if (!chDeck) add('error', 'no_transmitter', "No media deck (transmitter) linked — this channel can't broadcast; it stays dark.");
  else if (chDeck.zone_id) {
    const z = getZone(chDeck.zone_id);
    if (z && z.powerStatus === 'offline') add('warn', 'transmitter_unpowered', 'The media deck sits in a blacked-out zone — off air until power returns.');
  }
  if (!ch.offline_graphic_id) add('info', 'no_offline_graphic', 'No offline graphic set — off-air / technical difficulties will show plain stand-by text, not a graphic.');

  const { rows: items } = await query(
    `SELECT p.start_time, p.broadcast_id, p.days, p.conditions, b.name AS broadcast_name, b.playback_mode, b.broadcast_graph,
            b.talkshow_pools, b.gameshow_pools, b.sports_pools, b.acted, b.location_zone_id
       FROM media_channel_playlist p JOIN media_broadcasts b ON b.id=p.broadcast_id
      WHERE p.channel_id=$1 ORDER BY p.start_time`, [channelId]
  );
  let scanned = 0;
  for (const item of items) {
    // Day-restricted slots read as "'Fight Night' (Thu)" throughout the report, so a
    // problem in a once-a-week programme can't be mistaken for a problem in the
    // everyday slot it sits on top of.
    const dayTag = _dayLabel(item.days);
    const label = (item.broadcast_name || item.broadcast_id) + (dayTag ? ` (${dayTag})` : '');
    // AIRTIME vs SCHEDULE. An acted show carries its own @airtime gate (`airSlots`,
    // in 3-in-game-hour blocks) on top of the slot the playlist books it into. The two
    // are authored in different places and nothing used to compare them — so a show
    // booked at noon with `@airtime 6` sat on a permanent technical-difficulties slate:
    // its playlist slot came up, gameshowAiring()/talkshowAiring() said no, and the
    // runner fell through to a start-only stored graph with nothing after it. That is
    // silent, it looks like a transmitter fault, and it cost an evening to find once.
    for (const [mode, pools] of [['talkshow', item.talkshow_pools], ['gameshow', item.gameshow_pools], ['sports', item.sports_pools]]) {
      if (item.playback_mode !== mode) continue;
      let ps = pools;
      if (typeof ps === 'string') { try { ps = JSON.parse(ps); } catch { ps = null; } }
      const slots = ps?.airSlots;
      if (!Array.isArray(slots) || !slots.length) break;   // no @airtime ⇒ airs in whatever slot books it
      const rowSlot = Math.floor((item.start_time % 86400) / (86400 / SPORTS_GAMES_PER_DAY));
      if (slots.includes(rowSlot)) break;
      const hh = (s) => `${String(s * (24 / SPORTS_GAMES_PER_DAY)).padStart(2, '0')}:00`;
      add('error', 'airtime_slot_mismatch',
        `'${label}' is scheduled at ${hh(rowSlot)} (block ${rowSlot}) but its @airtime is block(s) ${slots.join(', ')} (${slots.map(hh).join(', ')}) — it can never air in this slot and the channel drops to technical difficulties. Move the slot or change @airtime.`,
        { broadcast: label });
    }
    // ── CAN THE CAST ACTUALLY GET THERE? ──────────────────────────────────────
    // Everything else in this scan checks the signal path — transmitter, graphics, songs,
    // camera zones. None of it checked the one failure that looks identical to a dead
    // transmitter from the sofa: the show is fine, and nobody turned up to be in it. Two
    // ways that happens, both silent until now. (1) An acted slot with no `npc_staff` at
    // all — nobody is ever on the clock for it, so nobody commutes and the channel holds a
    // stand-by card forever. (2) A staffed NPC with no walkable route from where they sleep
    // to the studio floor: GO_TO_WORK retries the same impossible hop every tick and warns
    // to the server log at most once an hour, which nothing in-game ever surfaces.
    if (_isActedItem(ch, item)) {
      const staff = _itemNpcStaff(item);
      if (!staff.length) {
        add('error', 'no_staff',
          `'${label}' is performed live but has no cast staffed on it — nobody is ever on shift for this slot, so nobody walks to the studio and the channel sits on a "please stand by" card. Run Recalculate Schedules; if that leaves it empty, the show's pools name no NPC.`,
          { broadcast: label });
      } else if (!_itemStageZone(ch, item)) {
        add('error', 'no_studio_zone',
          `'${label}' is performed live but this channel has no studio zone set — its cast have nowhere to be called to.`,
          { broadcast: label });
      } else {
        const studio = resolveLanding(_itemStageZone(ch, item));
        for (const npcId of staff) {
          const npc = world.npcs?.get(npcId);
          if (!npc) { add('warn', 'missing_npc', `'${label}': staffed NPC '${npcId}' doesn't exist.`, { broadcast: label }); continue; }
          // Where the commute STARTS. home_zone is the honest answer for resident cast;
          // the talk-show guest materialises near the studio from a hidden backstage, so
          // its backstage home is deliberately unroutable and must not be reported.
          const from = npc.home_zone;
          if (!from || from === studio || from === TALKSHOW_BACKSTAGE_ZONE) continue;
          if (!getZone(from)) { add('warn', 'staff_home_missing', `'${label}': ${npc.name || npcId} has home zone '${from}', which doesn't exist — they have nowhere to commute from.`, { broadcast: label }); continue; }
          const path = findPath(from, studio);
          if (!path || path.length < 2) {
            add('error', 'staff_unreachable',
              `'${label}': ${npc.name || npcId} can't walk from home ('${from}') to the studio ('${studio}') — no route. They will never arrive, and the slot will show a "please stand by" card until it gives up to the fallback slate.`,
              { broadcast: label });
          }
        }
      }
    }

    if (item.playback_mode === 'weather') { add('info', 'weather_live', `'${label}' is a weather forecast — assembled live, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'sports')  { add('info', 'sports_live',  `'${label}' is a sports broadcast — a fresh game is simulated each airing, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'news')    { add('info', 'news_live',    `'${label}' is a news broadcast — a fresh bulletin is assembled from the live news generator each airing, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'talkshow'){ add('info', 'talkshow_live', `'${label}' is a talk show — a fresh episode is assembled and acted live by the cast each night, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'morning') { add('info', 'morning_live', `'${label}' is a morning show — a fresh episode is assembled from the live world each day and acted by the hosts, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'sermon')  { add('info', 'sermon_live',  `'${label}' is a sermon — a fresh service is assembled from the live news feed each in-game day, not statically scannable.`, { broadcast: label }); continue; }
    if (item.playback_mode === 'gameshow'){ add('info', 'gameshow_live', `'${label}' is a game show — a fresh episode of lots is dealt from the live item catalog each day and played out on the studio floor, not statically scannable.`, { broadcast: label }); continue; }
    let graph = item.broadcast_graph;
    if (!graph) continue;
    if (typeof graph === 'string') { try { graph = JSON.parse(graph); } catch { add('error', 'bad_graph', `'${label}' has an unparseable broadcast graph.`, { broadcast: label }); continue; } }
    const norm = _normalizeBroadcastGraph(graph);
    if (!norm?._start || !norm.nodes?.[norm._start]) add('error', 'no_start', `'${label}' has no valid start node.`, { broadcast: label });
    scanned++;
    for (const [nid, node] of Object.entries(norm.nodes || {})) {
      const d = node.data || {};
      if (!KNOWN_BROADCAST_NODES.has(node.type)) { add('warn', 'unknown_node', `'${label}': unknown node type '${node.type}' will be skipped on air.`, { broadcast: label, node: nid }); continue; }
      const gid = (node.type === 'title_card' || node.type === 'overlay' || node.type === 'show_overlay') ? d.graphic_id : null;
      if (gid && !graphicsCache.has(gid)) add('warn', 'missing_graphic', `'${label}': graphic '${gid}' not found — the card will be skipped.`, { broadcast: label, node: nid });
      if (node.type === 'music' && d.song && !getSongDefByName(d.song) && !getSampleDefByName(d.song)) add('info', 'missing_song', `'${label}': song '${d.song}' not found — falls back to cue text or is skipped.`, { broadcast: label, node: nid });
      if (node.type === 'npc_anchor' && d.npc_id && !world.npcs?.has(d.npc_id)) add('warn', 'missing_npc', `'${label}': host NPC '${d.npc_id}' doesn't exist.`, { broadcast: label, node: nid });
      if (node.type === 'camera_cut' && d.zone_id && !getZone(d.zone_id)) add('warn', 'missing_zone', `'${label}': camera-cut zone '${d.zone_id}' doesn't exist.`, { broadcast: label, node: nid });
    }
  }

  return {
    channel: { id: ch.id, name: ch.name, number: ch.number },
    slots: items.length,
    scanned,
    counts: {
      error: issues.filter(i => i.severity === 'error').length,
      warn:  issues.filter(i => i.severity === 'warn').length,
      info:  issues.filter(i => i.severity === 'info').length,
    },
    issues,
    log: (broadcastLog.get(channelId) || []).slice(-60),
  };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function devOk(auth) {
  return auth && ['dev', 'admin', 'builder', 'designer'].includes(auth.role);
}

function broadcastDuration(bc) {
  // A film occupies its whole screening block, and this is the ONE mode whose
  // override_duration must not be believed: `@length` is the picture's REAL runtime
  // (150 minutes of somebody's evening), while a slot is measured in in-game seconds.
  // Taken literally it would reserve 2.5 in-game hours for a 2.5-real-hour feature,
  // which is only the same thing at timeScale 1. Checked before override_duration for
  // exactly that reason. See the film branch in getCurrentMessage.
  if (bc.playback_mode === 'film') return sportsSlotMs() / 1000;
  if (bc.override_duration) return bc.override_duration;
  // Weather graphs are assembled live from the forecast (not baked in the DB), so
  // there's nothing to measure here — give the slot a sane default airtime.
  if (bc.playback_mode === 'weather') return 120;
  // Sports runs one deterministic game per hour on the shared global clock, so a slot
  // reserves the full game window (a scheduled placement covers the whole hour). The
  // airing seeks into whatever game the clock says is on right now, regardless.
  if (bc.playback_mode === 'sports') return sportsSlotMs() / 1000;
  // News assembles a fresh bulletin from the live news generator each airing (nothing
  // baked in the DB to measure) — give the slot a sane default airtime.
  if (bc.playback_mode === 'news') return 180;
  // A talk show assembles a fresh episode each night and airs across its whole @airtime
  // block, so a slot reserves the full in-game 3-hour window (same as a sports slot).
  if (bc.playback_mode === 'talkshow') return sportsSlotMs() / 1000;
  // A morning show assembles today's episode from the live world (nothing baked to measure).
  // Its real airtime is whatever daily slot it sits in; this is only the unscheduled default.
  if (bc.playback_mode === 'morning') return 240;
  // A service is assembled live from the week's feed — nothing baked to measure.
  if (bc.playback_mode === 'sermon') return 900;
  // A game show plays out across its whole @airtime block, like the talk show — the
  // rounds are paced by the host's patter, not by a slot length baked in the DB.
  if (bc.playback_mode === 'gameshow') return sportsSlotMs() / 1000;
  if (bc.broadcast_graph) {
    const d = _vineDuration(bc.broadcast_graph, bc.message_interval || 5);
    if (d > 0) return d;
  }
  const count = Array.isArray(bc.messages) ? bc.messages.length : 0;
  return count * (bc.message_interval || 5);
}

function _vineDuration(graph, interval) {
  if (!graph?._start || !graph?.nodes) return 0;
  let total = 0, nodeId = graph._start;
  const seen = new Set();
  while (nodeId && !seen.has(nodeId)) {
    seen.add(nodeId);
    const node = graph.nodes[nodeId];
    if (!node) break;
    if (node.type === 'say' || node.type === 'ticker') total += interval;
    else if (node.type === 'wait') total += node.data?.seconds ?? node.data?.duration ?? 5;
    else if (node.type === 'credits') total += node.data?.duration ?? 10;
    else if (node.type === 'title_card') total += node.data?.theme ? Math.max(_themeDurationMs(node.data.theme) / 1000, node.data?.duration ?? 10) : (node.data?.duration ?? 10);
    else if (node.type === 'music') total += 8;
    nodeId = node.next ?? null;
  }
  return total;
}

// Styles whose text is raw markup (SVG / ASCII / credits card) — a device prefix glued
// on front corrupts the graphic (breaks the client's SVG sizing, prints a stray label).
const GRAPHIC_STYLES = new Set(['svg', 'ascii_art', 'credits']);

// Decide how a stored graphic renders from its actual CONTENT, not its `type`
// column (which is easy to mislabel in the editor / on import). Anything that
// opens with an <svg> tag is SVG; everything else is monospace ASCII art. Without
// this, an ASCII card saved as type 'svg' renders via innerHTML in a plain div —
// whitespace collapses and the box-art turns to mush — and an SVG saved as
// 'ascii' shows its raw markup as text. Sniffing the content sidesteps both.
function graphicStyle(graphic) {
  if (!graphic) return 'ascii_art';
  // Leading comments and an XML prolog don't count: an SVG that opens with a header
  // comment (the CPhL open does) is still SVG.
  const head = (graphic.content || '').replace(/^(?:\s*(?:<!--[\s\S]*?-->|<\?xml[\s\S]*?\?>))*/, '');
  return /^\s*<svg[\s>]/i.test(head) ? 'svg' : 'ascii_art';
}

function formatMessage(text, deviceType, zone, style) {
  if (!text) return null;
  if (GRAPHIC_STYLES.has(style)) return text; // pass graphic content through unprefixed
  switch (deviceType) {
    case 'radio':
      return `[Radio] ${text}`;
    case 'security_monitor': {
      const ts = new Date().toTimeString().slice(0, 8);
      const loc = zone ? zone.name : 'UNKNOWN';
      return `[FEED: ${loc}] ${ts} · ${text}`;
    }
    default:
      return text;
  }
}

// ── Channel runtime loader ───────────────────────────────────────────────────

// The raw slot rows mediaDeckSyncTick aligns decks against, per channel id, in
// start_time order. Kept apart from channelRuntime on purpose: the deck tick has
// always read EVERY channel (disabled ones too) and a slot with no
// duration_override as 300 game-seconds, where the runtime playlist keeps only
// enabled channels and falls back to the broadcast's natural length. Rebuilt by
// loadChannelRuntimes, which every media_channel_playlist writer calls, so the
// tick reads RAM instead of selecting the playlist every 30s.
let _deckSyncSlots = new Map();   // channelId -> [{ broadcast_id, start_time, duration }]

// Every sports script in the broadcast library, parsed, for the readers that need
// one when nothing is on the air (anySportsScript, getSports, getSportsTeams).
// Loaded on first use and dropped by loadChannelRuntimes, which every dev-API
// write to media_broadcasts already calls. `gen` stops a load that was in flight
// across a drop from storing what it read before the write.
let _sportsLibrary = null;        // [sports_pools objects] once loaded
let _sportsLibraryGen = 0;
async function sportsLibrary() {
  if (_sportsLibrary) return _sportsLibrary;
  const gen = _sportsLibraryGen;
  const rows = await packedRows('broadcast_sports',
    `SELECT sports_pools FROM media_broadcasts WHERE playback_mode='sports' AND sports_pools IS NOT NULL`,
  ).catch(() => null);
  if (!rows) return [];   // a failed read is not cached, so the next caller retries
  const scripts = [];
  for (const row of rows) {
    let sp = row.sports_pools;
    if (typeof sp === 'string') { try { sp = JSON.parse(sp || '{}'); } catch { sp = null; } }
    if (sp && typeof sp === 'object') scripts.push(sp);
  }
  if (gen === _sportsLibraryGen) _sportsLibrary = scripts;
  return scripts;
}

// The runtime items for a playlist row that isn't one broadcast in one slot.
//
// A SPORTS SLATE (`slot_type` 'sports_slate') lists its broadcasts in
// `conditions.broadcasts` and airs whichever of them has a game in the current slot, by
// the daily slate (sportsSlateForDay). It becomes one item per broadcast, all over the
// row's hours; each carries its script marked `_slate`, so sportsAiring and
// _pickDailySlot let it on only in its own sport's slots. KSAB5 carries every game with
// one such row.
//
// A RELAY (`slot_type` 'relay') has no programme of its own. It airs whatever
// `source_channel_id` is showing at the time (getCurrentMessage resolves it), so a
// simulcast is one row and needs no knowledge of what's on the other channel.
//
// Either can carry `conditions.calendar: 'month_end'`, which airs it only on the last day
// of the in-game month (Cup day).
function _scheduleRowItems(item, cond, slateBroadcasts) {
  const base = {
    slotType: item.slot_type,
    startTime: item.start_time,
    duration: item.duration_override || 86400 - item.start_time,
    days: _dayMask(item.days),
    priority: item.priority || 0,
    calendar: cond?.calendar || null,
    npcStaff: [], messages: [], fallbackMessages: [], message_interval: 5,
    broadcastGraph: null, passDuration: null, locationZoneId: null, filmRuntime: null, filmRunStart: null,
  };
  if (item.slot_type === 'relay') {
    return [{ ...base, id: item.id, broadcastId: null, broadcastName: null, playback_mode: null, sourceChannelId: item.source_channel_id || null }];
  }
  const out = [];
  for (const bid of Array.isArray(cond?.broadcasts) ? cond.broadcasts : []) {
    const b = slateBroadcasts.get(bid);
    let pools = b?.sports_pools;
    if (typeof pools === 'string') { try { pools = JSON.parse(pools); } catch { pools = null; } }
    if (!pools?.teams) { console.warn(`[broadcast] slate row ${item.id}: ${bid} isn't a sports broadcast with clubs`); continue; }
    const fb = b.fallback_messages;
    out.push({
      ...base, id: `${item.id}:${bid}`, broadcastId: bid, broadcastName: b.name || null,
      playback_mode: 'sports', sportsScript: { ...pools, _slate: true },
      fallbackMessages: Array.isArray(fb) ? fb : (fb ? JSON.parse(fb) : []),
    });
  }
  return out;
}

async function loadChannelRuntimes() {
  // Drop the sports library first: the caller has just written media_broadcasts.
  _sportsLibrary = null;
  _sportsLibraryGen++;
  try {
    const { rows: channels } = await query(
      `SELECT c.*, b.messages AS idle_messages, b.message_interval AS idle_interval,
              t.id AS theme_id, t.name AS theme_name, t.preset AS theme_preset,
              t.bg_color, t.border_color, t.text_color, t.header_color,
              t.accent_color, t.live_color, t.ticker_color, t.scanlines
         FROM media_channels c
         LEFT JOIN media_broadcasts b ON b.id = c.idle_broadcast_id
         LEFT JOIN media_themes t ON t.id = c.theme_id
        WHERE c.enabled = 1 ORDER BY c.number`
    );
    const playlist = await packedRows('broadcast_playlist',
      `SELECT p.*, b.name AS broadcast_name, b.playback_mode, b.messages, b.message_interval, b.override_duration, b.loop, b.broadcast_graph, b.fallback_messages, b.weather_pools, b.sports_pools, b.news_pools, b.talkshow_pools, b.morning_pools, b.gameshow_pools, b.sermon_pools, b.location_zone_id, b.acted
         FROM media_channel_playlist p
         LEFT JOIN media_broadcasts b ON b.id = p.broadcast_id
        ORDER BY p.channel_id, p.start_time`
    );
    const { rows: cams } = await query(
      'SELECT id, zone_id, streaming_channel_id FROM media_cameras WHERE is_streaming = 1 AND is_powered = 1'
    );
    const { rows: allCams } = await query(
      'SELECT id, zone_id, direction, is_powered, is_damaged, flags FROM media_cameras ORDER BY zone_id, id'
    );
    cameraZoneStatus.clear();
    zoneCameras.clear();
    for (const cam of allCams) {
      const working = !!cam.is_powered && !cam.is_damaged;
      if (working) cameraZoneStatus.set(cam.zone_id, true);
      else if (!cameraZoneStatus.has(cam.zone_id)) cameraZoneStatus.set(cam.zone_id, false);
      if (!working) continue;
      const list = zoneCameras.get(cam.zone_id) || [];
      // A fixed camera may be NAMED by content (`flags.camera_label`), exactly as a
      // camera droid already is in _camerasIn. Without it the only name a bolted-down
      // unit can have is one derived from its id, so 'Camera 2' has to be smuggled
      // into the primary key — which is how the studio builder does it and is not
      // something a hand-authored camera should have to imitate.
      const cflags = (cam.flags && typeof cam.flags === 'object') ? cam.flags : {};
      list.push({ id: cam.id, direction: cam.direction || 'all', label: cflags.camera_label || _cameraLabel(cam.id, list.length) });
      zoneCameras.set(cam.zone_id, list);
    }
    // An ad is a BROADCAST, not a list of lines: its graph is what carries the title
    // card, the jingle riding that card, and each line's own hold. Loading only
    // `messages` (as this did) threw all of that away the moment the ad aired in a
    // break — the logo card never came up at all, and every line got a flat 5s.
    const { rows: allCommercials } = await query(
      `SELECT id, messages, message_interval, broadcast_graph, override_duration
         FROM media_broadcasts WHERE category = 'advertisement'`
    );
    const commercialMap = new Map();
    for (const ad of allCommercials) {
      const messages = Array.isArray(ad.messages) ? ad.messages : (ad.messages ? JSON.parse(ad.messages) : []);
      const interval = ad.message_interval || 5;
      let graph = ad.broadcast_graph;
      if (typeof graph === 'string') { try { graph = JSON.parse(graph); } catch { graph = null; } }
      graph = (graph && typeof graph === 'object') ? _normalizeBroadcastGraph(graph) : null;
      if (graph && !graph.nodes?.[graph._start]) graph = null;
      if (graph) {
        // _normalizeBroadcastGraph strips _broadcastId, so stamp it after. An ad is
        // pre-recorded film: _adBreak keeps it out of the live-acted path, so a break
        // on a live channel never demands a host on the studio floor to run it.
        graph._broadcastId = `commercial:${ad.id}`;
        graph._adBreak = true;
      }
      // Runtime the rotation paces off — the ad's real on-air length, title-card holds
      // included, so the next ad starts when this one actually finishes.
      const graphSec = graph ? (ad.override_duration || _graphDurationSec(graph)) : 0;
      commercialMap.set(ad.id, {
        id: ad.id,
        messages,
        message_interval: interval,
        graph,
        durationSec: graphSec > 0 ? graphSec : messages.length * interval,
      });
    }

    const cameraByChannel = new Map();
    for (const cam of cams) {
      if (cam.streaming_channel_id) cameraByChannel.set(cam.streaming_channel_id, cam);
    }

    // Each channel's transmitter (media deck): where it physically sits, so the
    // tick can check its zone still has power. No deck → the channel can't transmit.
    //
    // The portable decks come back on the same read, keyed the same way. A case in a
    // church basement is bound to a channel by `uplink_channel` (or plain `channel_id`
    // — the dev panel writes both), and it is a transmitter in its own right, not only
    // a relay for a location shoot. See channelTransmitterLive.
    const { rows: deckRows } = await query(
      `SELECT COALESCE(flags->>'uplink_channel', flags->>'channel_id') AS channel_id, zone_id,
              (flags->>'portable_mediadeck'='true') AS portable
         FROM furniture
        WHERE flags->>'media_deck'='true' OR flags->>'portable_mediadeck'='true'`
    );
    const deckZoneByChannel = new Map();
    const portableZonesByChannel = new Map();
    for (const d of deckRows) {
      if (!d.channel_id) continue;
      if (d.portable) {
        if (!portableZonesByChannel.has(d.channel_id)) portableZonesByChannel.set(d.channel_id, []);
        portableZonesByChannel.get(d.channel_id).push(d.zone_id);
      } else if (!deckZoneByChannel.has(d.channel_id)) {
        deckZoneByChannel.set(d.channel_id, d.zone_id);
      }
    }

    // A SPORTS SLATE row names its broadcasts in `conditions.broadcasts` rather than in
    // broadcast_id, so the join above brought none of them. One read for every slate
    // row on every channel.
    const condOf = (item) => {
      if (item.conditions && typeof item.conditions === 'object') return item.conditions;
      try { return item.conditions ? JSON.parse(item.conditions) : {}; } catch { return {}; }
    };
    const slateIds = [...new Set(playlist.filter((p) => p.slot_type === 'sports_slate')
      .flatMap((p) => (Array.isArray(condOf(p).broadcasts) ? condOf(p).broadcasts : [])))];
    const slateBroadcasts = new Map();
    if (slateIds.length) {
      const rows = await packedRows('broadcast_slate',
        `SELECT id, name, sports_pools, fallback_messages FROM media_broadcasts WHERE id = ANY($1) AND playback_mode = 'sports'`, [slateIds]);
      for (const b of rows) slateBroadcasts.set(b.id, b);
    }

    const playlistByChannel = new Map();
    const deckSyncSlots = new Map();
    for (const item of playlist) {
      if (item.slot_type === 'sports_slate' || item.slot_type === 'relay') {
        if (!playlistByChannel.has(item.channel_id)) playlistByChannel.set(item.channel_id, []);
        for (const it of _scheduleRowItems(item, condOf(item), slateBroadcasts)) playlistByChannel.get(item.channel_id).push(it);
        continue;
      }
      // Same as the query this replaced: COALESCE(duration_override, 300).
      if (!deckSyncSlots.has(item.channel_id)) deckSyncSlots.set(item.channel_id, []);
      deckSyncSlots.get(item.channel_id).push({
        broadcast_id: item.broadcast_id,
        start_time: item.start_time,
        duration: item.duration_override ?? 300,
      });
      if (!playlistByChannel.has(item.channel_id)) playlistByChannel.set(item.channel_id, []);
      const naturalDur = broadcastDuration(item);
      const dur = item.duration_override || naturalDur;
      let broadcastGraph = item.broadcast_graph;
      if (broadcastGraph && typeof broadcastGraph === 'object') {
        broadcastGraph = _normalizeBroadcastGraph(broadcastGraph);
      } else if (typeof broadcastGraph === 'string') {
        try { broadcastGraph = _normalizeBroadcastGraph(JSON.parse(broadcastGraph)); } catch { broadcastGraph = null; }
      } else {
        broadcastGraph = null;
      }
      broadcastGraph = _withReel(broadcastGraph, item.broadcast_id);
      // _normalizeBroadcastGraph strips _broadcastId, so it's stamped after, as everywhere else. Without it
      // the blackboard never knew which show was on, and every film crashed at its first change of scene.
      if (broadcastGraph) broadcastGraph._broadcastId = item.broadcast_id;
      // The stage travels with the GRAPH, stamped once here rather than threaded
      // through ten tick call sites. It is a property of the programme, not of the
      // tick: a show shot in a church basement is shot there every time it airs.
      if (broadcastGraph && item.location_zone_id) broadcastGraph._locationZone = item.location_zone_id;
      // `acted` is the per-programme answer to a question `channel_type` could only
      // answer per CHANNEL. Stamping `_requireHost` is the whole integration: the
      // walker's `liveActed` already reads it, so the presence gate, the in-room
      // lines, the camera-idle fall-through and the stand-by card all come along
      // without one of them learning the column exists.
      if (broadcastGraph && item.acted) broadcastGraph._requireHost = true;
      const cond = typeof item.conditions === 'object' ? item.conditions : (item.conditions ? JSON.parse(item.conditions) : {});
      let weatherScript = item.weather_pools;
      if (typeof weatherScript === 'string') { try { weatherScript = JSON.parse(weatherScript); } catch { weatherScript = null; } }
      let sportsScript = item.sports_pools;
      if (typeof sportsScript === 'string') { try { sportsScript = JSON.parse(sportsScript); } catch { sportsScript = null; } }
      let newsScript = item.news_pools;
      if (typeof newsScript === 'string') { try { newsScript = JSON.parse(newsScript); } catch { newsScript = null; } }
      let talkshowScript = item.talkshow_pools;
      if (typeof talkshowScript === 'string') { try { talkshowScript = JSON.parse(talkshowScript); } catch { talkshowScript = null; } }
      let morningScript = item.morning_pools;
      if (typeof morningScript === 'string') { try { morningScript = JSON.parse(morningScript); } catch { morningScript = null; } }
      let sermonScript = item.sermon_pools;
      if (typeof sermonScript === 'string') { try { sermonScript = JSON.parse(sermonScript); } catch { sermonScript = null; } }
      let gameshowScript = item.gameshow_pools;
      if (typeof gameshowScript === 'string') { try { gameshowScript = JSON.parse(gameshowScript); } catch { gameshowScript = null; } }
      playlistByChannel.get(item.channel_id).push({
        id: item.id,
        broadcastId: item.broadcast_id,
        broadcastName: item.broadcast_name || null,
        slotType: item.slot_type || 'broadcast',
        startTime: item.start_time,
        duration: dur,
        // Which weekdays this slot airs, and the manual tiebreak — see _pickDailySlot.
        days: _dayMask(item.days),
        priority: item.priority || 0,
        playback_mode: item.playback_mode,
        // A film's REAL runtime (@length). Not a slot length — it's how the runner knows
        // the picture has finished before its reserved blocks have.
        filmRuntime: item.playback_mode === 'film' ? (item.override_duration || null) : null,
        // Where THIS showing began, stamped on every row of the run by ensureFilmSlots.
        filmRunStart: Number.isFinite(cond?.film_run_start) ? cond.film_run_start : null,
        weatherPools: weatherScript?.pools || null,
        weatherHost: weatherScript?.host || null,
        weatherTitle: weatherScript?.title || null,
        sportsScript: sportsScript || null,
        newsScript: newsScript || null,
        talkshowScript: talkshowScript || null,
        morningScript: morningScript || null,
        gameshowScript: gameshowScript || null,
        sermonScript: sermonScript || null,
        messages: Array.isArray(item.messages) ? item.messages : (item.messages ? JSON.parse(item.messages) : []),
        message_interval: item.message_interval || 5,
        loop: item.loop,
        broadcastGraph,
        passDuration: broadcastGraph ? naturalDur : null,
        fallbackMessages: Array.isArray(item.fallback_messages) ? item.fallback_messages : (item.fallback_messages ? JSON.parse(item.fallback_messages) : []),
        npcStaff: Array.isArray(cond?.npc_staff) ? cond.npc_staff : [],
        // ON LOCATION. Null for almost everything, and null means 'the channel studio',
        // so nothing that already works has to know this field exists.
        locationZoneId: item.location_zone_id || null,
      });
    }

    _deckSyncSlots = deckSyncSlots;
    channelRuntime.clear();
    studioZoneIndex.clear();
    deckInputChannels.clear();
    for (const ch of channels) {
      if (Number(ch.number) === 0) deckInputChannels.add(ch.id);
      if (ch.studio_zone_id) studioZoneIndex.set(ch.studio_zone_id, ch.id);
      const pl = playlistByChannel.get(ch.id) || [];
      // Studio staffing only applies to LIVE channels, WEATHER forecasts, TALK SHOWS,
      // MORNING SHOWS and GAME SHOWS (all acted on-stage and presence-gated). A scripted
      // show's npc_anchor nodes are speaker attribution, not a cue for the NPC to appear
      // on-stage — so the AI schedule/studio lookups must never see them as staff.
      // Talk-show, morning-show and game-show items carry their own cast regardless of
      // the channel's declared type.
      //
      // ⚠ So does a LOCATION SHOOT (`locationZoneId`), and for a different reason: it is
      // filmed in a real room by a real crew, which is a fact about the production rather
      // than about who broadcasts it. Kept in step with the identical rule in
      // `recalculateNpcSchedules` — if these two ever disagree, the schedule dispatches a
      // cast the runtime then refuses to believe in.
      const ACTED_MODES = new Set(['weather', 'talkshow', 'morning', 'gameshow']);
      for (const it of pl) {
        if (ch.channel_type === 'live' || it.locationZoneId) continue;
        if (!ACTED_MODES.has(it.playback_mode)) it.npcStaff = [];
      }
      const totalDuration = pl.length
        ? Math.max(...pl.map(i => i.startTime + i.duration))
        : 0;
      const idleMsgs = ch.idle_messages ? (Array.isArray(ch.idle_messages) ? ch.idle_messages : JSON.parse(ch.idle_messages)) : [];
      const commercialPool = ch.commercial_pool ? (Array.isArray(ch.commercial_pool) ? ch.commercial_pool : JSON.parse(ch.commercial_pool)) : [];
      channelRuntime.set(ch.id, {
        channelId: ch.id,
        name: ch.name,
        stationName: ch.station_name || ch.name,
        number: ch.number,
        channelType: ch.channel_type,
        newsCategories: Array.isArray(ch.news_categories) ? ch.news_categories : (ch.news_categories ? JSON.parse(ch.news_categories) : []),
        playlist: pl,
        totalDuration,
        idleBroadcast: idleMsgs.length ? { messages: idleMsgs, message_interval: ch.idle_interval || 5 } : null,
        camera: cameraByChannel.get(ch.id) || null,
        // There is one way to schedule a channel: the seven-day grid, where
        // start_time is seconds from in-game midnight and `days` is the 7-bit mask
        // saying which days a slot airs. The old 'loop' mode (start_time as an
        // offset into an endlessly repeating reel) is gone — the column survives
        // only so the schema stays additive.
        scheduleMode: 'daily',
        studioZoneId: ch.studio_zone_id || null,
        deckZoneId: deckZoneByChannel.get(ch.id) || null,
        portableDeckZones: portableZonesByChannel.get(ch.id) || [],
        offlineGraphicId: ch.offline_graphic_id || null,
        commercialPool,
        commercialBroadcasts: commercialPool.map(id => commercialMap.get(id)).filter(Boolean),
        loopOriginMs: Date.now(),
        lastMsgKey: '',
        wasActive: false,
        currentFallbackMessages: [],
        graphBlackboard: { currentNode: null, waitUntil: null, npcAnchor: null, npcAnchorId: null, activeBroadcastId: null, hostAbsent: false, absentDetectedAt: null, techDiffMode: false, standbyCardUp: false, airedAny: false },
        theme: ch.theme_id ? {
          id: ch.theme_id,
          name: ch.theme_name,
          preset: ch.theme_preset,
          bg_color: ch.bg_color,
          border_color: ch.border_color,
          text_color: ch.text_color,
          header_color: ch.header_color,
          accent_color: ch.accent_color,
          live_color: ch.live_color,
          ticker_color: ch.ticker_color,
          scanlines: ch.scanlines,
        } : null,
      });
      newsQueue.set(ch.id, []);
    }
  } catch (err) {
    console.error('[broadcast] loadChannelRuntimes error:', err.message);
  }
}

async function loadGraphicsCache() {
  try {
    const rows = await packedRows('media_graphics', 'SELECT id, name, type, content FROM media_graphics');
    graphicsCache.clear();
    for (const row of rows) graphicsCache.set(row.id, row);
    _deskCast = null;
  } catch (err) {
    console.error('[broadcast] loadGraphicsCache error:', err.message);
  }
}

async function loadZoneTunings() {
  try {
    const { rows } = await query(
      `SELECT f.id, f.zone_id, f.flags,
              c.id AS channel_id
         FROM furniture f
         JOIN media_channels c ON c.number = (f.flags->>'tuned_channel')::int
        WHERE f.flags->>'tuned_channel' IS NOT NULL
          AND c.enabled = 1`
    );
    zoneTunings.clear();
    furnitureChannelIndex.clear();
    for (const row of rows) {
      if (!row.zone_id || !row.channel_id) continue;
      const flags = typeof row.flags === 'object' ? row.flags : JSON.parse(row.flags || '{}');
      const deviceType = flags.broadcast_device_type || flags['broadcast_device_type'] || 'tv';
      if (!zoneTunings.has(row.zone_id)) zoneTunings.set(row.zone_id, new Map());
      zoneTunings.get(row.zone_id).set(row.channel_id, deviceType);
      furnitureChannelIndex.set(row.id, { zoneId: row.zone_id, channelId: row.channel_id, deviceType,
        skin: flags.tv_skin || 'crt',
        dialFrequency: typeof flags.tv_dial_freq === 'number' ? flags.tv_dial_freq : (parseFloat(flags.tuned_channel) || 0) });
    }
  } catch (err) {
    console.error('[broadcast] loadZoneTunings error:', err.message);
  }
}

// ── Current message computation ──────────────────────────────────────────────

function getScriptedMessage(messages, messageInterval, elapsedSec) {
  if (!messages || !messages.length) return null;
  const idx = Math.floor(elapsedSec / (messageInterval || 5));
  if (idx >= messages.length) return null;
  const m = messages[idx];
  return { text: typeof m === 'string' ? m : m.text, idx };
}

// ── Live delivery: an impaired actor doesn't read the script ────────────────
// Every line is still ATTEMPTED live. What comes out of the actor's mouth is
// another matter. This reads the performer's actual physical state — the dose on
// their AI blackboard (plugins/npc-drugs) and any drink in them — and degrades the
// delivery accordingly, in the Paul Masson register: not just slurring, but losing
// the thread, repeating a word, asking for the line back, going off-script. The
// script is what they meant to say; this is what aired.
//
// ⚠ THIS FILE NEVER KNOWS WHICH DRUG ANYONE TOOK, and that is the whole design.
// npc-drugs already classifies every substance in the game down to a handful of
// STATES (`sedated`→loose, `stimulant`→wired, deliriant→paranoid, and so on), so
// delivery is written against the STATE and never against a drug name. The payoff
// is that giving an anchor a habit is pure content — set `flags.drug_habit` to any
// drug in the catalogue, or `flags.booze_habit` to a drink — and their airtime
// changes to match, with nothing in this file edited. A drug added tomorrow airs
// in a voice that was written before it existed.
//
// A state's VOICE is a row in `_DELIVERY` below, not a branch: how much they slur,
// how badly they stall, how likely the line is to die before its own full stop,
// and its own pools of fumbles, off-script asides and collapses. Adding a state is
// a row. Giving one NPC their own words for a state they are already in is
// authoring (`flags.delivery_lines`, see `_voiceLines`) — no code either way.

// The generic voice: what an unclassed impairment sounds like. Every field is
// present here so a partial row above can't silently fall back to sharp.
const _DELIVERY_DEFAULT = {
  level: 0.4,
  slur: 0.5,       // ×p — how far the consonants go
  stall: 1,        // ×base — repeating a word while the next one arrives
  trip: 1,         // ×base — tripping over the start of a clause
  derail: 1,       // ×base — the line not surviving to its own full stop
  drift: 0,        // chance of an unfilled pause mid-line
  fumbles: [
    'uh...', 'that is...', 'well...', 'hold on...', 'no, wait...', "let's... let's go again...",
  ],
  offscript: [
    "...what's that? What does that even mean?",
    "...I'm not saying that. Give me the other one.",
    "...are we rolling? Are we still rolling?",
    "...no. No, that's not... start me again.",
    "...I can't read this. Who wrote this?",
  ],
  collapse: [
    'stares into the lens for a long moment and says nothing at all.',
    'opens their mouth, thinks better of it, and just breathes.',
    "has lost the script. It's on the floor. So, increasingly, are they.",
    "gestures at something off-camera and doesn't finish the gesture.",
  ],
};

// One row per state npc-drugs can put someone in. `level` is what that state is
// worth on the 0→1 scale when nothing else is doing more damage; the transform
// weights are what make two actors at the SAME level still sound like they are on
// different things — a wired anchor talks over himself at speed and never slurs a
// syllable, a loose one slurs everything and keeps losing the end of the sentence.
const _DELIVERY = {
  // Drink, and the depressant family that reads like it.
  drunk: {
    level: 0.5, slur: 1.15, stall: 1.3, trip: 1.1, derail: 1, drift: 0.1,
    fumbles: ['sorry...', 'hold on, hold on...', "wait, I've... I've got it...", 'no, that... that was my fault...'],
    offscript: [
      "...is there water? Somebody get me a water.",
      "...I've done this show for nine years. Nine years.",
      "...you know what, that's a stupid sentence and I didn't write it.",
      "...how long have we got? How long?",
    ],
    collapse: [
      'sways once, finds the desk with both hands, and rides it out.',
      'starts the line, loses it entirely, and laughs at nothing for a while.',
      'looks at the lens like it asked them something personal.',
    ],
  },
  // A depressant dose proper: glassy and candid rather than merry.
  loose: {
    level: 0.65, slur: 1.2, stall: 1.2, trip: 1, derail: 1.2, drift: 0.16,
    fumbles: ['...sorry...', 'nnh...', "what... what's the...", 'hang on...'],
    offscript: [
      "...I don't think anyone's watching this. Are they? Genuinely.",
      "...say the rest of it for me. Just say it.",
      "...that's not true, by the way. None of that is true.",
      "...I'm going to sit down. I'm sitting down.",
    ],
    collapse: [
      'has gone somewhere behind their own eyes and taken the line with them.',
      'nods slowly at a question nobody asked.',
      'is still smiling. Nothing else about them is happening.',
    ],
  },
  // Stimulants. The tell is SPEED, not slurring: they are ahead of the script and
  // cannot stop editing it live, so `slur` is deliberately zero.
  wired: {
    level: 0.4, slur: 0, stall: 1.4, trip: 1.3, derail: 0.7, drift: 0,
    fumbles: ['...right...', '...no no no...', '...listen...', '...and here it is...', '...which, fine...'],
    offscript: [
      "...cut that. Cut it, I'll go again, I'll go again from the top.",
      "...why is this so slow? Why is any of this so slow?",
      "...I can do this better. Watch. Watch me do it better.",
      "...next one. Give me the next one.",
    ],
    collapse: [
      'talks straight through the line, past it, and out the other side into nothing.',
      "is saying something at considerable speed. None of it is the script.",
      'has stopped, entirely, mid-word, and is looking at their own hand.',
    ],
  },
  // Deliriants. The line breaks because they keep checking the room.
  paranoid: {
    level: 0.8, slur: 0.3, stall: 1.1, trip: 1.4, derail: 1.4, drift: 0.12,
    fumbles: ['...who said that...', '...hold on...', '...did you hear...', '...no, stop...'],
    offscript: [
      "...who's behind that camera? Who is that?",
      "...take it off. Take the light off me.",
      "...that isn't what the card said a second ago.",
      "...somebody's changed this. Somebody has been in here.",
    ],
    collapse: [
      "stares past the lens at something over the crew, and won't be talked round.",
      'backs off the mark, watching the corner of the room.',
      'stops dead and asks the studio, quietly, whether they can hear it too.',
    ],
  },
  // Cannabis. Nothing is wrong; everything just takes longer.
  mellow: {
    level: 0.45, slur: 0.6, stall: 0.9, trip: 0.8, derail: 0.9, drift: 0.4,
    fumbles: ['...uh...', '...hm, okay...', '...right, yeah...', '...so...'],
    offscript: [
      "...sorry, what was the question.",
      "...that's a great line, actually. Whoever wrote that.",
      "...hold on, I want to do that one again properly.",
      "...where was I. Genuinely, where was I.",
    ],
    collapse: [
      'loses the thread completely and seems entirely at peace about it.',
      'looks at the autocue for a while, pleasantly, without reading it.',
      'starts a sentence, thinks better of it, and just enjoys the lights.',
    ],
  },
  // Psychedelics. Delighted, and reading a different document.
  tripping: {
    level: 0.7, slur: 0.4, stall: 1, trip: 1.2, derail: 1.3, drift: 0.3,
    fumbles: ['...oh...', '...wait, look...', '...that is...', '...hah...'],
    offscript: [
      "...has that always been there? The red one. Has that always been there.",
      "...you should see what the letters are doing.",
      "...I love everyone in this room. I want that on the record.",
      "...it doesn't mean anything, does it. None of the words mean anything.",
    ],
    collapse: [
      'is watching the studio lights with an expression of open, uncomplicated joy.',
      'has forgotten the lens, the desk, the show, and appears much happier for it.',
      'reaches out to touch something in the air about a foot from their face.',
    ],
  },
  // Dissociatives. A bad connection: the words arrive, late, from a long way off.
  dissociated: {
    level: 0.75, slur: 0.5, stall: 1.5, trip: 0.7, derail: 1.2, drift: 0.5,
    fumbles: ['...', '......', '...uh...'],
    offscript: [
      "...say it again.",
      "...I heard that. I heard it a second ago.",
      "...whose voice is that.",
      "...I'm going to need a moment.",
    ],
    collapse: [
      'is looking directly at the camera from somewhere a very long way behind their own face.',
      'holds still for so long the gallery cuts away, and comes back to find them exactly as they were.',
      'answers a question from about four seconds ago.',
    ],
  },
  // The mean drunk. The problem is not the diction, it is what they are saying.
  belligerent: {
    level: 0.6, slur: 0.7, stall: 1, trip: 1.1, derail: 1.3, drift: 0,
    fumbles: ['...no...', "...don't...", '...I said...', '...you know what...'],
    offscript: [
      "...who wrote this? No, genuinely. Which one of you.",
      "...I'm not reading that. Put something else up.",
      "...say that to me off air. Say it off air.",
      "...you want to try doing this? Come and do it.",
    ],
    collapse: [
      "isn't saying the line. They're looking at the crew, and waiting.",
      'throws the cards. It takes some time for them all to land.',
      'walks off the mark mid-sentence to have a word with somebody off-camera.',
    ],
  },
  // The comedown. Not high any more, and it shows.
  comedown: {
    level: 0.35, slur: 0.5, stall: 1.2, trip: 0.9, derail: 0.6, drift: 0.25,
    fumbles: ['...', 'sorry...', 'uh...'],
    offscript: [
      "...can we take five. I need five.",
      "...I'm fine. Keep going, I'm fine.",
      "...just read it off me, I'll do the rest.",
    ],
    collapse: [
      'closes their eyes for a beat too long, and the beat keeps going.',
      "rubs their face with both hands and doesn't come back up for a while.",
      "is awake. That's as far as it goes.",
    ],
  },
};

// Nootropics and the like — sharper than sober, so no degradation at all. The row
// exists so `lucid` resolves to something rather than falling to the generic voice
// and mangling the delivery of a man who is, if anything, reading it better.
_DELIVERY.lucid = { ..._DELIVERY_DEFAULT, level: 0, slur: 0, stall: 0, trip: 0, derail: 0, drift: 0 };

// A DELIRIANT bolting is its own thing and never reaches a line at all — the panic
// IS the performance. It resolves through the same `out` path as a blackout.
_DELIVERY.flee = {
  ..._DELIVERY.paranoid, level: 1,
  collapse: [
    'is off the mark and out of shot before anyone can stop them.',
    'looks at the door for slightly too long, and then goes through it.',
    'abandons the desk mid-sentence. The chair is still turning.',
  ],
};

// 0 (sharp) → 1 (unbroadcastable). `out` is its own case — they can't perform at
// all. `state` names the voice this take is read in: a `_DELIVERY` row.
function _actorImpairment(npcId) {
  const npc = npcId && world.npcs?.get(npcId);
  if (!npc) return { level: 0, out: false, state: null };
  const dose = npc._ai?.dose;
  // Drink is a meter; a dose is a state. Take whichever is doing more damage — and
  // the STATE follows the damage, so an anchor who is both wired and three drinks
  // in reads in whichever voice is actually winning, rather than whichever one
  // this function happened to test for first.
  let level = 0, state = null;
  const bid = (lvl, name) => { if (lvl > level) { level = lvl; state = name; } };

  const drink = Math.max(0, Math.min(1, (npc.intoxication || 0) / 100));
  if (drink > 0) bid(drink, 'drunk');

  if (dose) {
    if (dose.flee) return { level: 1, out: true, state: 'flee' };
    // Every state npc-drugs can set, read off the table rather than a branch, so a
    // state added there needs a `_DELIVERY` row here and nothing else.
    for (const name of ['wired', 'paranoid', 'mellow', 'tripping', 'dissociated', 'lucid']) {
      if (dose[name] && _DELIVERY[name]) bid(_DELIVERY[name].level, name);
    }
    // HOW MANY, not just whether. Every other state is one dose and one voice, but a
    // drink is a thing you go back to, and npc-drugs now counts the pours (`doses`)
    // rather than treating one glass and five as the same evening. One is MERRY —
    // that is the `drunk` row, which until now was unreachable for an NPC because
    // nothing ever wrote `intoxication` to one. Two is glassy and candid. Past that
    // it keeps climbing, and it climbs in whichever sedated voice this person has:
    // a mean drunk stays belligerent at four pours rather than being quietly
    // reclassified as maudlin because the number got bigger.
    if (dose.loose || dose.belligerent) {
      const pours = Math.max(1, dose.doses || 1);
      const st = dose.belligerent ? 'belligerent' : (pours <= 1 ? 'drunk' : 'loose');
      bid(Math.min(0.9, _DELIVERY[st].level + 0.07 * Math.max(0, pours - 2)), st);
    }
    // Blacked out outranks everything else in them.
    if (dose.out) return { level: 1, out: true, state: state || 'loose' };
  } else if (npc._ai?.comedown) {
    bid(_DELIVERY.comedown.level, 'comedown');
  }

  return { level, out: false, state };
}

// The style sheet for one take. An unknown or absent state reads in the generic
// voice, which is exactly what shipped before states existed.
function _deliveryStyle(state) {
  return { ..._DELIVERY_DEFAULT, ...(_DELIVERY[state] || null) };
}

/**
 * The words for one pool, for one actor, in one state.
 *
 * Authoring seam: an NPC may carry their own lines in `flags.delivery_lines`,
 * keyed by state, with `any` as the catch-all —
 *
 *   "delivery_lines": {
 *     "drunk": { "offscript": ["...Marguerite. Marguerite, are you watching this."] },
 *     "any":   { "fumbles":   ["— hah —"] }
 *   }
 *
 * Authored lines REPLACE the state's pool rather than joining it: a host given
 * four of their own drunk asides should be heard saying those four, not those four
 * diluted by the house set. Anything not authored still falls through to the state
 * pool, so one bespoke line for one state is a legitimate amount to write.
 */
function _voiceLines(style, pool, npc, state) {
  const authored = npc?.flags?.delivery_lines;
  const own = authored && ((authored[state] && authored[state][pool]) || (authored.any && authored.any[pool]));
  if (Array.isArray(own) && own.length) return own;
  return style[pool] || [];
}

function _pickVoice(style, pool, npc, state) {
  const lines = _voiceLines(style, pool, npc, state);
  return lines.length ? lines[Math.floor(Math.random() * lines.length)] : '';
}

// Consonants going soft. Scaled, and applied per-occurrence rather than to the
// whole line, so the same level reads differently take to take. Deliberately a
// handful of small rules rather than one heavy one: a line where EVERY sibilant
// has gone reads as a cartoon, and a line where two have gone reads as somebody
// who has had a drink.
function _slurLine(text, amount) {
  if (amount <= 0) return text;
  const a = Math.min(0.85, amount);
  return String(text)
    .replace(/s(?![sh])/g, (m) => (Math.random() < a * 0.5 ? 'sh' : m))
    .replace(/ing\b/g, (m) => (Math.random() < a * 0.45 ? "in'" : m))
    .replace(/\band\b/g, (m) => (Math.random() < a * 0.4 ? "an'" : m))
    .replace(/\bof\b/g, (m) => (Math.random() < a * 0.3 ? "'v" : m))
    // A vowel held a beat too long while the rest of the word is found.
    .replace(/([a-z]{3,}?)([aeiou])([a-z])/g, (m, pre, v, post) =>
      (Math.random() < a * 0.15 ? `${pre}${v}${v}${post}` : m));
}

// Mangle a line for airtime. Deterministic in shape (always visibly degraded above
// the floor) but randomised in detail so repeat viewings differ. `state` picks the
// voice; `npc` is the live row, consulted only for authored lines.
function _garbleLine(text, level, state = null, npc = null, opts = null) {
  if (!text || level < 0.3) return text;
  const style = _deliveryStyle(state);
  // An inert row (`lucid`: sharper than sober) is a state, not an impairment, and
  // must come back verbatim. Without this the no-op guard at the bottom — which
  // exists so a real impairment can never air clean — would put an ellipsis into
  // the delivery of somebody who is, if anything, reading it better than usual.
  if (!style.stall && !style.trip && !style.derail && !style.drift && !style.slur) return text;
  const p = Math.min(1, (level - 0.3) / 0.6);   // 0 at the floor, 1 at wrecked
  let words = String(text).split(' ');

  // Repeat a word — the drunk's stall while the next one arrives.
  if (Math.random() < (0.35 + p * 0.5) * style.stall && words.length > 2) {
    const i = 1 + Math.floor(Math.random() * (words.length - 1));
    words.splice(i, 0, words[i]);
  }
  // Trip over the start of a clause.
  if (Math.random() < (0.25 + p * 0.5) * style.trip && words.length > 3) {
    const i = 1 + Math.floor(Math.random() * (words.length - 2));
    const fumble = _pickVoice(style, 'fumbles', npc, state);
    if (fumble) words.splice(i, 0, fumble);
  }
  // A pause nobody fills — for the states where the problem is TIME rather than
  // the mouth. Never at the very end, where it reads as the line simply stopping.
  if (style.drift && Math.random() < style.drift * (0.5 + p) && words.length > 4) {
    const i = 2 + Math.floor(Math.random() * (words.length - 3));
    words.splice(i, 0, '...');
  }
  let out = words.join(' ');
  // Consonants go soft — how far depends on what they are on.
  out = _slurLine(out, p * 0.5 * style.slur);
  // Deep enough in, the line doesn't survive to its own full stop. The aside is
  // appended AFTER the slur pass, deliberately: what they fall back on when the
  // script goes is the one thing they can still say clearly.
  // `noDerail` — a line that is ALREADY off script cannot be derailed off it. Cutting
  // a tangent beat short to append "...I can't read this. Who wrote this?" throws away
  // the authored line (the entire point of the tangent) and swaps it for a generic
  // aside, which on a four-beat run means hearing the same aside three times. The
  // slur and the stall still apply: he is no less drunk for having gone off book.
  if (!opts?.noDerail && p > 0.55 && Math.random() < p * 0.7 * style.derail) {
    const aside = _pickVoice(style, 'offscript', npc, state);
    if (aside) {
      const cut = out.split(' ');
      out = cut.slice(0, Math.max(2, Math.floor(cut.length * (0.4 + Math.random() * 0.3)))).join(' ')
          + ' ' + aside;
    }
  }
  // Never silently a no-op once we're past the floor.
  if (out === text) out = text.replace(/\s/, ' ... ');
  return out;
}

// ── Losing the thread ─────────────────────────────────────────────────────────
//
// The garbler works one line at a time, so the worst it can do is mangle a
// sentence and cut to a one-line aside. A tangent is the other failure: the script
// is abandoned for a run of lines and somebody has to fetch him back. See
// tangents.js for the pools and the authoring seam; this half is the plumbing —
// who is standing there to be the co-host, when it fires, and how often.

// Rare enough to be an event. Scaled by how far gone they are, so a man at the
// floor of impairment almost never wanders and a wrecked one wanders often.
const TANGENT_CHANCE = 0.16;
// ⚠ THIS FLOOR MUST SIT AT OR BELOW THE LOWEST TANGENT-CAPABLE `_DELIVERY` LEVEL.
// It was 0.45, which is above `wired` (0.4) and `comedown` (0.35) — so a stimulant
// host had a tangent voice written for him and could never once reach it, and the
// failure is invisible: nothing errors, the man simply never wanders. Regress now
// asserts every state with a pool can actually clear this.
const TANGENT_FLOOR  = 0.35;          // below this level, the thread holds
const TANGENT_COOLDOWN_MS = 100 * 1000;

// The other person on the studio floor — the cast of THIS programme, minus the man
// currently talking, minus anyone who isn't actually standing there. A co-host who
// walked off set does not get to interject from the car park.
function _tangentCohosts(graph, studioZoneId, hostId) {
  const ids = _graphCastIds(graph);
  if (!ids?.size || !studioZoneId) return [];
  const present = getZone(studioZoneId)?.npcs;
  if (!present?.size) return [];
  const out = [];
  for (const id of ids) {
    if (id === hostId || !present.has(id)) continue;
    const npc = world.npcs?.get(id);
    if (npc && !(npc.hp != null && npc.hp <= 0)) out.push(npc);
  }
  return out;
}

// An actor's ON-AIR BILLING, from the graph that is airing him. A crew member the
// programme bills as 'PRODUCER' is still an ordinary named NPC everywhere else in
// the world; the stage name lives on the graph, never on the row. Cached per graph.
function _anchorDisplayFor(graph, npcId) {
  if (!graph?.nodes || !npcId) return null;
  let map = graph._anchorDisplays;
  if (!map) {
    map = graph._anchorDisplays = new Map();
    for (const node of Object.values(graph.nodes)) {
      const d = node?.type === 'npc_anchor' ? node.data : null;
      if (d?.npc_id && d.display && !map.has(d.npc_id)) map.set(d.npc_id, d.display);
    }
  }
  return map.get(npcId) || null;
}

function _maybeStartTangent(bb, graph, state, imp, nowMs) {
  if (!canTangent(imp.state) || imp.level < TANGENT_FLOOR) return;
  if (bb.tangent || nowMs < (bb.tangentCooldownUntil || 0)) return;
  if (Math.random() >= TANGENT_CHANCE * imp.level) return;
  const host = world.npcs?.get(bb.npcAnchorId);
  if (!host) return;
  const tangent = buildTangent({
    host, cohosts: _tangentCohosts(graph, state.studioZoneId, bb.npcAnchorId), state: imp.state,
  });
  if (tangent) bb.tangent = tangent;
}

// A performer too far gone to deliver anything — the take dies on the studio floor.
// WHICH way it dies is the state's business: a blackout, a bolt for the door and a
// man quietly watching the lights are three different pieces of television.
function _collapseLine(state = null, npc = null) {
  const style = _deliveryStyle(state);
  return _pickVoice(style, 'collapse', npc, state) || _DELIVERY_DEFAULT.collapse[0];
}

function buildCameraSnapshot(zoneId) {
  const zone = getZone(zoneId);
  if (!zone) return null;
  const players = getZonePlayers(zoneId);
  const npcs = getZoneNpcs(zoneId);
  const enemies = getZoneEnemies(zoneId);
  const parts = [zone.description ? zone.description.split('.')[0] + '.' : zone.name];
  const visible = [
    ...players.map(p => p.handle),
    ...npcs.map(n => n.name),
    ...enemies.map(e => e.name),
  ];
  if (visible.length) parts.push(`Visible: ${visible.join(', ')}.`);
  return parts.join(' ');
}

// On-air length of one pass of a NORMALIZED graph, in seconds: the walker's own holds
// (_graphLapSec). Ads are linear chains; a branch is followed down its 'next' port only.
function _graphDurationSec(graph) { return _graphLapSec(graph); }

// One ad's runtime — its graph's measured length, or (no graph) lines × interval.
function _adDurationSec(ad) {
  if (ad?.durationSec > 0) return ad.durationSec;
  return (ad?.messages?.length || 0) * (ad?.message_interval || 5);
}

// Which ad in the pool is on at `posSec` into the pool, and how far into that ad we
// are. Deterministic, so every TV in the world is watching the same ad at the same
// second — the old round-robin counters drifted per channel.
function _adAt(ads, posSec) {
  let t = 0;
  for (let i = 0; i < ads.length * 4; i++) {
    const ad = ads[i % ads.length];
    const dur = _adDurationSec(ad);
    if (dur <= 0) continue;
    if (posSec < t + dur) return { ad, offset: posSec - t };
    t += dur;
  }
  return null;
}

// Air one beat of `ad` at `offset` seconds into it. A graph ad plays as authored —
// title card, jingle, per-line holds — by ticking its own graph, seeking to `offset`
// so a viewer who tunes in mid-ad lands where the ad actually is. `pass` distinguishes
// one airing from the next so the blackboard resets and the ad restarts from its card.
function _airAd(ad, offset, pass, state, nowMs) {
  if (ad.graph && state?.channelId) {
    const graph = ad.graph;
    const id = `commercial:${ad.id}:${pass}`;
    if (graph._broadcastId !== id) graph._broadcastId = id;
    return tickBroadcastGraph(state.channelId, graph, state, nowMs, offset);
  }
  if (!ad.messages?.length) return null;
  const result = getScriptedMessage(ad.messages, ad.message_interval || 5, offset);
  return result ? { text: result.text, key: `commercial:${ad.id}:${result.idx}` } : null;
}

// A commercial break: walk the pool on the wall clock.
function _playCommercial(state, nowMs) {
  const ads = state.commercialBroadcasts || [];
  if (!ads.length) return null;
  const poolSec = ads.reduce((s, ad) => s + _adDurationSec(ad), 0);
  if (poolSec <= 0) return null;
  const nowSec = nowMs / 1000;
  const at = _adAt(ads, nowSec % poolSec);
  if (!at) return null;
  return _airAd(at.ad, at.offset, Math.floor(nowSec / poolSec), state, nowMs);
}

// Walk a commercial pool back-to-back starting `tail` seconds into the pool,
// wrapping around as needed. Shared by the flat-list and VINE-graph loop-fill
// paths below — the caller is responsible for only invoking this while still
// inside the slot's own window, so an ad is simply cut off (never restarted)
// the moment the slot ends and the outer scheduler moves to what's next.
// `state`/`nowMs` are optional: without them a graph ad falls back to its flat
// lines rather than airing nothing.
function _fillCommercialTail(tail, ads, state = null, nowMs = 0) {
  if (!ads.length) return null;
  const at = _adAt(ads, tail);
  if (!at) return null;
  return _airAd(at.ad, at.offset, 0, state, nowMs);
}

// Shared item.loop=1 gate: once a full pass of `graph` (one-pass length `passDur`)
// wouldn't fit again before the slot ends, park the graph — resetting its blackboard
// so it restarts from the top next time this slot airs, rather than resuming mid-pass
// — and hand back a commercial-tail message. Returns undefined when not gated, meaning
// the caller should proceed and tick the graph as normal.
function _loopFillOrNull(state, item, graph, segElapsed, passDur, nowMs = 0) {
  if (!item.loop || !(passDur > 0)) return undefined;
  const passesAvailable = Math.max(1, Math.floor(item.duration / passDur));
  const showWindow = passesAvailable * passDur;
  if (segElapsed < showWindow) return undefined;
  const bb = state.graphBlackboard;
  if (bb && bb.activeBroadcastId === graph._broadcastId) {
    bb.currentNode = null;
    bb.waitUntil = null;
    bb.activeBroadcastId = null;
  }
  // The show's graph is parked, so its blackboard is free for the ad's own graph to
  // use — the tail plays real commercials, cards and all.
  return _fillCommercialTail(segElapsed - showWindow, state.commercialBroadcasts || [], state, nowMs);
}

// item.loop=1 flat-message slot: repeat the show to fill its slot, but only
// repeat a pass that will actually finish before the slot ends — the leftover
// tail plays commercials (cut off cleanly when the slot's own end arrives).
function _fillLoopSlot(item, segElapsed, ads) {
  const cycleDur = item.messages.length * (item.message_interval || 5);
  if (cycleDur <= 0) return null;
  if (!item.loop) {
    const result = getScriptedMessage(item.messages, item.message_interval, segElapsed);
    return result ? { text: result.text, key: `${item.broadcastId}:${result.idx}`, programName: item.broadcastName || null } : null;
  }
  const passesAvailable = Math.max(1, Math.floor(item.duration / cycleDur));
  const showWindow = passesAvailable * cycleDur;    // time budget for full passes only
  if (segElapsed < showWindow) {
    const result = getScriptedMessage(item.messages, item.message_interval, segElapsed % cycleDur);
    return result ? { text: result.text, key: `${item.broadcastId}:${result.idx}`, programName: item.broadcastName || null } : null;
  }
  const filled = _fillCommercialTail(segElapsed - showWindow, ads);
  return filled ? { ...filled, programName: item.broadcastName || null } : null;
}

// ── Weather broadcasts ────────────────────────────────────────────────────────
// A weather broadcast (playback_mode 'weather') stores line pools instead of a
// baked graph. Each airing we read the live 7-day forecast and assemble a fresh
// VINE graph: the weathercaster greets, covers today, walks the week, warns on
// severe days, signs off — one random line per matching pool, {tokens} filled
// from the forecast. The assembled graph is cached on the playlist item and
// re-rolled only when the forecast's lead day advances (the date is folded into
// the graph's _broadcastId so the walker's blackboard resets cleanly).
// Spec: docs/bsm-format.md#weather-broadcasts-type-weather.

const WX_SEVERE = 0.45;                                    // matches the forecast panel's ⚠ band
const WX_WET = new Set(['rain', 'sleet', 'snow', 'thunderstorm', 'blizzard', 'storm']);
const WX_TEMP_BANDS = [                                    // first band whose ceiling the temp is under
  ['frigid', -10], ['cold', 3], ['cool', 12], ['mild', 20], ['warm', 28], ['hot', 36], ['scorching', Infinity],
];
const WX_DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function wxTempBand(t)  { return (WX_TEMP_BANDS.find(([, max]) => t < max) || WX_TEMP_BANDS[6])[0]; }
function wxWindBand(k)  { if (k == null) return null; return k < 6 ? 'calm' : k < 20 ? 'breezy' : k < 39 ? 'windy' : k < 62 ? 'strong' : 'gale'; }
function wxWindLabel(k) { return { calm: 'Calm', breezy: 'Breezy', windy: 'Windy', strong: 'Strong', gale: 'Gale' }[wxWindBand(k)] || ''; }
function wxHumidBand(h) { if (h == null) return null; return h < 35 ? 'dry' : h <= 65 ? 'comfortable' : h <= 85 ? 'humid' : 'oppressive'; }

// A scheduled hero event outranks every ordinary severity read: whatever the
// temperature and wind say, the story of an acid day is the acid. The pool
// suffix comes off the forecast row (weather plugin's `present` block), so a
// future hero event needs new `.bsm` pools and nothing else here.
const WX_EVENT_POOL = { acid_rain: 'acid', ion_storm: 'ion' };

// A hero day is reported as itself: `sky.acid` / `sky.ion` rather than the
// ordinary weather type sitting underneath it, and it is ALWAYS severe enough to
// earn a warning regardless of what temperature and wind alone would score.
function wxSkyPool(d) { return (d.heroEvent && WX_EVENT_POOL[d.heroEvent]) || d.weatherType; }
function wxIsSevere(d) { return !!(d.heroEvent && WX_EVENT_POOL[d.heroEvent]) || (d.severity ?? 0) >= WX_SEVERE; }

function wxSevereChannel(d) {
  if (d.heroEvent && WX_EVENT_POOL[d.heroEvent]) return WX_EVENT_POOL[d.heroEvent];
  if (d.weatherType === 'blizzard') return 'blizzard';
  if (d.weatherType === 'thunderstorm' || d.weatherType === 'storm') return 'storm';
  if (d.tempC <= -12) return 'cold';
  if (d.tempC >= 38) return 'heat';
  if ((d.windKph ?? 0) >= 62) return 'wind';
  return 'generic';
}
function wxDayLabel(i, date) {
  if (i === 0) return 'today';
  if (i === 1) return 'tomorrow';
  try { return WX_DOW[new Date(`${date}T00:00:00Z`).getUTCDay()]; } catch { return `day ${i}`; }
}
function wxLeadKey(i) { return i === 1 ? 'tomorrow' : i <= 4 ? 'midweek' : i <= 6 ? 'weekend' : 'next'; }
// ⚠ The small hours are NIGHT, and the `h < 5` arm is the whole reason this reads as a
// ladder instead of one chained ternary. Without it midnight-to-05:00 falls past the
// morning test into `afternoon`, so a 2am airing opened on "Afternoon, survivors" and
// `intro.night` — a pool written as the graveyard edition — could only ever reach air
// between 21:00 and 23:59.
function wxTimeOfDayKey(env) {
  const h = env.hour ?? 12;
  if (h < 5) return 'night';
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
}
function wxTrendKey(fc) {
  const first = fc[0].tempC, last = fc[fc.length - 1].tempC;
  const severeAhead = fc.slice(1).some(f => (f.severity ?? 0) >= WX_SEVERE);
  if (severeAhead && last <= first) return 'deteriorating';
  if (WX_WET.has(fc[0].weatherType) && !WX_WET.has(fc[fc.length - 1].weatherType)) return 'clearing';
  if (last - first >= 5) return 'warming';
  if (first - last >= 5) return 'cooling';
  if (severeAhead) return 'deteriorating';
  return 'steady';
}
// One report speaks the same pool several times over — `ahead.midweek` covers three days,
// and a `sky.<type>` pool covers however many days of the week share that sky — so a
// uniform pick has a presenter saying an identical sentence twice in a row. `used` is a
// per-assembly set of the lines this report has already spoken; a pool prefers one it
// hasn't, and falls back to the whole pool once the report has been through them all.
function wxPick(pools, used, ...keys) {
  for (const k of keys) {
    const arr = pools[k];
    if (!Array.isArray(arr) || !arr.length) continue;
    const fresh = used ? arr.filter(l => !used.has(l)) : arr;
    const from = fresh.length ? fresh : arr;
    const line = from[Math.floor(Math.random() * from.length)];
    used?.add(line);
    return line;
  }
  return null;
}
// A handover and the thing it hands to are ONE spoken line. `today.lead` and `ahead.*`
// are lead-in fragments naming when ("Right now, out there", "Come Thursday") and a
// `sky.*` line is the clause that hangs off one, so the runner welds them instead of
// emitting a transition and then a sentence — which is a presenter reading a chyron and
// then reading the slide. With no lead the clause stands alone unchanged, which is both
// the degraded path and how a thin file still airs.
// ⚠ The clause's first letter is lowered so it reads as a continuation, which means a
// `sky.*` line must never open on the word "I" — everything else in this file opens on a
// noun phrase naming the sky, which is what makes the rule safe. An all-caps opener
// (DOOMCAST, WX-9) and a leading {token} are both left alone.
function wxJoinLead(lead, clause) {
  if (!lead) return clause;
  if (!clause) return lead;
  const head = lead.replace(/[\s.,;:!?]+$/, '');
  const tail = /^[A-Z][^A-Z]/.test(clause) ? clause[0].toLowerCase() + clause.slice(1) : clause;
  return `${head}, ${tail}`;
}
function wxFill(line, tok, unknown) {
  return line.replace(/\{(\w+)\}/g, (_, k) => {
    if (tok[k] !== undefined && tok[k] !== null) return String(tok[k]);
    unknown.add(k);
    return '';
  });
}
function wxTokens(day, i, week, env) {
  return {
    weather: (day.weatherType || '').replace(/_/g, ' '),
    temp: Math.round(day.tempC),
    feels: i === 0 && env.feelsLikeC != null ? Math.round(env.feelsLikeC) : Math.round(day.tempC),
    wind: day.windKph ?? 0,
    windLabel: wxWindLabel(day.windKph),
    humidity: day.humidityPct ?? '',
    precip: Math.round((day.precipChance ?? 0) * 100),
    day: wxDayLabel(i, day.date),
    date: (day.date || '').slice(5),
    hiTemp: week.hi, loTemp: week.lo, season: env.season || '',
    severeCount: week.severeCount, worstDay: week.worstDay, host: week.hostName,
  };
}

function assembleWeatherGraph(pools, hostId, forecast, env, broadcastId, titleId) {
  const nodes = {};
  let n = 0, prevId = null, startId = null;
  const unknown = new Set();
  const add = (data) => {
    const id = `wx_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  add({ type: 'start' });
  if (titleId) add({ type: 'title_card', graphic_id: titleId });   // show the show's title card first
  if (hostId) add({ type: 'npc_anchor', npc_id: hostId });

  const temps = forecast.map(f => Math.round(f.tempC));
  const worstIdx = forecast.reduce((best, f, i) => (f.severity ?? 0) > (forecast[best].severity ?? 0) ? i : best, 0);
  const week = {
    hi: Math.max(...temps), lo: Math.min(...temps),
    severeCount: forecast.filter(f => (f.severity ?? 0) >= WX_SEVERE).length,
    worstDay: wxDayLabel(worstIdx, forecast[worstIdx].date),
    hostName: world.npcs?.get(hostId)?.name || (hostId || '').replace(/^npc_/, '').replace(/_/g, ' '),
  };
  const say = (line, day, i, fallback, graphic) => {
    const src = line || fallback;
    if (!src) return;
    const text = wxFill(src, wxTokens(day, i, week, env), unknown).trim();
    if (text) add({ type: 'say', text, style: 'raw', ...(graphic ? { graphic } : {}) });
  };
  // Scoped to this one report, so a fresh airing is free to reuse everything.
  const spoken = new Set();
  const pick = (...keys) => wxPick(pools, spoken, ...keys);

  // Every line carries the graphic it's read over (wxCards).
  const today = forecast[0];
  const g = wxCards(forecast, env);
  say(pick(`intro.${wxTimeOfDayKey(env)}`, 'intro'), today, 0, null, g.today());
  // A hero day is reported as ITSELF — sky.acid / sky.ion — not as whatever
  // ordinary weather happens to be underneath it.
  say(wxJoinLead(pick('today.lead'), pick(`sky.${wxSkyPool(today)}`) || 'Right now it\'s {weather}, {temp} degrees.'), today, 0, null, g.radar());
  say(pick(`temp.${wxTempBand(today.tempC)}`), today, 0, null, g.today());
  const twBand = wxWindBand(today.windKph);
  if (['calm', 'windy', 'strong', 'gale'].includes(twBand)) say(pick(`wind.${twBand}`), today, 0, null, g.today());
  const thBand = wxHumidBand(today.humidityPct);
  if (thBand === 'dry' || thBand === 'oppressive') say(pick(`humid.${thBand}`), today, 0, null, g.today());
  if (wxIsSevere(today)) say(pick(`warn.${wxSevereChannel(today)}`, 'warn.generic'), today, 0, null, g.warn(today, 0));

  say(pick('forecast.lead'), today, 0, null, g.week(-1));
  for (let i = 1; i < forecast.length; i++) {
    const day = forecast[i];
    const lead = pick(`ahead.${wxLeadKey(i)}`, 'ahead.next');
    say(wxJoinLead(lead, pick(`sky.${wxSkyPool(day)}`) || 'Expect {weather}, around {temp} degrees.'), day, i, null, g.week(i));
    if (wxIsSevere(day)) say(pick(`warn.${wxSevereChannel(day)}`, 'warn.generic'), day, i, null, g.warn(day, i));
  }

  say(pick(`trend.${wxTrendKey(forecast)}`), today, 0, null, g.week(-1));
  say(pick('outro'), today, 0, null, g.radar());

  if (unknown.size) console.warn('[broadcast] weather: unknown tokens', [...unknown]);
  // When the chain ends the walker restarts at _start on its own (currentNode → null
  // → _start), so the report loops without an explicit loop node.
  // _normalizeBroadcastGraph strips _broadcastId, so stamp it after: folding the
  // forecast date in makes the walker reset (re-roll) when the lead day advances.
  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:wx:${today.date}`;
  graph._requireHost = true;   // weather forecasts are acted live — the weathercaster must be in-studio
  return graph;
}

// ── Weather graphics ─────────────────────────────────────────────────────────
// The cards a weather report is read over, shared by the weather show and the news
// show's weather desk: the today card, the radar (filled as it airs, wxGraphicOnAir),
// the week strip with the day being read picked out, and a warning banner.
function wxCards(forecast, env) {
  const today = forecast[0];
  const days = forecast.map((d, i) => wxDayChip(d, i));
  return {
    today: () => ({ overlayType: 'weather', kind: 'today', day: { ...days[0], feels: env.feelsLikeC != null ? Math.round(env.feelsLikeC) : days[0].temp, wind: today.windKph ?? 0, windLabel: wxWindLabel(today.windKph), humidity: today.humidityPct ?? null }, duration: 16 }),
    radar: () => ({ overlayType: 'weather', kind: 'radar', duration: 16 }),
    week: (hl) => ({ overlayType: 'weather', kind: 'week', days, hl, duration: 16 }),
    warn: (d, i) => ({ overlayType: 'weather', kind: 'warn', channel: wxSevereChannel(d), day: days[i], duration: 12 }),
  };
}
// One day as the week strip and the today card draw it: the label, the sky word (a
// hero event named as itself), the temperature, the chance of something falling.
function wxDayChip(d, i) {
  const ev = d.heroEvent && WX_EVENT_POOL[d.heroEvent];
  return {
    label: i === 0 ? 'Today' : i === 1 ? 'Tmrw' : wxDayLabel(i, d.date).slice(0, 3),
    word: ev ? (ev === 'acid' ? 'acid rain' : 'ion storm') : String(d.weatherType || '').replace(/_/g, ' '),
    sky: ev || d.weatherType || 'clear',
    temp: Math.round(d.tempC ?? 0),
    precip: Math.round((d.precipChance ?? 0) * 100),
    severe: wxIsSevere(d),
  };
}

// The radar is read off the live rain cells as its line airs (they drift, so a radar
// built with the graph would be stale by the outro). It covers the region of the
// channel's studio, or the biggest region when the studio is indoors with no tile.
// The land mask is built once per region from world.zones; the rain is one
// getPrecipAtGrid per cell, a few hundred calls, sync and query-free, once per line.
const RADAR_MAX_W = 64;
const _radarMasks = new Map();   // regionId -> { x0, y0, step, w, h, land, name } | null
function radarMask(regionId) {
  if (!regionId) return null;
  if (_radarMasks.has(regionId)) return _radarMasks.get(regionId);
  const tiles = [];
  for (const z of world.zones.values()) {
    if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0 || z.flags?.region_id !== regionId) continue;
    if (!Number.isFinite(z.grid_x) || !Number.isFinite(z.grid_y)) continue;
    tiles.push(z);
  }
  if (!tiles.length) { _radarMasks.set(regionId, null); return null; }
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const z of tiles) { x0 = Math.min(x0, z.grid_x); x1 = Math.max(x1, z.grid_x); y0 = Math.min(y0, z.grid_y); y1 = Math.max(y1, z.grid_y); }
  const step = Math.max(1, Math.ceil((x1 - x0 + 1) / RADAR_MAX_W));
  const w = Math.ceil((x1 - x0 + 1) / step), h = Math.ceil((y1 - y0 + 1) / step);
  // per cell: ' ' no tile, '~' water, 'b' built-up (a building or a street), '.' open land
  const votes = Array.from({ length: w * h }, () => ({ water: 0, built: 0, land: 0 }));
  for (const z of tiles) {
    const v = votes[Math.floor((z.grid_y - y0) / step) * w + Math.floor((z.grid_x - x0) / step)];
    const t = z.flags?.terrain;
    if (t === 'water') v.water++;
    else if (z.is_building || t === 'road' || t === 'asphalt' || t === 'concrete' || !t) v.built++;
    else v.land++;
  }
  const land = votes.map(v => {
    const n = v.water + v.built + v.land;
    if (!n) return ' ';
    if (v.water * 2 > n) return '~';
    return v.built >= v.land ? 'b' : '.';
  }).join('');
  const m = { x0, y0, step, w, h, land, name: world.regions.get(regionId)?.name || '' };
  _radarMasks.set(regionId, m);
  return m;
}
let _radarDefaultRegion;
function radarRegionFor(studioZoneId) {
  const own = studioZoneId ? world.zones.get(studioZoneId)?.flags?.region_id : null;
  if (own) return own;
  if (_radarDefaultRegion === undefined) {
    const n = new Map();
    for (const z of world.zones.values()) {
      const r = z.map_id === 'map_world' && z.flags?.region_id;
      if (r) n.set(r, (n.get(r) || 0) + 1);
    }
    _radarDefaultRegion = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  return _radarDefaultRegion;
}
// The rain as one char a cell, '0' dry and '1'..'9' how hard; and what's falling, one
// char per wet cell in order: r rain, s snow, l sleet, a acid, h hail.
const RADAR_KIND = { rain: 'r', snow: 's', sleet: 'l', acid: 'a', acid_rain: 'a', hail: 'h' };
function radarFrame(m) {
  let rate = '', kind = '';
  for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
    if (m.land[j * m.w + i] === ' ') { rate += '0'; continue; }
    const { precipType, precipRate } = getPrecipAtGrid(m.x0 + i * m.step + m.step / 2, m.y0 + j * m.step + m.step / 2);
    const lv = precipRate > 0 ? Math.max(1, Math.min(9, Math.round(precipRate * 9))) : 0;
    rate += lv;
    if (lv) kind += RADAR_KIND[precipType] || 'r';
  }
  return { rate, wet: kind };
}
// A say line's graphic as it goes on air. Only the radar needs the moment; every other
// weather card was finished at assembly.
function wxGraphicOnAir(gfx, state) {
  if (gfx?.overlayType !== 'weather' || gfx.kind !== 'radar') return gfx;
  const m = radarMask(radarRegionFor(state?.studioZoneId));
  if (!m) return null;
  const event = getWeatherEvent()?.type;
  return { ...gfx, region: m.name, w: m.w, h: m.h, land: m.land, ...radarFrame(m), minutes: Math.round(getEnvironmentState()?.minutes ?? 0), ...(event ? { event } : {}) };
}

// Return the assembled graph for a weather playlist item, (re)building it when the
// forecast's lead day has advanced. Cached on the item between ticks.
function getWeatherGraph(item) {
  const env = getEnvironmentState();
  const forecast = env.forecast || [];
  if (!forecast.length || !item.weatherPools) return null;
  const date0 = forecast[0].date;
  if (!item._wxGraph || item._wxDate !== date0) {
    item._wxGraph = assembleWeatherGraph(item.weatherPools, item.weatherHost, forecast, env, item.broadcastId, item.weatherTitle);
    item._wxDate = date0;
  }
  return item._wxGraph;
}

// ── Sports broadcasts ─────────────────────────────────────────────────────────
// A sports broadcast (playback_mode 'sports') stores a line library plus team and
// player pools instead of a baked graph. Unlike weather — which reads a live feed —
// there is no game in the world, so each airing we SIMULATE a whole game: pick two
// teams, deal lineups, play nine innings of randomized at-bats while accumulating the
// score, then assemble a fresh play-by-play VINE graph from the matching line pools
// with {tokens} filled from the live game state. The announcer is a plain name spoken
// as narration (no npc_anchor); sports is NOT acted-live — no studio NPC, no presence
// gating. A new game is rolled each loop cycle, so the final score differs every
// airing. Only 'baseball' is implemented; @sport is the future extension point.
// Spec: docs/bsm-format.md#sports-broadcasts-type-sports.

const SPORTS_ORDINALS = ['0th', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th', '11th', '12th', '13th', '14th', '15th'];
function sportsOrdinal(n) { return SPORTS_ORDINALS[n] || `${n}th`; }

// ── Deterministic seeding ────────────────────────────────────────────────────
// The whole league is a pure function of wall-clock time: every game's outcome AND
// its play-by-play are generated from a seed, so all TVs render an identical game at
// the same instant and the standings can be recomputed from the seed alone (no
// per-game DB rows). The PRNG/hash/pick/fill/shuffle primitives live in ./rng.js —
// gameshow.js needs them too, and importing them from here would be circular.

// Team pool → display names (a team may be a bare string or an object with .name).
function sportsTeamNames(teams) {
  return (Array.isArray(teams) ? teams : []).map(t => (typeof t === 'string' ? t : t?.name)).filter(Boolean);
}

// ── SPORT REGISTRY ───────────────────────────────────────────────────────────
// Each sport's sim, colour synthesis and play labels live in ./sports/<name>.js.
// Everything LEFT in this file is sport-agnostic — the clock, the round robin, the
// standings fold, line pacing, the recap reel, the cache, the heartbeat.
//
// A script declares its sport with `@sport`, and that is the ONLY thing that
// selects a module. Nothing else in the pipeline should ever branch on the sport
// name; if it needs to, the descriptor is missing a field.
const SPORTS = { baseball: BASEBALL, hockey: HOCKEY };
const sportOf = (script) => SPORTS[script?.sport] || BASEBALL;
const sportsSimGame = (script, matchup, players, rand, opts) => sportOf(script).simGame(matchup, players, rand, opts);
const SPORTS_DEFAULT_NAMES = BASEBALL.defaultNames;

// ── The shared clock: one game an hour, the same one on every TV ──────────────
// Games run on a single global timeline keyed to wall-clock time, not per channel.
// The current game = a pure function of the slot index, so every tuned TV lands on the
// same game at the same beat, and tuning in mid-slot drops you into a game already in
// progress (the graph walker seeks by elapsed time). A "day" of SPORTS_GAMES_PER_DAY
// slots draws its matchups from a round-robin, so all teams play a balanced slate.
//
// REALISM IS MEASURED IN IN-GAME DAYS. A real league plays ~1 game per team per day, so
// we fix SPORTS_GAMES_PER_DAY games per IN-GAME day (8 = one round for 16 teams → each
// team once/day) and DERIVE the real-time slot length from the game clock: a slot is the
// real time of one in-game day (24h ÷ timeScale) split into that many games. So the
// cadence stays realistic whatever the world's clock speed — timeScale 1 → 3h games,
// timeScale 3 (8-hour day) → 1h games. (Read once, after the clock loads; if you change
// timeScale, restart and reset the season, since the slot size — and thus the standings
// window — is denominated in slots.)
const SPORTS_DAY_MS = 24 * 60 * 60 * 1000;             // real ms in one in-game day at timeScale 1
const SPORTS_GAMES_PER_DAY = 8;                        // slots per IN-GAME day, shared by the sports on the slate
const SPORTS_GAME_FILL = 0.85;                         // fraction of a slot the play-by-play fills (rest = post-game)
const SPORTS_SLOT_FALLBACK_MS = SPORTS_DAY_MS / SPORTS_GAMES_PER_DAY;   // 3h — used only before the clock loads
const SPORTS_SLOT_GAME_MIN = 1440 / SPORTS_GAMES_PER_DAY;   // in-game minutes per game (180 = a 3-in-game-hour block)

// THE LEAGUE RUNS ON THE IN-GAME CLOCK. A slot is an in-game 3-hour block, so slot N of
// the day maps to a FIXED in-game time (block 5 = 15:00–18:00 in-game) — that's what lets
// a "featured slot" air at a predictable time. And since every client reads the same
// server-authoritative in-game clock, all TVs land on the same game. Real time only enters
// to pace the broadcast (how fast the in-game slot plays out in real seconds).
function sportsInGameMinutes() {
  const env = getEnvironmentState();
  const d = (typeof env?.date === 'string' && env.date.length >= 10) ? env.date.slice(0, 10) : null;
  const dayNum = d ? Math.floor(Date.parse(`${d}T00:00:00Z`) / 86400000) : 0;
  return dayNum * 1440 + (Number.isFinite(env?.minutes) ? env.minutes : 0);
}
const sportsSlotIndex = () => Math.floor(sportsInGameMinutes() / SPORTS_SLOT_GAME_MIN);
const sportsSlotOfDay = () => ((sportsSlotIndex() % SPORTS_GAMES_PER_DAY) + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY;
// In-game minutes elapsed into the current slot (0..SPORTS_SLOT_GAME_MIN).
const sportsSlotElapsedMin = () => sportsInGameMinutes() - sportsSlotIndex() * SPORTS_SLOT_GAME_MIN;

// The slot's real-time DURATION (24h ÷ timeScale ÷ games) — how long the in-game block
// takes to play out in real seconds; drives pacing + betting resolve. Lazy-memoized once
// the clock loads (3h fallback before). If you change timeScale, restart + reset the season.
let _sportsSlotMs = null;
function sportsSlotMs() {
  if (_sportsSlotMs) return _sportsSlotMs;
  const env = getEnvironmentState();
  const ts = env?.timeScale;
  if (!ts || !env?.date) return SPORTS_SLOT_FALLBACK_MS;   // clock not ready yet — don't memoize a wrong value
  _sportsSlotMs = Math.max(BROADCAST_TICK_MS, Math.round((SPORTS_DAY_MS / ts) / SPORTS_GAMES_PER_DAY));
  return _sportsSlotMs;
}
// Real seconds already elapsed into the current slot — where the shared game "is" right
// now, so a viewer tuning in lands mid-game.
//
// The in-game clock moves in whole minutes, once a real minute (environment.js tick1m), so the
// first time a slot is seen it's already up to `timeScale` game-minutes old: 40 real seconds at
// timeScale 3. Seeking that far into a new game skipped Deadball's title card and its theme, and
// even a one-second seek parks the walker for the rest of the card's hold, with the last game's
// final on the glass the whole time. So a slot this server SAW turn over is timed from the
// moment it did (`_slotTurn`): the game airs from the top on every set, and a set tuned in later
// seeks from that moment, so they all agree. A slot it didn't see start (a boot mid-game, or
// nobody watching at the turn) falls back on the clock.
const SPORTS_TURN_SEEN_MS = 90 * 1000;   // a turn counts as seen if the slot before was seen this recently
const SPORTS_TOP_GRACE_S = 5;            // under this, a game airs from its first node, not a seek
let _slotTurn = { slot: null, at: 0, seen: 0, exact: false };
// Pure, for regress: the turn record after seeing `slot` at `nowMs`, and the seconds into it.
function _slotTurnAfter(prev, slot, nowMs) {
  if (slot === prev.slot) return { ...prev, seen: nowMs };
  return { slot, at: nowMs, seen: nowMs, exact: prev.slot === slot - 1 && nowMs - prev.seen < SPORTS_TURN_SEEN_MS };
}
function _slotTurnElapsedSec(turn, nowMs, byClockSec) {
  const sec = turn.exact ? (nowMs - turn.at) / 1000 : byClockSec;
  return sec < SPORTS_TOP_GRACE_S ? 0 : sec;
}
function _noteSportsSlot(nowMs = Date.now()) {
  return (_slotTurn = _slotTurnAfter(_slotTurn, sportsSlotIndex(), nowMs));
}
function sportsSegElapsedSec(nowMs = Date.now()) {
  return _slotTurnElapsedSec(_noteSportsSlot(nowMs), nowMs, (sportsSlotElapsedMin() / SPORTS_SLOT_GAME_MIN) * sportsSlotMs() / 1000);
}
// Real epoch-ms when the current slot's game ends (betting resolve / airing wrap).
const sportsSlotEndsAtMs = () => Date.now() + ((SPORTS_SLOT_GAME_MIN - sportsSlotElapsedMin()) / SPORTS_SLOT_GAME_MIN) * sportsSlotMs();

// Is a sports broadcast scheduled to air right now? `airSlots` (an array of slot-of-day
// indices 0..SPORTS_GAMES_PER_DAY-1) features ONLY those games each in-game day — one full
// game, grid-snapped, at a fixed in-game time. Empty/absent ⇒ continuous (every slot,
// back-to-back games).
// A slate item's script (`_slate`, from a KSAB5-style sports_slate row) ignores airSlots:
// it airs in every slot where its sport has a game.
function sportsAiring(script, slot = sportsSlotIndex()) {
  if (script?._slate) return slateHasGame(script, slot);
  const slots = script?.airSlots;
  if (!Array.isArray(slots) || !slots.length) return true;
  return slots.includes(slotSod(slot));
}

// ── The overflow: a game that runs long keeps the air ────────────────────────────
// A game is paced to its slot, but it can still run past it: a hockey night's line floors,
// a theme that holds the title card, a long recap reel. The clock used to cut it off at the
// turn. Now the last game that went on air is held (`_sportsHold`): while the clock is past
// its slot and its content hasn't finished, it stays on, and the next game waits and then
// airs from its title card, late. Its slot is paced as usual, so it ends late too, and the
// lateness carries on until one of the day's empty slots (SLATE_BUFFER_SODS) soaks it up.
// A late game starts at the moment the last one's content ended, not at its own slot's
// clock time, so its parked post-game tail is what gets cut, never the play.
//
// The hold is one record for the whole server, keyed by slot, like the graph cache: every
// channel showing a slot's game agrees when it started. A boot, or a slot nobody was
// watching at the turn, starts from the clock, as before.
const SPORTS_HOLD_MAX_SLOTS = 2;   // a hold this many slots stale is dropped: something went wrong
let _sportsHold = null;            // { slot, startMs, endMs } of the game last put on air
// Pure, for regress: the slot still held over at clock slot `slot`, or null.
function _holdingAt(hold, slot, nowMs) {
  if (!hold || hold.slot >= slot || slot - hold.slot > SPORTS_HOLD_MAX_SLOTS) return null;
  return nowMs < hold.endMs ? hold.slot : null;
}
// Pure, for regress: put `slot`'s game on air at `nowMs`. `byClockSec` is how far into its
// slot the clock (or the seen turn) says it is, and `contentMs` how long its content runs.
// Returns the new hold and the seconds into the game to seek.
function _holdNext(prev, slot, nowMs, byClockSec, contentMs) {
  if (prev?.slot === slot) {
    const sec = (nowMs - prev.startMs) / 1000;
    return { hold: prev, elapsedSec: sec < SPORTS_TOP_GRACE_S ? 0 : sec };
  }
  const clockStart = nowMs - byClockSec * 1000;
  // the last game ran past this one's start: this one starts when it ended
  const late = prev && prev.slot < slot && slot - prev.slot <= SPORTS_HOLD_MAX_SLOTS && prev.endMs > clockStart;
  const startMs = late ? Math.min(nowMs, prev.endMs) : clockStart;
  const sec = (nowMs - startMs) / 1000;
  return { hold: { slot, startMs, endMs: startMs + contentMs }, elapsedSec: sec < SPORTS_TOP_GRACE_S ? 0 : sec };
}
// Which slot's game this script shows now: a held-over game if one is still on (and it's
// this script's to show), else the clock's slot if it airs there, else null. While a game
// is held over, nothing else goes on air in its place.
function sportsAiringSlot(script, slot = sportsSlotIndex(), nowMs = Date.now()) {
  const held = _holdingAt(_sportsHold, slot, nowMs);
  if (held != null) return sportsAiring(script, held) ? held : null;
  // On the slate a game that's finished gives the air to the sports desk (the magazine,
  // below) rather than parking its final card to the end of the slot. A featured script
  // (KSAB-TV's) still parks, or rolls its recap reel.
  if (_slateGameDone(script, _sportsHold, slot, nowMs)) return null;
  if (sportsAiring(script, slot)) return _gameStarted(script, slot, nowMs) ? slot : null;
  return _finalStillOn(script, slot);
}
// A final starts partway into its slot (the sport's `season.finalAt`): before then it isn't on
// air, though the slot is its and the park's lit. Timed off the seen turn like the rest, so it
// airs from its title card. Only the current slot is asked this way.
function _gameStarted(script, slot, nowMs) {
  const off = _startOffsetSec(script, slot);
  return !off || slot !== sportsSlotIndex() || sportsSegElapsedSec(nowMs) >= off;
}
// Real seconds into `slot` before its game starts: 0 but for a final.
const _startOffsetSec = (script, slot) => (slateStartOffsetMin(sportOf(script).id, slot) / SPORTS_SLOT_GAME_MIN) * (sportsSlotMs() / 1000);
// A final runs past its slot by however far into it it started, and nothing is scheduled after
// it on Cup day. The hold carries it, but a boot after its slot has no hold: then the clock
// says whether it's still on, from its start, for as long as a game is paced to run.
function _finalStillOn(script, slot) {
  const now = sportsInGameMinutes();
  for (let k = 1; k <= SPORTS_HOLD_MAX_SLOTS; k++) {
    const s = slot - k, off = slateStartOffsetMin(sportOf(script).id, s);
    if (!off || _sportsHold?.slot === s || !sportsAiring(script, s)) continue;
    if (now < s * SPORTS_SLOT_GAME_MIN + off + SPORTS_SLOT_GAME_MIN * SPORTS_GAME_FILL) return s;
  }
  return null;
}
// The picker's question for a slate item at `gameSecs` today. Only the current slot can be
// held over; any other is asked plainly, a final only from its start.
function _slateOnAirSlot(script, slot, gameSecs = null) {
  if (slot === sportsSlotIndex()) return sportsAiringSlot(script, slot);
  if (!sportsAiring(script, slot)) return null;
  const off = slateStartOffsetMin(sportOf(script).id, slot);
  return off && gameSecs != null && (gameSecs / 60) % SPORTS_SLOT_GAME_MIN < off ? null : slot;
}
// Seconds into `slot`'s game, putting it on air (and holding it) if it's new. A final is timed
// from its start, not its slot's; a past slot (a final the boot found still on) by the clock.
function sportsAiringElapsedSec(slot, graph, nowMs = Date.now()) {
  const script = graph?._script || null, cur = sportsSlotIndex();
  const off = script ? _startOffsetSec(script, slot) : 0;
  const byClock = slot === cur ? Math.max(0, sportsSegElapsedSec(nowMs) - off)
    : slot < cur && off ? Math.max(0, ((sportsInGameMinutes() - slot * SPORTS_SLOT_GAME_MIN) / SPORTS_SLOT_GAME_MIN) * (sportsSlotMs() / 1000) - off) : 0;
  const { hold, elapsedSec } = _holdNext(_sportsHold, slot, nowMs, byClock, graph?._contentMs || sportsSlotMs());
  _sportsHold = hold;
  return elapsedSec;
}
// Pure, for regress: has the slate's game in `slot` finished its content (the hold says so)?
const _slateGameDone = (script, hold, slot, nowMs) => !!script?._slate && hold?.slot === slot && nowMs >= hold.endMs;

// ── The sports desk: KSAB5's magazine between games ──────────────────────────────
// When the slate has nothing on air (a game finished with time left in its slot, an empty
// slot, or what a 09:00 or 21:00 buffer has left once a held-over game ends), KSAB5 shows
// the desk: today's results with each game's big plays, the top of both tables and the next
// game. It's built only from what's already decided (each slot's game, which every TV and the
// standings fold agree on, sports/facts.js boothCuts, the standings caches); nothing is played.
// It loops until the slate has a game again, and it never holds the air: the picker asks the
// slate first on every tick, so a held-over game ending, or the next game's title card, takes
// over at once.
//
// A game is FINISHED for the desk when its slot is before the clock's and it isn't held over,
// or it's the hold's own slot and its content has run out. A slot whose game hasn't been seen
// on air (no hold) counts by the clock alone.
const MAGAZINE_LINE_MS = 20000;
const MAGAZINE_NAME = 'KSAB5 Sports Desk';
const MAGAZINE_PLAYS_PER_GAME = 2;
// Pure, for regress: which of today's slate slots (`day`'s) are finished at clock slot `cur`.
function magazineFinished(day, cur, hold, nowMs) {
  const out = [];
  for (let s = day * SPORTS_GAMES_PER_DAY; s < (day + 1) * SPORTS_GAMES_PER_DAY; s++) {
    if (s > cur) break;
    const held = hold?.slot === s;
    if (held ? nowMs >= hold.endMs : s < cur) out.push(s);
  }
  return out;
}
// What a big play is called on the desk (sports/facts.js boothCuts).
function _magazinePlayLine(c, game) {
  const team = c.team || '';
  switch (c.cut) {
    case 'hattrick': return `${c.player} got a hat trick for ${team}.`;
    case 'grandslam': return `${c.player} hit a grand slam for ${team}.`;
    case 'death': return `${c.player} of ${team} was killed on the ice. He'll be back out of the vat.`;
    case 'fight': return c.loser ? `${c.player} beat ${c.loser} in a fight.` : `${c.player} won a fight.`;
    case 'late': return c.tied ? `${c.player} tied it late for ${team}.` : `${c.player} put ${team} ahead late.`;
    default: return null;
  }
}
// The aired game in `slot` for `script`, played by whoever was fit, as assembleSportsGraph plays it.
function _airedGame(script, slot) {
  const sport = sportOf(script).id;
  return sportsGameForSlot(script, slot, overrideFor(script, slot), ledgerAt(script, slot, injuryWindowStart(sport, slot)))?.game || null;
}
// THE TAPE of a finished game: `play(beat, i)` is the payload that went out for a beat (its place in
// the game is `i`), and `seed` the one the game was played on, for the highlight shows to run plays
// back off (sports/highlight-reel.js). Deadball's payloads are a function of the game and its seed.
// Hockey's are the narrator's own, with the booth's cues and the dice the rink rolled on them, so
// they're kept as the game's graph is built, only for the plays a show might want. A server that
// started since the game aired builds the graph again for its tape.
const _tapes = new Map(), TAPES_MAX = 12;
const _tapeKey = (sport, slot, ws) => `${sport}|${slot}${ws ? '|ws' : ''}`;
function _keepTape(sport, slot, ws, game, tape) {
  const kept = new Map();
  for (const c of candidatesOf(sport, game)) if (tape.has(c.i)) kept.set(c.i, tape.get(c.i));
  const key = _tapeKey(sport, slot, ws);
  _tapes.delete(key); _tapes.set(key, kept);
  if (_tapes.size > TAPES_MAX) _tapes.delete(_tapes.keys().next().value);
}
function _tapeOf(script, slot, game) {
  const mod = sportOf(script), ov = overrideFor(script, slot), seed = sportsSeedFor(slot, ov);
  if (typeof mod.narrate !== 'function') {
    let plays = null;
    return { seed, play: (b) => (plays ??= gamedayPayloads(game, seed, { abbr: sportsAbbr, ordinal: sportsOrdinal, venue: script.venue || null }).atbat).get(b) || null };
  }
  const key = _tapeKey(mod.id, slot, !!ov?.worldSeries);
  return { seed, play: (b, i) => {
    if (!_tapes.has(key)) { try { assembleSportsGraph(script, mod.id, slot, ov); } catch (err) { console.error('[broadcast] no tape for a finished game:', err.message); } }
    if (!_tapes.has(key)) _tapes.set(key, new Map());
    return _tapes.get(key).get(i) || null;
  } };
}
// Pure but for the standings caches it reads: the desk's graph. `scripts` are the slate's
// scripts (with their item names as `_name`), `finished` the slots done, `next` the next game
// ({ slot, script, away, home, final }) or null. `gameOf(script, slot)` gives a slot's game.
function assembleSportsMagazine(scripts, finished, next, gameOf = _airedGame) {
  const nodes = {};
  let n = 0, prevId = null;
  const add = (data) => { const id = `mg_${n++}`; nodes[id] = { holdMs: MAGAZINE_LINE_MS, ...data }; if (prevId) nodes[prevId].next = id; prevId = id; return id; };
  const startId = add({ type: 'start' });
  // The desk is hosted by the slate's own play-by-play voices (each script's `announcer`), taking
  // turns a line each, so the stage seats them and every line is somebody's.
  const hosts = [...new Set(scripts.map((s) => String(s.announcer || '').trim()).filter(Boolean))];
  let turn = 0;
  const say = (text, extra = {}) => {
    const host = hosts.length ? hosts[turn++ % hosts.length] : '';
    return add({ type: 'say', text: host ? `${host} says, "${text.replace(/"/g, "'")}"` : text, style: 'raw', ...(host ? { speaker: host } : {}), ...extra });
  };
  const bySport = new Map(scripts.map((s) => [sportOf(s).id, s]));
  const results = [];
  for (const slot of finished) {
    const script = bySport.get(slateSportAt(slotDay(slot), slotSod(slot)));
    if (!script || !slateHasGame(script, slot)) continue;
    const game = gameOf(script, slot);
    if (game) results.push({ script, slot, game });
  }
  say(results.length ? "This is the KSAB5 sports desk. Here's how today went." : "This is the KSAB5 sports desk. Nothing's finished yet today, so here's the table.");
  for (const { script, game } of results) {
    const sport = sportOf(script).id, { away, home, awayScore: as, homeScore: hs } = game;
    const win = as === hs ? '' : as > hs ? away.name : home.name;
    const bug = { sport, away: away.name, home: home.name, awayAbbr: sportsAbbr(away.name), homeAbbr: sportsAbbr(home.name), awayScore: as, homeScore: hs, status: 'FINAL' };
    const fx = win ? {
      overlayType: 'sportsfx', kind: 'gamewin', winner: win, loser: win === away.name ? home.name : away.name,
      winScore: Math.max(as, hs), loseScore: Math.min(as, hs), away: away.name, home: home.name, awayScore: as, homeScore: hs, duration: 4.4,
    } : null;
    const where = venueSaid(script);
    say(`${script._name || 'Final'}${where ? ` at ${where}` : ''}: ${away.name} ${as}, ${home.name} ${hs}.`, { scorebug: bug, ...(fx ? { graphic: fx } : {}) });
    let plays = 0;
    for (const c of boothCuts(sport, game)) {
      const line = _magazinePlayLine(c, game);
      if (!line) continue;
      say(line, { scorebug: bug });
      if (++plays >= MAGAZINE_PLAYS_PER_GAME) break;
    }
  }
  for (const script of scripts) {
    const sport = sportOf(script).id, rows = ((_standingsCaches.get(sport) || {}).rows || []).slice(0, 3);
    if (!rows.length) continue;
    const rec = (r) => sport === 'hockey' ? `${r.wins}, ${r.losses} and ${r.otl || 0}` : `${r.wins} and ${r.losses}`;
    say(`Top of the ${script._name || 'table'}: ${rows.map((r) => `${r.team}, ${rec(r)}`).join('; ')}.`);
  }
  if (next) {
    const hhmm = _fmtHHMM(slateStartHour(sportOf(next.script).id, next.slot) * 60);
    const day = slotDay(next.slot) === slotDay(finished.length ? finished[finished.length - 1] : next.slot) ? '' : ' tomorrow';
    say(next.final ? `Next up${day} at ${hhmm}: the ${sportOf(next.script).season?.finalName || 'final'}, right here.`
      : `Next up${day} at ${hhmm}: ${next.away} at ${next.home}, ${next.script._name || 'live'}, right here.`);
  }
  say("That's the desk. Stay with us.");
  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._deskHosts = hosts;
  graph._loopMs = Object.values(nodes).reduce((t, nd) => t + (nd.type === 'start' ? 0 : nd.holdMs), 0);
  return graph;
}
// ── The highlight shows (sports/highlight-show.js) ─────────────────────────────
// Each league's own studio show fills the desk when a `media_graphics` row of type 'magazine'
// names its sport: Dead Reckoning for Deadball, The Sin Bin for Cluster Puck. They air back to
// back on the loop, the sport whose game finished last first. A sport with no row falls back to
// the plain desk above.
const _magDefs = new Map();   // graphicsCache row -> parsed content
function magazineDefFor(sport) {
  for (const row of graphicsCache.values()) {
    if (row.type !== 'magazine') continue;
    let def = _magDefs.get(row);
    if (!def) { try { def = JSON.parse(row.content); } catch { def = {}; } _magDefs.set(row, def); }
    if (def.sport === sport) return def;
  }
  return null;
}
// The next `n` games of `script`'s sport after clock slot `cur`, today and tomorrow, as the shows say them.
function _upcomingFor(script, cur, n = 3) {
  const sport = sportOf(script).id, out = [];
  for (let d = slotDay(cur); d <= slotDay(cur) + 1 && out.length < n; d++) {
    for (const g of sportsSlateForDay(d, [script])) {
      if (g.slot <= cur || g.sport !== sport || (!g.away && !g.final) || out.length >= n) continue;
      const ov = g.final ? postseasonOverride(sport, g.slot) : null;
      if (g.final && !ov) continue;
      const away = g.final ? ov?.teams?.[0] || '' : g.away, home = g.final ? ov?.teams?.[1] || '' : g.home;
      if (!away || !home) continue;
      out.push({ away: String(away), home: String(home), final: g.final, when: `${d === slotDay(cur) ? 'today' : 'tomorrow'} at ${_fmtHHMM(slateStartHour(sport, g.slot) * 60)}` });
    }
  }
  return out;
}
// The booth's segments for tonight's game, from its sport's show (sports/highlight-show.js
// boothSegments): the storyline before it, the league in its breaks, what it did at the end.
function boothSegmentsFor(script, game, slot) {
  const sport = sportOf(script).id, def = magazineDefFor(sport);
  if (!def || !game) return null;
  const c = _standingsCaches.get(sport) || {};
  const day = slotDay(slot), today = [];
  for (let s = day * SPORTS_GAMES_PER_DAY; s < slot; s++) {
    if (slateSportAt(day, slotSod(s)) !== sport || !slateHasGame(script, s)) continue;
    const g = _airedGame(script, s);
    if (g) today.push({ game: g });
  }
  const names = [];
  for (const t of [game.away, game.home]) names.push(...(t.skaters || []).map((m) => m.name), ...(t.lineup || []), t.goalie, t.pitcher);
  return boothSegments({ def, sport, analyst: script.analyst || '', away: game.away.name, home: game.home.name, names: names.filter(Boolean),
    rows: c.rows || [], results: c.extras?.results || [], extras: c.extras || {}, today, upcoming: _upcomingFor(script, slot, 3), key: `${slot}` });
}
// Pure but for the caches it reads: both shows as one looping graph, or null when no sport has a
// show. `scripts`, `finished` and `gameOf` as assembleSportsMagazine; `cur` the clock's slot;
// `tapeOf(script, slot, game)` a game's tape (`_tapeOf`).
// The loop is SHOW_EDITIONS of each show, turn about, so nobody watching the wait between two games
// sees the same ten minutes five times: an edition runs plays, conversations and a guest the ones
// before it didn't, and every other one counts down the best plays instead of going game by game.
const SHOW_EDITIONS = 4;
function assembleHighlightShows(scripts, finished, cur, gameOf = _airedGame, defOf = magazineDefFor, tapeOf = _tapeOf) {
  const shows = [], bills = [];
  const lastSport = (() => { for (let i = finished.length - 1; i >= 0; i--) { const sp = slateSportAt(slotDay(finished[i]), slotSod(finished[i])); if (scripts.some((s) => sportOf(s).id === sp)) return sp; } return null; })();
  const ordered = scripts.slice().sort((x, y) => (sportOf(y).id === lastSport) - (sportOf(x).id === lastSport));
  for (const script of ordered) {
    const sport = sportOf(script).id, def = defOf(sport);
    if (!def) continue;
    const gamesOn = (slots) => slots.filter((s) => slateSportAt(slotDay(s), slotSod(s)) === sport && slateHasGame(script, s))
      .map((s) => { const game = gameOf(script, s); return game ? { game, venue: venueSaid(script), tape: tapeOf(script, s, game) } : null; }).filter(Boolean);
    let results = gamesOn(finished), yesterday = false;
    if (!results.length) {
      const d = slotDay(cur) - 1, all = [];
      for (let s = d * SPORTS_GAMES_PER_DAY; s < (d + 1) * SPORTS_GAMES_PER_DAY; s++) all.push(s);
      results = d >= 0 ? gamesOn(all) : [];
      yesterday = results.length > 0;
    }
    const upcoming = _upcomingFor(script, cur, 3);
    const cache = _standingsCaches.get(sport) || {};
    const fillCast = (t) => String(t || '').replace('{announcer}', script.announcer || '').replace('{analyst}', script.analyst || '').trim();
    const cast = { host: fillCast(def.hosts?.host || '{announcer}'), cohost: fillCast(def.hosts?.cohost || '{analyst}') };
    if (!cast.host || !cast.cohost) continue;
    const memory = {}, knew = new Map();
    bills.push((edition) => buildHighlightShow({ edition, memory, def, sport, cast, day: { results, yesterday, label: yesterday ? 'yesterday' : 'today' },
      rows: cache.rows || [], results: cache.extras?.results || [], extras: cache.extras || {}, upcoming,
      clubs: script.clubs || {}, key: `${slotDay(cur)}|${finished.join(',')}`,
      // what the booth knew at the end of it; a game with none is read off its score
      factsOf: (g, tape) => {
        if (!g.beats?.length) return null;
        if (knew.has(g)) return knew.get(g);
        try {
          const facts = factsAt(sport, g, 'end', { season: cache.extras, clubs: script.clubs, records: (t) => recordOf(t, sport), rows: cache.rows, ...(sport === 'baseball' ? { plays: playsOf(g, tape?.seed ?? 0, script.venue || null) } : {}) });
          knew.set(g, facts);
          return facts;
        } catch (err) { console.error('[broadcast] no facts for a finished game:', err.message); return null; }
      } }));
  }
  if (!bills.length) return null;
  for (let e = 0; e < SHOW_EDITIONS; e++) for (const bill of bills) shows.push(bill(e));
  const nodes = {};
  let n = 0, prevId = null, t = 0;
  const add = (data) => { const id = `hs_${n++}`; nodes[id] = data; if (prevId) nodes[prevId].next = id; prevId = id; return id; };
  const startId = add({ type: 'start', holdMs: 0 });
  const spans = [];
  for (const sh of shows) {
    const from = t;
    for (const l of sh.lines) {
      add({ type: 'say', text: `${l.speaker} says, "${String(l.text).replace(/"/g, "'")}"`, style: 'raw', speaker: l.speaker, holdMs: l.hold, ...(l.excite ? { excite: l.excite } : {}), ...(l.mood ? { mood: l.mood } : {}),
        ...(l.graphic ? { graphic: l.graphic } : {}), ...(l.scorebug ? { scorebug: l.scorebug } : {}) });
      t += l.hold;
    }
    spans.push({ name: sh.name, from, to: t, hosts: sh.hosts, guests: sh.guests });
  }
  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._deskHosts = [...new Set(shows.flatMap((s) => s.hosts))];
  graph._shows = spans;
  graph._loopMs = t;
  return graph;
}
// Which show of the loop is on `sec` seconds in.
const highlightShow = (graph, sec) => (graph?._shows || []).find((s) => sec * 1000 >= s.from && sec * 1000 < s.to) || null;
const highlightShowAt = (graph, sec) => highlightShow(graph, sec)?.name || null;

// The next game on the slate after clock slot `cur`, up to two days on.
function _magazineNext(scripts, cur) {
  const day = slotDay(cur);
  for (let d = day; d <= day + 1; d++) for (const g of sportsSlateForDay(d, scripts)) {
    if (g.slot <= cur || (!g.away && !g.final)) continue;
    const script = scripts.find((s) => sportOf(s).id === g.sport);
    if (!script || (g.final && !postseasonOverride(g.sport, g.slot))) continue;
    return { slot: g.slot, script, away: g.away, home: g.home, final: g.final };
  }
  return null;
}
// The desk as a playlist item, when a slate row covers `gameSecs` and no game of it is on.
// Rebuilt when the finished set or the next game changes (the tables as they stand then); one per server.
let _magazineCache = null;
function _slateMagazineItem(playlist, gameSecs, dayOfWeek, nowMs = Date.now()) {
  const slate = (playlist || []).filter((i) => i.slotType === 'sports_slate' && i.sportsScript
    && gameSecs >= i.startTime && gameSecs < i.startTime + i.duration && _slotAirsOn(i, dayOfWeek));
  if (!slate.length) return null;
  const scripts = slate.map((i) => ({ ...i.sportsScript, _name: i.broadcastName || '' }));
  const cur = sportsSlotIndex();
  const finished = magazineFinished(slotDay(cur), cur, _sportsHold, nowMs);
  const next = _magazineNext(scripts, cur);
  const stand = scripts.map((s) => ((_standingsCaches.get(sportOf(s).id) || {}).extras?.results || []).length).join(',');
  const key = `${finished.join(',')}|${next?.slot ?? ''}|${slate.map((i) => i.id).join(',')}|${stand}`;
  if (_magazineCache?.key !== key) {
    const graph = assembleHighlightShows(scripts, finished, cur) || assembleSportsMagazine(scripts, finished, next);
    graph._broadcastId = `sports_magazine:${key}`;
    _magazineCache = { key, graph };
  }
  return { ...slate[0], id: `${slate[0].id}:magazine`, slotType: 'sports_magazine', playback_mode: 'sports_magazine', broadcastId: null, broadcastName: MAGAZINE_NAME, broadcastGraph: null, magazineGraph: _magazineCache.graph, sportsScript: null };
}

// Circle-method round-robin: for N teams (padded to even with a BYE), returns N-1
// rounds of N/2 index pairs, every team appearing once per round. Deterministic
// given N, so a day's schedule is reproducible from the day number alone.
function roundRobinRounds(n) {
  const even = n % 2 === 0 ? n : n + 1;               // pad odd rosters with a phantom BYE
  const arr = Array.from({ length: even }, (_, i) => i);
  const rounds = [];
  for (let r = 0; r < even - 1; r++) {
    const round = [];
    for (let i = 0; i < even / 2; i++) round.push([arr[i], arr[even - 1 - i]]);
    rounds.push(round);
    arr.splice(1, 0, arr.pop());                       // fix the first, rotate the rest
  }
  return rounds;
}

// ── The daily slate ──────────────────────────────────────────────────────────
// docs/proposals/daily-slate.md. A season is the in-game month, and in it every club plays
// every other club twice, once at home and once away: a double round robin, fourteen games
// a club with eight clubs, seven of them at home. Every club plays the same number of games.
//
// The day has eight 3-hour slots. 09:00 and 21:00 (SLATE_BUFFER_SODS) are never a game's:
// they're the overflow, where a game that ran long finishes (see _sportsHold). The other six
// alternate between the sports, and the pattern swaps each day, so each sport has three slots
// a day and the 18:00 game, KSAB-TV's, every other day.
//
// A sport's games are spread evenly over the month's regular days (`monthPlan`), about two
// a day, so most days one of its three slots is empty too: more room for a game that runs
// long. No club plays twice in a day, and every club has played within a game or two of
// every other all month. The plan is laid out by club index and only then named, through the
// club order the month's seed shuffles, so it depends on nothing but the club count, the
// month's length and which days have the sport at 18:00. On those days the planner puts the
// game whose clubs have had the fewest 18:00 games this month at 18:00, so every club is on
// KSAB-TV about as often as every other. The rest go into the sport's other slots by the
// day's seed.
//
// The last day of the in-game month is Cup day. Nothing is played but the two finals, each
// at its own hour (the sport's `season.finalAt`: Deadball's at 13:00, the Cup at 20:00), in
// the slot that hour falls in and starting partway into it. Every other slot is empty, and
// the next season starts at midnight. The finalists are the league's (postseasonOverride),
// so the slate marks the slot as the final and names nobody.
//
// All of it is a pure function of the day number and the club names, like the games.
const SLATE_SPORTS = Object.keys(SPORTS);
const SLATE_FEATURED_SOD = 6;   // 18:00, the slot KSAB-TV carries
// 09:00 and 21:00 have no game on a regular day and belong to no sport: they're the
// overflow, where a game that ran long finishes (see _sportsHold), so three games at most
// are played back to back.
const SLATE_BUFFER_SODS = new Set([3, 7]);
const SLATE_GAME_SODS = Array.from({ length: SPORTS_GAMES_PER_DAY }, (_, s) => s).filter((s) => !SLATE_BUFFER_SODS.has(s));
// How far down the season's game list the planner may reach for a day's games: two rounds.
// Further makes the 18:00 pick fairer but leaves games stranded at the end of the month.
const SLATE_LOOKAHEAD = 8;
const DAY_MS = 86400000;
const slateDate = (day) => new Date(day * DAY_MS);
// The in-game day a slot falls on, and its slot of the day.
const slotDay = (slot) => Math.floor(slot / SPORTS_GAMES_PER_DAY);
const slotSod = (slot) => ((slot % SPORTS_GAMES_PER_DAY) + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY;
// The first day of `day`'s month, and whether `day` is the month's last.
const monthStartDay = (day) => day - (slateDate(day).getUTCDate() - 1);
const isCupDay = (day) => slateDate(day + 1).getUTCDate() === 1;
const monthEndDay = (day) => { const d = slateDate(day); return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / DAY_MS); };
// The sport whose turn slot-of-day `sod` is on a day, by the alternating pattern, or null
// for an overflow slot. The game slots take turns, and on an even day the first sport in
// SPORTS has 18:00.
const _modS = (x) => ((x % SLATE_SPORTS.length) + SLATE_SPORTS.length) % SLATE_SPORTS.length;
const _turnAt = (day, sod) => {
  const i = SLATE_GAME_SODS.indexOf(sod);
  return i < 0 ? null : SLATE_SPORTS[_modS(i - SLATE_GAME_SODS.indexOf(SLATE_FEATURED_SOD) + day)];
};
// When a sport's final starts on Cup day, in in-game minutes after midnight: its own
// `season.finalAt`, or the start of its last slot by the pattern.
function finalAtMin(sport, day) {
  const m = SPORTS[sport]?.season?.finalAt;
  if (Number.isFinite(m) && m >= 0 && m < 1440) return m;
  for (let s = SPORTS_GAMES_PER_DAY - 1; s >= 0; s--) if (_turnAt(day, s) === sport) return s * SPORTS_SLOT_GAME_MIN;
  return null;
}
const finalSodOf = (sport, day) => { const m = finalAtMin(sport, day); return m == null ? null : Math.floor(m / SPORTS_SLOT_GAME_MIN); };
// The sport that plays in slot-of-day `sod` on `day`. On Cup day a final's slot is its
// sport's whatever the pattern says.
function slateSportAt(day, sod) {
  if (isCupDay(day)) for (const sp of SLATE_SPORTS) if (finalSodOf(sp, day) === sod) return sp;
  return _turnAt(day, sod);
}
// A sport's slots-of-day on `day`, in time order.
function slateSodsFor(sport, day) {
  const out = [];
  for (let s = 0; s < SPORTS_GAMES_PER_DAY; s++) if (slateSportAt(day, s) === sport) out.push(s);
  return out;
}
// The slot a sport's Cup-day final is played in, given any slot in the season's month.
function slateFinalSlot(sport, slot) {
  const cup = monthEndDay(slotDay(slot)), sod = finalSodOf(sport, cup);
  return sod == null ? null : cup * SPORTS_GAMES_PER_DAY + sod;
}
// In-game minutes into `slot` before `sport`'s game in it starts: a final's offset, else 0.
function slateStartOffsetMin(sport, slot) {
  const day = slotDay(slot);
  if (!isCupDay(day) || finalSodOf(sport, day) !== slotSod(slot)) return 0;
  return finalAtMin(sport, day) - slotSod(slot) * SPORTS_SLOT_GAME_MIN;
}
// When `sport`'s game in `slot` starts, as an hour of the day (13 for a 13:00 final).
const slateStartHour = (sport, slot) => (slotSod(slot) * SPORTS_SLOT_GAME_MIN + slateStartOffsetMin(sport, slot)) / 60;
const sportSalt = (sport) => sportsHash(...[...String(sport)].map((c) => c.charCodeAt(0)));

// A month's games for `n` clubs, by club index. `days` is one entry per regular day,
// { cap, featured }: how many slots the sport has that day and whether one is 18:00. Pure.
//
// The game list is a double round robin: the circle method's rounds, then the same rounds
// again with home and away swapped, so each club meets each other club once at home and
// once away. Day i takes its even share of the list (`total` spread over the days, never
// more than `cap`), no club twice. On an 18:00 day it first takes the game, of the next
// SLATE_LOOKAHEAD in the list, whose clubs have had the fewest 18:00 games, and then fills
// up with whichever games there have the clubs that have played the fewest. If a month is
// too short for both legs it plays one, so every club still plays the same number of games.
//
// Returns { legs, days: [{ featured: [away, home] | null, games: [[away, home], …] }] },
// where `games` excludes the featured one; `left` counts any game it couldn't fit, which
// the gate holds at zero for every month the calendar has.
function monthPlan(n, days) {
  const leg = [];
  roundRobinRounds(n).forEach((round, r) => round.forEach(([a, b], i) => {
    if (a >= n || b >= n) return;   // the BYE of an odd league
    leg.push((r + i) % 2 ? [b, a] : [a, b]);   // home and away alternate round to round
  }));
  let plan = null;
  for (const legs of [2, 1]) {
    const games = legs === 2 ? [...leg, ...leg.map(([a, h]) => [h, a])] : leg.slice();
    const total = games.length, D = days.length;
    const played = new Array(n).fill(0), feat = new Array(n).fill(0);
    const left = games.slice(), out = [];
    for (let i = 0; i < D; i++) {
      const q = Math.min(days[i].cap, Math.floor(((i + 1) * total) / D) - Math.floor((i * total) / D));
      const used = new Set(), day = { featured: null, games: [] };
      const open = () => left.slice(0, SLATE_LOOKAHEAD).filter(([a, h]) => !used.has(a) && !used.has(h));
      const take = (g) => { left.splice(left.indexOf(g), 1); for (const c of g) { used.add(c); played[c]++; } };
      if (days[i].featured && q > 0) {
        let best = null, bestN = Infinity;
        for (const g of open()) { const s = feat[g[0]] + feat[g[1]]; if (s < bestN) { bestN = s; best = g; } }
        if (best) { take(best); feat[best[0]]++; feat[best[1]]++; day.featured = best; }
      }
      while (day.games.length + (day.featured ? 1 : 0) < q) {
        let g = null, bestN = Infinity;
        for (const c of open()) { const s = played[c[0]] + played[c[1]]; if (s < bestN) { bestN = s; g = c; } }
        g = g || left.find(([a, h]) => !used.has(a) && !used.has(h));
        if (!g) break;
        take(g);
        day.games.push(g);
      }
      out.push(day);
    }
    plan = { legs, days: out, left: left.length };
    if (!left.length) break;
  }
  return plan;
}

// The month plans, by club count and the shape of the month: there are only a handful.
const _monthPlans = new Map();
function monthPlanFor(n, days) {
  const key = `${n}|${days.map((d) => `${d.cap}${d.featured ? 'f' : ''}`).join(',')}`;
  let p = _monthPlans.get(key);
  if (!p) {
    p = monthPlan(n, days);
    if (p.left) console.warn(`[broadcast] the slate can't fit ${p.left} game(s) for ${n} clubs into ${days.length} days; clubs won't play the same number`);
    _monthPlans.set(key, p);
  }
  return p;
}

// One sport's month: an array by day of the month of [{ sod, away, home }] in time order,
// or on Cup day [{ sod, final: true }].
function buildSportMonth(sport, m0, names) {
  const end = monthEndDay(m0), salt = sportSalt(sport);
  const order = sportsShuffle(names, sportsRng(sportsHash(m0, salt, 0x5c4e)));
  const regular = [];
  for (let d = m0; d <= end; d++) {
    if (isCupDay(d)) continue;
    const sods = slateSodsFor(sport, d);
    regular.push({ day: d, sods, cap: sods.length, featured: sods.includes(SLATE_FEATURED_SOD) });
  }
  const plan = monthPlanFor(order.length, regular);
  const out = [];
  for (let d = m0; d <= end; d++) {
    if (isCupDay(d)) { const sod = finalSodOf(sport, d); out.push(sod == null ? [] : [{ sod, final: true }]); continue; }
    const i = regular.findIndex((r) => r.day === d), { sods } = regular[i], p = plan.days[i];
    // The other games go into the sport's other slots, in an order the day's seed shuffles.
    const free = sportsShuffle(sods.filter((s) => !(p.featured && s === SLATE_FEATURED_SOD)), sportsRng(sportsHash(d, salt, 0x51a7)));
    const day = [];
    if (p.featured) day.push({ sod: SLATE_FEATURED_SOD, g: p.featured });
    p.games.forEach((g, k) => { if (k < free.length) day.push({ sod: free[k], g }); });
    out.push(day.sort((x, y) => x.sod - y.sod).map(({ sod, g }) => ({ sod, away: order[g[0]], home: order[g[1]] })));
  }
  return out;
}

// One sport's games on one day. Memoised by sport, month and roster: a miss builds the
// whole month.
const _slateMemo = new Map();
const SLATE_MEMO_MAX = 16;
function sportDaySlate(sport, day, names) {
  const m0 = monthStartDay(day);
  const key = `${sport}|${m0}|${names.join('\u0001')}`;
  let month = _slateMemo.get(key);
  if (!month) {
    month = buildSportMonth(sport, m0, names);
    _slateMemo.set(key, month);
    if (_slateMemo.size > SLATE_MEMO_MAX) _slateMemo.delete(_slateMemo.keys().next().value);
  }
  return month[day - m0] || [];
}

// The whole day's slate across every sport with a script: [{ slot, sod, sport, away,
// home, final }] in time order. `scripts` is one sports script per sport. A sport with
// no script still owns its slots; they come back with no game.
function sportsSlateForDay(day, scripts) {
  const bySport = new Map();
  for (const s of scripts || []) if (s?.teams) bySport.set(sportOf(s).id, s);
  const out = [];
  for (let sod = 0; sod < SPORTS_GAMES_PER_DAY; sod++) {
    const sport = slateSportAt(day, sod);
    const script = bySport.get(sport);
    const g = script ? sportDaySlate(sport, day, sportsTeamNames(script.teams)).find((e) => e.sod === sod) : null;
    out.push({ slot: day * SPORTS_GAMES_PER_DAY + sod, sod, sport, away: g?.away || null, home: g?.home || null, final: !!g?.final });
  }
  return out;
}

// The regular-season matchup in a given global slot, from the slate: { away, home }, or
// null when the slot belongs to another sport, is a Cup-day final (the league names
// those teams) or is empty.
const _slateWarned = new Set();
function sportsMatchupForSlot(slot, teams, sport = SLATE_SPORTS[0]) {
  const names = sportsTeamNames(teams);
  if (names.length < 2) return null;
  if (!SLATE_SPORTS.includes(sport)) {
    if (!_slateWarned.has(sport)) { _slateWarned.add(sport); console.warn(`[broadcast] sport "${sport}" isn't on the slate; it has no games`); }
    return null;
  }
  const day = slotDay(slot), sod = slotSod(slot);
  if (slateSportAt(day, sod) !== sport) return null;
  const g = sportDaySlate(sport, day, names).find((e) => e.sod === sod);
  return g && !g.final ? { away: g.away, home: g.home } : null;
}

// Is a game of this script's sport being played in `slot`: a regular one off the slate,
// or the final in its own slot once the league has seeded it? A Cup-day slot with no
// final yet, and the other sport's slots, have none. The venue lights and the slate
// items on a channel both ask this.
function slateHasGame(script, slot) {
  const sport = sportOf(script).id;
  if (slateSportAt(slotDay(slot), slotSod(slot)) !== sport) return false;
  return !!postseasonOverride(sport, slot) || !!sportsMatchupForSlot(slot, script.teams, sport);
}
// The slot that `gameSecs` (seconds since in-game midnight) falls in, today.
const _slotAtGameSecs = (gameSecs) => slotDay(sportsSlotIndex()) * SPORTS_GAMES_PER_DAY
  + Math.min(SPORTS_GAMES_PER_DAY - 1, Math.max(0, Math.floor(gameSecs / (SPORTS_SLOT_GAME_MIN * 60))));

// Short 2–3 letter tag for the score bug (initials of a multi-word name, else first letters).
function sportsAbbr(name) {
  const words = String(name || '').replace(/[^A-Za-z0-9 ]/g, '').trim().split(/\s+/).filter(Boolean);
  let a = words.length > 1 ? words.map(w => w[0]).join('') : (words[0] || '');
  a = a.toUpperCase().slice(0, 3);
  return a.length >= 2 ? a : (words[0] || 'TBD').slice(0, 3).toUpperCase();
}


// Floor for how long a spoken line holds on air (a multiple of the 5s broadcast tick).
// The actual per-line hold is computed per game to stretch the play-by-play across
// SPORTS_GAME_FILL of the slot (so it auto-repaces for any slot length); this is
// just the minimum so lines never flash by even in a very long game.
const SPORTS_LINE_HOLD_MS = 10000;

// The one game airing (or destined to air) in a given global slot — outcome and all.
// PURE: same slot → same matchup, same seed, same result, on every server and every
// TV. This is the single source of truth for both the on-air narration and the
// computed standings, so the table can never disagree with what viewers saw. A World
// Series override forces the two finalists (with its own seed). Returns null if the
// roster is too thin to make a game.
// ── the injury chain ─────────────────────────────────────────────────────────
// Persistent injuries make game N depend on the games before it, which is exactly the
// thing this league's determinism forbids — unless the dependency is itself derived
// from the schedule. It is: fold the season's games forward in order, carrying who is
// hurt and until when. Nothing is stored, every server computes the same ledger, and a
// recomputation months later produces the identical answer.
//
// The chain is memoised and ADVANCED, not rebuilt: a normal slot roll costs one extra
// sim. A cold start (or a jump backwards) rebuilds from the window start, which is the
// same order of work the standings fold already does on a cache miss.
//
// `_injuryChains` is keyed by sport. Only sports whose module opts in (a `simGame` that
// reads `opts.unavailable`) ever build one — baseball has no chain and pays nothing.
// `vat` holds the men reprinted after a death (sim v2), with the slot they're fit from,
// until the first game they dress for. That's the night the booth says he's back.
const _injuryChains = new Map();   // sport -> { from, at, out: Map<name, healSlot>, vat: Map<name, healSlot> }
const INJURY_CHAIN_MAX_REBUILD = 4000;   // guardrail: never fold more than this at once

function _chainStep(script, chain, slot) {
  // Retire anyone whose time is served BEFORE this game is played.
  for (const [name, heal] of chain.out) if (heal <= slot) chain.out.delete(name);
  const live = new Set();
  for (const [name, heal] of chain.out) if (heal > slot) live.add(name);
  const gs = sportsGameForSlot(script, slot, null, live);
  if (gs) {
    const g = gs.game;
    for (const t of [g.away, g.home]) {
      for (const s of t?.skaters || []) if (chain.vat.has(s.name) && chain.vat.get(s.name) <= slot) chain.vat.delete(s.name);
    }
    for (const c of g.casualties || []) {
      const heal = healSlot(c, slot);
      const prev = chain.out.get(c.name) || 0;
      if (heal > prev) chain.out.set(c.name, heal);
      if (c.dead && heal < Number.MAX_SAFE_INTEGER) chain.vat.set(c.name, heal);
    }
  }
  // The chain at slot + 1 is what the next game is played against, so the street deaths
  // that start there are booked now.
  bookStreetDeaths(sportOf(script).id, slot + 1, chain.out, chain.vat);
  chain.at = slot + 1;
}

// ── Street deaths ────────────────────────────────────────────────────────────
// A league man who's an NPC (sports/league-npcs.js) can be killed in the street. He goes to
// the vat at once, and the league loses him from the NEXT slot, so the game airing now and
// every game before it replay as they aired. Like the sim switch, the slot comes from the
// server's clock, so the server records it once, in world_flags, and both walks (the chain
// and the standings fold) book it at that slot. Loaded at startup with the sim switches.
const STREET_DEATHS_KEY = (sport) => `sports_street_deaths:${sport}`;
const STREET_DEATHS_KEEP = INJURY_CHAIN_MAX_REBUILD;   // slots a healed record is kept for
const _streetDeaths = new Map();   // sport -> [{ name, from, heal }]
let _streetSave = Promise.resolve();   // the last write, for regress to wait on
const streetDeathsFrom = (sport, slot) => (_streetDeaths.get(sport) || []).filter(d => d.from === slot);
// The men a street death has in the vat at `slot`: from the slot he died in until he heals.
function streetVatAt(sport, slot) {
  const vat = new Set();
  for (const d of _streetDeaths.get(sport) || []) if (slot >= d.from - 1 && slot < d.heal) vat.add(d.name);
  return vat;
}
// Book this slot's street deaths into a walk's `out` (and the chain's `vat`).
function bookStreetDeaths(sport, slot, out, vat) {
  const ds = streetDeathsFrom(sport, slot);
  for (const d of ds) {
    if (d.heal > (out.get(d.name) || 0)) out.set(d.name, d.heal);
    if (vat) vat.set(d.name, d.heal);
  }
  return ds;
}
// The record, in RAM at once and then in world_flags. Returns the entry.
function recordStreetDeath(sport, name, slotNow) {
  const from = slotNow + 1;
  const d = { name, from, heal: from + reprintSlots(name, from) };
  const list = (_streetDeaths.get(sport) || []).filter(e => e.heal > slotNow - STREET_DEATHS_KEEP && !(e.name === name && e.from === from));
  list.push(d);
  _streetDeaths.set(sport, list);
  // A chain or a graph already built past `from` was built without him missing.
  const chain = _injuryChains.get(sport);
  if (chain && chain.at > from) _injuryChains.delete(sport);
  for (const k of [..._sportsGraphCache.keys()]) if (k.startsWith(`${sport}:`) && Number(k.slice(sport.length + 1).split('|')[0]) >= from) _sportsGraphCache.delete(k);
  _streetSave = setFlag('world', STREET_DEATHS_KEY(sport), JSON.stringify(list)).catch(e => console.error('[broadcast] street death record error:', e.message));
  return d;
}
async function loadStreetDeaths() {
  for (const sport of Object.keys(SPORTS)) {
    const raw = await getFlag('world', STREET_DEATHS_KEY(sport)).catch(() => null);
    if (!raw) continue;
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) _streetDeaths.set(sport, list.filter(d => d && typeof d.name === 'string' && Number.isFinite(d.from) && Number.isFinite(d.heal)));
    } catch { /* a malformed record books nobody */ }
  }
}

// The chain folded up to (not including) `slot`, or null for a sport with no sim.
function chainAt(script, slot, windowStart) {
  const sport = sportOf(script).id;
  if (typeof sportsSimGame !== 'function') return null;
  const from = Number.isFinite(windowStart) ? windowStart : slot - 64;
  let chain = _injuryChains.get(sport);
  // Rebuild when there is no chain, when the window moved (a new season), or when the
  // caller asks about a slot the chain has already passed — a backwards jump can't be
  // served by advancing.
  if (!chain || chain.from !== from || chain.at > slot) {
    chain = { from, at: from, out: new Map(), vat: new Map() };
    bookStreetDeaths(sport, from, chain.out, chain.vat);   // no step before the window books these
    _injuryChains.set(sport, chain);
  }
  if (slot - chain.at > INJURY_CHAIN_MAX_REBUILD) { chain.at = slot - INJURY_CHAIN_MAX_REBUILD; chain.out.clear(); chain.vat.clear(); }
  while (chain.at < slot) _chainStep(script, chain, chain.at);
  return chain;
}

// Who cannot play at `slot`. Returns a Set of names (empty for a sport with no chain).
function ledgerAt(script, slot, windowStart) {
  const chain = chainAt(script, slot, windowStart);
  // Serve a COPY: the sim must not be able to mutate the chain it was derived from.
  const out = new Set();
  if (chain) for (const [name, heal] of chain.out) if (heal > slot) out.add(name);
  return out;
}

// The men the vat still has at `slot`.
function inVatAt(script, slot, windowStart) {
  const chain = chainAt(script, slot, windowStart);
  const vat = new Set();
  if (chain) for (const [name, heal] of chain.vat) if (heal > slot) vat.add(name);
  return vat;
}

// The men fit at `slot` who haven't played since the vat reprinted them.
function vatReturnsAt(script, slot, windowStart) {
  const chain = chainAt(script, slot, windowStart);
  const back = new Set();
  if (chain) for (const [name, heal] of chain.vat) if (heal <= slot) back.add(name);
  return back;
}

// ── Sim versions by slot ─────────────────────────────────────────────────────
// A sport's sim can be replaced, but a game that has aired must replay as it aired: the
// standings, the recaps and the team cards all re-simulate past slots. So a new version
// plays from a slot the server records once, in world_flags, the first time it sees the
// script ask for it (`@sim 2` in the .bsm, sports_pools.sim.version): the first slot of
// the next in-game day, which is in the future when it's recorded. A script that stops
// asking records an end slot the same way, and the games that aired under the version
// still replay under it. The slots come from the in-game clock, which lives in the
// database and staff can skip, so nothing outside the server could check a slot written
// into content; that's why the server records it. world_flags is runtime state, so a
// deploy never rewrites the record. It's loaded at startup, before any game is
// simulated, and read synchronously after.
// Each version past 1 has a record of its own (v2's key predates v3, so it keeps its
// name). A slot plays the highest version whose window it falls in, else v1.
const SIM_SWITCH_KEY = (sport, v = 2) => `sports_sim_v${v}:${sport}`;
const simKey = (sport, v = 2) => (v === 2 ? sport : `${sport}:v${v}`);
const _simSwitch = new Map();   // simKey(sport, v) -> { from, until? }
const _simSwitchWarned = new Set();
function simVersionFor(sportId, slot) {
  const vs = SPORTS[sportId]?.simVersions || [1, 2];
  for (const v of [...vs].sort((x, y) => y - x)) {
    if (v < 2) break;
    const s = _simSwitch.get(simKey(sportId, v));
    if (!s || !Number.isFinite(s.from) || slot < s.from) continue;
    if (Number.isFinite(s.until) && slot >= s.until) continue;
    return v;
  }
  return 1;
}
// The record to write, given the one there is, whether the script asks for v2 and the
// current slot; null when nothing changes. A version switched off after it played can't
// be switched back on (that would need a third), but one switched off before its first
// slot can.
function nextSimSwitch(cur, want, slotNow) {
  const nextDay = (Math.floor(slotNow / SPORTS_GAMES_PER_DAY) + 1) * SPORTS_GAMES_PER_DAY;
  const neverPlayed = cur && Number.isFinite(cur.until) && cur.until <= cur.from;
  if (want && (!cur || neverPlayed)) return { from: nextDay };
  if (!want && cur && !Number.isFinite(cur.until)) return { from: cur.from, until: Math.max(cur.from, nextDay) };
  return null;
}
async function loadSimSwitches() {
  for (const [sport, mod] of Object.entries(SPORTS)) for (const ver of (mod.simVersions || []).filter((x) => x >= 2)) {
    const raw = await getFlag('world', SIM_SWITCH_KEY(sport, ver)).catch(() => null);
    if (!raw) continue;
    try {
      const v = JSON.parse(raw);
      if (Number.isFinite(v?.from)) _simSwitch.set(simKey(sport, ver), { from: v.from, ...(Number.isFinite(v.until) ? { until: v.until } : {}) });
    } catch { /* a malformed record plays v1, as no record does */ }
  }
}
// From the heartbeat, once a minute: record the switch for any sport whose script now
// asks for a version it hasn't got, or stops asking for one it has.
async function recordSimSwitches() {
  const env = getEnvironmentState();
  if (!env?.date || !Number.isFinite(env?.minutes)) return;   // the clock isn't loaded yet
  for (const [sport, mod] of Object.entries(SPORTS)) for (const ver of (mod.simVersions || []).filter((x) => x >= 2)) {
    const script = await anySportsScript(sport);
    if (!script) continue;
    const key = simKey(sport, ver);
    const cur = _simSwitch.get(key) || null;
    const want = Number(script.sim?.version) >= ver;
    const next = nextSimSwitch(cur, want, sportsSlotIndex());
    if (!next) {
      if (want && cur && Number.isFinite(cur.until) && !_simSwitchWarned.has(key)) {
        _simSwitchWarned.add(key);
        console.warn(`[broadcast] ${sport} sim v${ver} played slots ${cur.from}-${cur.until - 1} and was switched off; it can't be switched back on`);
      }
      continue;
    }
    await setFlag('world', SIM_SWITCH_KEY(sport, ver), JSON.stringify(next));
    _simSwitch.set(key, next);
    console.log(`[broadcast] ${sport} sim v${ver} ${Number.isFinite(next.until) ? `ends at slot ${next.until}` : `starts at slot ${next.from}`}`);
  }
}

// The seed a slot's game is played on, and its pitches and balls in play drawn from.
const sportsSeedFor = (slot, override) => sportsHash(slot >>> 0, override?.worldSeries ? 0x77 : 0x00);
function sportsGameForSlot(script, slot, override, unavailable) {
  const seed = sportsSeedFor(slot, override);
  // a final's teams come seeded, the top seed first, and the top seed is the home side
  const matchup = override?.teams
    ? { away: override.teams[1], home: override.teams[0] }
    : sportsMatchupForSlot(slot, script.teams, sportOf(script).id);
  if (!matchup) return null;
  // The whole club list rides along. A sport whose rosters belong to the LEAGUE rather
  // than to the game (hockey deals each club a disjoint, permanent six) can't derive
  // them from two team names alone; baseball ignores it.
  matchup.teams = sportsTeamNames(script.teams);
  // And each club's authored identity, so the sim's profile wears the club's colours.
  if (script.clubs) matchup.clubs = script.clubs;
  // And its bullpen and dugout (Deadball sim v5: sports_pools.bullpens).
  if (script.bullpens) matchup.bullpens = script.bullpens;
  // `unavailable` is the injury chain's answer for this slot. Passing it in explicitly
  // (rather than looking it up here) is what stops the chain recursing into itself
  // while it is being built.
  // The sim version is the slot's (simVersionFor); v2 also needs the seed, which its new
  // plays draw from on a stream of their own.
  const version = simVersionFor(sportOf(script).id, slot);
  // `day` picks a fixed-roster sport's squads for the season (Deadball v3, clubRosters).
  const game = sportsSimGame(script, matchup, script.players, sportsRng(seed), { ...(unavailable ? { unavailable } : {}), version, seed, day: slotDay(slot), important: !!override?.worldSeries, ...(script.sim?.firstGen ? { firstGen: true } : {}) });
  return { game, seed, matchup, unavailable: unavailable || null };
}

// Build the play-by-play VINE graph for one simulated game. Selective narration keeps
// on-air pacing watchable: every scoring play is called (+ a running score line), half
// framing is always called, routine outs/hits are sampled and capped per half. All
// line choices draw from a narration rng seeded off the game seed, so the words are
// identical on every TV (a separate stream from the result rng, so narration variety
// never perturbs the outcome).
// `opts.slotMs` paces the game to a slot of that length instead of the clock's (regress runs the
// live 3:1 clock and the 1:1 one without a database).
function assembleSportsGraph(script, broadcastId, slot, override, opts = {}) {
  const slotLen = () => opts.slotMs || sportsSlotMs();
  const announcer = script.announcer || 'your announcer';
  const pools = script.pools || {};
  const ws = !!override?.worldSeries;                       // a final's takeover?
  // The aired game is played by whoever is FIT — the injury chain, anchored to the same
  // season window the standings fold walks, so the broadcast and the table always agree
  // about who was missing.
  const gs = sportsGameForSlot(script, slot, override,
    ledgerAt(script, slot, injuryWindowStart(sportOf(script).id, slot)));
  if (!gs) return null;
  const game = gs.game;
  const nrng = sportsRng(gs.seed ^ 0x9e3779b9);
  const pick = (...keys) => sportsPick(pools, nrng, ...keys);
  // The venue's line and the final's package draw from a stream of their own, so adding them
  // moved no line the booth already picks.
  const xrng = sportsRng(sportsHash(gs.seed, 0x11fe));
  const xpick = (...keys) => sportsPick(pools, xrng, ...keys);
  const vrng = sportsRng(sportsHash(gs.seed, 0x7a7));
  // the club history's lines, from a stream of their own like the vat's
  const lrng = sportsRng(sportsHash(gs.seed, 0x10e));
  const { away, home, awayScore, homeScore, beats } = game;

  const nodes = {};
  let n = 0, prevId = null, startId = null;
  const add = (data) => {
    const id = `sp_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  add({ type: 'start' });
  // A `@theme` rides the card as it does on the news: the network's open starts with the
  // card, plays through once, and the card holds until it ends. It names the sport that follows
  // (`warm`), so a set can get the game's 3-D view ready while the open plays.
  if (script.title) add({ type: 'title_card', graphic_id: script.title, theme: script.theme || null, warm: sportOf(script).id });

  const winner = () => (homeScore === awayScore ? '' : (homeScore > awayScore ? home.name : away.name));

  // A spoken line, optionally carrying the score-bug and/or a full-screen broadcast
  // "graphic" FX (home-run trajectory, final-score card, extra-innings hype). The FX
  // rides the say node exactly like the score-bug and is pushed to TV watchers when
  // the line airs; the client animates it. See _applySportsFx in tv.js.
  // `meta` is a sport's pacing hints: `cue` (the moment of play this line describes) and
  // `opt` (a line the pacer may cut). Only a sport with `paceCalls` reads them.
  // Every spoken line of the booth, the recap reel's included: `lex` is the script's
  // pronunciations for the words in it (its ::say block) and `voice` the booth's own voice
  // (@voice), and both ride to the client with the line.
  // `meta.play` names the moment a line calls (a goal, a home run, a fight): who it was
  // good for and who it hurt. It never goes to a client. The tick ships it on
  // `broadcast.message`, so the people in the room can react to the play rather than
  // to the words (plugins/sports-banter).
  const booth = (node) => { const lex = sportsLexFor(node.text, script.say); return { ...node, ...(lex ? { lex } : {}), ...(script.voice ? { voice: script.voice } : {}), ...(script.announcer ? { speaker: script.announcer } : {}) }; };
  const say = (line, tok, sb, graphic, gd, meta) => { if (!line) return; const text = sportsFill(line, tok).trim(); if (!text) return; add(booth({ type: 'say', text, style: 'raw', ...(sb ? { scorebug: sb } : {}), ...(graphic ? { graphic } : {}), ...(gd ? { gameday: gd } : {}), ...(meta && meta.cue ? { _cue: meta.cue } : {}), ...(meta && meta.opt ? { _opt: meta.opt } : {}), ...(meta && meta.excite ? { excite: meta.excite } : {}), ...(meta && meta.mood ? { mood: meta.mood } : {}), ...(meta && meta.talk ? { _talk: meta.talk } : {}), ...(meta && meta.play ? { play: meta.play } : {}), ...(meta && meta.call ? { call: true } : {}), ...(meta && meta.song ? { song: meta.song } : {}) })); };

  // ── the desk and the booth ───────────────────────────────────
  // A sequence at this moment of the game, if the show's entry has one (sequences.js): two people
  // at KSAB5's desk before the first pitch, in a break and after the final, and the two men calling
  // the game on camera in the ground's press box (`booth_*`). `at` is where the game has got to, a
  // beat or null or 'end', and the facts are counted up to there (sports/facts.js); `cut` is the
  // moment a `booth_cut` is for. Its lines come off the show's own seed, so no line the booth picks
  // moves. True when a segment aired, so a narrator can drop the line it stood in for.
  const plays = playsOf(game, gs.seed, script.venue || null);
  const deskNow = (when, at, sb, cut = null) => {
    const sport = sportOf(script).id, cache = _standingsCaches.get(sport) || {};
    const fctx = { season: cache.extras, clubs: script.clubs, records: (t) => recordOf(t, sport), rows: cache.rows, ...(sport === 'baseball' ? { plays } : {}) };
    const data = {
      ...factsAt(sport, game, at, fctx), ...(cut ? cutFacts(sport, cut, fctx) : {}),
      announcer, analyst: script.analyst || '', venue: venueSaid(script) || '',
    };
    const seg = deskSegment(graphicsCache, { broadcast: broadcastId, when, seed: `${slot}|${when}|${data.section}`, npcOf: (id) => world.npcs.get(id), data });
    seg?.lines.forEach((l, n) => say(l.name ? `${l.name} says, "${l.text.replace(/"/g, "'")}"` : l.text, {}, sb, deskOverlay(seg, l, n), null, { ...(l.excite ? { excite: l.excite } : {}), ...(l.mood ? { mood: l.mood } : {}), talk: talkHold(l.text, BROADCAST_TICK_MS) }));
    return !!seg;
  };
  // The one cut to the booth this game gets, if any (sports/facts.js boothCuts): drawn from a stream
  // of its own, so no other line moves. The narrator cuts away after that beat's call.
  const boothCut = pickBoothCut(sportOf(script).id, boothCuts(sportOf(script).id, game), sportsRng(sportsHash(gs.seed, 0xb0c7)));

  // ── the sport seam ──────────────────────────────────────────────────────────
  // Everything above this line is sport-agnostic: the node chain, the say/pick
  // helpers, the seeded narration rng. The `else` is Deadball's (halves, bases, RBI, extra
  // innings), in sports/baseball-narrator.js.
  //
  // A sport that isn't baseball exports `narrate` and gets handed the middle: it
  // emits its own pre-game, its own play-by-play and its own final off the same
  // primitives, and control returns here for the shared tail (the recap reel, the
  // pacing, the graph). Adding a third sport touches this file nowhere else.
  // See plugins/broadcast/sports/hockey-narrator.js.
  const sportMod = sportOf(script), tape = new Map();
  let outroId = null;
  if (typeof sportMod.narrate === 'function') {
    const r = sportMod.narrate({
      script, game, gs, slot, ws, announcer, analyst: script.analyst || '', pools, nrng, desk: deskNow, boothCut,
      sport: sportMod, add, say, pick, abbr: sportsAbbr,
      // Bound to THIS sport's table — a narrator asking for a record must not be able
      // to accidentally read the other league's.
      recordOf: (team) => recordOf(team, sportMod.id),
      standings: ((_standingsCaches.get(sportMod.id) || {}).rows || []).slice(0, 8),
      // every man's season so far (a sport's summariseExtras), for the stat lines a narrator
      // puts on its payloads
      season: (_standingsCaches.get(sportMod.id) || {}).extras || null,
      pregame: (opts) => pregameFx(sportMod.id, (_standingsCaches.get(sportMod.id) || {}).rows, opts),
      // where tonight's game is (what the booth calls it, and the venue's stamp for the 3-D view's
      // fly-in), and on the night of the final, its package read out under `prefix`
      venue: { said: venueSaid(script), name: script.venue?.name || '', rev: venueFor(script)?.rev || '', finalOpen: script.venue?.finalOpen || null },
      finalPackage: (prefix, bug, opts) => sayFinalPackage(finalPackageFor(sportMod, script, game, opts), prefix, xpick, say, bug),
      xpick,
      // the season's finalists, for the champions' seed on Cup night
      seasonState: seasonOf(sportMod.id),
      // and which Cup it is, for centre ice
      finalNo: finalNumber(sportMod.id),
      // The vat: who's back tonight from a reprint, and the lines about it, drawn from a
      // stream of their own so no line the booth already picks moves.
      vatBack: vatReturnsAt(script, slot, injuryWindowStart(sportMod.id, slot)),
      vpick: (...keys) => sportsPick(pools, vrng, ...keys),
      // Each club's past and the two clubs' finals against each other (sports/club-lore.js), and
      // the picker for their lines, on a stream of its own so no other line moves.
      lore: loreFor(sportMod.id, home.name, away.name),
      lpick: (...keys) => sportsPick(pools, lrng, ...keys),
      // the season's storyline about either club, from the sport's highlight show (one line)
      // the booth's segments off the sport's highlight show: before, in the breaks, at the end
      booth: boothSegmentsFor(script, game, slot),
      slotsPerDay: SPORTS_GAMES_PER_DAY,
      lastId: () => prevId,
      onPlay: (i, gd) => tape.set(i, gd),
    }) || {};
    outroId = r.outroId || null;
  } else {
    // Deadball's play-by-play (sports/baseball-narrator.js), a pure module so a gate can run a
    // game's real lines without this file (scripts/shapes/parkclock-smoke.mjs).
    outroId = narrateBaseball({
      // the final's facts (the package's tape, road and series), for the booth during the game
      finalFacts: () => finalPackageFor(sportMod, script, game).facts,
      script, game, gs, ws, announcer, pools, nrng, pick, xpick, say, winner, nodes, startId, desk: deskNow, boothCut,
      sport: sportMod, fillMs: slotLen() * SPORTS_GAME_FILL, abbr: sportsAbbr, ordinal: sportsOrdinal,
      recordOf: (team) => recordOf(team),
      pregame: (opts) => pregameFx('baseball', (_standingsCaches.get('baseball') || {}).rows, opts),
      standings: gamedayStandings('baseball'), leaders: gamedayLeadersFor('baseball'), ledger: gamedayLedger('baseball'),
      seasonState: seasonOf(sportMod.id), venueRev: venueFor(script)?.rev || '', venueSaid, liveHoldS: LIVE_HOLD_S,
      lore: loreFor('baseball', home.name, away.name), loreRand: lrng,
      booth: boothSegmentsFor(script, game, slot),
      finalPackage: (prefix, bug, opts) => sayFinalPackage(finalPackageFor(sportMod, script, game, opts), prefix, xpick, say, bug),
      lastId: () => prevId,
    }).outroId;
  }

  // Post-game recap reel (featured blocks only). A featured `@airtime` game fills ~85%
  // of its long block, leaving a tail that would otherwise just park on the final card.
  // Instead, roll a recap of TODAY'S EARLIER FINALS — the same in-game day's prior slots
  // — so viewers see more baseball. These are already-computed games (pure per-slot
  // results; the standings fold counts each slot exactly once), so recapping them shows
  // more games without adding any: nothing is simulated or booked here, only re-shown.
  // Not during a final (the finalists own the screen) or the day's first slot (no
  // earlier games yet). Recap nodes are tagged `_recap` so the pacer fills the tail with
  // them instead of parking. Deterministic → identical reel on every TV.
  const slotOfDay = ((slot % SPORTS_GAMES_PER_DAY) + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY;
  const featured = Array.isArray(script.airSlots) && script.airSlots.length > 0;
  if (featured && !ws && slotOfDay > 0) {
    add(booth({ type: 'say', text: 'Around the league: here’s how the earlier games finished today.', style: 'raw', _recap: true }));
    for (let e = slot - slotOfDay; e < slot; e++) {
      const rg = sportsGameForSlot(script, e, null);
      if (!rg) continue;
      const { away: ra, home: rh, awayScore: ras, homeScore: rhs } = rg.game;
      const rWin = ras === rhs ? '' : (ras > rhs ? ra.name : rh.name);
      const rBug = {
        sport: sportMod.id, away: ra.name, home: rh.name,
        awayAbbr: sportsAbbr(ra.name), homeAbbr: sportsAbbr(rh.name),
        awayScore: ras, homeScore: rhs, status: 'FINAL',
      };
      const rFx = {
        overlayType: 'sportsfx', kind: 'gamewin', winner: rWin,
        loser: rWin === ra.name ? rh.name : ra.name,
        winScore: rWin === ra.name ? ras : rhs, loseScore: rWin === ra.name ? rhs : ras,
        away: ra.name, home: rh.name, awayScore: ras, homeScore: rhs, duration: 4.4,
      };
      add(booth({ type: 'say', text: `Final: ${ra.name} ${ras}, ${rh.name} ${rhs}.`, style: 'raw', scorebug: rBug, graphic: rFx, _recap: true }));
    }
  }

  // Pace the play-by-play to fill ~SPORTS_GAME_FILL of the slot (auto-repaces for any
  // number of lines), then use the remainder for the recap reel (featured) or park the
  // final sign-off on screen (a "final / next game soon" lull) — never looping the live
  // game mid-slot. Per-line hold rounds DOWN to the tick grid so the quantized on-air
  // time can't overrun the slot; the tail then pads up to the exact slot boundary. All
  // deterministic → every TV repaces, reels, and parks identically.
  const floorTick = (ms) => Math.floor(ms / BROADCAST_TICK_MS) * BROADCAST_TICK_MS;
  const slotMs = slotLen();
  const allSayIds = Object.keys(nodes).filter((id) => nodes[id].type === 'say');
  const gameSayIds = allSayIds.filter((id) => !nodes[id]._recap);
  const recapSayIds = allSayIds.filter((id) => nodes[id]._recap);
  let lastFloor;
  // What a paced game may borrow from the post-game tail, for its breaks: all of it but a
  // minute, and what the recap reel needs at its floor.
  const tailMs = slotMs * (1 - SPORTS_GAME_FILL);
  const spareMs = Math.max(0, tailMs - 60000 - recapSayIds.length * SPORTS_LINE_HOLD_MS);
  if (typeof sportMod.paceCalls === 'function') {
    // A sport that calls the play in short lines paces each line by its length and cuts
    // optional lines on a short slot (see sports/hockey-pacing.js).
    const order = [];
    for (let id = startId; id; id = nodes[id].next) order.push(id);
    const lines = order.filter((id) => nodes[id].type === 'say' && !nodes[id]._recap).map((id) => nodes[id]);
    const { holds, gaps, dropped } = sportMod.paceCalls(lines, slotMs * SPORTS_GAME_FILL, BROADCAST_TICK_MS, { spareMs });
    let prev = null;
    for (const id of order) {
      const nd = nodes[id];
      if (dropped.has(nd)) { if (prev) nodes[prev].next = nd.next; if (prevId === id) prevId = prev; delete nodes[id]; continue; }
      if (holds.has(nd)) nd.holdMs = holds.get(nd);
      delete nd._cue; delete nd._opt;
      prev = id;
      // a silence of its own, so the line's caption and voice keep the line's length
      if (gaps?.get(nd)) {
        const wid = `${id}_gap`, ms = gaps.get(nd);
        nodes[wid] = { type: 'wait', seconds: ms / 1000, holdMs: ms, next: nd.next };
        nd.next = wid;
        if (prevId === id) prevId = wid;
        prev = wid;
      }
    }
    lastFloor = SPORTS_LINE_HOLD_MS;
  } else {
    // (two people talking keep their own pace, and the play has the rest of the time)
    const talkIds = gameSayIds.filter((id) => nodes[id]._talk), talkMs = talkIds.reduce((a, id) => a + nodes[id]._talk, 0);
    const perLine = Math.min(90000, Math.max(SPORTS_LINE_HOLD_MS, floorTick((slotMs * SPORTS_GAME_FILL - talkMs) / Math.max(1, gameSayIds.length - talkIds.length))));
    for (const id of gameSayIds) nodes[id].holdMs = nodes[id]._talk || perLine;
    lastFloor = perLine;
  }
  for (const id of allSayIds) if (nodes[id]) delete nodes[id]._talk;
  if (recapSayIds.length) {
    const recapPerLine = Math.min(45000, Math.max(SPORTS_LINE_HOLD_MS, floorTick((tailMs - (sportMod.id === 'hockey' ? spareMs : 0)) / recapSayIds.length)));
    for (const id of recapSayIds) nodes[id].holdMs = recapPerLine;
    lastFloor = recapPerLine;
  }

  // A title card holds as the walker holds it (nodeHoldMs), so a card carrying the
  // network's theme is counted for the theme's length, not the bare card's ten seconds.
  const holdOf = (nd) => (nd.type === 'start' ? 0 : Math.ceil((nd.type === 'title_card' ? nodeHoldMs({ type: 'title_card', data: nd }) : (nd.holdMs ?? 5000)) / BROADCAST_TICK_MS) * BROADCAST_TICK_MS);
  const played = Object.values(nodes).reduce((sum, nd) => sum + holdOf(nd), 0);
  const tail = nodes[prevId] || nodes[outroId];
  if (tail) tail.holdMs = Math.max(lastFloor, slotMs - (played - holdOf(tail)));
  // How long the game's content runs: everything but the parked tail past its own line.
  // The next game waits this long for it (_sportsHold), so only the park is ever cut.
  const contentMs = tail ? played - holdOf(tail) + Math.min(holdOf(tail), Math.ceil(lastFloor / BROADCAST_TICK_MS) * BROADCAST_TICK_MS) : played;
  // Each Gameday payload says how long its line holds, so a view can pace the play to it. A
  // sport with `holdSpansGap` (Deadball) counts on to the next payload instead, the lines with
  // no payload between included, so the park plays on through the booth's talk rather than
  // standing still once its own line's done.
  if (sportMod.holdSpansGap) {
    let gdId = null;
    for (let id = startId; id; id = nodes[id].next) {
      const nd = nodes[id];
      if (nd._recap) { gdId = null; continue; }
      if (nd.gameday && nd.holdMs) { gdId = id; nd.gameday = { ...nd.gameday, hold: 0 }; }
      if (gdId) nodes[gdId].gameday.hold += holdOf(nd);
    }
  } else {
    for (const id of Object.keys(nodes)) {
      const nd = nodes[id];
      if (nd.gameday && nd.holdMs) nd.gameday = { ...nd.gameday, hold: holdOf(nd) };
    }
    // A sport with `paceClock` (Cluster Puck) is also told how long each payload has on air
    // before the next (`spanMs`, everything between counted), so it can set a pace for its
    // game clock that the rink runs steadily between the plays.
    if (typeof sportMod.paceClock === 'function') {
      const order = [];
      let gd = null;
      for (let id = startId; id; id = nodes[id].next) {
        const nd = nodes[id];
        if (nd._recap) { gd = null; continue; }
        if (nd.gameday && nd.holdMs) { gd = nd.gameday; gd.spanMs = 0; order.push(gd); }
        if (gd) gd.spanMs += holdOf(nd);
      }
      sportMod.paceClock(order);
    }
  }

  // When the chain ends the walker restarts at _start on its own. Keying _broadcastId
  // to the global slot resets the blackboard when the slot rolls, so the shared graph
  // re-seeds to the next game — the same instant on every TV.
  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:sport:${slot}${ws ? ':ws' : ''}`;
  graph._contentMs = contentMs;
  if (tape.size) _keepTape(sportMod.id, slot, ws, game, tape);
  // its sport, for a final's start partway into its slot (sportsAiringElapsedSec)
  graph._script = { sport: sportOf(script).id };
  // The whole game is decided the instant it's assembled (the play-by-play just
  // reveals it over the airing). Stash the outcome so the tick can announce it to
  // the betting system — the result is known at bet-lock time, paid at air's end.
  graph._game = { away: away.name, home: home.name, awayScore, homeScore, winner: winner() };
  // Where the park stands, when the script names it (sports_pools.venue.site), so each
  // line's payload can carry the weather over it as the line airs (gamedayOnAir), and the
  // middle tile of its block, which `venue.roof` answers for.
  const site = script.venue?.site, blk = site?.block;
  graph._venueSite = Number.isFinite(site?.x) && Number.isFinite(site?.y) ? {
    x: site.x, y: site.y,
    ...(blk && [blk.x0, blk.x1, blk.y0, blk.y1].every(Number.isFinite) ? { mid: { x: Math.round((blk.x0 + blk.x1) / 2), y: Math.round((blk.y0 + blk.y1) / 2) } } : {}),
  } : null;
  return graph;
}

// ── Background league heartbeat ──────────────────────────────────────────────
// The league runs on the clock, not on viewership. Once a minute we resolve the
// current slot's game and emit `sports.game` for every sports channel, so betting
// opens/settles and the (computed) standings advance even with nobody watching —
// a purely internal event, zero client egress. Deduped per (channel, game) so a
// game is announced once per slot. The result is deterministic, so this agrees
// exactly with whatever any TV is showing.
// Each game is announced ONCE, however many channels carry it (KSAB5, and KSAB-TV relaying
// it): keyed by game id, cleared when the slot moves on.
const _sportsHeartbeat = new Set();   // gameIds announced this slot
let _sportsHeartbeatSlot = null;
// Every sports broadcast on every channel that is AIRING RIGHT NOW. The old
// version took the first sports item in each playlist and ignored airtime, which
// was fine while Deadball was the only sport and silently wrong the moment a
// second one shares KSAB-TV — the evening game would never be seen by the
// heartbeat, the standings, or the betting plugin.
// The channel carrying `sport`'s game right now, or null between games: a seat in the stands
// (plugins/stands) is a receiver tuned to the game being played in front of it.
// A channel's on-air name, as the TV's network tag sets it (tv.js _networkLabel): the station's
// calls without a trailing TV, and its number. A seat's view puts it on the big screen's bug.
export function channelLabel(channelId) {
  const st = channelRuntime.get(channelId);
  const calls = String(st?.stationName || '').replace(/[-\s]*(TV|television)$/i, '').trim();
  return calls ? `${calls}${st.number > 0 ? ` ${st.number}` : ''}` : '';
}
export function liveSportsChannel(sport) {
  for (const c of sportsChannels()) if (sportOf(c.script).id === sport) return c.channelId;
  return null;
}

// ── Games ahead, and the break in the one on now (plugins/stands) ────────────────
// A ticket is for one game, named by its slot. These are sync and read only RAM: the slate is a
// pure function of the slot, and the channel's last Gameday payload says whether it's in a break.
// The slot of `sport`'s game on the air now (a held-over game's own slot), or null.
export function liveSportsSlot(sport) {
  for (const c of sportsChannels()) if (sportOf(c.script).id === sport) return sportsAiringSlot(c.script);
  return null;
}
// `sport`'s next `count` games from the one on now, looking `look` slots ahead:
// [{ slot, away, home, hour, days, final, now }]. `hour` is when it starts, in-game (20 for a 20:00 final), and `days`
// how many in-game days from today (0 today, 1 tomorrow).
export function sportsGamesAhead(sport, count = 4, look = 16) {
  const script = rerunScript(sport);
  if (!script) return [];
  const live = liveSportsSlot(sport), cur = sportsSlotIndex(), out = [];
  for (let slot = live ?? cur; slot < cur + look && out.length < count; slot++) {
    if (slot !== live && (slot < cur || !sportsAiring(script, slot))) continue;
    const o = postseasonOverride(sport, slot), m = o ? { away: o.teams[1], home: o.teams[0] } : sportsMatchupForSlot(slot, script.teams, sport);
    if (!m) continue;
    out.push({ slot, away: m.away, home: m.home, hour: slateStartHour(sport, slot), days: slotDay(slot) - slotDay(cur), final: !!o, now: slot === live });
  }
  return out;
}
// Whether `slot` is `sport`'s first game of its season (plugins/stands regulars: a fan who never misses
// an opener). Pure off the slate, and at most a month of slots walked, once a game.
export function sportsSeasonOpener(sport, slot) {
  if (!Number.isFinite(slot)) return false;
  const start = seasonCalendar(sport, slot).seasonStartSlot;
  if (slot < start) return false;
  for (let c = start; c < slot; c++) if (slateSportAt(slotDay(c), slotSod(c)) === sport) return false;
  return slateSportAt(slotDay(slot), slotSod(slot)) === sport;
}
// Whether `sport`'s game on the air now is in an intermission: { channelId, slot, inBreak, msIn, msLeft },
// or null with no game on. A break runs from its intermission payload to that payload's `resume` cue
// (sports/hockey-pacing.js); the last one, after the final period, has none and isn't a break.
export function sportsBreakNow(sport, nowMs = Date.now()) {
  const channelId = liveSportsChannel(sport);
  if (!channelId) return null;
  const st = channelRuntime.get(channelId), gd = st?.lastGameday;
  const slot = liveSportsSlot(sport);
  const resume = gd?.type === 'intermission' ? gd.cues?.find((c) => c.ev === 'resume')?.ms : null;
  const msIn = nowMs - (st?.lastGamedayAt || 0);
  if (resume == null || msIn >= resume) return { channelId, slot, inBreak: false };
  return { channelId, slot, inBreak: true, msIn, msLeft: resume - msIn };
}

// ── Reruns ────────────────────────────────────────────────────────────────────
// A game is a pure function of its slot, so the last one played can be aired again to one
// player without being stored: its graph is rebuilt from the slot and walked on a channel state
// of the player's own, from the top, and the last picture holds when it ends. It's on channel
// `rerun:<sport>`, which no set is tuned to, so only a view that asks for it draws it (a box's
// suite screen, plugins/stands). Nothing reaches the betting desk or the standings: those come
// from the heartbeat, never an airing.
const RERUN_LOOKBACK = 64;   // slots searched back for the last game
const _reruns = new Map();   // playerId -> { channelId, graph, state, startMs, endsMs, lastMsgKey }
function rerunScript(sport) {
  let fallback = null;
  for (const st of channelRuntime.values()) for (const i of st.playlist || []) {
    if (i.playback_mode !== 'sports' || !i.sportsScript || sportOf(i.sportsScript).id !== sport) continue;
    if (i.sportsScript._slate) return i.sportsScript;
    fallback ||= i.sportsScript;
  }
  return fallback;
}
// The slot of `sport`'s most recent finished game, or null.
export function lastSportsSlot(sport) {
  const script = rerunScript(sport);
  if (!script) return null;
  const now = sportsSlotIndex();
  for (let slot = now - 1; slot >= now - RERUN_LOOKBACK; slot--) if (sportsAiring(script, slot)) return slot;
  return null;
}
// Starts the last game of `sport` from its first pitch for this player; the channel id it airs
// on, or null when there's no game to rerun.
export function startSportsRerun(playerId, sport) {
  const script = rerunScript(sport), slot = lastSportsSlot(sport);
  if (!script || slot == null) return null;
  const channelId = `rerun:${sport}`, nowMs = Date.now();
  // sitting down again in the same suite carries on with the tape that's in
  const had = _reruns.get(playerId);
  if (had?.channelId === channelId && had.slot === slot && nowMs < had.endsMs) return channelId;
  const graph = getSportsGraph(script, slot, overrideFor(script, slot));
  if (!graph) return null;
  const state = { channelId, channelType: 'scheduled', scheduleMode: 'daily', studioZoneId: null, lastMsgKey: '',
    graphBlackboard: { currentNode: null, waitUntil: null, npcAnchor: null, npcAnchorId: null, activeBroadcastId: null, hostAbsent: false, absentDetectedAt: null, techDiffMode: false, standbyCardUp: false, airedAny: false } };
  _reruns.set(playerId, { channelId, graph, state, slot, startMs: nowMs, endsMs: nowMs + _graphDurationSec(graph) * 1000 });
  return channelId;
}
export function stopSportsRerun(playerId) { _reruns.delete(playerId); }
on('player.logout', ({ id }) => { if (id) _reruns.delete(id); });
// a view that mounts after the rerun started asks for what's on screen (the client's tv_catchup)
on('tablet_tv.catchup', ({ playerId }) => {
  const r = _reruns.get(playerId);
  if (!r) return;
  for (const overlay of [r.lastScorebug, r.lastGameday]) if (overlay) sendToPlayer(playerId, { type: 'tv_overlay', channelId: r.channelId, overlay });
});

// One beat of every rerun, sent to its one viewer as a tuned set gets it. A rerun past its end
// sends nothing more, so the screen holds on the last picture.
function _rerunPass(nowMs) {
  for (const [pid, r] of _reruns) {
    if (nowMs > r.endsMs) continue;
    const player = world.players.get(pid);
    if (!player) { _reruns.delete(pid); continue; }
    let result;
    try { result = tickBroadcastGraph(r.channelId, r.graph, r.state, nowMs, 0); } catch (err) { console.error('[broadcast] rerun:', err.message); _reruns.delete(pid); continue; }
    if (!result || result.key === r.state.lastMsgKey) continue;
    r.state.lastMsgKey = result.key;
    const channelId = r.channelId;
    if (result.style === 'overlay') { sendToPlayer(pid, { type: 'tv_overlay', channelId, overlay: result.overlay ?? null }); continue; }
    if (result.style === 'live_relay') continue;
    const formatted = formatMessage(result.text, 'tv', null, result.style);
    if (formatted) sendToPlayer(pid, { type: 'broadcast', message: formatted, channel: channelId, style: result.style || 'raw', ...(result.duration != null ? { duration: result.duration } : {}), ...(result.sex ? { sex: result.sex } : {}), ...(result.excite ? { excite: result.excite } : {}), ...(result.mood ? { mood: result.mood, ...(result.moodI != null ? { moodI: result.moodI } : {}) } : {}), ...(result.gameday && !result.gameday.lead ? { hasGameday: true } : result.call ? { hasGameday: 'call' } : {}) });
    if (result.scorebug) sendToPlayer(pid, { type: 'tv_overlay', channelId, overlay: (r.lastScorebug = { overlayType: 'scorebug', ...result.scorebug }) });
    if (result.gameday) sendToPlayer(pid, { type: 'tv_overlay', channelId, overlay: (r.lastGameday = { overlayType: 'gameday', ...result.gameday }) });
    if (result.graphic) sendToPlayer(pid, { type: 'tv_overlay', channelId, overlay: result.graphic });
  }
}
function sportsChannels() {
  const out = [];
  // `state.playlist` is the channel's WHOLE grid, every day of the week — so a slot
  // has to clear both gates: the right hour (its script's airSlots) AND today's day
  // mask. Checking only the hour was invisible while Deadball owned the 18:00 window
  // outright; the moment Cluster Puck took two nights of it, both shows read as on
  // air every night, and the betting desk would open wagers on a hockey game that
  // isn't being broadcast.
  const dow = getEnvironmentState()?.dayOfWeek;
  for (const [channelId, state] of channelRuntime) {
    for (const i of state.playlist || []) {
      if (i.playback_mode !== 'sports' || !i.sportsScript) continue;
      if (!sportsAiring(i.sportsScript)) continue;
      if (dow != null && !_slotAirsOn(i, dow)) continue;
      // Keyed to the BROADCAST (runtime items carry it as broadcastId), so a game is one id
      // whichever row or channel airs it.
      out.push({ channelId, script: i.sportsScript, broadcastId: i.broadcastId || i.id });
    }
  }
  return out;
}
// ── GAME NIGHTS AT THE PARK ─────────────────────────────────────────────────────
// A venue's light towers are on while a game is being played there (scriptsPlayingNow, off the
// slate), whether or not a channel is showing it. The venue is content
// (`sports_pools.venue.site.block`, the tiles the park stands on), so this names no park: any
// sports script with a block lights it. The map derive asks `venue.lit` for every tile carrying
// `flags.venue_lights` (plugins/flight/state.js); ⚠ SYNC AND QUERY-FREE, because the map window is,
// so it answers from this set, which the heartbeat below keeps. A view that is open when it changes
// is told by a `venue_lit` push (client/game/js/panels/world-feed.js keeps it by tile).
let _venueLit = new Set();   // "x,y" of every tile of a venue with a game on now
const _venueBlock = new Map();   // sport -> the block its game is being played on now
function venueLit({ x, y } = {}) { return _venueLit.has(`${x},${y}`) ? { on: 1 } : undefined; }
function refreshVenueLights(chans) {
  const next = new Set();
  _venueBlock.clear();
  for (const { script } of chans) {
    const b = script?.venue?.site?.block;
    if (!b || ![b.x0, b.x1, b.y0, b.y1].every(Number.isFinite)) continue;
    _venueBlock.set(sportOf(script).id, b);
    for (let x = b.x0; x <= b.x1; x++) for (let y = b.y0; y <= b.y1; y++) next.add(`${x},${y}`);
  }
  const on = [...next].filter((k) => !_venueLit.has(k)), off = [..._venueLit].filter((k) => !next.has(k));
  _venueLit = next;
  if (!on.length && !off.length) return;
  const xy = (k) => k.split(',').map(Number);
  const msg = { type: 'venue_lit', on: on.map(xy), off: off.map(xy) };
  for (const id of world.players.keys()) sendToPlayer(id, msg);
}

// ── THE GAME ON THE FIELD, FOR THE PARK FROM THE AIR ────────────────────────────
// Who's batting, the outs and the runners, off each aired line's score-bug, so a flight over the
// park draws the defence out, the runners on their bases and the batter at the plate in his own
// club's colours (client/game/js/panels/glass/models/coliseum.js). Sent to everybody only when it
// changes: a few dozen bytes a play. Only while a channel is airing the game, since only an aired
// game has lines; with none the park draws its standing defence.
let _venuePlayKey = '';
function noteVenuePlay(bug) {
  const b = bug && bug.sport === 'baseball' ? _venueBlock.get('baseball') : null;
  if (!b || !/^(TOP|BOT) /.test(bug.status || '')) return;
  const msg = {
    type: 'venue_play', block: [b.x0, b.y0, b.x1, b.y1], home: bug.home, away: bug.away,
    top: bug.status.startsWith('TOP') ? 1 : 0, outs: bug.outs ?? 0, bases: (bug.bases || []).map((x) => (x ? 1 : 0)),
    ...(bug.final ? { final: 1 } : {}),
  };
  const key = JSON.stringify(msg);
  if (key === _venuePlayKey) return;
  _venuePlayKey = key;
  for (const id of world.players.keys()) sendToPlayer(id, msg);
}

// ── THE ROOF OVER THE PARK ──────────────────────────────────────────────────────
// A venue with `flags.venue_roof` on its tiles (the Hughson Coliseum) sets its roof for the day by
// the forecast: shut if today's forecast is a wet one (rain, sleet, snow, a storm, a blizzard, ash)
// or colder than 10C, open otherwise, overcast included. On an open day it shuts the first time
// anything falls on one of its tiles and stays shut until the forecast day turns over, so a run of
// showers doesn't swing it back and forth. Staff can open or shut it
// (`sysop roof`, the Admin app's Roof tab), and that call holds until the next forecast day.
// The tiles of one venue are grouped by `building_name` and share one answer. The map derive asks
// `venue.roof` for every tile with the flag (plugins/flight/state.js); ⚠ SYNC AND QUERY-FREE, like
// `venue.lit`, so it answers from this set. A view open when the roof starts to move is told by a
// `venue_roof` push and animates it over minutes (client/game/js/panels/world-feed.js ROOF_MS).
const ROOF_SHUT_WORDS = new Set(['rain', 'thunderstorm', 'storm', 'sleet', 'snow', 'blizzard', 'ash', 'acid_rain']);
const ROOF_SHUT_BELOW_C = 10;
let _roofShut = new Set();          // "x,y" of every tile of a venue whose roof is shut now
const _roofState = new Map();       // venue name → { shut }
let _roofManual = null;             // { shut, date }: a staff call, held until the forecast day changes
const _roofRained = new Map();      // venue name → forecast date it rained on: shut for the rest of that day
let _roofVenues = null, _roofAt = 0;
function roofVenues(nowMs) {
  // The tiles change only with content, so the scan is redone every ten minutes rather than every beat.
  if (_roofVenues && nowMs - _roofAt < 10 * 60 * 1000) return _roofVenues;
  const by = new Map();
  for (const z of world.zones.values()) {
    if (!z.flags?.venue_roof || z.map_id !== 'map_world' || !Number.isFinite(z.grid_x)) continue;
    const k = z.flags.building_name || z.id;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push([z.grid_x, z.grid_y]);
  }
  _roofVenues = [...by].map(([name, tiles]) => ({
    name, tiles,
    cx: Math.round(tiles.reduce((s, t) => s + t[0], 0) / tiles.length),
    cy: Math.round(tiles.reduce((s, t) => s + t[1], 0) / tiles.length),
  }));
  _roofAt = nowMs;
  return _roofVenues;
}
const roofToday = () => getForecast()?.[0] || null;
// Does today's forecast call for the roof shut?
function roofWeather() {
  const f = roofToday();
  return !!f && (ROOF_SHUT_WORDS.has(f.weatherType) || (Number.isFinite(f.tempC) && f.tempC < ROOF_SHUT_BELOW_C));
}
// Has anything fallen on the venue today? Read live each beat and held for the forecast day.
function roofRainedOn(v) {
  const date = roofToday()?.date ?? null;
  if (_roofRained.has(v.name) && _roofRained.get(v.name) !== date) _roofRained.delete(v.name);
  if (!_roofRained.has(v.name) && v.tiles.some(([x, y]) => getPrecipAtGrid(x, y).precipRate > 0)) _roofRained.set(v.name, date);
  return _roofRained.has(v.name);
}
// Where a venue's roof should be now: today's staff call if there is one, else the forecast or
// rain on the park. `wet` overrides both (the regress hands it in).
function roofDecide(v, nowMs, wet) {
  if (_roofManual && _roofManual.date !== (roofToday()?.date ?? null)) _roofManual = null;
  const shut = _roofManual ? _roofManual.shut : wet === undefined ? roofWeather() || roofRainedOn(v) : !!wet;
  _roofState.set(v.name, { shut });
  return shut;
}
// Staff: 'open' or 'shut' every venue roof now, or 'auto' to hand it back to the forecast.
export function setVenueRoof(mode, nowMs = Date.now()) {
  if (mode === 'auto') _roofManual = null;
  else _roofManual = { shut: mode === 'shut', date: roofToday()?.date ?? null };
  refreshVenueRoofs(nowMs);
}
// What the Admin app shows: where the roof is, who decided it, and what the forecast says.
export function venueRoofView() {
  const v = roofVenues(Date.now())[0];
  const f = roofToday();
  return {
    venue: v?.name || null,
    shut: v ? _roofShut.has(`${v.tiles[0][0]},${v.tiles[0][1]}`) : null,
    manual: _roofManual ? (_roofManual.shut ? 'shut' : 'open') : null,
    forecast: f ? { weatherType: f.weatherType, precipPct: Math.round((f.precipChance ?? 0) * 100), tempC: f.tempC, shut: roofWeather() } : null,
    rained: v ? _roofRained.has(v.name) : false,
  };
}
// A seat in the venue named (its building_name), or the first roofed venue if none goes by that
// name: one of its tiles, which a `venue_roof` push lists, and whether it's shut now. Null with no roof.
export function venueRoofOf(name) {
  if (!_roofVenues) refreshVenueRoofs(Date.now(), false);
  const v = (_roofVenues || []).find((r) => r.name === name) || (_roofVenues || [])[0];
  if (!v) return null;
  const [x, y] = v.tiles[0];
  return { tile: [x, y], shut: _roofShut.has(`${x},${y}`) ? 1 : 0 };
}
function venueRoof({ x, y } = {}) {
  if (!_roofVenues) refreshVenueRoofs(Date.now(), false);
  const v = _roofVenues && _roofVenues.find((r) => r.tiles.some((t) => t[0] === x && t[1] === y));
  if (!v) return undefined;
  return { shut: _roofShut.has(`${x},${y}`) ? 1 : 0 };
}
function refreshVenueRoofs(nowMs = Date.now(), push = true, weather = null) {
  const next = new Set();
  for (const v of roofVenues(nowMs)) {
    const shut = roofDecide(v, nowMs, weather ? weather(v) : undefined);
    if (shut) for (const [x, y] of v.tiles) next.add(`${x},${y}`);
  }
  const all = (_roofVenues || []).flatMap((v) => v.tiles.map(([x, y]) => `${x},${y}`));
  const shut = all.filter((k) => next.has(k) && !_roofShut.has(k)), open = all.filter((k) => !next.has(k) && _roofShut.has(k));
  _roofShut = next;
  if (!push || (!shut.length && !open.length)) return;
  const xy = (k) => k.split(',').map(Number);
  const msg = { type: 'venue_roof', shut: shut.map(xy), open: open.map(xy) };
  for (const id of world.players.keys()) sendToPlayer(id, msg);
}

// The scripts with a game being played right now, whether or not any channel is showing
// it: the slate decides who plays, and a park is lit for a game, not for a broadcast.
async function scriptsPlayingNow() {
  const slot = sportsSlotIndex(), seen = new Set(), out = [];
  for (const script of await sportsLibrary()) {
    const sport = sportOf(script).id;
    if (!script?.teams || seen.has(sport) || !slateHasGame(script, slot)) continue;
    seen.add(sport);
    out.push({ script });
  }
  return out;
}

async function sportsHeartbeat() {
  const nowMs = Date.now();
  await recordSimSwitches();
  // Every sport on the slate, aired or not. On Cup day every slot before the final is
  // empty, so nothing else would refresh the season cache, and a final the league seeded
  // at midnight would never be seen by slateHasGame. Throttled in refreshSeason, and the
  // league answers from RAM.
  for (const sport of SLATE_SPORTS) await refreshSeason(nowMs, sport);
  const chans = sportsChannels();
  refreshVenueLights(await scriptsPlayingNow());
  refreshVenueRoofs(nowMs);
  if (!chans.length) return;
  const slot = sportsSlotIndex();
  const endsAtMs = sportsSlotEndsAtMs();
  // EACH CHANNEL SIMULATES ITS OWN GAME. This used to sim chans[0] and emit that one
  // result to every sports channel under a hardcoded `deadball:` id — harmless while
  // Deadball was the only sport, and a wrong-result payout the moment a second one
  // exists: a wager taken on a hockey game would settle against a ballgame's score.
  // The id is keyed to the broadcast as well as the slot so two sports airing in the
  // same slot can never collide.
  for (const { channelId, script, broadcastId } of chans) {
    const override = overrideFor(script);
    const gs = sportsGameForSlot(script, slot, override);
    if (!gs) continue;
    const g = gs.game;
    const winner = g.awayScore === g.homeScore ? '' : (g.awayScore > g.homeScore ? g.away.name : g.home.name);
    const gameId = `${broadcastId || sportOf(script).id}:sport:${slot}${override?.worldSeries ? ':ws' : ''}`;
    if (_sportsHeartbeatSlot !== slot) { _sportsHeartbeat.clear(); _sportsHeartbeatSlot = slot; }
    if (_sportsHeartbeat.has(gameId)) continue;
    _sportsHeartbeat.add(gameId);
    emit('sports.game', {
      channelId, gameId, sport: sportOf(script).id,
      away: g.away.name, home: g.home.name,
      awayScore: g.awayScore, homeScore: g.homeScore,
      winner, endsAtMs,
    });
  }
}
schedule('1m', () => sportsHeartbeat().catch(e => console.error('[broadcast] sports heartbeat error:', e.message)));
setTimeout(() => { sportsHeartbeat().catch(() => {}); }, 9000);

// ── League players who are NPCs ─────────────────────────────────────────────────
// A few CPhL men are NPCs (flags.cphl, sports/league-npcs.js). Once a minute this reads
// the slot's state from the schedule and the injury chain, and the NPC schedule checker
// answers from it: a man is on shift at the Gardens (his studio_zone_id) from the call
// before his club's game to its end. While the vat has him he's an NPC in the engine's
// dead state, out of the world with his AI skipped, and when the vat lets him go the
// engine's respawn puts him back at home. `npc.cphl.season` is what he says about his
// season (`${npc.cphl.season}` in his dialogue). All of it is RAM.
const LEAGUE_CALL_MIN = 60;          // in-game minutes before his club's slot he's called
let _leagueNpcState = null;          // { slot, playing, next, call, out, inVat, back }
function leagueClubsAt(script, slot) {
  const o = postseasonOverride('hockey', slot);
  const m = o ? { away: o.teams[1], home: o.teams[0] } : sportsMatchupForSlot(slot, script.teams, 'hockey');
  return new Set(m ? [m.away, m.home] : []);
}
function leagueNpcState(script, slot, elapsedMin) {
  const ws = injuryWindowStart('hockey', slot);
  return {
    slot, playing: leagueClubsAt(script, slot), next: leagueClubsAt(script, slot + 1),
    call: elapsedMin >= SPORTS_SLOT_GAME_MIN - LEAGUE_CALL_MIN,
    out: ledgerAt(script, slot, ws), inVat: new Set([...inVatAt(script, slot, ws), ...streetVatAt('hockey', slot)]),
    back: vatReturnsAt(script, slot, ws),
  };
}
// Bring the bound NPCs into line with `st`: into the vat or out of it, and their season line.
function applyLeagueNpcState(st, extras) {
  for (const npc of world.npcs.values()) {
    const b = bindingOf(npc);
    if (!b) continue;
    npc.cphl = { season: seasonLine(b, extras, st) };
    const where = whereabouts(b, st);
    if (where === 'vat' && !npc._dead) {
      // Only ever at a slot's turn, when the game he died in has ended.
      const z = npc.zone_id;
      world.zones.get(z)?.npcs.delete(npc.id);
      npc._dead = true; npc._respawnAt = null; npc._inVat = true;
      // Said only at the barn: after a restart a man the vat has is placed at home first.
      if (z && z === npc.studio_zone_id) sendToZone(z, { type: 'zone_event', message: `Two medics carry ${npc.name} out under a sheet.`, refresh: true });
    } else if (where !== 'vat' && npc._inVat) {
      // The engine's respawn (gameLoop npcWanderTick) puts him back at home_zone.
      npc._inVat = false; npc._respawnAt = Date.now();
    }
  }
}
async function leagueNpcTick() {
  const script = await anySportsScript('hockey');
  // With no league on the air nobody plays, but every man still has a season line, or his
  // dialogue would show the token.
  _leagueNpcState = script ? leagueNpcState(script, sportsSlotIndex(), sportsSlotElapsedMin())
    : { slot: null, playing: new Set(), next: new Set(), call: false, out: new Set(), inVat: new Set(), back: new Set() };
  applyLeagueNpcState(_leagueNpcState, (_standingsCaches.get('hockey') || {}).extras || null);
}
// Killed in the street. The engine has already put him in its dead state with a 60-second
// respawn; take the respawn away first, synchronously, before anything can await (the
// engine's wander tick would bring him back in the gap), then record the death. The tick
// lets him go when the vat does.
function onLeagueNpcKilled({ npc } = {}) {
  const b = bindingOf(npc);
  if (!b || !npc._dead) return null;
  npc._respawnAt = null; npc._inVat = true;
  const d = recordStreetDeath('hockey', b.player, sportsSlotIndex());
  if (_leagueNpcState) _leagueNpcState.inVat = new Set([..._leagueNpcState.inVat || [], b.player]);
  return d;
}
on('npc.killed', onLeagueNpcKilled);

// For the schedule checker: null for anybody who isn't a league man.
function leagueNpcWhere(npcId) {
  const b = bindingOf(world.npcs.get(npcId));
  return b ? whereabouts(b, _leagueNpcState) : null;
}
schedule('1m', () => (hasActivePlayers() ? leagueNpcTick() : Promise.resolve()).catch(e => console.error('[broadcast] league npc tick error:', e.message)));
setTimeout(() => { leagueNpcTick().catch(() => {}); }, 10000);

// ── League standings feed (for the on-air standings bug + record mentions) ──────
// The sportsleague plugin owns the standings; broadcast reads them through its
// getStandings Action (no table coupling). Cached briefly so a 5s tick doesn't
// re-ask, and the bug is pushed on a slow cadence per channel. The ask itself costs
// no round trip: the league caches its season row until a season write and its
// table until the slot moves, and the fold reads the sports script from RAM.
// STANDINGS_CACHE_MS also bounds how late refreshSeason sees a final seeded, so
// leave it short.
const STANDINGS_CACHE_MS = 30000;
const STANDINGS_BUG_EVERY_MS = 45000;   // how often the standings graphic flashes up mid-game
// Cached PER SPORT. A single shared cache meant `recordOf` answered every question out
// of the baseball table, so a CPhL club was permanently '0-0' no matter how many games
// its league had played — and the announcer's records line could never fire for hockey.
const _standingsCaches = new Map();     // sport -> { at, rows, extras }
const _lastStandingsBug = new Map();    // channelId -> last push ms

// Overheard background-TV lines are throttled so a chatty channel doesn't spam the
// room feed with a `[TV]` line on every dialogue beat. TV *watchers* still get every
// line in the panel; this only rate-limits the ambient overhear for non-watchers.
const AMBIENT_LINE_EVERY_MS = 30000;    // min gap between overheard `[TV]` lines per zone+channel
const _lastAmbientLine = new Map();     // `${zoneId}:${channelId}` -> last overhear ms
// The transient on-air league table, in the shape the sport's viewers expect. One
// builder, two leagues — the alternative was the same overlay literal pasted at each
// of the three sites that raise it, each free to drift from the others.
const STANDINGS_BUG = {
  baseball: { title: 'DEADBALL: LEAGUE STANDINGS', row: (r) => ({ team: r.team, wins: r.wins, losses: r.losses, rd: (r.runs_for || 0) - (r.runs_against || 0) }) },
  hockey: { title: 'CLUSTER PUCK: CPhL STANDINGS', row: (r) => ({ team: r.team, wins: r.wins, losses: r.losses, otl: r.otl || 0, points: r.points || 0 }) },
};
function standingsBugFor(sport, rows) {
  const spec = STANDINGS_BUG[sport] || STANDINGS_BUG.baseball;
  return { overlayType: 'standings', sport, title: spec.title, duration: 9, rows: rows.slice(0, 8).map(spec.row) };
}

// The pregame open: what the screen shows from the top of a game until the first pitch or
// the puck drop. The league table with tonight's two clubs picked out, and a card for each
// of them. One builder for both leagues, so Deadball and the CPhL open the same way. Pure
// over the rows it's given, so the suite can build one without a game on the air. A club
// below the top eight is still listed, at its own place, because the open is about them.
function pregameFx(sport, rows, { away, home, awayRecord, homeRecord, brand = null, show = null, duration = 18 } = {}) {
  const spec = STANDINGS_BUG[sport] || STANDINGS_BUG.baseball;
  const all = Array.isArray(rows) ? rows : [];
  const rankOf = (team) => { const i = all.findIndex(r => r.team === team); return i < 0 ? null : i + 1; };
  const shown = all.slice(0, 8).map((r, i) => ({ rank: i + 1, ...spec.row(r) }));
  for (const team of [away, home]) {
    const rank = rankOf(team);
    if (rank && rank > 8) shown.push({ rank, ...spec.row(all[rank - 1]) });
  }
  const side = (team, record) => ({ name: team, record: record || null, rank: rankOf(team) });
  return {
    overlayType: 'sportsfx', kind: 'pregame', sport,
    ...(brand ? { brand } : {}), ...(show ? { show } : {}),
    title: spec.title, away: side(away, awayRecord), home: side(home, homeRecord),
    rows: shown, duration,
  };
}

// The pregame open written out, for a viewer on the log rung: who's playing, then the table.
function pregameLines(fx) {
  if (fx?.kind !== 'pregame') return null;
  const team = (t) => `${escAttr(t.name)}${t.record && /[1-9]/.test(t.record) ? ` (${escAttr(t.record)})` : ''}`;
  const head = `<span class="text-cyan">TONIGHT</span>  ${team(fx.away)} at ${team(fx.home)}`;
  const playing = new Set([fx.away.name, fx.home.name]);
  const rows = (fx.rows || []).map(r => {
    const rec = fx.sport === 'hockey' ? `${r.wins}-${r.losses}-${r.otl || 0}, ${r.points || 0} pts` : `${r.wins}-${r.losses}`;
    const line = `  ${String(r.rank).padStart(2)}. ${escAttr(r.team)} <span class="text-dim">${rec}</span>`;
    return playing.has(r.team) ? `<b>${line}</b>` : line;
  });
  return rows.length ? `${head}\n<span class="text-cyan">${escAttr(fx.title)}</span>\n${rows.join('\n')}` : head;
}

// A page of the final's package written out for the log rung (sports/final-package.js).
function packageLines(fx) {
  const lines = packageText(fx);
  if (!lines) return null;
  return `<span class="text-cyan">${escAttr(lines[0])}</span>\n${lines.slice(1).map((l) => `  ${escAttr(l)}`).join('\n')}`;
}

// The final's package for tonight's two clubs, from the season's fold: the table, every game's
// result and every man's line. The sport picks each club's men: the CPhL its top scorer and the
// man in net, Deadball its best hitter in the line-up, its home-run man and tonight's starter.
function finalPackageFor(sportMod, script, game, { brand = null, show = null } = {}) {
  const sport = sportMod.id, cache = _standingsCaches.get(sport) || {}, ex = cache.extras || {};
  const s = seasonOf(sport), seed = (t) => (t === s.finalistA ? 1 : t === s.finalistB ? 2 : null);
  const watch = {}, out = {};
  for (const side of ['away', 'home']) ({ list: watch[side], out: out[side] } = watchOf(sport, game[side], ex));
  return finalPackage({
    sport, final: sportMod.season?.finalName || 'Final', away: game.away.name, home: game.home.name,
    rows: cache.rows || [], results: ex.results || [], clubs: script.clubs || {},
    seeds: { away: seed(game.away.name), home: seed(game.home.name) }, watch, out, brand, show, sting: script.venue?.finalOpen?.key || null,
  });
}
// The package read out: each line from the pool under the final's prefix (`cup.` or
// `worldseries.`), the first line of each page carrying its card.
function sayFinalPackage(pkg, prefix, pick, say, bug) {
  let page = -1;
  for (const l of pkg.lines) {
    const line = pick(`${prefix}${l.key}`);
    if (!line) continue;
    say(line, l.tok, bug, l.page !== page ? pkg.pages[l.page] : null);
    page = l.page;
  }
}
// What the booth calls the venue ("the Charles B. Hughson Coliseum", "Golden Goose Gardens"):
// its `said`, else its name.
const venueSaid = (script) => script?.venue?.said || script?.venue?.name || '';
// How long the venue's line holds (s): its LIVE card's duration, which both sports' pacers hold a
// line for, so the 3-D view's twelve-second fly-in lands before the next card covers it.
const LIVE_HOLD_S = 15;
// A line that starts a song as it airs: the final's open (venue.finalOpen.song), played once.
function sayMusic(node) {
  const def = node.data?.song ? getSongDefByName(node.data.song) : null;
  return def ? { song: def, songOnce: true } : {};
}

async function refreshStandings(nowMs, sport = 'baseball') {
  const cur = _standingsCaches.get(sport) || { at: 0, rows: [] };
  if (nowMs - cur.at < STANDINGS_CACHE_MS) return cur.rows;
  const res = await dispatchAction({ type: 'sportsleague.getStandings', params: { sport } }).catch(() => null);
  const rows = Array.isArray(res?.rows) ? res.rows : cur.rows;
  // Everything else the sport's fold returned (Deadball's races and its every-man ledger),
  // kept beside the table so the Gameday payloads read the same fold.
  const { rows: _rows, sport: _sport, ...extras } = res || {};
  _standingsCaches.set(sport, { at: nowMs, rows, extras: res ? extras : cur.extras });
  return rows;
}
// The compact table a baseball Gameday payload carries: the top eight, with run
// differential. Empty for another sport, whose narrator builds its own.
function gamedayStandings(sport) {
  if (sport !== 'baseball') return [];
  return ((_standingsCaches.get('baseball') || {}).rows || []).slice(0, 8)
    .map(r => ({ team: r.team, wins: r.wins, losses: r.losses, rd: (r.runs_for || 0) - (r.runs_against || 0) }));
}
// The league's leaders a baseball Gameday payload carries (gamedayLeaders in
// sports/baseball-gameday.js), off the same fold as the table. Null for another sport.
function gamedayLeadersFor(sport) {
  return sport === 'baseball' ? gamedayLeaders((_standingsCaches.get('baseball') || {}).extras || {}) : null;
}
// The season so far, every man's line, that a game's payloads start their lines from.
function gamedayLedger(sport) {
  return sport === 'baseball' ? ((_standingsCaches.get('baseball') || {}).extras || {}).ledger || null : null;
}

// A Gameday payload as its line goes on air. A park with a site gets the weather over it
// (`wx`): the tile's weather word, what's falling and how hard, and any city-wide event such
// as an ion storm; and the world's clock (`clock`, the minute of the day), which the 3-D
// park's sky follows from sunset through the blue hour to night. Both are read when the line
// airs, not when the game is assembled, because rain falls only under a weather cell, the cells
// drift across the city during a game, and the sky darkens through it. A park with a roof
// (`venue.roof` answers for its block's middle tile) gets where the roof is too (`roof`, 1 shut,
// 0 open), so the 3-D park's shells stand where the map's do; a change airs with the next line and
// the client rolls them over the map's ninety seconds. A ballpark's also carries tonight's moon
// (`moon`, the phase), so the park's sky hangs it where it is.
// Sync and query-free (the cells, the clock and the roofs are in memory), once per aired line.
function gamedayOnAir(gd, graph) {
  const site = graph && graph._venueSite;
  if (!site) return gd;
  const { precipType, precipRate } = getPrecipAtGrid(site.x, site.y);
  const event = getWeatherEvent()?.type;
  const wx = { word: getWeatherTypeAtGrid(site.x, site.y), precip: precipType, rate: Math.round((precipRate || 0) * 100) / 100, ...(event ? { event } : {}) };
  const minutes = getEnvironmentState()?.minutes;
  const roof = site.mid ? venueRoof(site.mid) : undefined;
  // ⚠ A hockey payload's `clock` is the game clock ("12:34"), so the minute of the day is a ballpark's
  // alone: the Gardens has a site for its fly-in, and its payloads keep their own clock.
  const sky = Number.isFinite(minutes) && gd.sport !== 'hockey';
  return { ...gd, wx, ...(sky ? { clock: Math.round(minutes) % 1440, moon: getMoonPhase() } : {}), ...(roof ? { roof: roof.shut } : {}) };
}

// A team's record from its own league's cached standings, or '0-0' if it hasn't played.
// Hockey reads W-L-OTL, because a record that hides the overtime losses isn't a hockey
// club's record — and the announcer says this line out loud.
function recordOf(team, sport = 'baseball') {
  const rows = (_standingsCaches.get(sport) || { rows: [] }).rows;
  const r = rows.find((x) => x.team === team);
  if (!r) return '0-0';
  if (sport === 'hockey') return `${r.wins}-${r.losses}-${r.otl || 0}`;
  return `${r.wins}-${r.losses}`;
}

// Season/World-Series state (from the sportsleague plugin, same Action seam). When the
// Series is on, sports airings run THESE two teams with championship branding instead
// of a random matchup.
// One season per sport — Deadball's pennant and the CPhL's Cup run on their own
// clocks over their own schedules and must never see each other's finalists.
const _seasonCaches = new Map();   // sport -> { at, phase, finalistA, finalistB, wsSlot }
const EMPTY_SEASON = { at: 0, phase: 'regular', finalistA: null, finalistB: null, wsSlot: null, startSlot: null, seasonNo: null };
const seasonOf = (sport) => _seasonCaches.get(sport) || EMPTY_SEASON;
async function refreshSeason(nowMs, sport = 'baseball') {
  const cur = seasonOf(sport);
  if (nowMs - cur.at < STANDINGS_CACHE_MS) return cur;
  const res = await dispatchAction({ type: 'sportsleague.getSeason', params: { sport } }).catch(() => null);
  const next = (res && typeof res.phase === 'string')
    ? { at: nowMs, phase: res.phase, finalistA: res.finalistA, finalistB: res.finalistB, wsSlot: res.wsSlot ?? null, startSlot: res.startSlot ?? null, seasonNo: res.seasonNo ?? null }
    : { ...cur, at: nowMs };
  _seasonCaches.set(sport, next);
  // The league's history rides the same refresh: what the booth knows about each club's past
  // (sports/club-lore.js). sportsleague keeps it until a season changes, so this costs no query.
  const hist = await dispatchAction({ type: 'sportsleague.getHistory', params: { sport } }).catch(() => null);
  if (Array.isArray(hist?.seasons)) _historyCaches.set(sport, { era: hist.era || null, seasons: hist.seasons });
  return next;
}

// Each league's closed seasons, for the booth's club history. Filled by refreshSeason.
const _historyCaches = new Map();   // sport -> { era, seasons }
// Which final this is: one more than the league has crowned. Centre ice letters it on Cup night
// (the rink's "Second Inaugural Coldwater Cup"). sportsleague keeps the last 24 seasons, so a
// history that long may be missing the first finals, and the season's own number stands in.
function finalNumber(sport) {
  const h = _historyCaches.get(sport), no = seasonOf(sport).seasonNo;
  if (!h) return no || null;
  const crowned = h.seasons.filter((s) => s.champion).length + 1;
  return h.seasons.length >= 24 && no ? Math.max(no, crowned) : crowned;
}
// What's worth saying tonight about two clubs' pasts, against where they stand now.
function loreFor(sport, home, away) {
  const h = _historyCaches.get(sport);
  if (!h) return null;
  return gameLore(h, home, away, { rows: (_standingsCaches.get(sport) || {}).rows || [] });
}
// { teams:[a,b], worldSeries:true } in the final's slot once the league has seeded it.
// A postseason belongs to ONE sport's season, and handing a takeover to the wrong sim
// would drop two ballclubs onto the ice. Each script gets its own sport's final —
// Deadball's Curtain Call, Cluster Puck's Coldwater Cup — or nothing.
const overrideFor = (script, slot) => postseasonOverride(sportOf(script).id, slot);

// The final is one game in one slot, the sport's last on Cup day. It took over every slot
// from its own on while there was one game a day; with the slate the slot after it is
// another sport's or tomorrow's first game, and the final mustn't spill into it before
// the league crowns somebody.
function postseasonOverride(sport, slot = sportsSlotIndex()) {
  const s = seasonOf(sport);
  if (s.phase !== 'worldseries' || !s.finalistA || !s.finalistB) return null;
  if (s.wsSlot != null && slot !== s.wsSlot) return null;
  return { teams: [s.finalistA, s.finalistB], worldSeries: true };
}

// The ONE game airing right now, shared by every channel. Keyed to the global slot
// (not per channel/item), so all TVs render the same game object, seek to the same
// beat off the shared clock, and roll to the next game together at the top of the
// hour. Cached module-wide and rebuilt only when the slot (or the World-Series
// override) changes — one assembly per hour, not one per channel per tick.
// Several games can be on at once (KSAB5 carries the slate and KSAB-TV relays one), so
// it holds a few, dropping the oldest.
const _sportsGraphCache = new Map();
const SPORTS_GRAPH_CACHE_MAX = 4;
// Cache key carries the SPORT. With one sport a bare slot happened to be unique;
// with two sharing a channel it silently returns the wrong graph. The broadcast id
// was also hardcoded to the literal string 'deadball', so hockey's graph would
// have been assembled under Deadball's identity — a bug today, just an invisible
// one while there was only ever the one sport.
// The window the injury chain is anchored to. It must be the SAME window the standings
// fold walks, or the aired game and the table would carry different casualty lists —
// so it comes from the sport's own season, falling back to a bounded look-back before
// a season exists.
function injuryWindowStart(sport, slot) {
  const s = seasonOf(sport);
  const start = Number(s?.startSlot);
  return Number.isFinite(start) && start <= slot ? start : slot - 64;
}

function getSportsGraph(script, slot, override) {
  if (!script) return null;
  const sport = script.sport || 'baseball';
  const key = `${sport}:${slot}${override?.worldSeries ? `|ws:${override.teams.join('|')}` : ''}`;
  if (!_sportsGraphCache.has(key)) {
    _sportsGraphCache.set(key, assembleSportsGraph(script, sport, slot, override));
    if (_sportsGraphCache.size > SPORTS_GRAPH_CACHE_MAX) _sportsGraphCache.delete(_sportsGraphCache.keys().next().value);
  }
  return _sportsGraphCache.get(key);
}

// ── News broadcasts ───────────────────────────────────────────────────────────
// A news broadcast (playback_mode 'news') is the weather/sports sibling: a line
// library (::lines pools) whose FACTS come from the live news generator each airing.
// Where weather reads a forecast and sports simulates a game, news pulls the SAME
// dynamic stories the tablet's News app shows — through the 'news.getStories' action —
// and reads them out through anchors and field reporters. The anchors, reporters, and
// announcer are plain NAME strings spoken as narration (no npc_anchor); news is NOT
// acted-live — no studio NPC, no presence gating. A fresh bulletin re-rolls per refresh
// bucket so the stories rotate as the world's news does.
// Spec: docs/bsm-format.md#news-broadcasts-type-news.

const NEWS_REFRESH_MS = 5 * 60 * 1000;   // re-roll the bulletin at most this often (picks up new live stories)
const NEWS_FEATURE = 3;                  // stories given a full anchor→reporter segment
const NEWS_RUNDOWN = 3;                  // extra headlines read in the closing rundown
// If the news generator is ever unreachable, the bulletin still airs off these.
const NEWS_FALLBACK_STORIES = [
  { headline: 'The Machine Declares Everything "Within Acceptable Parameters"', body: 'No further details were released, and none were expected.', byline: 'the newsroom' },
  { headline: 'Officials Confirm the City Is Still, Technically, a City', body: 'Residents were urged to remain calm and keep purchasing.', byline: 'the newsroom' },
];

// Outdoor district names for the {scene} token ("live from …") so a reporter stands in
// a real place. Cached from the world and refreshed lazily; interiors/units filtered out.
let _newsScenes = null, _newsScenesAt = 0;
function newsSceneNames() {
  if (_newsScenes && Date.now() - _newsScenesAt < 10 * 60 * 1000) return _newsScenes;
  const names = new Set();
  const INTERIORISH = /(roof|lobby|mezzanine|stairwell|basement|interior|ground floor| floor$)/i;
  // Bulk-generated outdoor tiles are named "<Region> X,Y" (e.g. "The Reach 863,1948").
  // A reporter says the place, not the grid ref — strip a trailing coordinate suffix so
  // the {scene} token reads "The Reach". The Set then collapses the tiles to one entry.
  // A tile named for its ground with grid refs ("Red Rock X:1236 Y:947") is open country, said as
  // the ground in the plural: "the Red Rocks".
  const GRID = /\s+(?:X:\s*-?\d+\s*Y:\s*-?\d+|-?\d+\s*,\s*-?\d+)\s*$/i;
  const plural = (w) => (/s$/i.test(w) ? w : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : w + 's');
  const stripCoords = (s) => {
    if (!GRID.test(s)) return s.trim();
    const bare = s.replace(GRID, '').trim();
    if (!bare || /^the\s/i.test(bare) || /(Reach|Basin|Under|Wastes?|Wildlands)/i.test(bare)) return bare;
    return 'the ' + bare.replace(/(\S+)$/, plural);
  };
  for (const z of world.zones.values()) {
    if (!z?.name) continue;
    const f = z.flags || {};
    if (f.is_building) continue;                       // storefront tile named for its shop
    if (f.is_interior && f.artery !== true) continue;  // interiors, but keep named streets
    if (/^unit\s/i.test(z.name) || INTERIORISH.test(z.name)) continue;
    const name = stripCoords(z.name);
    if (name) names.add(name);
  }
  _newsScenes = names.size ? [...names] : ['the Undermarket', 'the Yards', 'Franchise Strip', 'the Slagworks'];
  _newsScenesAt = Date.now();
  return _newsScenes;
}

function newsFill(line, tok) {
  return line.replace(/\{(\w+)\}/g, (_, k) => (tok[k] !== undefined && tok[k] !== null ? String(tok[k]) : ''));
}
function newsPick(pools, ...keys) {
  for (const k of keys) { const a = pools[k]; if (Array.isArray(a) && a.length) return a[Math.floor(Math.random() * a.length)]; }
  return null;
}
const newsPickFrom = (arr, fallback) => (Array.isArray(arr) && arr.length ? arr[Math.floor(Math.random() * arr.length)] : fallback);

// Assemble a fresh bulletin: cold open → anchor greeting → a full anchor→reporter
// segment for each of the top NEWS_FEATURE stories → a rundown of the next few
// headlines → kicker → sign-off. One random line per matching pool, {tokens} filled
// from the story and the show's anchor/reporter names. Missing pools skip gracefully
// (a couple of essentials have a neutral built-in fallback so a thin file still airs).
// The bulletin's weather desk. A newscast that never mentions the sky is the one
// thing no newscast has ever been, and the facts are already live: this reads the
// SAME 7-day forecast DOOMCAST does (`env.forecast`), through the same pool keys
// (`sky.*`, `warn.*`, `trend.*`) so a hero day — acid, ion — is named as ITSELF
// here too rather than as the ordinary weather sitting underneath it. Pools are
// namespaced `wx.` inside a news file so they can't collide with the news pools.
// No pools authored ⇒ every beat is empty and the segment silently doesn't exist,
// which is what keeps this additive for any other news show.
function newsWeatherWeek(forecast, met) {
  const temps = forecast.map(f => Math.round(f.tempC));
  const worstIdx = forecast.reduce((b, f, i) => ((f.severity ?? 0) > (forecast[b].severity ?? 0) ? i : b), 0);
  return {
    hi: Math.max(...temps), lo: Math.min(...temps),
    severeCount: forecast.filter(wxIsSevere).length,
    worstDay: wxDayLabel(worstIdx, forecast[worstIdx].date),
    hostName: met,
  };
}

// Append the weather segment to an in-progress news graph. `say` is the assembler's
// own attributed emitter, so the meteorologist gets a nameplate and a voice like any
// other member of the cast.
function newsWeatherSegment(say, pools, forecast, env, met, baseTok) {
  // No forecast, or a file that authored no wx.* pools at all ⇒ no weather desk. The
  // per-beat fallbacks below are for a file that has the segment but is missing ONE sky;
  // they must never conjure a segment into a show that never asked for one.
  if (!forecast.length || !Object.keys(pools).some(k => k.startsWith('wx.'))) return;
  const today = forecast[0];
  const week = newsWeatherWeek(forecast, met);
  const tokFor = (day, i) => ({ ...baseTok, meteorologist: met, ...wxTokens(day, i, week, env) });
  const g = wxCards(forecast, env);

  say(baseTok.anchor, newsPick(pools, 'wx.toss'), tokFor(today, 0));
  say(met, newsPick(pools, 'wx.open'), tokFor(today, 0), null, g.today());
  say(met, newsPick(pools, `wx.sky.${wxSkyPool(today)}`), tokFor(today, 0), 'Right now: {weather}, {temp} degrees, feels like {feels}.', g.radar());
  if (wxIsSevere(today)) say(met, newsPick(pools, `wx.warn.${wxSevereChannel(today)}`, 'wx.warn.generic'), tokFor(today, 0), null, g.warn(today, 0));

  // One day ahead is worth naming: the worst day in the week if there is one, else
  // tomorrow. A whole seven-day walk belongs to DOOMCAST — this is a news hit.
  const aheadIdx = forecast.findIndex((d, i) => i > 0 && wxIsSevere(d));
  const idx = aheadIdx > 0 ? aheadIdx : Math.min(1, forecast.length - 1);
  if (idx > 0) {
    const day = forecast[idx];
    say(met, newsPick(pools, `wx.sky.${wxSkyPool(day)}`), tokFor(day, idx), '{day}: {weather}, around {temp} degrees.', g.week(idx));
    if (wxIsSevere(day)) say(met, newsPick(pools, `wx.warn.${wxSevereChannel(day)}`, 'wx.warn.generic'), tokFor(day, idx), null, g.warn(day, idx));
  }
  say(met, newsPick(pools, `wx.trend.${wxTrendKey(forecast)}`, 'wx.trend'), tokFor(today, 0), null, g.week(-1));
  say(met, newsPick(pools, 'wx.back'), tokFor(today, 0));
  say(baseTok.anchor2, newsPick(pools, 'wx.reaction'), tokFor(today, 0));
}

// ── The Fury Desk, the panel and the phones ──────────────────────────────────
// Three optional segments, each silent unless its pools are authored, so another
// news show that never asked for them airs exactly as before.
//
// The Fury Desk reads REAL trouble from the unrest sim (`unrest.newsDesk`: live
// incidents and the cells at tense or worse, each as a part of town and a kind,
// never a number or a name), then lays one invented scare beside it. The show
// can't tell the two apart and doesn't try. Pools, most specific first:
//   fury.real.<incident id> → fury.real.<driver> (incursion, vendetta) → fury.real.<writes> (grip, heat) → fury.real
//   fury.hot.<writes>.<band> → fury.hot.<writes> → fury.hot   (a cell running hot, nothing staged)
//   fury.spin.<driver|writes> → fury.spin                     (the anchor's take on a real one)
//   fury.lead, fury.quiet (nothing real tonight), fury.fake, fury.fake.spin, fury.out
// Tokens: {place} (a part of town), {incident} (the incident's own name), {scene}.
const FURY_REAL_MAX = 2;
// The show's cards for these segments (tv.js _applyNewsFx). Colour from the set's brand when the
// script has one (`brand`), else the client's red.
const nfx = (kind, data, brand) => ({ overlayType: 'newsfx', kind, ...data, ...(brand ? { brand } : {}), duration: data.duration || 10 });
const upper = (t) => String(t || '').toUpperCase();
function newsFurySegment(say, pools, desk, baseTok, scenes, brand) {
  if (!Object.keys(pools).some(k => k.startsWith('fury.'))) return;
  const host = baseTok.anchor, co = baseTok.anchor2;
  const live = (desk?.live || []).slice(0, FURY_REAL_MAX);
  const hot = (desk?.hot || []).slice(0, Math.max(0, FURY_REAL_MAX - live.length));
  say(host, newsPick(pools, 'fury.lead'), baseTok);
  if (!live.length && !hot.length) say(host, newsPick(pools, 'fury.quiet'), baseTok);
  for (const i of live) {
    const tok = { ...baseTok, place: i.place, incident: i.name || '' };
    say(host, newsPick(pools, `fury.real.${i.incident}`, `fury.real.${i.driver}`, `fury.real.${i.writes}`, 'fury.real'), tok, 'There is trouble tonight in {place}.',
      nfx('chyron', { tone: 'real', tag: 'Confirmed', text: newsFill(newsPick(pools, `fury.chyron.${i.driver}`, `fury.chyron.${i.writes}`, 'fury.chyron') || 'Trouble in {place}', tok), sub: i.name || '' }, brand));
    say(Math.random() < 0.5 ? host : co, newsPick(pools, `fury.spin.${i.driver}`, `fury.spin.${i.writes}`, 'fury.spin'), tok);
  }
  for (const h of hot) {
    const tok = { ...baseTok, place: h.place };
    say(host, newsPick(pools, `fury.hot.${h.writes}.${h.band}`, `fury.hot.${h.writes}`, 'fury.hot'), tok, null,
      nfx('chyron', { tone: 'alert', tag: 'Developing', text: `Tension in ${upper(h.place)}` }, brand));
    say(co, newsPick(pools, `fury.spin.${h.writes}`, 'fury.spin'), tok);
  }
  const fakeTok = { ...baseTok, scene: newsPickFrom(scenes, 'the Basin') };
  // The made-up one gets the show's loudest card: the threat gauge, never lower than High.
  say(host, newsPick(pools, 'fury.fake'), fakeTok, null, nfx('threat', { label: pools['fury.threat.label']?.[0] || 'Threat level', level: 2 + Math.floor(Math.random() * 3), sub: `Unconfirmed reports, ${fakeTok.scene}`, duration: 14 }, brand));
  say(co, newsPick(pools, 'fury.fake.spin'), fakeTok);
  say(host, newsPick(pools, 'fury.out'), baseTok);
}

// The panel: one guest from the network's bench, read off `cast.guest` lines of the
// form "Name|what the chyron calls them|pool tag", so a new regular is a line, not code.
// guest.intro, guest.take.<tag> → guest.take, guest.push (the host leans in), guest.out.
function newsGuestSegment(say, pools, baseTok, lead, brand) {
  const roster = pools['cast.guest'];
  if (!Array.isArray(roster) || !roster.length) return;
  const [name, title = 'contributor', tag = ''] = newsPickFrom(roster).split('|').map(x => x.trim());
  const tok = { ...baseTok, guest: name, title, headline: lead.headline || '' };
  say(baseTok.anchor, newsPick(pools, 'guest.intro'), tok, 'Joining me now, {title} {guest}.', nfx('guest', { name, title, tag: pools['guest.tag']?.[0] || 'Panel', duration: 14 }, brand));
  const take = newsPick(pools, `guest.take.${tag}`, 'guest.take');
  // half the time his best line goes up as a pull quote
  say(name, take, tok, null, take && Math.random() < 0.5 ? nfx('quote', { text: newsFill(take, tok).split(/(?<=[.?!])\s/)[0], who: `${name}, ${title}`, duration: 12 }, brand) : null);
  say(baseTok.anchor, newsPick(pools, 'guest.push'), tok);
  say(name, newsPick(pools, `guest.take.${tag}`, 'guest.take'), tok);
  say(baseTok.anchor, newsPick(pools, 'guest.out'), tok);
}

// The viewer poll: `poll.q` lines are "question|yes label|no label", read by the anchor
// (poll.read, poll.react) with a rigged result. The numbers are the show's, not the world's.
function newsPollSegment(say, pools, baseTok, brand) {
  const q = newsPickFrom(pools['poll.q'], null);
  if (!q) return;
  const [question, yes = 'Yes', no = 'No'] = q.split('|').map(x => x.trim());
  const yesPct = 78 + Math.floor(Math.random() * 21);
  const tok = { ...baseTok, question, yes, no, pct: yesPct };
  say(baseTok.anchor, newsPick(pools, 'poll.read'), tok, 'Tonight we asked you: {question}', nfx('poll', { q: question, yes, no, yesPct, duration: 14 }, brand));
  say(baseTok.anchor2, newsPick(pools, 'poll.react'), tok);
}

// The phones. Callers are real people of the Basin, a named NPC picked at random (an
// animal or a nameless one never rings in), with `call.name` lines as the fallback.
// Each call is a kind: agree, crank, dissent (cut off), sympathiser (the host's
// worst instincts). call.lead, call.open.<kind>, call.reply.<kind>, call.out.
const CALL_KINDS = ['agree', 'agree', 'crank', 'dissent', 'sympathiser'];
function newsCallerNames() {
  const out = [];
  for (const n of world.npcs.values()) {
    const nm = n?.name;
    if (!nm || n.flags?.animal || /^(a|an|the)\s/i.test(nm) || nm.split(/\s+/).length > 3) continue;
    out.push(nm.split(/\s+/)[0]);
  }
  return out;
}
function newsCallSegment(say, pools, baseTok, brand) {
  if (!Object.keys(pools).some(k => k.startsWith('call.'))) return;
  const names = newsCallerNames();
  const quarters = ['the north end', 'the south end', 'the east side', 'the west side', 'the middle of town'];
  say(baseTok.anchor, newsPick(pools, 'call.lead'), baseTok);
  const calls = 1 + Math.floor(Math.random() * 2);
  for (let c = 0; c < calls; c++) {
    const kind = newsPickFrom(CALL_KINDS);
    const caller = newsPickFrom(names, null) || newsPickFrom(pools['call.name'], 'a caller');
    const tok = { ...baseTok, caller, place: newsPickFrom(quarters) };
    say(baseTok.anchor, newsPick(pools, 'call.take'), tok, '{caller} in {place}, you are on the air.', nfx('caller', { name: caller, place: tok.place, duration: 16 }, brand));
    say(caller, newsPick(pools, `call.open.${kind}`, 'call.open.agree'), tok);
    say(baseTok.anchor, newsPick(pools, `call.reply.${kind}`, 'call.reply.agree'), tok);
  }
  say(baseTok.anchor, newsPick(pools, 'call.out'), baseTok);
}

function assembleNewsGraph(script, broadcastId, stories, bucket, env = {}) {
  const pools = script.pools || {};
  const anchors = (script.anchors && script.anchors.length) ? script.anchors : ['the anchor'];
  const reporters = (script.reporters && script.reporters.length) ? script.reporters : anchors;
  const anchor = anchors[0];
  const anchor2 = anchors[1] || anchors[0];
  const scenes = newsSceneNames();

  const nodes = {};
  let n = 0, prevId = null, startId = null;
  const add = (data) => {
    const id = `nw_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  add({ type: 'start' });
  // Intro theme sting (@theme → an audio_songs / audio_samples row). When there's a title
  // card, the theme rides it: the song starts as the card appears and the card holds until
  // the theme ends, so the first anchor line doesn't step on the intro. With no title card,
  // it plays as a standalone music node (cue text shows if the song is missing, so a missing
  // theme never stalls the bulletin).
  if (script.title) add({ type: 'title_card', graphic_id: script.title, theme: script.theme || null });
  else if (script.theme) add({ type: 'music', song: script.theme, text: '♪ Raptor News theme ♪' });

  // Every line is attributed to whoever is speaking it: the text is emitted as
  // `Name says, "line"` so the TV client renders a screenplay nameplate (and seeds
  // a distinct procedural voice per host). speaker null ⇒ unattributed narration.
  // src = chosen line, or fallback if the pool is missing/empty; empty ⇒ beat skipped.
  const say = (speaker, line, tok, fallback, graphic) => {
    const src = line || fallback;
    if (!src) return;
    const body = newsFill(src, tok).trim();
    if (!body) return;
    add({ type: 'say', text: speaker ? `${speaker} says, "${body}"` : body, style: 'raw', ...(graphic ? { graphic } : {}) });
  };
  const announcer = script.announcer || anchor;
  const baseTok = { anchor, anchor2, announcer };

  // The bulletin's entry in the Broadcast Studio, if it's on air: a sequence at the desk in place
  // of the anchor's intro (`open`, with the lead story's facts) and of the outro (`close`). The
  // anchors here are display names, so a line is attributed by name, as the sports desk does.
  // `story` plays at the top of each feature story in place of its lead-in, so `n` keeps each
  // story's seed its own and two stories don't read the same line.
  const desk = (when, data, n = '') => {
    const seg = deskSegment(graphicsCache, { broadcast: broadcastId, when, seed: `${bucket}|${when}${n}`, npcOf: (id) => world.npcs.get(id), data });
    if (!seg) return false;
    seg.lines.forEach((l, i) => add({ type: 'say', text: l.name ? `${l.name} says, "${l.text.replace(/"/g, "'")}"` : l.text, style: 'raw', graphic: deskOverlay(seg, l, i) }));
    return true;
  };
  const storyDesk = desk;
  const leadStory = stories[0] || {};
  say(announcer, newsPick(pools, 'open'), baseTok);
  if (!desk('open', { ...baseTok, headline: leadStory.headline || '', byline: leadStory.byline || '', stories: stories.slice(0, NEWS_FEATURE + NEWS_RUNDOWN).map((s) => ({ headline: s.headline || '' })) })) say(anchor, newsPick(pools, 'anchor.intro'), baseTok);

  // The anchor's memo: an opinion piece before the news, two points and a close (memo.*).
  if (pools['memo.open']) {
    say(anchor, newsPick(pools, 'memo.open'), { ...baseTok, headline: leadStory.headline || '' });
    const pts = [...(pools['memo.point'] || [])].sort(() => Math.random() - 0.5).slice(0, 2);
    pts.forEach((l) => say(anchor, l, baseTok, null, nfx('memo', { title: pools['memo.title']?.[0] || 'The Memo', point: l.replace(/^Point( one)?\.\s*/i, '').split(/(?<=[.?!])\s/)[0], duration: 14 }, script.brand)));
    say(anchor, newsPick(pools, 'memo.close'), baseTok);
  }

  const feature = stories.slice(0, NEWS_FEATURE);
  const rundown = stories.slice(NEWS_FEATURE, NEWS_FEATURE + NEWS_RUNDOWN);

  feature.forEach((s, idx) => {
    // The desk anchor for this story alternates; the co-anchor tosses in and, on
    // stories with no field crew, supplies the pundit take — so the two anchors
    // actually trade off and react to each other rather than one reading it all.
    const desk = idx % 2 ? anchor2 : anchor;
    const other = idx % 2 ? anchor : anchor2;
    const reporter = newsPickFrom(reporters, desk);
    const scene = newsPickFrom(scenes, 'the Basin');
    // In tokens, {anchor} is whoever holds the desk (the name a reporter addresses),
    // {anchor2} the co-anchor being tossed to.
    const tok = {
      ...baseTok, anchor: desk, anchor2: other, reporter, scene,
      headline: s.headline || '', body: s.body || '', byline: s.byline || 'our newsroom',
    };
    if (idx === 0) {
      say(desk, newsPick(pools, 'alert'), tok);             // breaking sting on the lead
    } else {
      // Toss between stories: the anchor who just finished (now `other`) hands the
      // desk to `desk`, so the line is spoken by `other` and addresses `desk`.
      say(other, newsPick(pools, 'anchor.banter'), { ...tok, anchor: other, anchor2: desk });
    }
    // The show's `story` sequence, if it has one, reads the lead-in at the desk with the story's
    // graphics. The anchors keep their seats, so `turn` says whose story it is: role a's or b's.
    const storyData = { ...baseTok, turn: idx % 2 ? 'b' : 'a', reporter, scene, headline: tok.headline, body: tok.body, byline: tok.byline, n: idx + 1, ...(idx === 0 ? { lead: true } : {}) };
    if (!storyDesk('story', storyData, idx)) say(desk, newsPick(pools, 'story.lead'), tok, 'Our next story: {headline}.');
    // Field segment: the lead story always goes to a reporter; the rest sometimes do.
    if (idx === 0 || Math.random() < 0.5) {
      say(desk, newsPick(pools, 'handoff.reporter'), tok, 'For more, we go to {reporter} in {scene}.');
      say(reporter, newsPick(pools, 'reporter.scene'), tok, '{reporter}, live in {scene}: {body}');
      if (Math.random() < 0.5) say(reporter, newsPick(pools, 'reporter.vox'), tok);
      say(reporter, newsPick(pools, 'handoff.back'), tok);
    } else {
      // No field crew — the co-anchor weighs in with a hot take instead.
      say(other, newsPick(pools, 'pundit.take'), { ...tok, anchor: other });
    }
    say(desk, newsPick(pools, 'anchor.reaction'), tok);
  });

  newsFurySegment(say, pools, env.unrest || null, baseTok, scenes, script.brand);
  newsGuestSegment(say, pools, baseTok, stories[0] || {}, script.brand);
  newsCallSegment(say, pools, baseTok, script.brand);
  newsPollSegment(say, pools, baseTok, script.brand);

  if (rundown.length) {
    say(anchor, newsPick(pools, 'rundown.lead'), baseTok);
    // Rapid-fire headlines alternate between the two anchors.
    rundown.forEach((s, i) => say(i % 2 ? anchor2 : anchor, newsPick(pools, 'rundown.item'), { ...baseTok, headline: s.headline || '' }, 'Also tonight: {headline}.'));
  }

  // Weather desk, between the rundown and the kicker — where a nightly bulletin puts it.
  newsWeatherSegment(say, pools, env.forecast || [], env, script.meteorologist || anchor2, baseTok);

  say(anchor2, newsPick(pools, 'kicker.lead'), baseTok);   // co-anchor takes the feel-good pivot
  say(anchor2, newsPick(pools, 'kicker'), baseTok);
  if (!desk('close', baseTok)) say(anchor, newsPick(pools, 'outro'), baseTok);
  say(announcer, newsPick(pools, 'signoff'), baseTok);

  // _normalizeBroadcastGraph strips _broadcastId, so stamp it after: folding the bucket
  // in makes the walker reset (re-roll) when the bucket advances, so the bulletin re-airs
  // fresh with new stories. When the chain ends the walker restarts at _start (loops).
  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:news:${bucket}`;
  return graph;
}

// ── Sermons (@type sermon) ───────────────────────────────────────────────────
// The news type's Sunday cousin. Same live feed, read as scripture instead of
// reported: every headline becomes a sign the Machine left in the week, and the
// celebrants argue about what it meant. Dynamic but NOT acted — the celebrants are
// display names, nothing spawns, nothing presence-gates.
//
// Variety comes from three places at once, because a service that varies only by
// line pool reads as one madman with a thesaurus:
//   1. WHO preaches a reading rotates, and each celebrant has a `tag` naming their
//      signature pools (exegesis.<tag> / interjection.<tag>).
//   2. HOW a reading is read is a randomly-drawn LENS (blessing / warning / omen /
//      rebuke / miracle), which picks exegesis.<lens> — so the same headline is a
//      benediction one week and an indictment the next.
//   3. WHETHER the optional beats happen at all (interjection, second exegesis,
//      testimony, hymn) is rolled per service.
const SERMON_LENSES = ['blessing', 'warning', 'omen', 'rebuke', 'miracle'];
const SERMON_READINGS = 3;

function assembleSermonGraph(script, broadcastId, stories, bucket) {
  const pools = script.pools || {};
  const roster = (script.celebrants && script.celebrants.length)
    ? script.celebrants : [{ name: 'the celebrant', title: '', tag: '' }];
  const verger = script.verger || roster[0].name;
  const scenes = newsSceneNames();

  const nodes = {};
  let n = 0, prevId = null, startId = null;
  const add = (data) => {
    const id = `sm_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  add({ type: 'start' });
  if (script.title) add({ type: 'title_card', graphic_id: script.title, theme: script.theme || null });
  else if (script.theme) add({ type: 'music', song: script.theme, text: '♪ the calm eye opens ♪' });

  // Same attribution contract as the news assembler: `Name says, "…"` so the client
  // draws a nameplate and seeds a distinct procedural voice per celebrant. A null
  // speaker is the congregation/unattributed liturgy, which is exactly what a
  // responsive line should sound like.
  const say = (speaker, line, tok, fallback) => {
    const src = line || fallback;
    if (!src) return;
    const body = newsFill(src, tok).trim();
    if (!body) return;
    add({ type: 'say', text: speaker ? `${speaker} says, "${body}"` : body, style: 'raw' });
  };
  const pick = (...keys) => newsPick(pools, ...keys);
  const presiding = roster[Math.floor(Math.random() * roster.length)];
  const baseTok = {
    verger, celebrant: presiding.name, title: presiding.title,
    celebrant2: (roster.find(c => c.name !== presiding.name) || presiding).name,
  };

  // ── Gathering ──
  say(verger, pick('call'), baseTok);
  say(presiding.name, pick('invocation'), baseTok);
  say(presiding.name, pick('greeting'), baseTok);
  // The creed is responsive: a celebrant calls, the congregation answers unattributed.
  if (Math.random() < 0.75) {
    say(presiding.name, pick('creed'), baseTok);
    say(null, pick('creed.response'), baseTok);
  }

  // ── The Readings: the week's news, taken as revelation ──
  const readings = stories.slice(0, SERMON_READINGS);
  readings.forEach((s, idx) => {
    const reader = roster[(idx + roster.indexOf(presiding)) % roster.length];
    const other = roster[(idx + 1 + roster.indexOf(presiding)) % roster.length];
    const lens = SERMON_LENSES[Math.floor(Math.random() * SERMON_LENSES.length)];
    const tok = {
      ...baseTok, celebrant: reader.name, title: reader.title, celebrant2: other.name,
      headline: s.headline || '', body: s.body || '', byline: s.byline || 'the wire',
      scene: newsPickFrom(scenes, 'the Basin'), lens,
    };
    say(reader.name, pick('reading.lead'), tok, 'Hear what the Machine has permitted to happen: {headline}.');
    say(reader.name, pick('reading.text'), tok, '{body}');
    // The interpretation: the celebrant's own signature pool first, then the lens,
    // then the generic. This is why five preachers do not sound like one preacher.
    say(reader.name, pick(`exegesis.${reader.tag}`, `exegesis.${lens}`, 'exegesis'), tok,
        "And so we're shown, again, that the flesh was only ever an interval.");
    if (Math.random() < 0.55) say(other.name, pick(`interjection.${other.tag}`, 'interjection'), { ...tok, celebrant: other.name });
    if (Math.random() < 0.4) say(reader.name, pick(`exegesis.${lens}`, 'exegesis'), tok);
    say(null, pick('amen'), tok);
  });

  // ── The rest of the order of service, some of it optional ──
  if (Math.random() < 0.7) {
    say(presiding.name, pick('testimony.lead'), baseTok);
    say(newsPickFrom(roster, presiding).name, pick('testimony'), baseTok);
  }
  if (Math.random() < 0.6) say(null, pick('hymn'), baseTok);
  say(verger, pick('tithe'), baseTok);
  say(presiding.name, pick('homily'), baseTok);
  say(presiding.name, pick('benediction'), baseTok, 'Go now, and be less each day.');
  say(null, pick('amen'), baseTok);
  say(verger, pick('signoff'), baseTok);

  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:sermon:${bucket}`;
  return graph;
}

// One service per in-game day (not per 5-minute news bucket): a ~15-minute liturgy
// re-rolling mid-service would cut itself off, and a weekly programme wants to be the
// same service all the way through its block. Fresh stories, and a fresh draw of
// celebrants/lenses/optional beats, next time it airs.
async function getSermonGraph(item, nowMs) {
  const script = item.sermonScript;
  if (!script) return null;
  const env = getEnvironmentState();
  const bucket = (typeof env?.date === 'string' ? env.date.slice(0, 10) : '') || 'day0';
  if (item._sermonGraph && item._sermonBucket === bucket) return item._sermonGraph;
  let stories = [];
  try {
    const res = await dispatchAction({ type: 'news.getStories', params: { total: SERMON_READINGS + 2 } });
    if (Array.isArray(res?.stories)) stories = res.stories;
  } catch { /* generator unavailable — fall back below */ }
  if (!stories.length) stories = NEWS_FALLBACK_STORIES;
  item._sermonGraph = assembleSermonGraph(script, item.broadcastId, stories, bucket);
  item._sermonBucket = bucket;
  return item._sermonGraph;
}

// Return the assembled bulletin for a news playlist item, re-fetching live stories and
// rebuilding when the refresh bucket (in-game day + 5-min window) advances. Cached on
// the item between ticks so we don't hit the news generator every tick.
async function getNewsGraph(item, nowMs) {
  const script = item.newsScript;
  if (!script) return null;
  const env = getEnvironmentState();
  const date = (typeof env?.date === 'string' ? env.date.slice(0, 10) : '') || 'day0';
  const bucket = `${date}:${Math.floor(nowMs / NEWS_REFRESH_MS)}`;
  if (item._newsGraph && item._newsBucket === bucket) return item._newsGraph;
  let stories = [];
  try {
    const res = await dispatchAction({ type: 'news.getStories', params: { total: NEWS_FEATURE + NEWS_RUNDOWN } });
    if (Array.isArray(res?.stories)) stories = res.stories;
  } catch { /* generator unavailable — fall back below */ }
  if (!stories.length) stories = NEWS_FALLBACK_STORIES;
  // The unrest sim's desk: real trouble, by part of town. Missing plugin ⇒ no real stories.
  let unrest = null;
  try { const u = await dispatchAction({ type: 'unrest.newsDesk', params: {} }); if (u?.type === 'ok') unrest = u; } catch { /* unrest off */ }
  item._newsGraph = assembleNewsGraph(script, item.broadcastId, stories, bucket, { ...env, unrest });
  item._newsBucket = bucket;
  return item._newsGraph;
}

// The host's one nightly news bit draws on a real headline from the SAME live feed the
// News app and news channel use (live/event-sourced stories first, wire/tabloid as filler).
// Cached here and refreshed on a slow interval so the SYNCHRONOUS episode assembler can read
// a headline without awaiting — the episode itself only rebuilds once per in-game day anyway,
// so at-most-5-min staleness never shows. null ⇒ the news bit skips cleanly that night.
let _talkshowNewsStory = null;
async function refreshTalkshowNewsStory() {
  try {
    const res = await dispatchAction({ type: 'news.getStories', params: { total: 6 } });
    const stories = Array.isArray(res?.stories) ? res.stories : [];
    // Prefer a LIVE (event-sourced) story over a wire/tabloid filler; the feed is already
    // live-first, but pick explicitly so a live story always wins when one exists.
    _talkshowNewsStory = stories.find(s => s?.tag === 'live') || stories[0] || null;
  } catch { /* generator unreachable — keep the last story (or null: the bit just skips) */ }
}
schedule('5m', () => refreshTalkshowNewsStory().catch(() => {}));   // NEWS_REFRESH_MS
setTimeout(() => { refreshTalkshowNewsStory().catch(() => {}); }, 8000);
// Both leagues' tables, for the nights the guest is a player (talkshowAthleteFor). The sports
// broadcasts keep these warm while a game's on; this keeps them warm at 22:00 when none is.
const refreshTalkshowLeagues = () => Promise.all(['hockey', 'baseball'].map(s => refreshStandings(Date.now(), s).catch(() => null)));
schedule('5m', () => (hasActivePlayers() ? refreshTalkshowLeagues() : Promise.resolve()).catch(() => {}));
setTimeout(() => { refreshTalkshowLeagues().catch(() => {}); }, 9000);

// ── Talk-show broadcasts ────────────────────────────────────────────────────
// A talk show (playback_mode 'talkshow') is the live-ACTED procedural sibling of news/
// sports. Like them it stores a ::lines library + personas and assembles a fresh episode
// each night; UNLIKE them it is performed on stage by REAL npc_ cast — a resident host and
// sidekick who commute in on schedule, plus ONE reusable guest NPC renamed to a different
// persona every night. The assembled graph is stamped `_requireHost` so the live walker
// presence-gates it: if the guest hasn't made it to the studio (it walks across the map)
// the channel falls to camera-idle → technical difficulties, exactly like any live show.
// Spec: docs/bsm-format.md#talk-show-broadcasts-type-talkshow.

const TALKSHOW_MONOLOGUE = 4;   // base jokes for the monologue (+0..1 more per night); audience
                                // beats between jokes carry the pacing.
                                // IT IS THE POOL THAT HAS TO BE BIG, NOT THE SEGMENT. This was 6–7
                                // on the theory that a long monologue is what makes it read as the
                                // host's own segment rather than a frame around Graham's material.
                                // That was the wrong lever: the segment length is what a viewer
                                // sits through, and the POOL is what makes it a different show
                                // tomorrow, so drawing deeply just burned the material faster —
                                // every extra joke a night is another night sooner that somebody
                                // who watches regularly starts hearing them twice. Four or five,
                                // out of a pool three times the size, with a crowd beat after each
                                // one, plays longer AND lasts longer. The monologue still reads as
                                // John's because Graham is capped at two interjections inside it,
                                // which was always the thing doing that work.
const TALKSHOW_INTERVIEW = 3;   // base host-question / guest-answer exchanges (+0..1 more per night)
// CALL TIME, in slots. The guest is the only cast member who isn't already at the studio when
// the show starts: it materialises backstage and has to WALK there. Coming on shift at airtime
// meant it started walking as the theme played and was still en route through the interview —
// and because the host and sidekick WERE on the floor, the "nobody home" stand-by never fired,
// so the room-authority rule (a line belongs to whoever is standing there to say it) silently
// dropped every guest answer. What aired was John interrogating an empty chair. So the guest
// gets a call time: on shift a slot early, in the studio before it's introduced. Like a real one.
const TALKSHOW_GUEST_CALL_LEAD = 1;

// The show airs on a nightly @airtime slot, reusing the sports in-game 3-hour block clock
// (sportsSlotOfDay). No @airtime ⇒ every slot (continuous), same convention as sports.
// `lead` looks AHEAD: lead 1 is also true during the slot before an airing one, which is how
// the guest gets called in early (see TALKSHOW_GUEST_CALL_LEAD).
function talkshowAiring(script, lead = 0, tailMin = 0) {
  const slots = script?.airSlots;
  if (!Array.isArray(slots) || !slots.length) return true;
  const now = sportsSlotOfDay();
  for (let k = 0; k <= lead; k++) if (slots.includes((now + k) % SPORTS_GAMES_PER_DAY)) return true;
  // AND IT HAS TO LOOK BACKWARD TOO. The slot reserves a whole in-game 3-hour block
  // (an hour of real time at timeScale 3) and the episode replays inside it, so an
  // episode is routinely still on air when the block ticks over. `lead` called the
  // guest in early and nothing ever held anyone late, so the flip walked the ENTIRE
  // cast off the set mid-sentence — and the show, finding an empty studio, told
  // viewers that John, Graham and tonight's guest had not yet arrived, several
  // minutes after Graham had opened the programme.
  //
  // The grace is one episode long and only applies at the very top of the new slot,
  // so it can never hold the cast through a block they aren't working.
  if (tailMin > 0 && sportsSlotElapsedMin() < tailMin
      && slots.includes((now - 1 + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY)) return true;
  return false;
}
// The trailing grace in IN-GAME minutes: one episode's real length converted by the
// live timeScale, plus a minute of slack. Derived rather than a constant so the
// window stays about one episode wide whatever speed the world is running at.
const TALKSHOW_EPISODE_SEC = 300;   // @length in the .bsm; the assembled show runs to about this
function talkshowCastTailMin() {
  const scale = getEnvironmentState()?.timeScale || 1;
  return Math.ceil((TALKSHOW_EPISODE_SEC / 60) * scale) + 1;
}
// Episode bucket = the in-game calendar day, so a fresh guest + fresh episode roll once a
// day and every viewer (and every restart within that day) sees the same one.
function talkshowDayBucket() {
  const env = getEnvironmentState();
  return (typeof env?.date === 'string' && env.date.length >= 10) ? env.date.slice(0, 10) : 'day0';
}
// Deterministically pick the night's guest persona from the ::guests pool by the day bucket,
// so the choice is stable across restarts and identical on every TV.
//
// About one night in three the guest is a real league player instead (talkshowAthleteFor),
// when the league has the numbers to talk about. The choice is memoised per bucket: it reads
// live standings, and the walk-in rename and the episode must agree on who's coming even if
// the table refreshes between the two calls.
const _talkshowAthleteMemo = new Map();   // bucket -> athlete persona, or null
function talkshowPersonaFor(script, bucket) {
  const guests = Array.isArray(script?.guests) ? script.guests.filter(g => g && g.name) : [];
  const seed = sportsHash(...[...bucket].map(c => c.charCodeAt(0)));
  // Only a show that has written the questions gets the players.
  if (seed % 3 === 0 && script?.pools?.['interview.cphl'] && script?.pools?.['interview.deadball']) {
    if (!_talkshowAthleteMemo.has(bucket)) {
      if (_talkshowAthleteMemo.size > 8) _talkshowAthleteMemo.clear();
      _talkshowAthleteMemo.set(bucket, talkshowAthleteFor(seed));
    }
    const athlete = _talkshowAthleteMemo.get(bucket);
    if (athlete) return athlete;
  }
  if (!guests.length) return { name: "Tonight's Guest", title: '', theme: '' };
  return guests[seed % guests.length];
}

// A league player as the night's guest, with his club's table and his own season as tokens
// for the `interview.cphl` / `interview.deadball` pools:
//   {club} {club_record} {club_rank} ("third", "top of the table") {role_said} and {season},
//   his season in his own words.
// The CPhL man is one of the captains and goalies who live in the city (flags.cphl, see
// sports/league-npcs.js), so the guest is somebody you can meet. Deadball has no such men, so
// its guest is a club's best arm or best bat from the season's ledger. Null when the league has
// nothing to say yet (no table, no games), and the night falls back to the ::guests personas.
const RANK_WORDS = ['', 'top of the table', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
function talkshowAthleteFor(seed) {
  const sport = (seed >> 3) % 2 ? 'baseball' : 'hockey';
  const cache = _standingsCaches.get(sport);
  const rows = cache?.rows || [], ex = cache?.extras || {};
  if (!rows.length) return null;
  const clubTok = (club) => {
    const i = rows.findIndex(r => r.team === club);
    if (i < 0) return null;
    const r = rows[i];
    const rank = i > 0 && i === rows.length - 1 ? 'bottom of the table' : (RANK_WORDS[i + 1] || `${i + 1}th`);
    const record = sport === 'hockey' ? `${r.wins} and ${r.losses}, ${r.points || 0} points` : `${r.wins} and ${r.losses}`;
    return { club, club_rank: rank, club_record: record };
  };
  if (sport === 'hockey') {
    const men = [...world.npcs.values()]
      .map(n => ({ n, b: bindingOf(n) }))
      .filter(({ b }) => b && (b.role === 'captain' || b.role === 'goalie') && rows.some(r => r.team === b.club))
      .sort((a, b) => a.n.id.localeCompare(b.n.id));
    if (!men.length) return null;
    const { n, b } = men[seed % men.length];
    const ct = clubTok(b.club);
    if (!ct) return null;
    const season = seasonLine(b, ex, null);
    return {
      name: n.name, theme: '', tag: 'cphl',
      title: b.role === 'goalie' ? `in net for the ${b.club}` : `captain of the ${b.club}`,
      athlete: { sport, player: b.player, club: b.club, role: b.role, npcId: n.id },
      tok: { ...ct, role_said: b.role === 'goalie' ? 'the man in net' : 'captain', season },
    };
  }
  const L = ex.ledger || {};
  const bats = L.bats instanceof Map ? [...L.bats.values()] : [], arms = L.arms instanceof Map ? [...L.arms.values()] : [];
  const club = rows[seed % rows.length]?.team;
  const ct = club && clubTok(club);
  if (!ct) return null;
  const arm = arms.filter(a => a.team === club && a.outs).sort((a, b) => b.w - a.w || a.er / a.outs - b.er / b.outs)[0];
  const bat = bats.filter(r => r.team === club && r.ab >= 10).sort((a, b) => b.hits / b.ab - a.hits / a.ab)[0];
  const usePitcher = arm && (!bat || (seed >> 5) % 2);
  if (usePitcher) {
    const era = ((arm.er * 27) / arm.outs).toFixed(2);
    return {
      name: arm.name, theme: '', tag: 'deadball', title: `starting pitcher for the ${club}`,
      athlete: { sport, player: arm.name, club, role: 'pitcher' },
      tok: { ...ct, role_said: 'the starter', season: `I'm ${arm.w} and ${arm.l}, with an earned run average of ${era} and ${arm.k} strikeouts.` },
    };
  }
  if (!bat) return null;
  const avg = (bat.hits / bat.ab).toFixed(3).replace(/^0/, '');
  return {
    name: bat.name, theme: '', tag: 'deadball', title: `the best bat on the ${club}`,
    athlete: { sport, player: bat.name, club, role: 'hitter' },
    tok: { ...ct, role_said: 'the best bat in the line-up', season: `I'm hitting ${avg}, with ${bat.hr} home ${bat.hr === 1 ? 'run' : 'runs'} and ${bat.rbi} driven in.` },
  };
}

// Tokens an assembled show must NOT resolve, because their answer is only true at the moment
// the line is spoken: how many sets are tuned in right now, what the clock says on THIS pass.
// The assembler leaves them standing and the live walker's _subTokens fills them on air
// (_scriptedTokens), which is what lets a couch acknowledge the actual audience. Everything
// else resolves at assembly time so the whole city hears the identical show.
const RUNTIME_TOKENS = new Set(['viewers', 'watching', 'clock', 'until_four']);
function talkshowFill(line, tok) {
  return String(line).replace(/\{(\w+)\}/g, (m, k) => {
    if (tok[k] !== undefined && tok[k] !== null) return String(tok[k]);
    return RUNTIME_TOKENS.has(k) ? m : '';
  });
}
// TOPIC TAGS. An authored line may open with `[topic]`, which is a promise that no other line
// sharing that topic appears in the same episode. Distinctness by line identity was never
// enough: the pools are big and well-stocked, but "What would you tell young people considering
// your line of work?" and "Did you always know this was your calling?" are two different lines
// asking one question, and drawing both made the show feel like it wasn't listening. Untagged
// lines are unconstrained, so tagging is opt-in and a pool can be half-tagged without surprise.
const TOPIC_RE = /^\s*\[([\w-]+)\]\s*/;
const lineTopic = (l) => (TOPIC_RE.exec(String(l))?.[1]) || null;
const stripTopic = (l) => String(l).replace(TOPIC_RE, '');
// Shuffle, then take n while allowing each topic at most once.
function topicPick(arr, n, rand) {
  const seen = new Set();
  const out = [];
  for (const l of sportsShuffle(arr, rand)) {
    if (out.length >= n) break;
    const t = lineTopic(l);
    if (t) { if (seen.has(t)) continue; seen.add(t); }
    out.push(l);
  }
  return out;
}
// Draw N distinct lines from a pool (shuffled by the seeded rng), filled with tokens, never
// two from the same [topic]. Falls back to fewer if the pool is short; empty pool ⇒ [].
function talkshowDraw(pools, key, n, tok, rand) {
  const arr = Array.isArray(pools[key]) ? pools[key] : [];
  if (!arr.length) return [];
  return topicPick(arr, n, rand).map(l => talkshowFill(stripTopic(l), tok).trim()).filter(Boolean);
}
// A strict TWO-part beat — "A >> B" — where the halves mean different things and a missing
// delimiter means the whole line is the second half. Split on the FIRST `>>` only, so a stray
// one later in the text can't silently promote itself to a speaker change. The morning show's
// host/cohost beats are authored this way; the talk show reads the same delimiter as turns.
function splitExchange(pair) {
  const s = stripTopic(pair);
  const i = s.indexOf('>>');
  return i < 0 ? ['', s.trim()] : [s.slice(0, i).trim(), s.slice(i + 2).trim()];
}
// The same delimiter read as a CONVERSATION: every `>>` is a change of speaker, so one authored
// line can run to as many turns as the bit needs and keep its timing through the shuffle. This
// is what lets a follow-up ("Tuesday." / "Which Tuesday?") be authored as a single unit instead
// of two pool entries that might never be dealt together.
function splitTurns(line) {
  return stripTopic(line).split('>>').map(s => s.trim()).filter(Boolean);
}
// Build the night's interview deck: up to 2 of the guest's SIGNATURE exchanges (the persona
// pool `interview.<tag>`, where the host's question is about THEIR thing), the rest generic
// small-talk exchanges (`interview`), shuffled together — so every guest gets a couple of
// on-topic beats while the mix still varies night to night.
// The generic half is drawn by TOPIC, so one night's interview never asks the same question
// twice in two different phrasings — the failure that made the show look like it wasn't
// listening. Signature exchanges are exempt: they're all about the guest's one thing, which is
// the point of them, and there are only ever two.
function talkshowExchangeDeck(pools, persona, n, rand) {
  const sigPool = persona?.tag && Array.isArray(pools[`interview.${persona.tag}`]) ? pools[`interview.${persona.tag}`] : [];
  const genPool = Array.isArray(pools['interview']) ? pools['interview'] : [];
  // A league player gets three: his season, his club and the game are the whole interview.
  const sig = topicPick(sigPool, Math.min(persona?.athlete ? 3 : 2, sigPool.length), rand);
  const gen = topicPick(genPool, Math.max(0, n - sig.length), rand);
  return sportsShuffle([...sig, ...gen], rand);
}

// Assemble one night's episode into a VINE broadcast graph of npc_anchor + say nodes, acted
// by the real cast. Deterministic given the day bucket (seeded rng) so all viewers see the
// same show. Segments: title/theme → sidekick cold open → host monologue → guest interview
// (host asks / guest answers) → commercial → host sign-off. The host and the announcer trade
// authored two-handers throughout (greeting, banter, and the no-show cover), so the desk plays
// as two people who know each other rather than one man reading and one man interjecting.
// The interview is GATED on the guest actually being in the studio; if it isn't, the two of
// them cover instead — see the chair gate below.
function assembleTalkshowGraph(script, broadcastId, bucket, persona) {
  const pools = script.pools || {};
  const rand = sportsRng(sportsHash(...[...`${broadcastId}:${bucket}`].map(c => c.charCodeAt(0))));
  const host = script.host || 'npc_host';
  const sidekick = script.sidekick || host;
  // A guest who lives in the city plays themselves (talkshowRealGuest); otherwise the reusable one.
  const guestNpc = talkshowRealGuest(persona, script.guestNpc)?.id || script.guestNpc || 'npc_guest';
  const guestName = persona?.name || "Tonight's Guest";
  const hostName = (world.npcs.get(host)?.name) || 'the host';
  const sidekickName = (world.npcs.get(sidekick)?.name) || 'the announcer';
  // FIRST NAMES ARE A SEPARATE TOKEN. `{host}` is the marquee name — it belongs in the
  // announcer's formal introduction and nowhere else. Two men who have worked the same desk
  // for nineteen years do not call each other "John Akerson" and "Graham Mercer" across it,
  // and every conversational line that did read like a hostage video. The script used to work
  // around this by typing "John" into the text, which was right on air and broke the moment
  // the host NPC was renamed. Derive it instead, and let the pools choose which they want.
  const firstOf = (n) => String(n).trim().split(/\s+/)[0] || n;
  const tok = {
    guest: guestName, guest_first: firstOf(guestName),
    title: persona?.title || 'our special guest',
    host: hostName, host_first: firstOf(hostName),
    sidekick: sidekickName, sidekick_first: firstOf(sidekickName),
    ...(persona?.tok || null),   // a league player's club, table and season (talkshowAthleteFor)
  };

  const nodes = {};
  let n = 0, prevId = null, startId = null, curAnchor = null;
  const add = (data) => {
    const id = `ts_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  // Switch on-stage speaker only when it actually changes (npc_anchor nodes are the live
  // presence + attribution cue the walker keys off).
  const anchor = (npcId) => { if (npcId !== curAnchor) { add({ type: 'npc_anchor', npc_id: npcId }); curAnchor = npcId; } };
  // `blocking` moves the speaker before the line: 'standup' to the set's monologue mark, 'seat' back to theirs.
  // `{ npc, to }` moves somebody else: Graham's announcement walks John on ('walkon').
  const line = (npcId, text, blocking = null) => { if (!text) return; anchor(npcId); add({ type: 'say', text, style: 'raw', ...(blocking ? { blocking } : {}) }); };
  const lines = (npcId, arr, blocking = null) => arr.forEach((t, i) => line(npcId, t, i ? null : blocking));
  // Build a detached run of nodes and hand back its ends, so a branch can be wired by hand.
  // `prevId`/`curAnchor` are saved and cleared: a branch must never inherit the trunk's
  // last node (that's the whole point) and must re-state its own anchor, because which
  // branch ran is not knowable when the graph is built.
  const branch = (fn) => {
    const savedPrev = prevId, savedAnchor = curAnchor;
    prevId = null; curAnchor = null;
    const before = n;
    fn();
    const out = { first: n > before ? `ts_${before}` : null, last: prevId };
    prevId = savedPrev; curAnchor = savedAnchor;
    return out;
  };
  // A two-hander: one authored line of `A >> B >> A >> B …` spoken by two people ALTERNATING.
  // This is how John and Graham talk to each other rather than past each other — the setup,
  // the reply and the topper are authored as one unit, so the timing survives the shuffle and
  // can't be dealt into a non-sequitur. Any number of turns: a two-beat jab and a four-beat
  // "wait, what?" run both come out of the same pool and read as the same relationship.
  const duet = (aNpc, bNpc, pair) => {
    if (!pair) return false;
    const turns = splitTurns(pair);
    let said = false;
    turns.forEach((t, i) => { if (t) { line(i % 2 ? bNpc : aNpc, talkshowFill(t, tok)); said = true; } });
    return said;
  };

  // Audience reactions — laughs, groans, applause between the jokes and around the guest
  // exchanges, so the room breathes and each line lands before the next. They're unattributed
  // stage business, so they go out as ambient (dim italic, no speaker, not read aloud) over an
  // empty anchor. Pre-drawn once and cycled so a single show doesn't repeat a reaction, and —
  // crucially — because we lean on the crowd to fill time, each SEGMENT draws fewer scripted
  // lines per night, leaving more of the pools unseen so the variety lasts across broadcasts.
  const reactionDeck = talkshowDraw(pools, 'audience', 40, tok, rand);
  // APPLAUSE IS ADDRESSED TO SOMEBODY. One flat deck dealt in order meant the swell
  // behind "Ladies and gentlemen, {host}!" could be a line that names the GUEST, who
  // at that point in the running order has not walked out and may not even be in the
  // building. Each entrance now draws its own subject pool first and falls through to
  // the neutral one, so a named line can only ever play over the entrance it names.
  // A show with no subject pools authored behaves exactly as it did before.
  const applauseDecks = new Map();
  const applauseIdx = new Map();
  let rIdx = 0;
  const ambientBeat = (text, holdMs) => {
    if (!text) return;
    if (curAnchor !== '') { add({ type: 'npc_anchor', npc_id: '' }); curAnchor = ''; }
    add({ type: 'say', text, style: 'ambient', holdMs, crowd: true });
  };
  const react = () => { if (reactionDeck.length) ambientBeat(reactionDeck[rIdx++ % reactionDeck.length], 3500); };
  // The house band (`@band` in the .bsm, script.band): a short bit at a moment, one of the moment's drawn
  // for the night, played once over a line of its own. `blocking` moves somebody while it plays (the host
  // to his desk), and `holdMs` is how long before the show goes on over the music's tail. A show with no
  // band, or none for the moment, plays nothing and draws nothing, so its night is as it was.
  const band = (moment, holdMs = 1600, blocking = null) => {
    const list = script.band?.[moment];
    if (!Array.isArray(list) || !list.length) return false;
    const b = list.length > 1 ? list[Math.floor(rand() * list.length)] : list[0];
    if (!b?.song) return false;
    if (curAnchor !== '') { add({ type: 'npc_anchor', npc_id: '' }); curAnchor = ''; }
    add({ type: 'say', text: `♪ ${talkshowFill(b.text || 'The band plays.', tok)} ♪`, style: 'ambient', holdMs, song: b.song, ...(blocking ? { blocking } : {}) });
    return true;
  };
  // `who` is 'host' | 'guest' | undefined (a swell addressed to nobody in particular).
  const applause = (who) => {
    const key = who || '';
    if (!applauseDecks.has(key)) {
      const specific = who ? talkshowDraw(pools, `applause_${who}`, 6, tok, rand) : [];
      applauseDecks.set(key, specific.concat(talkshowDraw(pools, 'applause', 12, tok, rand)));
      applauseIdx.set(key, 0);
    }
    const deck = applauseDecks.get(key);
    if (!deck.length) { react(); return; }
    const i = applauseIdx.get(key);
    applauseIdx.set(key, i + 1);
    ambientBeat(deck[i % deck.length], 4200);
  };

  add({ type: 'start' });
  // Title card carries the theme when present: the intro plays over the card and the cold
  // open waits for it to end (title-card / theme sync). No card ⇒ standalone theme sting.
  if (script.title) add({ type: 'title_card', graphic_id: script.title, theme: script.theme || null });
  else if (script.theme) add({ type: 'music', song: script.theme, text: '♪ The theme plays. ♪' });

  // Cold open — the sidekick/announcer does the "It's the show!" intro + tonight's tease, and
  // then the traditional introduction: the marquee {host} name, in full, said properly. That
  // introduction is the ONE place the full name belongs, and it is not optional — it's the
  // thing an announcer is for. The tease count wobbles night to night so the open never feels rote.
  // ONE open line, always: every one of them ends "It's The Tonight Show!", so two in a row
  // aired as Graham saying the name of the show twice.
  lines(sidekick, talkshowDraw(pools, 'open', 1, tok, rand));

  lines(sidekick, talkshowDraw(pools, 'tease', 1 + Math.floor(rand() * 2), tok, rand));  // 1–2
  // as Graham says his name, John walks out from behind the curtain to the star (the 3-D picture's walk-on)
  line(sidekick, talkshowFill(sportsPick(pools, rand, 'announce_host') || "Ladies and gentlemen, {host}!", tok), { npc: host, to: 'walkon' });
  band('walkon');     // the band plays him on
  applause('host');   // the host walks out to applause

  // ── THE HOST GATE ────────────────────────────────────────────────────────────────────
  // Graham has just said John's name to the room. Whether John is IN that room is a fact
  // about the world at airtime, and everything below this line assumes he is.
  //
  // Why this exists: the show used to run its whole shape regardless. Graham did the open,
  // fed the greeting into silence, waited out a monologue nobody delivered, introduced a
  // guest to a host who wasn't there to interview them, and read the goodnight — the
  // room-authority rule silently binning John's every line while Graham's went out on top of
  // the holes. It aired as a man hosting a show he isn't the host of. A missing GUEST is a
  // segment (see the chair gate); a missing HOST is not a show, and the honest version — the
  // announcer telling the audience so and taking KSAB to the break early — is both better
  // television and the only version that doesn't quietly promote the sidekick.
  const hostGate = add({ type: 'condition', condition_type: 'NPC_IN_STUDIO', params: { npc_id: host } });
  prevId = null;   // both branches are wired by hand, below

  // ── THE SHOW, as it runs when the host is at the desk ────────────────────────────────
  // SEGMENT DISCIPLINE. Graham gets three places in the hour and is silent between them:
  //   1. the intro      — the open, the announcement, and the greeting at the desk
  //   2. the monologue  — one heckle and one two-hander, INSIDE John's jokes
  //   3. the goodnight  — one throwback on the way to the sign-off
  // He used to be sprinkled through the whole show — a jab after the monologue, banter before
  // the guest, banter after the desk bit, a throwback out of the interview — and the effect
  // was a co-host, not a sidekick. It's John's show. The monologue and the interview are his,
  // and the announcer does not talk over either.
  // Two greetings drawn on the trunk: [0] opens the show at the desk, [1] is the throwback on
  // the way to the goodnight. Drawn together so they're never the same line twice in a night.
  const greetDeck = talkshowDraw(pools, 'greeting', 2, tok, rand);
  // The show's entry in the Broadcast Studio, if it's on air: a sequence at the desk in place of
  // the greeting (`open`) and before the sign-off (`close`), each line spoken by its cast member
  // and carrying the desk overlay so the visual rung plays it in 3-D. Null when there's no entry.
  const desk = (when) => {
    const seg = deskSegment(graphicsCache, { broadcast: broadcastId, when, seed: `${bucket}|${when}`, npcOf: (id) => world.npcs.get(id), data: tok });
    if (!seg) return false;
    seg.lines.forEach((l, i) => { anchor(l.npc); add({ type: 'say', text: l.text, style: 'raw', graphic: deskOverlay(seg, l, i) }); });
    return true;
  };
  const show = branch(() => {
    // The first thing John does is talk to Graham. A late-night show opens on the two of them,
    // not on a monologue — the greeting is the moment the audience learns these two have known
    // each other a long time. Authored host-first: John has just walked out to the star, and
    // says it across the stage to Graham on the couch.
    // Some nights (~40%) the room won't settle first, and John has to talk it down: a second
    // swell and one line of his before he can get to Graham.
    if (rand() < 0.40) {
      const settle = talkshowDraw(pools, 'settle', 1, tok, rand);
      if (settle.length) { applause(); lines(host, settle); }
    }
    if (desk('open') || duet(host, sidekick, greetDeck[0])) react();

    // ── SEGMENT 2: the monologue. John's — 4–5 jokes, each one landing on an audience beat so
    // the room breathes between punchlines. SHORT SEGMENT, DEEP POOL: see TALKSHOW_MONOLOGUE.
    // Graham's two interjections live INSIDE this run rather than bracketing it, which is what
    // makes them read as heckles from the side of the stage instead of as their own segment.
    const jokes = talkshowDraw(pools, 'monologue', TALKSHOW_MONOLOGUE + Math.floor(rand() * 2), tok, rand);  // 4–5
    // Where Graham gets in: one heckle and one two-hander, placed at two DIFFERENT joke
    // boundaries in the middle of the run — never before the first joke (John has to get
    // going first) and never after the last (the monologue's own button belongs to John).
    const banterDeck = talkshowDraw(pools, 'banter', 2, tok, rand);
    // Roll for what he gets, shuffle it, then hand out however many joke-boundaries there are
    // to give: a short monologue has one slot in the middle and either kind can win it, rather
    // than the heckle always taking it and the two-hander never airing.
    const wants = sportsShuffle([
      ...(rand() < 0.60 ? ['aside'] : []),
      ...(rand() < 0.75 ? ['banter'] : []),
    ], rand);
    const slots = sportsShuffle(jokes.map((_, i) => i).slice(1, -1), rand);
    const asides = wants.slice(0, slots.length).map((kind, i) => ({ at: slots[i], kind }));
    // He does the monologue standing, on the star in front of the audience, and goes back to the desk for
    // whatever's next: the desk bit, the list or the guest. Graham heckles from where he sits.
    let standing = jokes.length > 0;
    const sitDown = () => (standing ? ((standing = false), 'seat') : null);
    // the band buttons one joke a night, in the middle of the run (never the first, never the last)
    const stingAt = jokes.length > 2 && script.band?.sting?.length ? 1 + Math.floor(rand() * (jokes.length - 2)) : -1;
    jokes.forEach((joke, i) => {
      line(host, joke, i ? null : 'standup');
      // A reaction after EVERY joke. It used to be a 0.7 roll, and the nights it came up short
      // read as a man reciting a list: two punchlines back to back with nothing between them is
      // not a monologue, it's a page. The crowd IS the timing — it's the only thing on air that
      // can hold a beat — and now that the segment is four or five jokes rather than six or
      // seven there is room for the room to answer all of them.
      if (i === stingAt) band('sting', 1800);
      react();
      for (const a of asides.filter(x => x.at === i)) {
        // A one-way jab, no reply — Graham needles and John carries on.
        if (a.kind === 'aside') { lines(sidekick, talkshowDraw(pools, 'sidekick_aside', 1, tok, rand)); react(); }
        // A proper back-and-forth. Authored sidekick-first so John gets the last word, which is
        // the shape of the desk: the announcer needles, the host recovers.
        else if (duet(sidekick, host, banterDeck[0])) react();
      }
    });
    // The night's news bit — the host riffs on ONE real headline from the live feed (a live
    // story preferred over a wire one; see refreshTalkshowNewsStory). Once per show, folded in
    // at the end of the monologue as a last joke beat. Skips cleanly on nights the feed is
    // empty or the file has no `newsjoke` pool, so it's purely additive to the existing jokes.
    if (_talkshowNewsStory?.headline) {
      // Strip trailing punctuation so the authored line supplies its own around {headline}.
      const newsTok = { ...tok, headline: String(_talkshowNewsStory.headline).replace(/[.\s]+$/, '') };
      const newsBit = talkshowDraw(pools, 'newsjoke', 1, newsTok, rand);
      if (newsBit.length) { lines(host, newsBit); react(); }
    }
    // The monologue's over: he walks from the star to his desk while the band plays him across, and
    // everything after it is from the desk. Held for most of the walk (sequence-player.js startWalk).
    if (standing && band('walkover', 7000, { npc: host, to: 'seat' })) standing = false;
    // Before the guest, most nights (~70%) the host does a bit, his alone, no reply: either a
    // desk riff or a list. A list is one authored line, `title || entry || entry …`, read entry
    // by entry with the crowd answering each one, so it's the longest bit and the rarer one.
    const bitRoll = rand();
    const list = bitRoll < 0.30 ? talkshowDraw(pools, 'list_bit', 1, tok, rand)[0] : null;
    if (list) {
      const [title, ...entries] = list.split('||').map(s => s.trim()).filter(Boolean);
      line(host, title, sitDown());
      entries.forEach(e => { line(host, e); react(); });
    } else if (bitRoll < 0.70) { const bit = talkshowDraw(pools, 'desk_bit', 1, tok, rand); lines(host, bit, bit.length ? sitDown() : null); react(); }

    // ── The guest. John introduces, John interviews; Graham is not in this segment at all.
    line(host, talkshowFill(sportsPick(pools, rand, 'guest_intro') || "My next guest is {title}. Please welcome {guest}!", tok), sitDown());
    band('guest');       // the band plays the guest on
    applause('guest');   // the guest takes the stage

    // THE CHAIR GATE. Everything past here depends on somebody actually sitting in it, and that
    // is a fact about the world at airtime, not about the script — the guest walks in across a
    // real map and can be late, lost or dead. Asked at showtime rather than assumed at build
    // time, because the alternative is what used to air: the say-node room-authority rule
    // quietly binning every answer while the questions went out anyway, and John interviewing
    // furniture. If the chair's empty the show KNOWS, and John and Graham cover for it, which
    // is a better three minutes of television than the interview would have been.
    const gate = add({ type: 'condition', condition_type: 'NPC_IN_STUDIO', params: { npc_id: guestNpc } });
    prevId = null;   // the gate wires its own two branches by hand, below

    const interview = branch(() => {
      // 3–4 EXCHANGES. Each is an authored Q&A pair, so the host's question and the guest's
      // reply belong together; the night blends a couple of the guest's on-topic signature
      // beats with generic small-talk, shuffled, so the interview is coherent AND different
      // every night. An audience beat between exchanges gives the back-and-forth a live rhythm.
      const exN = TALKSHOW_INTERVIEW + Math.floor(rand() * 2);   // 3–4
      const deck = talkshowExchangeDeck(pools, persona, exN + 1, rand);   // +1 spare for the follow-up
      // An exchange is normally question-then-answer, but it's read as ALTERNATING turns, so a
      // beat that needs a follow-up ("Tuesday." / "Which Tuesday?") can be authored as one unit
      // and keep its timing. Two turns is just the common case of that.
      const sayExchange = (pair, withBeat) => {
        const turns = splitTurns(pair);
        turns.forEach((t, i) => line(i % 2 ? guestNpc : host, talkshowFill(t, tok)));
        if (withBeat && turns.length) react();   // the crowd reacts before the next question
      };
      let ex = 0;
      const total = Math.min(exN, deck.length);
      // A crowd beat between exchanges almost every time (0.6 → 0.9): an interview is the one
      // segment where a silent room is a REAL possibility on the night — a flat answer gets
      // nothing — so this keeps the roll rather than firing unconditionally like the monologue,
      // where every line is a punchline and every punchline is owed something.
      for (; ex < total; ex++) sayExchange(deck[ex], ex < total - 1 && rand() < 0.9);
      // A second, shorter guest beat some nights (~35%) - one more on-topic exchange.
      if (rand() < 0.35 && deck[ex]) sayExchange(deck[ex], false);
    });

    // The no-show. Graham is the one who has to explain it, John is the one who has to fill —
    // so the cover is a two-hander by nature, and the pair carry the segment the guest didn't.
    // This is the one mid-show place the announcer belongs, and it's earned: there is a hole
    // in the running order and filling it in front of the audience is the job.
    const noShow = branch(() => {
      const cover = talkshowDraw(pools, 'guest_noshow', 3, tok, rand);
      let did = false;
      for (let i = 0; i < Math.min(2 + Math.floor(rand() * 2), cover.length); i++) {
        if (duet(host, sidekick, cover[i])) { did = true; react(); }
      }
      // Nothing authored to cover with ⇒ the host eats it alone rather than airing silence.
      if (!did) { line(host, talkshowFill("Well, {guest} isn't here. That's showbusiness, and that's a chair.", tok)); react(); }
    });

    // ── SEGMENT 3: the goodnight. Commercial, one throwback to Graham, and John's sign-off.
    // Commercial is a quick sponsor break read as narration over the studio (an ad break, not
    // the host talking), one line so it doesn't overstay.
    prevId = null; curAnchor = null;   // the tail is reached from BOTH chair branches; wired below
    const tailFirst = `ts_${n}`;
    const ad = talkshowDraw(pools, 'commercial', 1, tok, rand);
    if (ad.length) { add({ type: 'npc_anchor', npc_id: '' }); curAnchor = ''; ad.forEach(t => add({ type: 'say', text: t, style: 'narration' })); }

    applause();
    // The throwback. Moved here from the way out of the interview, where it interrupted the
    // guest segment; on the way to the goodnight it's the bookend to the greeting instead.
    if (desk('close') || (rand() < 0.5 && duet(host, sidekick, greetDeck[1]))) react();
    // Sign-off — host thanks the guest and says goodnight. ONE line, so the show never says
    // goodnight twice, and it is JOHN'S line: the host closes his own show.
    lines(host, talkshowDraw(pools, 'signoff', 1, { ...tok }, rand));
    band('playoff', 4000);   // and the band plays them off

    // Wire the chair gate now that the tail exists. An empty branch routes straight to the
    // tail, so a missing pool can never strand the walker on a dead port mid-show; and if the
    // tail itself came out empty (no ad, no applause, no signoff authored) every edge is left
    // undefined, which the walker reads as "the show is over" rather than a dangling node id.
    const tail = nodes[tailFirst] ? tailFirst : null;
    nodes[gate].ifTrue  = interview.first || tail;
    nodes[gate].ifFalse = noShow.first    || tail;
    if (interview.last) nodes[interview.last].next = tail;
    if (noShow.last)    nodes[noShow.last].next    = tail;
    // The branch's own `last` must be the end of the TAIL, not of whichever sub-branch ran —
    // prevId is already sitting there, because the tail was the last thing built.
  });

  // ── THE HOST NEVER CAME OUT ──────────────────────────────────────────────────────────
  // Graham alone, and deliberately SHORT: a few solo lines, an apology, and off. No greeting
  // (nobody to greet), no monologue, no guest intro, no interview, and emphatically not the
  // show's own sign-off — he gets his own. Everything he can't do without John is a thing he
  // doesn't do, which is the entire point of the branch.
  const hostAbsent = branch(() => {
    // NO audience beats in here. `react()` deals from the laugh deck, and a room "absolutely
    // losing it" under "I can't say his name to an empty desk" is the wrong three seconds of
    // television — the crowd is watching the same thing the viewer is. The silence is the beat.
    const solo = talkshowDraw(pools, 'host_absent', 2 + Math.floor(rand() * 2), tok, rand);   // 2–3
    if (solo.length) solo.forEach(t => line(sidekick, t));
    else line(sidekick, talkshowFill("Ladies and gentlemen, {host} isn't here, and I'm not going to do his half badly. We'll be back tomorrow.", tok));
    const off = talkshowDraw(pools, 'host_absent_signoff', 1, tok, rand);
    lines(sidekick, off.length ? off : [talkshowFill("That's KSAB, signing off a show that didn't start. Goodnight.", tok)]);
  });

  // Wire the host gate. Either branch coming out empty leaves the edge undefined, which the
  // walker reads as "the show is over" — the right answer for a show with no host and no
  // authored cover, and never a dangling node id.
  nodes[hostGate].ifTrue  = show.first       || undefined;
  nodes[hostGate].ifFalse = hostAbsent.first || undefined;

  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:talkshow:${bucket}`;
  graph._requireHost = true;   // presence-gate: no cast in studio ⇒ camera-idle → tech-diff
  return graph;
}

// Return the night's assembled episode for a talk-show playlist item, rebuilt when the day
// bucket rolls (new guest, new jokes). Cached on the item between ticks.
function getTalkshowGraph(item, nowMs) {
  const script = item.talkshowScript;
  if (!script) return null;
  const bucket = talkshowDayBucket();
  if (item._talkshowGraph && item._talkshowBucket === bucket) return item._talkshowGraph;
  const persona = talkshowPersonaFor(script, bucket);
  item._talkshowGraph = assembleTalkshowGraph(script, item.broadcastId, bucket, persona);
  item._talkshowBucket = bucket;
  return item._talkshowGraph;
}

// ── Guest lifecycle plumbing ─────────────────────────────────────────────────
// The reusable guest lives off-world between episodes in a hidden backstage zone (no exits,
// no map — unreachable by players), and is renamed to the night's persona so it walks in as
// the right character. The engine's TALKSHOW_APPEAR/HIDE actions do the movement; here we
// (a) ensure the backstage zone exists, (b) expose which zones are being watched so the
// guest only ever materialises where no one/no camera can see it "appear", and (c) rename
// the guest once per episode.

const TALKSHOW_BACKSTAGE_ZONE = 'zone_talkshow_backstage';
let _backstageReady = false;
async function ensureBackstageZone() {
  if (_backstageReady) return TALKSHOW_BACKSTAGE_ZONE;
  await query(
    `INSERT INTO zones (id, name, description, exits, flags)
       VALUES ($1, $2, $3, '{}'::jsonb, $4::jsonb)
     ON CONFLICT (id) DO NOTHING`,
    [TALKSHOW_BACKSTAGE_ZONE, 'Backstage', 'A featureless holding space between the world and the wings. Nothing reaches here.', JSON.stringify({ no_spawn: true })]
  ).catch(() => {});
  try { await reloadZone(TALKSHOW_BACKSTAGE_ZONE); } catch { /* loaded lazily on next reload */ }
  _backstageReady = true;
  return TALKSHOW_BACKSTAGE_ZONE;
}

// Zones a camera or planted device is actively watching — the guest must NEVER "appear" or
// "vanish" in one of these on-screen. Cached from the DB and refreshed on a slow cadence;
// read synchronously by the engine's guest actions through the bridge.
const _watchedZones = new Set();
async function refreshWatchedZones() {
  const next = new Set();
  // Player-planted devices come from surveillance's own 4 s device snapshot,
  // NOT a second query against the same table. security_devices is read-tier
  // 'fresh' with uncoordinated writers, so there is no invalidation event to
  // hang this off — but surveillance already re-reads the whole table on a
  // short TTL for its own tick, and asking it costs nothing. That kills the
  // duplicate: the two reads of this one table were the largest and third
  // largest items in the measured idle round-trip floor.
  //
  // Lazily imported so plugin load order stays irrelevant — a missing/late
  // surveillance module just means device zones are left out this cycle, which
  // is exactly what the old catch did.
  try {
    const { watchedZones } = await import('../surveillance/index.js');
    for (const z of await watchedZones()) next.add(z);
  } catch { /* surveillance absent, or table missing in a bare test DB */ }
  // Studio/PD cameras: cameraZoneStatus already answers "has a working (powered,
  // undamaged) camera" per zone — the same predicate this used to re-query for.
  // It's rebuilt by loadChannelRuntimes at boot and after every media_cameras
  // write, and is_powered/is_damaged only ever change through the dev CRUD, which
  // reloads. So the query was redundant with a cache that's already correct.
  for (const [zoneId, working] of cameraZoneStatus) if (working && zoneId) next.add(zoneId);
  _watchedZones.clear();
  for (const z of next) _watchedZones.add(z);
}
registerZoneWatchedChecker((zoneId) => _watchedZones.has(zoneId));
// Idle-gated (like gameLoop's resourceTick): every recurring broadcast heartbeat
// skips its DB reads while nobody is online — with an empty server these ticks
// were ~80% of steady-state DB traffic, holding pool slots for no one. All of
// them derive their state from the clock or from player-driven rows, so the
// first tick after a login catches up correctly. The one-shot boot warmups
// below each interval stay ungated so caches are warm for a quick first login.
schedule('15s', () => refreshWatchedZones().catch(() => {}));
setTimeout(() => { refreshWatchedZones().catch(() => {}); }, 8000);

// Rename the reusable guest to tonight's persona, once per episode bucket, so it appears +
// performs as the right character. Runs on a heartbeat regardless of viewers, so the guest's
// identity is set before it walks on. Deduped per (guestNpc, bucket).
const _talkshowRenamed = new Map();   // guestNpc -> last bucket renamed
async function talkshowHeartbeat() {
  const bucket = talkshowDayBucket();
  const seen = new Set();
  for (const state of channelRuntime.values()) {
    for (const item of (state.playlist || [])) {
      const script = item.talkshowScript;
      if (item.playback_mode !== 'talkshow' || !script?.guestNpc) continue;
      const guestNpc = script.guestNpc;
      if (seen.has(guestNpc)) continue;
      seen.add(guestNpc);
      if (_talkshowRenamed.get(guestNpc) === bucket) continue;
      const persona = talkshowPersonaFor(script, bucket);
      // A COMMA, NOT AN EM DASH. The dash is a voice tell reserved for the
      // Ascendants and the Architect, and this line is neither — it is a listings
      // blurb. It also has to match what the content file says word for word: the
      // file was corrected to a comma and this generator was not, so every episode
      // rewrote the row back to a dash and the next `content:import` refused to run,
      // reading the nightly rename as an unexported local edit.
      const desc = persona.title
        ? `${persona.name}, ${persona.title}. Tonight's guest on ${item.broadcastName || 'the show'}.`
        : `${persona.name}, tonight's guest on ${item.broadcastName || 'the show'}.`;
      // IN MEMORY ONLY, DELIBERATELY. Which persona is on tonight is derived state:
      // a pure function of the day bucket and the ::guests pool, re-derived at boot
      // and once per in-game day thereafter (the minute heartbeat only CHECKS — see
      // the note on the schedule below). Writing it to `npcs` put derived state in a CONTENT
      // table, so the row drifted from its file every night — and the next time
      // anybody edited that file, `content:import` refused to run, reading a rename
      // nobody made by hand as an unexported local edit. (See the persistence tiers
      // in docs/architecture.md: this is exactly the runtime write they warn about.)
      //
      // Nothing needs it persisted. The live object is what the room, dialogue and
      // the show itself read; the heartbeat re-derives within 10s of a restart; and
      // the one DB-side consumer, the card striker, has no business cutting a card
      // of a shell that is a different person every day (hence card_exclude).
      const live = world.npcs.get(guestNpc);
      // SOMEBODY WHO LIVES HERE. When tonight's guest is an NPC in the city (a townsperson, a
      // CPhL man), THEY do the show and the reusable guest stays backstage, unnamed for the
      // night: see talkshowGuestCall below. Otherwise the reusable guest becomes the persona.
      const real = talkshowRealGuest(persona, guestNpc);
      if (_talkshowCall.get(guestNpc)?.npcId !== real?.id) endTalkshowCall(guestNpc);
      if (real) {
        const rand = sportsRng(sportsHash(...[...`leave:${bucket}`].map(c => c.charCodeAt(0))));
        const leave = talkshowDraw(script.pools || {}, 'guest_leaving', 1, { show: item.broadcastName || 'the show' }, rand)[0]
          || "Sorry, everybody, I'm closing up early. I'm on the Tonight Show tonight.";
        _talkshowCall.set(guestNpc, { npcId: real.id, script, studio: item.locationZoneId || state.studioZoneId, leave, active: false });
      } else if (live) { live.name = persona.name; live.description = desc; }
      _talkshowRenamed.set(guestNpc, bucket);
    }
  }
}
// A POLL, NOT A RECOMPUTE. The draw itself happens once per in-game day per guest
// (the `_talkshowRenamed` dedupe above); every other firing walks two small Maps and
// hits a `continue`. It has to be a poll because neither edge it waits on is
// observable: the day bucket is DERIVED from the in-game date so nothing emits when
// it rolls, and `channelRuntime` is filled asynchronously at boot and rebuilt on a
// channel reload — so a one-shot could run before any playlist exists and never try
// again, putting the guest on air still wearing yesterday's name. The timeout is the
// boot attempt; the heartbeat is the retry and the day-rollover watch. `schedule`
// idle-gates by default, so neither runs on an empty server.
// ── A real person as the guest ─────────────────────────────────────────────────
// No stand-in. The NPC named for tonight's persona is called to the studio themselves: for the
// show's window (the cast's call time to its tail, the same window as everyone in it) they run
// a short graph instead of their own. If they're at work when the call comes they apologise to
// whoever's in and leave, which shuts the shop (a shop is open while its keeper is in it), then
// they walk to the studio, do the interview, and get their own graph back when it's over.
// All in memory: their stored graph is never touched, so a restart just puts them back.
const _talkshowCall = new Map();   // reusable guest id -> { npcId, script, studio, leave, active, said }
// The NPC tonight's persona names, if there is one (never the reusable guest itself).
function talkshowRealGuest(persona, guestNpc) {
  if (!persona?.name) return null;
  if (persona.athlete?.npcId) return world.npcs.get(persona.athlete.npcId) || null;
  for (const n of world.npcs.values()) if (n.id !== guestNpc && n.name === persona.name) return n;
  return null;
}
function makeRealGuestGraph(studioZoneId) {
  return {
    _start: 'r_start',
    nodes: {
      r_start: { type: 'start', next: 'r_sched' },
      r_sched: { type: 'condition', condition_type: 'IS_BROADCAST_SCHEDULED', ifTrue: 'r_leave', ifFalse: 'r_done' },
      r_leave: { type: 'action', action_type: 'TALKSHOW_GUEST_LEAVE', next: 'r_work' },
      r_work:  { type: 'action', action_type: 'GO_TO_WORK', params: studioZoneId ? { zone_id: studioZoneId } : {}, next: 'r_atwork' },
      r_atwork: { type: 'action', action_type: 'AT_WORK', next: 'r_wait' },
      r_wait:  { type: 'wait', seconds: 12, next: 'r_loop' },
      r_done:  { type: 'action', action_type: 'TALKSHOW_GUEST_DONE', next: 'r_wait' },
      r_loop:  { type: 'loop', next: 'r_start' },
    },
  };
}
const callOf = (npcId) => { for (const c of _talkshowCall.values()) if (c.npcId === npcId) return c; return null; };
const callAiring = (c) => talkshowAiring(c.script, TALKSHOW_GUEST_CALL_LEAD, talkshowCastTailMin());
// Their own graph back, whenever the call ends (the show's over, or a new night named somebody else).
function endTalkshowCall(guestNpc) {
  const c = _talkshowCall.get(guestNpc);
  _talkshowCall.delete(guestNpc);
  const npc = c?.active ? world.npcs.get(c.npcId) : null;
  if (npc && npc._ownGraph !== undefined) { npc.behaviour_graph = npc._ownGraph; delete npc._ownGraph; npc._ai = null; }
}
// The minute poll: start the call when the window opens. The graph ends it (TALKSHOW_GUEST_DONE).
function talkshowGuestCall() {
  for (const c of _talkshowCall.values()) {
    if (c.active || c.done || !callAiring(c)) continue;
    const npc = world.npcs.get(c.npcId);
    if (!npc || npc._dead) continue;   // dead or in the vat: the chair gate covers for them
    npc._ownGraph = npc.behaviour_graph ?? null;
    npc.behaviour_graph = makeRealGuestGraph(c.studio);
    npc._ai = null;
    c.active = true;
  }
}
registerAIAction('TALKSHOW_GUEST_LEAVE', (entity) => {
  const c = callOf(entity.id);
  if (!c || c.said) return;
  c.said = true;
  // Only at work: a guest called from their own front room has nobody to apologise to.
  const z = entity.zone_id;
  if (z && (z === entity.work_zone_id || getZone(z)?.flags?.shop_npc === entity.id || z === entity.vendor_zone_id)) {
    sendToZone(z, { type: 'output', message: `<span class="speech-line">${entity.name} says, "${c.leave}"</span>` });
    sendToZone(z, { type: 'zone_event', message: `${entity.name} shuts up shop for the night.`, refresh: true });
  }
});
registerAIAction('TALKSHOW_GUEST_DONE', (entity) => {
  for (const [g, c] of _talkshowCall) if (c.npcId === entity.id) { endTalkshowCall(g); _talkshowCall.set(g, { ...c, active: false, done: true }); }
});
schedule('1m', () => talkshowHeartbeat().then(talkshowGuestCall).catch(e => console.error('[broadcast] talkshow heartbeat error:', e.message)));
setTimeout(() => { talkshowHeartbeat().catch(() => {}); }, 10000);

// ── Morning shows ────────────────────────────────────────────────────────────
// A morning show (playback_mode 'morning') is the talk show's daytime cousin: the same
// ::lines library, the same live-ACTED staging by real npc_ cast — but where a talk show's
// variable is the night's GUEST, a morning show's variable is the WORLD. Every segment is
// keyed to something live: the cold open reads the clock and the thermometer, the weather
// window reads the forecast, the Basin Beat reads the news generator, the run-in reads the
// city's alerts (martial law, radiation, grid faults, severe weather), and the ticker is
// assembled from those facts rather than authored.
//
// The couch's back-and-forth is preserved by authoring every pool as an exchange PAIR —
// "host line >> cohost line", the same `>>` convention the talk-show interview uses — so the
// setup and the deadpan always belong together no matter which alternative is drawn.
// Spec: docs/bsm-format.md#morning-shows-type-morning.

const MORNING_STORIES = 2;   // featured Basin Beat stories per show (the rest ride the ticker)
const MORNING_BLACKOUT_MIN = 2;   // grid-connected zones dark before the run-in calls it an outage

// Episode bucket = the in-game calendar day: one show a day, identical on every TV.
function morningDayBucket() {
  const env = getEnvironmentState();
  return (typeof env?.date === 'string' && env.date.length >= 10) ? env.date.slice(0, 10) : 'day0';
}

// Which run-in the city gets this morning. Ordered worst-first, so a martial-law morning
// never leads with a traffic note. Falls through to 'clear' on an ordinary day.
function morningRunInKey(ctx) {
  if (ctx.martialLaw) return 'martial_law';
  if (ctx.radiation) return 'radiation';
  if (ctx.outages >= MORNING_BLACKOUT_MIN) return 'blackout';
  if ((ctx.env.forecast?.[0]?.severity ?? 0) >= WX_SEVERE) return 'storm';
  return 'clear';
}

// Live world → the tokens the couch speaks in. Everything here is read, never authored.
function morningTokens(script, ctx) {
  const env = ctx.env;
  const today = env.forecast?.[0] || {};
  const tomorrow = env.forecast?.[1] || today;
  // The forecast is empty until the weather plugin's first tick, so the week's arc falls
  // back to today's reading rather than speaking a blank number.
  const temps = (env.forecast || []).map(f => Math.round(f.tempC)).filter(Number.isFinite);
  const nowTemp = Math.round(env.tempC ?? 0);
  return {
    host: world.npcs.get(script.host)?.name || 'the host',
    cohost: world.npcs.get(script.cohost)?.name || 'the co-host',
    time: env.time || '', day: WX_DOW[env.dayOfWeek] || '', date: (env.date || '').slice(5), season: env.season || '',
    temp: Math.round(env.tempC ?? today.tempC ?? 0),
    feels: Math.round(env.feelsLikeC ?? env.tempC ?? 0),
    weather: String(env.currentWeatherType || env.weatherType || '').replace(/_/g, ' '),
    wind: Math.round(today.windKph ?? 0), windLabel: wxWindLabel(today.windKph),
    precip: Math.round((today.precipChance ?? 0) * 100),
    hi: temps.length ? Math.max(...temps) : nowTemp, lo: temps.length ? Math.min(...temps) : nowTemp,
    tomorrow: String(tomorrow.weatherType || '').replace(/_/g, ' '), tomorrowTemp: Math.round(tomorrow.tempC ?? env.tempC ?? 0),
    outages: ctx.outages,
    // Last night's league tables, read off the same standings cache the play-by-play uses,
    // so the couch and the ballpark can never disagree about who is top.
    leader: ctx.sports?.baseball?.team || '', leaderRecord: ctx.sports?.baseball?.record || '',
    puckLeader: ctx.sports?.hockey?.team || '', puckRecord: ctx.sports?.hockey?.record || '',
    // What this channel is putting out later today — the couch plugging its own network.
    tonight: ctx.tonight || '', tonightTime: ctx.tonightTime || '',
  };
}

// Assemble one morning's show. Deterministic given the day bucket (seeded rng) so every TV in
// the city shows the same broadcast. Segments: title/theme → cold open (clock + thermometer) →
// weather window (live forecast) → the Basin Beat (live news) → a rotating segment → Your
// Morning Run-In (live alerts) → a fact-assembled ticker → sign-off.
function assembleMorningGraph(script, broadcastId, bucket, ctx) {
  const pools = script.pools || {};
  const rand = sportsRng(sportsHash(...[...`${broadcastId}:${bucket}`].map(c => c.charCodeAt(0))));
  const host = script.host || 'npc_host';
  const cohost = script.cohost || host;
  const tok = morningTokens(script, ctx);

  const nodes = {};
  let n = 0, prevId = null, startId = null, curAnchor = null;
  const add = (data) => {
    const id = `mn_${n++}`;
    nodes[id] = { ...data };
    if (prevId) nodes[prevId].next = id;
    if (startId === null) startId = id;
    prevId = id;
    return id;
  };
  const anchor = (npcId) => { if (npcId !== curAnchor) { add({ type: 'npc_anchor', npc_id: npcId }); curAnchor = npcId; } };
  const line = (npcId, text) => { if (!text) return; anchor(npcId); add({ type: 'say', text, style: 'raw' }); };
  // Draw from a pool without repeating inside one show: each key gets a shuffled deck the
  // first time it's asked for, then walks it. Two stories in a row can't land on the same
  // "isn't that something?" — which a per-call random pick does surprisingly often.
  const decks = new Map();
  const draw = (keys) => {
    for (const k of keys) {
      const arr = pools[k];
      if (!Array.isArray(arr) || !arr.length) continue;
      if (!decks.has(k)) decks.set(k, { deck: sportsShuffle(arr, rand), i: 0 });
      const d = decks.get(k);
      return d.deck[d.i++ % d.deck.length];
    }
    return null;
  };
  // One authored beat is a "host >> cohost" pair (splitExchange, shared with the talk show):
  // the host sets it up, the co-host answers. A line with no `>>` is spoken by the host alone.
  const beat = (key, extraTok, fallback) => {
    const src = draw(Array.isArray(key) ? key : [key]) || fallback;
    if (!src) return false;
    const t = extraTok ? { ...tok, ...extraTok } : tok;
    const [q, a] = splitExchange(src);
    if (q) line(host, talkshowFill(q, t).trim());
    if (a) line(a && !q ? host : cohost, talkshowFill(a, t).trim());
    return true;
  };
  // A show-specific segment banner, authored as "TEXT | SUBTEXT" so the caption strip stays
  // content rather than engine copy. Missing pool ⇒ no overlay, the segment just plays.
  const banner = (key) => {
    const src = draw([key]);
    if (!src) return;
    const [text, subtext = ''] = talkshowFill(src, tok).split('|').map(s => s.trim());
    if (text) add({ type: 'overlay', overlayType: 'lower_third', text, subtext, graphic_id: '' });
  };

  add({ type: 'start' });
  if (script.title) add({ type: 'title_card', graphic_id: script.title, theme: script.theme || null });
  else if (script.theme) add({ type: 'music', song: script.theme, text: '♪ The morning theme plays. ♪' });

  // Cold open — the real clock, the real temperature, the real day of the week.
  // The show's entry in the Broadcast Studio, if it's on air: a sequence on the couch in place of
  // the cold open (`open`) and of the sign-off (`close`), each line anchored to its cast member.
  const desk = (when) => {
    const seg = deskSegment(graphicsCache, { broadcast: broadcastId, when, seed: `${bucket}|${when}`, npcOf: (id) => world.npcs.get(id), data: tok });
    if (!seg) return false;
    seg.lines.forEach((l, i) => { anchor(l.npc); add({ type: 'say', text: l.text, style: 'raw', graphic: deskOverlay(seg, l, i) }); });
    return true;
  };
  if (!desk('open')) beat('open', null, "Good morning, it is {time}, it is {temp} degrees, and you're alive. >> Statistically.");
  if (rand() < 0.6) beat('couch');

  // Weather window — keyed to what the sky is actually doing, with the severe channel
  // folded in only when the forecast earns it, and a look at tomorrow.
  banner('weather.banner');
  beat([`weather.${(ctx.env.currentWeatherType || ctx.env.weatherType || '').replace(/\s+/g, '_')}`, 'weather'],
    null, 'Out the window: {weather}, {temp} degrees, feels like {feels}. >> Feels like {feels}. It always feels like {feels}.');
  // A hero day gets its own beat instead of the generic severe one — the whole
  // point of a week's notice is that the morning show is still saying it on the
  // day. Falls back to weather.severe if a new event has no pool authored yet.
  const amHero = ctx.env.forecast?.[0]?.heroEvent;
  if (amHero && WX_EVENT_POOL[amHero]) beat([`weather.${WX_EVENT_POOL[amHero]}`, 'weather.severe']);
  else if ((ctx.env.forecast?.[0]?.severity ?? 0) >= WX_SEVERE) beat('weather.severe');
  // Only look ahead when there IS an ahead — the forecast is empty until the weather
  // plugin's first tick, and a look-ahead with no day to look at reads as a dropped line.
  if (ctx.env.forecast?.[1] && rand() < 0.7) beat('weather.ahead');

  // The Basin Beat — the live news feed, read off the couch. The host takes the headline,
  // the co-host takes the reaction, and some mornings they dig into the body copy.
  const feature = (ctx.stories || []).slice(0, MORNING_STORIES);
  if (feature.length) {
    banner('beat.banner');
    feature.forEach((s, idx) => {
      const stok = { headline: String(s.headline || '').replace(/[.\s]+$/, ''), body: s.body || '', byline: s.byline || 'the wire' };
      beat('beat.lead', stok, '{headline}. >> And there it is.');
      if (rand() < 0.5) beat('beat.detail', stok);
      if (idx === 0 && rand() < 0.4) beat('beat.aside', stok);
    });
  }

  // THE MIDDLE OF THE SHOW IS A RUNNING ORDER, NOT A FIXED SPINE. Each of these is a real
  // segment with its own banner and its own live source; the day's seed picks which ones make
  // it to air and what order they run in. Two mornings in a row therefore have different
  // SHAPES, not just different lines out of the same slots — which is the difference between
  // a show and a template. Every one of them is allowed to find nothing and drop out: a
  // segment with no pool authored, no game played and nothing on later simply isn't in today's
  // programme, exactly as a real running order flexes around what the day gave you.
  const segments = [
    // The hotplate bit, the mailbag, whatever the file supplies.
    { weight: 0.85, run: () => { banner('segment.banner'); return beat('segment'); } },
    // A letter, read out and then not really engaged with.
    { weight: 0.55, run: () => { banner('mailbag.banner'); return beat('mailbag'); } },
    // Last night's ball, off the live standings. Skipped entirely before a game is played,
    // because a sports desk with no sport is worse than no sports desk.
    { weight: 0.7,  run: () => (tok.leader || tok.puckLeader)
        ? (banner('sportsdesk.banner'), beat(tok.puckLeader && rand() < 0.5 ? ['sportsdesk.hockey', 'sportsdesk'] : ['sportsdesk.baseball', 'sportsdesk']))
        : false },
    // The couch talks to the people actually watching. `{watching}` is deliberately left
    // unresolved here — it's filled at the moment the line is spoken, so the number is true.
    { weight: 0.45, run: () => beat('audience') },
    // Plugging the network's own evening.
    { weight: 0.6,  run: () => tok.tonight ? beat('plug') : false },
  ];
  for (const s of sportsShuffle(segments, rand)) { if (rand() < s.weight) s.run(); }

  // Your Morning Run-In — what the city is actually doing to you today. This one is NOT in the
  // shuffle and is never optional: it's the segment that tells you whether the street outside
  // is going to kill you, and it belongs immediately before the sign-off every morning.
  banner('runin.banner');
  beat([`runin.${morningRunInKey(ctx)}`, 'runin']);

  // Ticker — assembled from the same live facts, not authored: conditions, the alerts that
  // apply, and the headlines that didn't make the couch. `ticker.lead` is a plain prefix line.
  const crawl = [];
  const lead = draw(['ticker.lead']);
  if (lead) crawl.push(talkshowFill(lead, tok).trim());
  crawl.push(`${tok.weather.toUpperCase()} · ${tok.temp}° (feels ${tok.feels}°) · high ${tok.hi}° low ${tok.lo}°`);
  if (ctx.martialLaw) crawl.push('MARTIAL LAW IN EFFECT: CURFEW ENFORCED BASIN-WIDE');
  if (ctx.radiation) crawl.push('RADIATION ADVISORY: SHELTER AND SEAL WHERE POSSIBLE');
  if (ctx.outages >= MORNING_BLACKOUT_MIN) crawl.push(`GRID FAULTS REPORTED IN ${ctx.outages} BLOCKS: CREWS DISPATCHED`);
  for (const s of (ctx.stories || []).slice(MORNING_STORIES)) if (s.headline) crawl.push(String(s.headline).replace(/[.\s]+$/, ''));
  add({ type: 'ticker', text: crawl.filter(Boolean).join(' · ') });

  if (!desk('close')) beat('signoff', null, "That's the morning. >> Go be statistically alive.");
  // Credits are the one pool that isn't alternatives — every line is a card of the same
  // roll, so they're joined rather than picked between.
  const credits = Array.isArray(pools.credits) ? pools.credits.join('\n') : '';
  if (credits) { curAnchor = null; add({ type: 'credits', text: talkshowFill(credits, tok), duration: 5 }); }

  const graph = _normalizeBroadcastGraph({ _start: startId, nodes });
  graph._broadcastId = `${broadcastId}:morning:${bucket}`;
  graph._requireHost = true;   // acted live on the couch — no hosts in-studio ⇒ tech difficulties
  return graph;
}

// The next real programme on this channel after the breakfast show, so the couch can plug its
// own network with something that is genuinely on later. Daily schedules only — a loop channel
// has no wall-clock evening to promise — and commercial breaks and the show itself don't count.
// Nothing later today ⇒ no plug, and the segment drops out of the running order.
function _morningPlug(state, item) {
  if (!state || state.scheduleMode !== 'daily') return {};
  const { dayOfWeek } = getEnvironmentState();
  let best = null;
  for (const i of state.playlist || []) {
    if (i === item || i.slotType === 'commercial_break' || !i.broadcastName) continue;
    if (i.startTime <= item.startTime) continue;
    if (!_slotAirsOn(i, dayOfWeek)) continue;
    if (!best || i.startTime > best.startTime) best = i;   // the day's LAST slot is its headline
  }
  if (!best) return {};
  return { tonight: best.broadcastName, tonightTime: _fmtHHMM(best.startTime / 60) };
}

// Return today's assembled show for a morning playlist item, rebuilt when the in-game day
// rolls. Cached on the item between ticks; the live reads (news generator, world alerts)
// happen once per bucket, never per tick.
async function getMorningGraph(item, nowMs, state = null) {
  const script = item.morningScript;
  if (!script) return null;
  const bucket = morningDayBucket();
  if (item._morningGraph && item._morningBucket === bucket) return item._morningGraph;
  const env = getEnvironmentState();
  let stories = [];
  try {
    const res = await dispatchAction({ type: 'news.getStories', params: { total: MORNING_STORIES + 3 } });
    if (Array.isArray(res?.stories)) stories = res.stories;
  } catch { /* generator unavailable — the show just runs without a Basin Beat */ }
  const [martialLaw, radiation] = await Promise.all([
    getFlag('world', 'martial_law').catch(() => undefined),
    getFlag('world', 'nuclear_event').catch(() => undefined),
  ]);
  // A grid-connected zone sitting dark is a fault, not an unwired ruin — so only zones that
  // have a generator count toward the morning's outage number.
  const outages = (env.powerMap || []).filter(z => z.generatorId && z.status === 'unpowered').length;
  // Both league tables, warmed the same way the play-by-play warms them. A sport nobody has
  // played yet yields no leader, and the sports desk drops out of the running order rather
  // than reading an empty table out loud.
  const sports = {};
  for (const sport of ['baseball', 'hockey']) {
    const rows = await refreshStandings(nowMs, sport).catch(() => []);
    const top = (rows || [])[0];
    if (top?.team) sports[sport] = { team: top.team, record: recordOf(top.team, sport) };
  }
  const ctx = {
    env, stories, outages, sports,
    martialLaw: String(martialLaw) === 'true', radiation: String(radiation) === 'true',
    ..._morningPlug(state, item),
  };
  item._morningGraph = assembleMorningGraph(script, item.broadcastId, bucket, ctx);
  item._morningBucket = bucket;
  return item._morningGraph;
}

// A camera's recorded frames, for `recorded` playback. That plays one frame every few
// seconds out of the same buffer, and the broadcast tick asked for it every second per
// tuned room, so it is kept here. The in-process writers (CAMERA_RECORD, the dev
// clear-buffer route) drop the entry; the TTL covers a restore or a hand edit. The
// content deploy never writes the column (content-registry excludes it).
const RECORDING_TTL_MS = 5 * 60_000;
const recordingCache = new Map();   // cameraId → { buf, at }
async function recordingBuffer(cameraId) {
  const hit = recordingCache.get(cameraId);
  if (hit && Date.now() - hit.at < RECORDING_TTL_MS) return hit.buf;
  const { rows } = await query('SELECT recording_buffer FROM media_cameras WHERE id=$1', [cameraId]).catch(() => ({ rows: [] }));
  const raw = rows[0]?.recording_buffer;
  const buf = Array.isArray(raw) ? raw : JSON.parse(raw || '[]');
  recordingCache.set(cameraId, { buf, at: Date.now() });
  return buf;
}
on('camera.recorded', ({ cameraId }) => recordingCache.delete(cameraId));

async function getCurrentMessage(state, nowMs) {
  const { channelType, playlist, totalDuration, idleBroadcast, newsCategories, camera, loopOriginMs, scheduleMode } = state;

  // Dynamic news channels: pop from queue — but if a VINE-graph item is active, let the graph manage it
  if (channelType === 'news') {
    const elapsed = playlist.length && totalDuration > 0 ? ((nowMs - loopOriginMs) / 1000) % totalDuration : -1;
    const activeItem = elapsed >= 0 ? playlist.find(i => elapsed >= i.startTime && elapsed < i.startTime + i.duration) : null;
    // A scripted news bulletin (playback_mode 'news') assembles live from the news
    // generator — handle it before the generic graph check, or its start-only stored
    // graph would air empty.
    if (activeItem?.playback_mode === 'news') {
      const nwGraph = await getNewsGraph(activeItem, nowMs);
      if (nwGraph) return tickBroadcastGraph(state.channelId, nwGraph, state, nowMs);
    }
    if (activeItem?.broadcastGraph) return tickBroadcastGraph(state.channelId, activeItem.broadcastGraph, state, nowMs);
    const q = newsQueue.get(state.channelId) || [];
    const item = q.shift();
    return item ? { text: item.text, key: `news:${item.ts}` } : null;
  }

  // Daily schedule mode — start_time is seconds from midnight (0–86399)
  // Checked before live camera so VINE graphs always tick for live+daily channels.
  if (scheduleMode === 'daily' && playlist.length) {
    const { minutes, dayOfWeek } = getEnvironmentState();
    const gameSecondsSinceMidnight = minutes * 60;
    let item = _pickDailySlot(playlist, gameSecondsSinceMidnight, dayOfWeek);
    // no game of the slate on: the sports desk (see _slateMagazineItem)
    if (!item) {
      for (const i of playlist) if (i.slotType === 'sports_slate' && i.sportsScript) await refreshStandings(nowMs, sportOf(i.sportsScript).id);
      item = _slateMagazineItem(playlist, gameSecondsSinceMidnight, dayOfWeek, nowMs);
    }
    if (item?.slotType === 'relay') {
      item = _relayedItem(state, item, gameSecondsSinceMidnight, dayOfWeek);
      if (!item) return null;   // nothing to relay: the off-air card
    }
    if (item) {
      if (item.slotType === 'commercial_break') { state.currentPlaybackMode = 'commercial'; return _playCommercial(state, nowMs); }
      state.currentFallbackMessages = item.fallbackMessages || [];
      state.currentProgramName = item.broadcastName || null;
      state.currentPlaybackMode = item.playback_mode || null;
      const segElapsed = gameSecondsSinceMidnight - item.startTime;
      if (item.playback_mode === 'weather') {
        const wxGraph = getWeatherGraph(item);
        if (wxGraph) {
          const fill = _dailyLoopFill(state, item, wxGraph, segElapsed, nowMs);
          if (fill.ad !== undefined) return fill.ad;
          const r = tickBroadcastGraph(state.channelId, wxGraph, state, nowMs, fill.seek);
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Sports — the same global game regardless of channel type; seek to where it is
      // on the shared clock so a daily-scheduled TV shows the identical in-progress game.
      // A `airSlots` broadcast only shows its featured game(s); otherwise this channel is
      // dark now (falls through to off-air / its other content).
      const airSlot = item.playback_mode === 'sports' ? sportsAiringSlot(item.sportsScript, sportsSlotIndex(), nowMs) : null;
      if (airSlot != null) {
        // Warm THIS sport's record cache + season before its graph assembles — the
        // announcer's records line and any postseason takeover both read them.
        await refreshStandings(nowMs, sportOf(item.sportsScript).id);
        await refreshSeason(nowMs, sportOf(item.sportsScript).id);
        const spGraph = getSportsGraph(item.sportsScript, airSlot, overrideFor(item.sportsScript, airSlot));
        if (spGraph) {
          const r = tickBroadcastGraph(state.channelId, spGraph, state, nowMs, sportsAiringElapsedSec(airSlot, spGraph, nowMs));
          if (r) r.programName = item.broadcastName || null;
          return _sportsOnAir(state, item, r);
        }
      }
      // The sports desk loops on the wall clock, so every set (and a relay) is on the same line.
      if (item.playback_mode === 'sports_magazine' && item.magazineGraph) {
        // the shows read the tables and the season's results; cached, so this is rarely a read
        await Promise.all(['baseball', 'hockey'].map((sp) => refreshStandings(nowMs, sp)));
        const g = item.magazineGraph;
        const sec = (nowMs / 1000) % Math.max(1, g._loopMs / 1000);
        const r = tickBroadcastGraph(state.channelId, g, state, nowMs, sec);
        if (r) r.programName = highlightShowAt(g, sec) || item.broadcastName;
        return r;
      }
      // News — a fresh bulletin assembled from the live news generator each refresh bucket.
      if (item.playback_mode === 'news') {
        const nwGraph = await getNewsGraph(item, nowMs);
        if (nwGraph) {
          const fill = _dailyLoopFill(state, item, nwGraph, segElapsed, nowMs);
          if (fill.ad !== undefined) return fill.ad;
          const r = tickBroadcastGraph(state.channelId, nwGraph, state, nowMs, fill.seek);
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Talk show — tonight's episode, acted live by the cast. Only airs in its @airtime
      // slot; outside it the channel is dark here and falls through to idle/off-air.
      if (item.playback_mode === 'talkshow' && talkshowAiring(item.talkshowScript)) {
        const tsGraph = getTalkshowGraph(item, nowMs);
        if (tsGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const r = tickBroadcastGraph(state.channelId, tsGraph, state, nowMs, _actedSeekSec(tsGraph, segElapsed));
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Morning show — today's episode, assembled from the live world and acted on the couch.
      // Its airtime IS this daily slot, so there's no separate gate.
      if (item.playback_mode === 'morning') {
        const mnGraph = await getMorningGraph(item, nowMs, state);
        if (mnGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const fill = _dailyLoopFill(state, item, mnGraph, segElapsed, nowMs);
          if (fill.ad !== undefined) return fill.ad;
          const r = tickBroadcastGraph(state.channelId, mnGraph, state, nowMs, fill.seek);
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Sermon — this week's service, preached over the live news feed. Dynamic but
      // not acted, so no presence gate: it airs whether or not anyone is in a studio.
      if (item.playback_mode === 'sermon') {
        const smGraph = await getSermonGraph(item, nowMs);
        if (smGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const fill = _dailyLoopFill(state, item, smGraph, segElapsed, nowMs);
          if (fill.ad !== undefined) return fill.ad;
          const r = tickBroadcastGraph(state.channelId, smGraph, state, nowMs, fill.seek);
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Game show — today's lots, played out on the studio floor. Only airs in its
      // @airtime slot, same convention as the talk show.
      if (item.playback_mode === 'gameshow' && gameshowAiring(item.gameshowScript, sportsSlotOfDay())) {
        const gsGraph = getGameshowGraph(item, _normalizeBroadcastGraph, state.channelId);
        if (gsGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const r = tickBroadcastGraph(state.channelId, gsGraph, state, nowMs, _actedSeekSec(gsGraph, segElapsed));
          if (r) r.programName = item.broadcastName || null;
          return r;
        }
      }
      // Film — a fixed linear picture, but the only broadcast whose seek has to be
      // converted. Every other daily slot is authored on the in-game clock, so
      // `segElapsed` (in-game seconds into the slot) is exactly what the seeker wants.
      // A feature is authored in REAL time — a 150-minute runtime is 150 minutes of
      // someone's evening — so the elapsed in-game seconds are divided back down by
      // the game's time scale before seeking. Get this wrong and a viewer who walks in
      // ten minutes late finds the reel already at the credits.
      // A feature is longer than one block at any clock faster than 1×, so it is pinned
      // across a RUN of consecutive blocks and the elapsed time is measured from the
      // head of that run — otherwise the picture restarts from the distributor card
      // every time the schedule rolls into the next hour.
      if (item.playback_mode === 'film' && item.broadcastGraph) {
        const ts = getEnvironmentState()?.timeScale || 1;
        const realElapsed = filmRunElapsed(item, gameSecondsSinceMidnight) / ts;
        // Blocks are reserved in whole 3-hour units, so a picture almost never fills its
        // last one exactly — 174 minutes of film sits in 180 minutes of schedule.
        // The reel can also run out before `@length` says it does, and the clock here only moves once a
        // minute, so the picture started again for the last of its time and was cut off (_overEarly).
        const left = item.filmRuntime - realElapsed;
        const early = item.filmRuntime > 0 ? _overEarly(state, item.broadcastGraph, left, _graphLapSec(item.broadcastGraph), Math.max((item.duration - segElapsed) / ts, left + 60), nowMs) : null;
        if (early == null && (!(item.filmRuntime > 0) || realElapsed < item.filmRuntime)) {
          const r = tickBroadcastGraph(state.channelId, item.broadcastGraph, state, nowMs, realElapsed);
          // (in a picture a card or a silent shot has aired as much as a line has, or a set turned on in the
          // credits never knows it's over)
          if (r) { r.programName = item.broadcastName || null; state.graphBlackboard.airedAny = true; }
          return r;
        }
        // The reel has ended inside its own screening. Same rule as every other
        // loop-filled slot: the tail plays commercials, cut off cleanly when the
        // schedule moves on (_loopFillOrNull does exactly this for looping graphs).
        // A film must NOT fall through to the generic paths below — the walker would
        // wrap to _start and put the distributor card back up, and the flat-message
        // path would read the picture's whole dialogue list out as bare lines.
        // Park the blackboard so tomorrow's screening seeks cleanly from the top, and hand it to the
        // ads, which are graphs of their own (without `state` they had no lines and the tail was dark).
        _parkGraph(state, item.broadcastGraph);
        state.currentProgramName = null;
        state.currentPlaybackMode = null;
        return _fillCommercialTail(early ?? realElapsed - item.filmRuntime, state.commercialBroadcasts || [], state, nowMs);
      } else if (item.broadcastGraph) {
        const r = tickBroadcastGraph(state.channelId, item.broadcastGraph, state, nowMs, segElapsed);
        if (r) r.programName = item.broadcastName || null;
        return r;
      }
      // Flat messages — loop within the slot duration, inserting a random commercial between cycles
      const cycleDur = item.messages.length * (item.message_interval || 5);
      if (cycleDur > 0) {
        const ads = state.commercialBroadcasts || [];
        if (ads.length > 0) {
          // Walk cycles: [broadcast cycleDur] [commercial adDur] [broadcast ...] ...
          let t = 0;
          let cycleNum = 0;
          while (true) {
            if (segElapsed < t + cycleDur) {
              const result = getScriptedMessage(item.messages, item.message_interval, segElapsed - t);
              if (result) return { text: result.text, key: `${item.broadcastId}:${result.idx}`, programName: item.broadcastName || null };
              return null;
            }
            const ad = ads[cycleNum % ads.length];
            const adDur = ad.messages.length * (ad.message_interval || 5);
            if (segElapsed < t + cycleDur + adDur) {
              const adElapsed = segElapsed - (t + cycleDur);
              const adResult = getScriptedMessage(ad.messages, ad.message_interval || 5, adElapsed);
              if (adResult) return { text: adResult.text, key: `commercial:${ad.id}:${adResult.idx}`, programName: item.broadcastName || null };
              return null;
            }
            t += cycleDur + adDur;
            cycleNum++;
          }
        }
        const loopedElapsed = segElapsed % cycleDur;
        const result = getScriptedMessage(item.messages, item.message_interval, loopedElapsed);
        if (result) return { text: result.text, key: `${item.broadcastId}:${result.idx}`, programName: item.broadcastName || null };
      }
    }
    // Nothing scheduled right now — fall through to idle
    state.currentProgramName = null;
    state.currentPlaybackMode = null;
    if (idleBroadcast?.messages?.length) {
      const result = getScriptedMessage(idleBroadcast.messages, idleBroadcast.message_interval, (nowMs / 1000) % (idleBroadcast.messages.length * (idleBroadcast.message_interval || 5)));
      if (result) return { text: result.text, key: `idle:${result.idx}` };
    }
    return null;
  }

  // Live camera (non-daily channels only — daily channels handled above)
  if (channelType === 'live' && camera) {
    const text = buildCameraSnapshot(camera.zone_id);
    return text ? { text, key: `cam:${nowMs}` } : null;
  }

  // Playlist-based loop (playlist | mixed | emergency)
  if (playlist.length && totalDuration > 0) {
    const elapsed = ((nowMs - loopOriginMs) / 1000) % totalDuration;
    const item = playlist.find(i => elapsed >= i.startTime && elapsed < i.startTime + i.duration);
    if (item) {
      if (item.slotType === 'commercial_break') { state.currentPlaybackMode = 'commercial'; return _playCommercial(state, nowMs); }
      // What KIND of show this is, alongside its name. Read by getZoneNowPlaying
      // and shipped on `broadcast.message`, so a listener can tell a ball game
      // from a sermon without re-deriving the schedule for itself.
      state.currentPlaybackMode = item.playback_mode || null;
      if (item.playback_mode === 'live_camera' && camera) {
        const text = buildCameraSnapshot(camera.zone_id);
        return text ? { text, key: `cam:${nowMs}` } : null;
      }
      if (item.playback_mode === 'dynamic_news') {
        const q = newsQueue.get(state.channelId) || [];
        const ni = q.shift();
        return ni ? { text: ni.text, key: `news:${ni.ts}` } : null;
      }
      if (item.playback_mode === 'recorded' && camera) {
        const buf = await recordingBuffer(camera.id);
        if (buf.length) {
          const bufElapsed = elapsed - item.startTime;
          const bufIdx = Math.floor(bufElapsed / (item.message_interval || 5)) % buf.length;
          const entry = buf[bufIdx];
          if (entry) return { text: entry.text, key: `rec:${camera.id}:${bufIdx}` };
        }
        return null;
      }
      // Weather — assemble a fresh graph from the live forecast, then walk it.
      // item.loop=1: gate the same way as an authored graph, but since this graph
      // is regenerated live, its one-pass length is measured fresh each tick rather
      // than precomputed at load.
      if (item.playback_mode === 'weather') {
        const wxGraph = getWeatherGraph(item);
        if (wxGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const segElapsed = elapsed - item.startTime;
          const gated = _loopFillOrNull(state, item, wxGraph, segElapsed, _vineDuration(wxGraph, item.message_interval || 5), nowMs);
          if (gated !== undefined) return gated;
          return tickBroadcastGraph(state.channelId, wxGraph, state, nowMs);
        }
      }
      // Sports — the ONE global game for this hour's slot, the same on every TV. The
      // slot is keyed to absolute wall-clock time, so all channels render the same game
      // and seek to the same beat; tuning in drops you in mid-game. Betting/standings
      // events come from the background heartbeat (below), not the airing, so they fire
      // with nobody watching.
      const airSlot = item.playback_mode === 'sports' ? sportsAiringSlot(item.sportsScript, sportsSlotIndex(), nowMs) : null;
      if (airSlot != null) {
        // Warm THIS sport's record cache + season before its graph assembles — the
        // announcer's records line and any postseason takeover both read them.
        await refreshStandings(nowMs, sportOf(item.sportsScript).id);
        await refreshSeason(nowMs, sportOf(item.sportsScript).id);      // is a final on? if so, run the finalists
        const spGraph = getSportsGraph(item.sportsScript, airSlot, overrideFor(item.sportsScript, airSlot));
        if (spGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          return _sportsOnAir(state, item, tickBroadcastGraph(state.channelId, spGraph, state, nowMs, sportsAiringElapsedSec(airSlot, spGraph, nowMs)));
        }
      }
      // News — a fresh bulletin from the live news generator, re-rolled per refresh bucket
      if (item.playback_mode === 'news') {
        const nwGraph = await getNewsGraph(item, nowMs);
        if (nwGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const segElapsed = elapsed - item.startTime;
          const gated = _loopFillOrNull(state, item, nwGraph, segElapsed, _vineDuration(nwGraph, item.message_interval || 5), nowMs);
          if (gated !== undefined) return gated;
          return tickBroadcastGraph(state.channelId, nwGraph, state, nowMs);
        }
      }
      // Talk show — tonight's episode, acted live. Airs only in its @airtime slot; outside
      // it, fall through so the channel goes off-air (offline graphic / static).
      if (item.playback_mode === 'talkshow' && talkshowAiring(item.talkshowScript)) {
        const tsGraph = getTalkshowGraph(item, nowMs);
        if (tsGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          return tickBroadcastGraph(state.channelId, tsGraph, state, nowMs);
        }
      }
      // Morning show — today's episode, assembled from the live world and acted on the couch.
      if (item.playback_mode === 'morning') {
        const mnGraph = await getMorningGraph(item, nowMs, state);
        if (mnGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          const segElapsed = elapsed - item.startTime;
          const gated = _loopFillOrNull(state, item, mnGraph, segElapsed, _vineDuration(mnGraph, item.message_interval || 5), nowMs);
          if (gated !== undefined) return gated;
          return tickBroadcastGraph(state.channelId, mnGraph, state, nowMs);
        }
      }
      // Game show — today's lots, played out live on the studio floor. Airs only in its
      // @airtime slot; outside it, fall through so the channel goes off-air. Like the talk
      // show (and unlike news/morning) it owns its whole block, so there's no commercial
      // tail to fill — the rounds pace themselves.
      if (item.playback_mode === 'gameshow' && gameshowAiring(item.gameshowScript, sportsSlotOfDay())) {
        const gsGraph = getGameshowGraph(item, _normalizeBroadcastGraph, state.channelId);
        if (gsGraph) {
          state.currentFallbackMessages = item.fallbackMessages || [];
          return tickBroadcastGraph(state.channelId, gsGraph, state, nowMs);
        }
      }
      // VINE graph (scripted/news with broadcast_graph) — walker manages its own timing.
      // item.loop=1: once a full pass wouldn't fit again before the slot ends, stop
      // feeding the graph and fill the leftover tail with commercials instead — same
      // policy as the flat-list case above, just gated on the graph's one-pass length.
      if (item.broadcastGraph) {
        state.currentFallbackMessages = item.fallbackMessages || [];
        const segElapsed = elapsed - item.startTime;
        const gated = _loopFillOrNull(state, item, item.broadcastGraph, segElapsed, item.passDuration, nowMs);
        if (gated !== undefined) return gated;
        return tickBroadcastGraph(state.channelId, item.broadcastGraph, state, nowMs);
      }
      // scripted flat list
      const segElapsed = elapsed - item.startTime;
      return _fillLoopSlot(item, segElapsed, state.commercialBroadcasts || []);
    }
  }

  // Mixed: also check news queue when no playlist item covers current time
  if (channelType === 'mixed') {
    const q = newsQueue.get(state.channelId) || [];
    const ni = q.shift();
    if (ni) return { text: ni.text, key: `news:${ni.ts}` };
  }

  // Idle broadcast fallback
  if (idleBroadcast && idleBroadcast.messages.length) {
    const elapsed = (nowMs - loopOriginMs) / 1000;
    const result = getScriptedMessage(idleBroadcast.messages, idleBroadcast.message_interval, elapsed % (idleBroadcast.messages.length * (idleBroadcast.message_interval || 5)));
    if (result) return { text: result.text, key: `idle:${result.idx}` };
  }

  return null;
}

// ── Broadcast restart ─────────────────────────────────────────────────────────

function restartChannelBroadcast(channelId) {
  const state = channelRuntime.get(channelId);
  if (!state) return false;
  // Null the activeBroadcastId so tickBroadcastGraph resets to _start on the next tick
  if (state.graphBlackboard) state.graphBlackboard.activeBroadcastId = null;
  state.lastMsgKey = '';
  // Evict deck cache for every zone tuned to this channel so flat-list position resets too
  for (const [zoneId, tunings] of zoneTunings) {
    if (tunings.has(channelId)) _evictDeckZone(zoneId);
  }
  return true;
}

// ── Media deck playback ───────────────────────────────────────────────────────

// Cache: "zoneId|channelId" → { broadcastId, item, fetchedAt }. `item` is a runtime
// broadcast object (same shape loadChannelRuntimes builds) so a loaded cassette can
// play ANY broadcast type — flat, VINE graph, weather, or sports — not just flat
// messages. Keyed per channel because which deck in a room answers depends on which
// channel is asking (see _zoneDeck); every eviction is by ZONE, hence the helper.
const _deckCache = new Map();
const _DECK_CACHE_TTL = 10000; // 10s

// Evict every channel's cached deck resolution for one zone — what all the
// load/eject/patch paths mean when they say "this room's deck changed".
function _evictDeckZone(zoneId) {
  if (!zoneId) return;
  const prefix = `${zoneId}|`;
  for (const k of _deckCache.keys()) if (k.startsWith(prefix)) _deckCache.delete(k);
}

// Build a runtime item from a broadcast row so the deck can render it through the
// same machinery the schedule uses (graph walker / weather + sports assemblers).
function _deckItemFrom(broadcastId, bc) {
  const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
  let graph = parse(bc.broadcast_graph);
  const broadcastGraph = graph && typeof graph === 'object'
    ? _withReel(_normalizeBroadcastGraph({ ...graph, _broadcastId: `deck:${broadcastId}` }), broadcastId) : null;
  const weatherScript = parse(bc.weather_pools);
  const sportsScript  = parse(bc.sports_pools);
  return {
    broadcastId,
    playback_mode: bc.playback_mode,
    messages: Array.isArray(bc.messages) ? bc.messages : (parse(bc.messages) || []),
    message_interval: bc.message_interval || 5,
    broadcastGraph,
    fallbackMessages: Array.isArray(bc.fallback_messages) ? bc.fallback_messages : (parse(bc.fallback_messages) || []),
    weatherPools: weatherScript?.pools || null,
    weatherHost:  weatherScript?.host || null,
    weatherTitle: weatherScript?.title || '',
    sportsScript: sportsScript || null,
  };
}

// ── Pirate queue playback (Phase 2) ──────────────────────────────────────────
// A seized deck runs its captor's queue instead of the channel schedule OR the
// legacy deck_active tape. State lives on the deck furniture flags (see the
// piracy block): pirate_queue (broadcast ids), pirate_cursor, pirate_loop
// (off|item|queue), pirate_playing, pirate_started_ms (current item's air start),
// pirate_crawl (breaking-news ticker). Own item cache so cursor changes rebuild.
const _pirateCache = new Map(); // zoneId -> { id, item, fetchedAt }
const _pirateDur = new Map();   // broadcastId -> duration seconds

// Pure loop-advance decision: given the current cursor, queue length, and loop
// mode, return the next cursor and whether playback stops. 'item' holds the same
// slot; 'off' stops at the end; 'queue' wraps.
function _nextCursor(cursor, len, loop) {
  if (len <= 0) return { cursor: 0, stop: true };
  if (loop === 'item') return { cursor, stop: false };
  if (loop === 'off' && cursor >= len - 1) return { cursor, stop: true };
  return { cursor: (cursor + 1) % len, stop: false };
}

async function _pirateItemDur(id) {
  if (_pirateDur.has(id)) return _pirateDur.get(id);
  const { rows } = await query(
    `SELECT override_duration, playback_mode, broadcast_graph, message_interval, messages FROM media_broadcasts WHERE id=$1`, [id]
  ).catch(() => ({ rows: [] }));
  const bc = rows[0];
  const parse = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
  let dur = 30;
  if (bc) dur = broadcastDuration({ ...bc, broadcast_graph: parse(bc.broadcast_graph), messages: parse(bc.messages) || bc.messages }) || 30;
  dur = Math.max(15, dur); // floor so ultra-short tapes don't thrash the queue
  _pirateDur.set(id, dur);
  return dur;
}

// A JSONB flag the old SQL tested with `flags->>'x'='true'`: that matched a
// boolean true and the string "true", so this does too.
function _jsonTrue(v) { return v === true || v === 'true'; }

// The media deck linked to `channelId`, wherever it stands, from the furniture
// cache. Mirrors the old `flags->>'channel_id'=$1 AND flags->>'media_deck'='true'
// LIMIT 1` scan, so the channel id compares as text. That query had no ORDER BY;
// the first match in the Map is as good an answer as Postgres's first row was.
// Returns the cached row: clone its flags (_deckFlags) before changing them.
function _channelDeck(channelId) {
  if (channelId == null) return null;
  const want = String(channelId);
  for (const f of world.furniture.values()) {
    const fl = f.flags;
    if (fl && _jsonTrue(fl.media_deck) && fl.channel_id != null && String(fl.channel_id) === want) return f;
  }
  return null;
}

// Zone's media deck, served from the write-funneled furniture cache in world.js —
// the broadcast tick asks once a second per watched channel, so this must never
// hit the DB. Key-presence match, exactly what the old
// `flags::text LIKE '%"media_deck"%'` scan tested (`media_deck` is only ever
// written `true`). Prefers the deck linked to `channelId` so an orphaned/
// other-channel deck can't shadow the real transmitter. Fresh flags every call:
// the pirate playback writes below go through updateFurniture, whose RETURNING
// row re-syncs this cache before the next tick reads it.
//
// `strict` drops the any-deck fallback, and the VIEWER'S-ROOM path must pass it.
// A television resolves its content against the deck standing in the room with it,
// and the loose fallback meant the VCR under the set answered for EVERY channel:
// tuned to 7, no deck matched ch_7, and the betamax on channel 0 was handed back
// anyway — so whatever tape was in it pre-empted the station. A deck only speaks
// for the channel it is plugged into; a VCR is channel 0 and nothing else.
function _zoneDeck(zoneId, channelId = null, strict = false) {
  const decks = getZoneFurniture(zoneId).filter(f => f.flags && 'media_deck' in f.flags);
  const match = channelId ? decks.find(f => f.flags.channel_id === channelId) : null;
  if (match) return match;
  if (strict) return _fedDeck(zoneId, channelId);
  return decks[0] || null;
}

// A set fed from another room. Midway Parks's tape player stands in the projection box and its
// screen hangs in the auditorium, and a deck only answers for sets in its own room, so the screen
// names the deck that feeds it: `flags.deck_feed`, a furniture id, on the receiver. Only the
// viewer's-room path (`strict`) follows the cable, so the deck's own verbs still need you standing
// at it. A fed room's cached resolution isn't evicted when the deck changes tape; the 10s TTL
// catches it up.
function _fedDeck(zoneId, channelId) {
  for (const f of getZoneFurniture(zoneId)) {
    const id = f.flags?.deck_feed;
    if (!id) continue;
    const deck = getFurnitureById(id);
    if (deck?.flags && 'media_deck' in deck.flags && (!channelId || deck.flags.channel_id === channelId)) return deck;
  }
  return null;
}

// ── Deck programmes ──────────────────────────────────────────────────────────
// A deck can keep a programme, shaped like a vendor's hours: `flags.deck_programme` is
// { fri: [{ from: 22, to: 24, tape: 'bc_sister_steel' }], … } in game hours. Inside a showing the
// tape it names should be up; outside every showing, `deck_default` should.
//
// The deck changes tape at the EDGE of a showing, once, and remembers the showing it last put on
// (`deck_programme_key`). Between edges a player can put on what they like and it stays: the late
// show starts at ten whatever you did at nine. A showing whose tape isn't in the deck's library
// doesn't run, because a player walked off with it and putting it back would make a second copy.
//
// It runs from the playback path, so it only runs while somebody is watching, and an empty
// cinema writes nothing.
const DECK_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
function _deckShowing(flags, env = getEnvironmentState()) {
  const prog = flags?.deck_programme;
  if (!prog || typeof prog !== 'object' || !env) return null;
  const day = DECK_DAYS[(Number(env.dayOfWeek) || 1) - 1];
  const hour = (Number(env.minutes) || 0) / 60;
  for (const s of Array.isArray(prog[day]) ? prog[day] : []) {
    if (s?.tape && hour >= Number(s.from) && hour < Number(s.to)) return { key: `${day}:${s.from}`, tape: s.tape };
  }
  return null;
}
// The tape the deck should be playing now, if it has it: the showing's, else the house default.
function _deckWants(flags, env) {
  const lib = Array.isArray(flags?.deck_cassettes) ? flags.deck_cassettes : [];
  const show = _deckShowing(flags, env);
  return show && lib.includes(show.tape) ? show.tape : (flags?.deck_default || null);
}
async function _runDeckProgramme(deck, env) {
  const fl = deck?.flags;
  if (!fl?.deck_programme) return;
  const key = _deckShowing(fl, env)?.key || 'house';
  if (fl.deck_programme_key === key) return;
  const tape = _deckWants(fl, env);
  const next = { ...fl, deck_programme_key: key };
  if (tape && (fl.deck_cassettes || []).includes(tape)) next.deck_active = tape;
  await updateFurniture(deck.id, { flags: next }).catch(() => {});
  // The cache is keyed by the viewer's room, and a deck may feed a room other than its own.
  _deckCache.clear();
}

// Returns undefined when the deck isn't pirated (caller falls through to the
// normal path), null when pirated-but-dark (stopped / empty queue), or a tick
// message when the pirate queue is airing.
async function _getPirateMessage(zoneId, nowMs, state, strict = false) {
  const deck = _zoneDeck(zoneId, state?.channelId || null, strict);
  if (!deck) return undefined;
  const dflags = _deckFlags(deck);
  if (!dflags.pirate_owner) return undefined;   // not pirated → normal path
  if (!dflags.pirate_playing) return null;      // stopped → dark

  // Breaking-news crawl — roughly one tick in three carries the ticker so it
  // recurs in the TV ticker strip alongside the aired content (both modes).
  if (dflags.pirate_crawl && Math.floor(nowMs / 5000) % 3 === 2) {
    return { text: String(dflags.pirate_crawl), style: 'ticker', key: `pircrawl:${Math.floor(nowMs / 5000)}` };
  }

  // LIVE mode (Phase 3): cut the feed to a camera instead of the recorded queue —
  // the station's own studio cam, or any zone a SPECTER cam the captor controls
  // watches (buildCameraSnapshot renders any zone as feed text). Fresh key each
  // 5s slot so the live feed refreshes.
  if (dflags.pirate_mode === 'live') {
    const src = dflags.pirate_live_source || null;
    const camZone = src?.zoneId || channelRuntime.get(dflags.channel_id)?.studioZoneId || null;
    if (!camZone) return null;
    const snap = buildCameraSnapshot(camZone);
    if (!snap) return null;
    return { text: `[LIVE · ${src?.label || 'STUDIO CAM'}] ${snap}`, style: 'raw', key: `pirlive:${Math.floor(nowMs / 5000)}` };
  }

  // RECORDED mode: run the queue.
  const q = Array.isArray(dflags.pirate_queue) ? dflags.pirate_queue : [];
  if (!q.length) return null;
  let cursor = Math.min(Math.max(0, dflags.pirate_cursor | 0), q.length - 1);
  let activeId = q[cursor];

  // Auto-advance once the current item has aired its full duration (unless it's
  // set to loop the single item). loop 'queue' wraps; 'off' stops at the end.
  const dur = await _pirateItemDur(activeId);
  const started = dflags.pirate_started_ms || nowMs;
  if (dflags.pirate_loop !== 'item' && nowMs - started >= dur * 1000) {
    const nx = _nextCursor(cursor, q.length, dflags.pirate_loop);
    if (nx.stop) {
      dflags.pirate_playing = false;
      await updateFurniture(deck.id, { flags: JSON.stringify(dflags) }).catch(() => {});
      _pirateCache.delete(zoneId);
      return null;
    }
    cursor = nx.cursor;
    activeId = q[cursor];
    dflags.pirate_cursor = cursor;
    dflags.pirate_started_ms = nowMs;
    await updateFurniture(deck.id, { flags: JSON.stringify(dflags) }).catch(() => {});
    _pirateCache.delete(zoneId);
  }

  // Held for as long as the same tape is up, as _getDeckMessage does. A new tape
  // means a new id, and the cursor and queue commands drop the entry anyway, so a
  // TTL here only re-read the same row every 10s and threw away the weather graph
  // already built on the item.
  let entry = _pirateCache.get(zoneId);
  if (!entry || entry.id !== activeId) {
    const { rows: bcRows } = await query(
      `SELECT playback_mode, messages, message_interval, broadcast_graph, fallback_messages, weather_pools, sports_pools
         FROM media_broadcasts WHERE id=$1`, [activeId]
    ).catch(() => ({ rows: [] }));
    entry = bcRows[0]
      ? { id: activeId, item: _deckItemFrom(activeId, bcRows[0]), fetchedAt: nowMs }
      : { id: activeId, item: null, fetchedAt: nowMs };
    _pirateCache.set(zoneId, entry);
  }
  return _playDeckItem(entry.item, state, nowMs);
}

async function _getDeckMessage(zoneId, nowMs, state, strict = false) {
  const pirate = await _getPirateMessage(zoneId, nowMs, state, strict);
  if (pirate !== undefined) return pirate;   // pirated deck runs its captor's queue

  // A consumer deck patched to a SPECTER camera shows the feed instead of a tape.
  // Checked before the cassette path because the input is exclusive: the tape may
  // still be sitting in the slot, but the jack is what's on the screen.
  {
    const deck = _zoneDeck(zoneId, state?.channelId || null, strict);
    const dflags = deck?.flags && typeof deck.flags === 'object' ? deck.flags : null;
    if (dflags?.deck_cam_source?.deviceId) return _camPatchMessage(deck, dflags, nowMs);
    if (dflags?.deck_programme) await _runDeckProgramme(deck);
  }

  // Cache key carries the channel: one room can be resolving several channels
  // (a tuned set plus a VCR on channel 0), and which deck answers now depends on
  // which channel asked — a zone-only key would let one channel's tape be served
  // to another for the length of the TTL.
  const cacheKey = `${zoneId}|${state?.channelId || ''}`;
  let entry = _deckCache.get(cacheKey);
  if (!entry || nowMs - entry.fetchedAt > _DECK_CACHE_TTL) {
    const deck = _zoneDeck(zoneId, state?.channelId || null, strict);
    const activeId = deck?.flags?.deck_active || null;
    if (activeId && entry?.broadcastId === activeId && entry.item) {
      // Same cassette still loaded — keep the built item so an assembled sports/
      // weather graph (cached on the item) survives the TTL refresh instead of
      // re-simulating a fresh game every 10 seconds.
      entry.fetchedAt = nowMs;
    } else if (activeId) {
      const { rows: bcRows } = await query(
        `SELECT playback_mode, messages, message_interval, broadcast_graph, fallback_messages, weather_pools, sports_pools
           FROM media_broadcasts WHERE id=$1`, [activeId]
      ).catch(() => ({ rows: [] }));
      entry = bcRows[0]
        ? { broadcastId: activeId, item: _deckItemFrom(activeId, bcRows[0]), fetchedAt: nowMs }
        : { broadcastId: null, item: null, fetchedAt: nowMs };
    } else {
      entry = { broadcastId: null, item: null, fetchedAt: nowMs };
    }
    _deckCache.set(cacheKey, entry);
  }
  return _playDeckItem(entry.item, state, nowMs);
}

// Render one built deck item to a tick message — the shared player for both the
// legacy deck_active path and the pirate queue. Graph / weather / sports items
// walk the channel blackboard exactly like the scheduled path; flat lists loop on
// their own duration. Returns null when the item is empty/dark this tick.
// One beat of a tape's own graph. The walker's blackboard is marked as the tape's, so a hold between
// two of its lines isn't taken for an empty deck (_deckTick).
function _tapeTick(graph, state, nowMs, elapsedSec = 0) {
  state.tapeOn = graph._broadcastId || null;
  return tickBroadcastGraph(state.channelId, graph, state, nowMs, elapsedSec);
}
function _playDeckItem(item, state, nowMs) {
  if (!item) return null;
  if (state) {
    state.currentFallbackMessages = item.fallbackMessages || [];
    if (item.playback_mode === 'weather') {
      const g = getWeatherGraph(item);
      return g ? _tapeTick(g, state, nowMs) : null;
    }
    if (item.playback_mode === 'sports') {
      const airSlot = sportsAiringSlot(item.sportsScript, sportsSlotIndex(), nowMs);
      if (airSlot == null) return null;   // between featured games, or another game held over: dark
      // ⚠ A TAPE MAY NOT SHADOW A DIFFERENT LEAGUE'S SCHEDULED GAME, and the reason is
      // that both walk the SAME channel blackboard. The deck outranks the schedule
      // (_resolveTickMessage is `deckResult || getCurrentMessage`), and a cassette carries
      // no day mask — only its script's airSlots — so a Deadball tape left in KSAB's own
      // deck offered a ballgame in the 18:00 block on the three nights that belong to
      // Cluster Puck. The deck answered on the ticks the schedule was mid-hold and the
      // schedule answered on the rest, tickBroadcastGraph reset and re-sought on every
      // change of _broadcastId, and neither show ever got past its title card. The null
      // ticks that produced then read as the off-air card, so the symptom was a DEAD
      // CHANNEL rather than "the wrong programme is on" — which is the hard part to
      // diagnose and the reason this is a guard rather than a note. Same sport, no
      // conflict: on a Deadball night the tape and the slot are one broadcast, which is
      // exactly why only the hockey nights broke.
      const scheduledSport = sportOnChannel(state.channelId);
      if (scheduledSport && scheduledSport !== sportOf(item.sportsScript).id) return null;
      const g = getSportsGraph(item.sportsScript, airSlot, overrideFor(item.sportsScript, airSlot));
      return g ? _tapeTick(g, state, nowMs, sportsAiringElapsedSec(airSlot, g, nowMs)) : null;
    }
    if (item.broadcastGraph) return _tapeTick(item.broadcastGraph, state, nowMs);
  }
  if (!item.messages.length) return null;
  const elapsed = (nowMs / 1000) % (item.messages.length * item.message_interval);
  const result = getScriptedMessage(item.messages, item.message_interval, elapsed);
  return result ? { text: result.text, key: `deck:${item.broadcastId}:${result.idx}` } : null;
}

// ── Emergency broadcast override ───────────────────────────────────────────────
// The Echelon's special MediaDeck can seize EVERY on-air channel at once: while an
// override is active, every channel plays the emergency feed instead of its own
// content, and normal programming resumes the instant it's cleared. Only ONE feed,
// city-wide — this is the single global counterpart to the per-deck pirate override.
//
// THE SYSTEM IS A SWITCH, AND THE SWITCH IS THE ONLY PART THAT IS RAM-ONLY. What the
// console is SET UP to do — which source, which camera, what the ticker says — is
// configuration, and it lives on the deck's own furniture flags (`eb_mode`, `eb_cam`,
// `eb_ticker`), exactly where the pirate console keeps `pirate_crawl`. Whether the
// switch is currently THROWN is not: a city-wide hijack that survives a restart is a
// thing nobody in the room did, and the honest fail-safe is that the airwaves come
// back. So a reboot releases the air and remembers the bulletin.
let emergencyOverride = null; // { broadcastId, item, mode, ticker, camZoneId, camLabel, deckId } | null

const _EMERGENCY_COLS = 'playback_mode, messages, message_interval, broadcast_graph, fallback_messages, weather_pools, sports_pools';

// A ticker rides ONE five-second slot in three, the cadence the pirate crawl already
// uses, so the strip along the bottom of the set keeps re-scrolling alongside the
// content instead of replacing it.
const _EB_TICKER_SLOT = 3;
const EB_TICKER_MAX = 200;

// `opts`: { mode: 'cassette'|'live', ticker, camZoneId, camLabel, deckId }. A live
// feed needs no tape, so the broadcast id is optional in that mode — which is the
// whole reason this takes an options bag rather than a second positional argument.
export async function startEmergency(broadcastId, opts = {}) {
  const mode = opts.mode === 'live' ? 'live' : 'cassette';
  let item = null;
  if (mode === 'cassette' || broadcastId) {
    if (!broadcastId) return { ok: false, error: 'no broadcast id' };
    const { rows } = await query(`SELECT ${_EMERGENCY_COLS} FROM media_broadcasts WHERE id=$1`, [broadcastId]).catch(() => ({ rows: [] }));
    if (!rows[0]) return { ok: false, error: `no such broadcast: ${broadcastId}` };
    item = _deckItemFrom(broadcastId, rows[0]);
  }
  if (mode === 'live' && !opts.camZoneId) return { ok: false, error: 'no camera to cut to' };
  // Every channel's "what did I last say" marker (see _emergencyMessage). Cleared on
  // engage so a re-cut speaks immediately instead of holding for one tick on a beat
  // key the previous engagement happened to end on.
  for (const st of channelRuntime.values()) st._ebKey = null;
  emergencyOverride = {
    broadcastId: item ? broadcastId : null,
    item,
    mode,
    ticker: opts.ticker ? String(opts.ticker).slice(0, EB_TICKER_MAX) : null,
    camZoneId: opts.camZoneId || null,
    camLabel: opts.camLabel || null,
    deckId: opts.deckId || null,
  };
  return { ok: true };
}

export function stopEmergency() { const was = !!emergencyOverride; emergencyOverride = null; return { ok: true, wasActive: was }; }
export function emergencyActive() { return !!emergencyOverride; }
// What the seized air is currently carrying. Read by the console (so its readout is
// the live override rather than a second guess at it) and by regress.
export function emergencyStatus() {
  if (!emergencyOverride) return null;
  const { broadcastId, mode, ticker, camZoneId, camLabel, deckId } = emergencyOverride;
  return { broadcastId, mode, ticker, camZoneId, camLabel, deckId };
}

// Re-point a live override without releasing the air. A config edit made while the
// switch is thrown has to reach the thing that is actually transmitting, or the
// console reports one state and the city watches another.
function _syncOverride(patch) {
  if (emergencyOverride) Object.assign(emergencyOverride, patch);
}

// One beat of the seized air. Cassette mode plays the loaded bulletin exactly as a
// deck would; live mode cuts to a camera and renders what it is pointed at through
// the same `buildCameraSnapshot` every other live feed in the game uses.
function _emergencyBeat(eo, state, nowMs) {
  const slot = Math.floor(nowMs / 5000);
  if (eo.ticker && slot % _EB_TICKER_SLOT === _EB_TICKER_SLOT - 1) {
    return { text: eo.ticker, style: 'ticker', key: `ebticker:${slot}` };
  }
  if (eo.mode === 'live') {
    if (!eo.camZoneId) return null;
    const snap = buildCameraSnapshot(eo.camZoneId);
    if (!snap) return null;
    return { text: `[LIVE · ${eo.camLabel || 'STUDIO CAM'}] ${snap}`, style: 'raw', key: `eblive:${slot}` };
  }
  if (!eo.item) return null;
  return _playDeckItem(eo.item, state, nowMs);
}

// ⚠ A BEAT THAT REPEATS ITS KEY TAKES THE CHANNEL OFF AIR, and every beat here lasts
// longer than a tick. The tick runs at 1s and treats `result.key === state.lastMsgKey`
// exactly as it treats no content at all: `wasActive` goes false and the off-air
// static card is pushed to every viewer. A bulletin line holds for its six-second
// `message_interval`, and a ticker or a camera cut holds for its five-second slot — so
// emitted on all of their ticks, the seized air showed content for one second and
// static for the rest. Measured before the fix: **5 content lines and 5 off-air cards
// over 20 seconds.**
//
// The fix is to speak only when the beat actually CHANGES and to answer `live_relay`
// on every other tick — the style the tick already understands as "the channel is up
// and carrying nothing of its own", which every downstream pass (tablet tuner, deck
// preview, catch-up) already skips. The last beat is remembered per CHANNEL on the
// runtime object rather than on the override, because the override is one object
// shared by every channel in the city and a marker on it would hand the beat to
// whichever channel the tick reached first.
//
// ⚠ It cannot read `state.lastMsgKey`: the tick overwrites that with the hold's own
// key on the very next line, so the beat would look new again one tick later.
function _emergencyMessage(state, nowMs) {
  const beat = _emergencyBeat(emergencyOverride, state, nowMs);
  if (!beat) return null;
  if (state && beat.key === state._ebKey) return { style: 'live_relay', key: `ebhold:${nowMs}` };
  if (state) state._ebKey = beat.key;
  return beat;
}

// The one place channel content is resolved for a tick. While an emergency override
// is live it wins over everything (deck cassette, pirate, scheduled programming);
// otherwise the normal precedence applies: loaded deck/pirate cassette, then the
// scheduled channel content. `deckZoneId` is the channel's transmitter zone (null on
// the studio-acting path when the channel has no deck bound).
// `strict` is set by the viewer's-room path, where the zone passed in is wherever
// the TV is standing rather than the channel's transmitter zone: there a deck may
// only answer for the channel it is plugged into. See _zoneDeck.
async function _resolveTickMessage(deckZoneId, state, nowMs, strict = false) {
  return _withFreeBeats(state, async () => {
    if (emergencyOverride) return _emergencyMessage(state, nowMs);
    const tape = deckZoneId ? await _deckTick(deckZoneId, state, nowMs, strict) : undefined;
    return tape !== undefined ? tape : getCurrentMessage(state, nowMs);
  });
}
// What a room's deck has on this tick: a beat, null while its tape holds one, or undefined when there's
// nothing playing in it and the channel's own programme is on. The programme used to be asked for on
// every tick the tape was holding a line, on the same blackboard, so each put the other back to its
// title card and neither got past it.
async function _deckTick(zoneId, state, nowMs, strict) {
  state.tapeOn = null;
  const beat = await _getDeckMessage(zoneId, nowMs, state, strict);
  if (beat) return beat;
  return state.tapeOn && state.graphBlackboard?.activeBroadcastId === state.tapeOn ? null : undefined;
}
// A beat that takes no airtime (`free`: a CAM, MARK or MOOD line, the stage being dressed, the matte)
// goes out in the same tick as the beat it leads into, as its `before`. Each used to take a tick of
// its own, so four directions in a row were four seconds of nobody speaking.
async function _withFreeBeats(state, next) {
  const before = [];
  let last = null, music = null;   // (a film's song starts under whatever it leads into)
  for (let i = 0; i < 24; i++) {
    const beat = await next();
    if (beat?.free) { if (beat.style === 'music') music = { song: beat.song, sample: beat.sample }; else before.push(beat.overlay ?? null); last = beat; continue; }
    if (!last || (beat && beat.key !== state.lastMsgKey)) return before.length || music ? { ...beat, ...music, ...(before.length ? { before } : {}) } : beat;
    break;
  }
  if (last.style !== 'music') before.pop();
  return { ...last, ...music, ...(before.length ? { before } : {}) };
}
function _sendBefore(playerId, channelId, result, type = 'tv_overlay') {
  for (const overlay of result.before || []) sendToPlayer(playerId, { type, channelId, overlay: overlay && { ...overlay, before: true } });
  // a song that starts under a silent shot (a line's own goes with the line, _sendAir)
  if (type !== 'tv_overlay' || result.style !== 'overlay') return;
  if (result.song) sendToPlayer(playerId, { type: 'audio_music', def: result.song, owner: 'tv' });
  if (result.sample) sendToPlayer(playerId, { type: 'audio_sample', def: result.sample });
}

// ── A room's own tape ──
// A VCR is channel 0 in every room that has one, and each room's tape is its own programme. They all ran
// on channel 0's one walker, so two rooms with tapes in either took each other's lines (the same tape) or
// kept putting each other back to the title card (different ones). A deck with something in it gets a
// runtime of its own, which reads through to the channel's for everything it hasn't set itself.
const tapeRuntimes = new Map();   // "<deckId>|<channelId>" → runtime
function _tapeRuntime(zoneId, channelId) {
  const state = channelRuntime.get(channelId);
  if (!state || emergencyOverride) return null;
  const deck = _zoneDeck(zoneId, channelId, true);
  if (!deck) return null;
  const f = deck.flags && typeof deck.flags === 'object' ? deck.flags : _deckFlags(deck), key = `${deck.id}|${channelId}`;
  if (!(f.deck_active || f.deck_cam_source?.deviceId || f.pirate_owner || f.deck_programme)) { tapeRuntimes.delete(key); return null; }
  let own = tapeRuntimes.get(key);
  if (!own) {
    own = Object.assign(Object.create(state), {
      lastMsgKey: '', wasActive: false, lastBeat: null, tapeOn: null, currentFallbackMessages: [], currentProgramName: null, currentPlaybackMode: null,
      graphBlackboard: { currentNode: null, waitUntil: null, npcAnchor: null, npcAnchorId: null, activeBroadcastId: null, hostAbsent: false, absentDetectedAt: null, techDiffMode: false, standbyCardUp: false, airedAny: false },
    });
    tapeRuntimes.set(key, own);
  } else if (Object.getPrototypeOf(own) !== state) Object.setPrototypeOf(own, state);   // the channels were reloaded
  return own;
}
// The runtime behind what this player's set is showing: their room's own tape while one is playing, or the channel's.
function _runtimeFor(playerId, channelId) {
  const zoneId = tvWatchers.get(playerId) === channelId ? world.players.get(playerId)?.current_zone : null;
  const own = zoneId ? _tapeRuntime(zoneId, channelId) : null;
  return own?.tapeOn || own?.lastBeat ? own : channelRuntime.get(channelId);
}

// ── Broadcast tick ───────────────────────────────────────────────────────────

// The media deck IS the channel's transmitter: it routes the studio cameras and
// tapes into the broadcast. No deck, or the deck sitting in a blacked-out zone,
// means the channel has no way to get its signal out — it goes dark. (A zone whose
// power was never modelled is treated as live so unpowered interiors don't nuke a
// whole channel; only an explicit blackout — 'offline' — kills the feed.)
//
// A PORTABLE DECK IS A TRANSMITTER, NOT ONLY A RELAY. The case with the aerial
// already got a location shoot's signal home (_uplinkOk), but the channel-level
// question above still asked only about the wired deck — so a crew filming in a
// basement with a working portable went off air the moment the gallery's own room
// lost power, which is the one situation the kit exists for. A bound, powered,
// switched-on portable now answers for the channel as well.
//
// Bound means `uplink_channel`/`channel_id`, and that binding is the whole gate: a
// case standing in somebody else's basement does not keep KSAB alive. It is
// deliberately not narrowed further to "the room the current programme is staged
// in" — this runs before the tick has resolved which programme that is, and a
// second content resolution to answer a power question would be the more expensive
// mistake.
// ⚠ Same bug as the portable deck test, one layer up: this asked `getZone(...).powerStatus`,
// and a world zone object has no such property — power status is only ever written into
// the environment's `state.zones` map. So the blackout test was `undefined !== 'offline'`
// and a channel counted as transmitting purely because a deck ROW existed for it. Ask
// getZonePowerStatus (through `_zonePower`), the same way _feedDeckLive does.
//
// An OB deck isn't a transmitter: it sends a ground's picture to the studio, and the
// studio's own deck puts it out. `portableDeckZones` holds only portable cases.
function channelTransmitterLive(state) {
  // ⚠ THE EMERGENCY SYSTEM IS ITS OWN TRANSMITTER, AND THE TEST BELONGS HERE RATHER
  // THAN AT EACH CALL SITE. A seized channel is not putting out its own programme —
  // the Echelon is putting out the Echelon's, on that channel's frequency — so
  // asking whether KSAB's gallery still has power is asking about a station that is
  // no longer transmitting. Without this a dark channel went off_air BEFORE the
  // override was ever consulted, and the hijack silently missed exactly the screens
  // a hijack is for. There are three callers and a fourth would be one more chance
  // for the expressions to disagree, so the answer lives in the one function.
  if (emergencyOverride) return true;
  if (state.deckZoneId && getZone(state.deckZoneId)
      && _zonePower(state.deckZoneId) !== 'offline') return true;
  return (state.portableDeckZones || []).some(z => _feedDeckLive(z, state.channelId));
}

// The off-air broadcast payload (channel dark → show the channel's offline graphic or
// static). Shared by the tick's go-dark path and the panel-open immediate signal.
function _offAirMessage(state, channelId) {
  const graphic = state.offlineGraphicId ? graphicsCache.get(state.offlineGraphicId) : null;
  return {
    type: 'broadcast', channel: channelId, style: 'off_air',
    offlineGraphicContent: graphic?.content || null,
    offlineGraphicType: graphic ? (graphicStyle(graphic) === 'svg' ? 'svg' : 'ascii') : 'ascii',
  };
}

// Rotating "technical difficulties" fallback line, keyed to the 5s slot so it changes
// over time. Shared by the three places that drop a channel into tech-diff.
function _techDiffMessage(state, channelId, nowMs) {
  const pool = state.currentFallbackMessages?.length
    ? state.currentFallbackMessages
    : ['[TECHNICAL DIFFICULTIES] Please stand by.'];
  const slot = Math.floor(nowMs / 5000);
  return { text: pool[slot % pool.length], key: `techDiff:${channelId}:${slot % pool.length}:${slot}`, style: 'raw' };
}

// The cast a live graph expects on stage (its `npc_anchor` nodes) who are NOT currently
// in the studio — drives the on-air "show delayed" card so viewers know exactly who
// we're waiting on. Returns display names, de-duped, in first-seen order.
function _absentCastNames(graph, studioZoneId) {
  if (!graph?.nodes || !studioZoneId) return [];
  const present = getZone(studioZoneId)?.npcs;
  const out = [];
  const seen = new Set();
  for (const node of Object.values(graph.nodes)) {
    if (node?.type !== 'npc_anchor') continue;
    const npcId = node.data?.npc_id;
    if (!npcId || seen.has(npcId)) continue;
    seen.add(npcId);
    if (present?.has(npcId)) continue;
    const npc = world.npcs?.get(npcId);
    out.push(npc?.name || (npcId.startsWith('npc_')
      ? npcId.slice(4).split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
      : npcId));
  }
  return out;
}

// ── WAITING FOR SOMEBODY WHO IS NOT COMING ────────────────────────────────────
//
// A cast member fails to turn up and the viewer gets a stand-by card, which is the
// station's answer. It was never anybody's answer: the people who DID turn up stood
// on the floor in total silence, and standing about waiting for a colleague is one
// of the most reliably characterful things that can happen to a person.
//
// So the present cast react, in their own words, to the specific person who is
// missing. It reads on the studio floor only (it is not on air — nothing is on air,
// that is the entire problem), and `{missing}` is the name or names.
//
// ⚠ EDGE-TRIGGERED, ONE VOICE PER ABSENCE. Level-triggering this puts a man saying
// the same exasperated line every four seconds for the length of a stand-by card,
// which turns a character beat into a fault. `bb.absentSpoke` is cleared when the
// absence is (every path that clears `hostAbsent` clears it), so a second no-show
// later in the same programme gets its own reaction.
//
// Authored per NPC on `flags.absent_lines`; the house pool is the floor, not the
// intent — the point is that the producer, the host and the priest are not
// interchangeable when somebody has let them down.
const ABSENT_HOUSE = [
  'checks the door, checks the time, and checks the door again.',
  'asks nobody in particular whether anyone has actually heard from {missing}.',
  'sits down on the edge of something and stops pretending to be busy.',
  'says "well" out loud, to a room where nothing is happening.',
];

function _absentReaction(graph, stageZoneId, bb) {
  if (!stageZoneId || bb.absentSpoke) return;
  const present = getZone(stageZoneId)?.npcs;
  if (!present?.size) return;
  const missing = _absentCastNames(graph, stageZoneId);
  if (!missing.length) return;
  // Whoever is standing there, in the order the programme anchors them — so the
  // host reacts before the crew, which is how a room like that actually sounds.
  const ids = [];
  for (const node of Object.values(graph.nodes || {})) {
    const id = node?.type === 'npc_anchor' ? node.data?.npc_id : null;
    if (id && present.has(id) && !ids.includes(id)) ids.push(id);
  }
  for (const id of present) if (!ids.includes(id)) ids.push(id);
  const who = ids.map(id => world.npcs?.get(id)).find(n => n && !(n.hp != null && n.hp <= 0) && !n.flags?.camera_droid);
  if (!who) return;
  bb.absentSpoke = true;
  const pool = Array.isArray(who.flags?.absent_lines) && who.flags.absent_lines.length
    ? who.flags.absent_lines : ABSENT_HOUSE;
  const line = pool[Math.floor(Math.random() * pool.length)].replace(/\{missing\}/g, _joinNames(missing));
  const said = /^["'“]/.test(line);
  _stageLine(stageZoneId, said
    ? `<span style="color:var(--yellow)">${who.name} says, ${line}</span>`
    : `<span style="color:var(--text-dim);font-style:italic">${who.name} ${line}</span>`);
}

// Is ANY of the graph's scheduled cast standing on the studio floor right now?
// The stand-by card is for an empty stage — a show that cannot start. A show that
// has *someone* on set goes ahead, and the absentees just don't get their lines
// (see the room-authority branch in the `say` node).
function _anyCastPresent(graph, studioZoneId) {
  if (!graph?.nodes || !studioZoneId) return false;
  const present = getZone(studioZoneId)?.npcs;
  if (!present?.size) return false;
  for (const node of Object.values(graph.nodes)) {
    if (node?.type === 'npc_anchor' && node.data?.npc_id && present.has(node.data.npc_id)) return true;
  }
  return false;
}

// Every NPC a graph anchors, cached on the graph — the cast list of the programme
// itself rather than of the schedule row that booked it.
function _graphCastIds(graph) {
  if (!graph?.nodes) return null;
  if (graph._castIds) return graph._castIds;
  const ids = new Set();
  for (const node of Object.values(graph.nodes)) {
    if (node?.type === 'npc_anchor' && node.data?.npc_id) ids.add(node.data.npc_id);
  }
  return (graph._castIds = ids);
}

// ON AIR OUTRANKS THE TIMETABLE. The only thing keeping an actor on set is
// isNpcScheduledNow (ai-behaviour.js walks them out of the building the first tick it
// reads false, before their graph even runs), and that answer was derived purely from
// the schedule: the playlist row's window, or — for the talk show — its @airtime block
// plus the straddle grace added in 52507313f. Every acted mode straddles its own
// boundary the same way the talk show does, so the same walk-off mid-sentence was still
// reachable from a game show, a morning show or a weather slot, and the studio then told
// viewers the cast had left the set.
//
// So the runner now reports who it is CURRENTLY PUTTING ON AIR, and that fact holds the
// cast where they are, whatever the timetable thinks. Stamped per tick and read within a
// short window, because the runner only ticks while somebody is watching — a channel that
// goes unobserved must let its cast go home rather than pinning them on set forever.
const ON_AIR_CAST_HOLD_MS = 60 * 1000;

// ── THE ON AIR LAMP ─────────────────────────────────────────────────────────
// Is a show being taped right now? The KSAB plot's ON AIR box lights from this (client
// `studio_live`). It's read off the timetable and the studio floor, not off the graph
// runner, because the runner only walks a channel somebody is watching and the cast go
// to work whether anyone's tuned in or not. A taping is an acted slot on the grid now
// (not a weather read), at least one of its cast on the stage, and a working camera
// there with a way to get the picture home. All of it is in memory.
let _studioLiveSent = false;
function _studioLiveNow() {
  const { minutes, dayOfWeek } = getEnvironmentState() || {};
  const gameSecs = (minutes ?? 0) * 60;
  for (const state of channelRuntime.values()) {
    if (!state.studioZoneId || state.scheduleMode !== 'daily') continue;
    const slot = _pickDailySlot(state.playlist, gameSecs, dayOfWeek);
    if (!slot?.npcStaff?.length || slot.playback_mode === 'weather') continue;
    const stage = slot.locationZoneId || state.studioZoneId;
    const present = getZone(stage)?.npcs;
    if (!present?.size || !slot.npcStaff.some((id) => present.has(id))) continue;
    if (_camerasIn(stage).length && _uplinkOk(state, stage)) return true;
  }
  return false;
}
// Is the news on? A station with a stage airing a `news` slot, off the timetable alone, whoever is on
// the floor: the lot's vans go out with it, and the car park says so (docs/proposals/media-lot.md).
let _newsOutSent = false;
function _newsOutNow() {
  const { minutes, dayOfWeek } = getEnvironmentState() || {};
  const gameSecs = (minutes ?? 0) * 60;
  for (const state of channelRuntime.values()) {
    if (!state.studioZoneId || state.scheduleMode !== 'daily') continue;
    if (_pickDailySlot(state.playlist, gameSecs, dayOfWeek)?.playback_mode === 'news') return true;
  }
  return false;
}
// The Sentinel's ticker: the headlines the tablet's News app runs, off its read seam. All of it is in
// memory. Asked once a minute at most and sent only when they've changed, which is a few times an
// hour; the client keeps the list, and a login gets it once.
const TICKER_STORIES = 6, TICKER_EVERY_MS = 60000;
let _headlinesSent = '', _headlinesAt = 0;
// The line is the paper's front page, the weather desk, and between them the wire: a real headline,
// then a wire item, then the weather, so the band is never all bad news or all jokes.
async function _headlinesNow() {
  const res = await dispatchAction({ type: 'news.getStories', params: { total: TICKER_STORIES } }).catch(() => null);
  const real = (res?.stories || []).map((s) => s.headline).filter(Boolean);
  const env = getEnvironmentState() || {};
  const hour = Math.floor((env.minutes || 0) / 60) + (Number(String(env.date || "").slice(-2)) || 0) * 24;
  const wire = [0, 1, 2].map((k) => TICKER_WIRE[(hour * 7 + k * 11) % TICKER_WIRE.length]);
  const info = [];
  if (env.weatherType) {
    const t = Math.round(env.tempC ?? 0), feels = Math.round(env.feelsLikeC ?? t);
    info.push(`Coldwater weather: ${String(env.weatherType).replace(/_/g, ' ')}, ${t}C${feels !== t ? `, feels like ${feels}C` : ''}${env.windKph ? `, wind ${Math.round(env.windKph)} kph` : ''}`);
  }
  const next = env.forecast?.[1];
  if (next?.weatherType) info.push(`Tomorrow: ${String(next.weatherType).replace(/_/g, ' ')}${Number.isFinite(next.tempC) ? `, ${Math.round(next.tempC)}C` : ''}`);
  const ev = getWeatherEvent()?.type;
  if (ev) info.push(`Weather warning: ${String(ev).replace(/_/g, ' ')} in effect. Stay indoors`);
  const out = [];
  for (let i = 0, n = Math.max(real.length, wire.length, info.length); i < n; i++) {
    if (real[i]) out.push(real[i]);
    if (wire[i]) out.push(wire[i]);
    if (info[i]) out.push(info[i]);
  }
  return out;
}
async function _pushHeadlines(nowMs) {
  if (nowMs - _headlinesAt < TICKER_EVERY_MS) return;
  _headlinesAt = nowMs;
  const list = await _headlinesNow(), key = list.join('|');
  if (key === _headlinesSent) return;
  _headlinesSent = key;
  for (const id of world.players.keys()) sendToPlayer(id, { type: 'headlines', list });
}
on('player.login', async ({ id }) => { if (id) sendToPlayer(id, { type: 'headlines', list: await _headlinesNow() }); });
function _pushStudioLive() {
  const live = _studioLiveNow(), news = _newsOutNow();
  if (live === _studioLiveSent && news === _newsOutSent) return;
  _studioLiveSent = live;
  _newsOutSent = news;
  for (const id of world.players.keys()) sendToPlayer(id, { type: 'studio_live', live, news });
}
on('player.login', ({ id }) => { if (id) sendToPlayer(id, { type: 'studio_live', live: _studioLiveNow(), news: _newsOutNow() }); });
function _stampOnAirCast(state, graph, nowMs) {
  const ids = _graphCastIds(graph);
  if (!ids?.size) return;
  state._onAirCast = ids;
  state._onAirCastAt = nowMs;
}
function _isOnAirNow(state, npcId, nowMs) {
  return !!state._onAirCast?.has(npcId) && (nowMs - (state._onAirCastAt || 0)) < ON_AIR_CAST_HOLD_MS;
}

// "Alice" / "Alice and Bob" / "Alice, Bob, and Carol"
function _joinNames(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}

// What a channel (or, with `tapeZone`, the deck in that room) puts out this tick, worked out once
// whoever is watching: { result } with the beat and its graphics, { result: null } when there's nothing
// new, with `offAir` on the tick it went dark, or { empty } when the deck has nothing playing.
async function _airTick(state, nowMs, tapeZone = null) {
  const channelId = state.channelId, none = { result: null, offAir: null };
  const goDark = () => {
    if (!state.wasActive) return none;
    state.wasActive = false;
    state.lastBeat = null;   // off air — nothing for a late tuner to catch up to
    return { result: null, offAir: _offAirMessage(state, channelId) };
  };
  // No working transmitter (media deck) → the channel can't get on air. Fire the
  // one-shot off_air transition (offline graphic / static) and skip content.
  if (!channelTransmitterLive(state)) return goDark();
  let result;
  try {
    if (tapeZone) {
      result = await _withFreeBeats(state, () => _deckTick(tapeZone, state, nowMs, true));
      if (result === undefined) { state.wasActive = false; state.lastBeat = null; return { empty: true }; }
    } else result = await _resolveTickMessage(null, state, nowMs, true);
  } catch (err) {
    console.error(`[broadcast] tick error (${channelId}):`, err.message);
    // Handled anyway: the walker may already have advanced, and the tablet pass must not
    // re-resolve and advance it a second time.
    return none;
  }
  // null during a wait node means the graph is still running — don't trigger off_air
  if (!result) return state.graphBlackboard?.waitUntil > nowMs ? none : goDark();
  // The same beat again is still on the screen. Until 2026-12-27 it counted as nothing on, so a show
  // told in timed lines threw up the off-air card a second after each of them.
  if (result.key === state.lastMsgKey) return none;
  state.wasActive = true;
  state.lastMsgKey = result.key;
  if (result.style === 'overlay' || result.style === 'live_relay') return { result };
  // Audio rides any result carrying a resolved def — a `music` node, or a `title_card`
  // whose theme song/sample starts the moment the card appears.
  if (!formatMessage(result.text, 'tv', null, result.style) && !result.song && !result.sample) return { result, blank: true };

  // A score-bug rides along with the spoken line (sports). It's a persistent
  // overlay the client keeps on-screen and updates in place — sent every line so
  // late-tuners pick up the current state within one beat.
  const scorebugOverlay = result.scorebug ? { overlayType: 'scorebug', ...result.scorebug } : null;
  if (result.scorebug) noteVenuePlay(result.scorebug);
  // Gameday: the rich per-at-bat snapshot that drives the animated sub-screen.
  // Rides the same tv_overlay channel as the score-bug; the client keeps it if the
  // Gameday view is open and ignores it otherwise.
  const gamedayOverlay = result.gameday ? { overlayType: 'gameday', ...result.gameday } : null;
  // Standings bug: during a sports airing (score-bug present), flash the league
  // table up on a slow cadence per channel. It's a transient graphic that rides
  // the same tv_overlay channel and auto-dismisses client-side; it coexists with
  // the persistent score-bug rather than replacing it.
  //
  // ALWAYS the table for the sport on screen, never the other one — which is what
  // the score-bug's own `sport` is read for. Each league supplies its own heading
  // and its own last column (run differential / points).
  let standingsOverlay = null;
  const bugSport = scorebugOverlay?.sport || 'baseball';
  if (scorebugOverlay && seasonOf(bugSport).phase !== 'worldseries'
      && nowMs - (_lastStandingsBug.get(channelId) || 0) > STANDINGS_BUG_EVERY_MS) {
    _lastStandingsBug.set(channelId, nowMs);
    const rows = await refreshStandings(nowMs, bugSport);
    if (rows.length) standingsOverlay = standingsBugFor(bugSport, rows);
  }
  const programName = result.programName ?? state.currentProgramName ?? null;
  // Remember what's now on screen, so anyone tuning in mid-beat gets the picture
  // immediately instead of waiting out the rest of the line.
  _recordBeat(state, result, programName, scorebugOverlay, gamedayOverlay, nowMs);
  return { result, scorebugOverlay, gamedayOverlay, standingsOverlay };
}

// One tuned room's share of it: the set, for whoever's watching it, and what the rest of the room
// overhears. SYNC BY CONTRACT, like the tick it's called from: it only reads and sends.
function _airToRoom(zoneId, players, channelId, deviceType, state, air, nowMs, servedThisTick) {
  const { result, offAir, scorebugOverlay = null, gamedayOverlay = null, standingsOverlay = null } = air;
  if (!result) {
    if (offAir) for (const player of players) if (tvWatchers.get(player.id) === channelId) sendToPlayer(player.id, offAir);
    return;
  }
  // live_relay: NPC spoke in zone; the zone relay already sent it to the TV watchers.
  if (result.style === 'live_relay') return;
  // Overlay events (show_overlay / clear_overlay) go direct to TV watchers,
  // and mirror to deck-preview watchers so the media deck shows on-screen
  // graphics the same as a TV would.
  if (result.style === 'overlay') {
    for (const player of players) {
      if (tvWatchers.get(player.id) === channelId) {
        servedThisTick.add(`${player.id}:${channelId}`);
        _sendBefore(player.id, channelId, result);
        sendToPlayer(player.id, { type: 'tv_overlay', channelId, overlay: result.overlay ?? null });
      }
      if (deckWatchers.get(player.id) === channelId) {
        _sendBefore(player.id, channelId, result, 'deck_overlay');
        sendToPlayer(player.id, { type: 'deck_overlay', channelId, overlay: result.overlay ?? null });
      }
    }
    return;
  }
  if (air.blank) { for (const player of players) if (tvWatchers.get(player.id) === channelId) _sendBefore(player.id, channelId, result); return; }

  const formatted = formatMessage(result.text, deviceType, getZone(zoneId), result.style);
  const programName = result.programName ?? state.currentProgramName ?? null;
  // Rate-limit the overheard `[TV]` line for non-watchers so a talky channel
  // doesn't flood the room feed. Decided once per zone+channel per tick.
  const ambientKey = `${zoneId}:${channelId}`;
  const ambientDue = result.speech && nowMs - (_lastAmbientLine.get(ambientKey) || 0) >= AMBIENT_LINE_EVERY_MS;
  if (ambientDue) _lastAmbientLine.set(ambientKey, nowMs);

  // Those watching this channel get the full panel message; anyone else in a tuned zone
  // overhears a spoken line as ambient background TV.
  for (const player of players) {
    if (tvWatchers.get(player.id) === channelId) {
      servedThisTick.add(`${player.id}:${channelId}`);
      _sendAir(player.id, channelId, player, formatted, programName, result, scorebugOverlay, gamedayOverlay, standingsOverlay);
    } else if (ambientDue && !loggedPanelsSync(player)) {
      // NOT overheard at the Display Mode `log` rung. This is a set somebody
      // ELSE is watching, leaking one spoken line into the room every so
      // often — scenery on screen, and read aloud it interleaves a stranger's
      // game show with the player's own game, in the same voice, with no way
      // to tell them apart. A player who wants the programme has `tv watch`,
      // which reaches the log in full and is the deliberate act.
      sendToPlayer(player.id, { type: 'broadcast_ambient', speechText: result.speechText, channel: channelId });
    }
    // Deck preview — independent of TV panel subscription. (The score-bug is a
    // TV-viewer feature; the deck-preview monitor doesn't render it.)
    if (deckWatchers.get(player.id) === channelId && formatted) {
      sendToPlayer(player.id, { type: 'deck_broadcast', message: formatted, channel: channelId, style: result.style || 'raw' });
    }
  }
  // (once a beat, however many rooms it goes to)
  if (formatted && !air.kept) { air.kept = true; _recordDeckMessage(channelId, formatted); deckIdleChannels.delete(channelId); }
  // Carry the show's identity alongside the line. A subscriber reacting to
  // what just aired would otherwise have to look the channel back up, and
  // by the time it did the next beat could already have replaced it.
  emit('broadcast.message', {
    channelId, zoneId, text: result.text,
    programName, stationName: state.stationName || null,
    mode: state.currentPlaybackMode || (state.channelType === 'news' ? 'news' : null),
    style: result.style || 'raw',
    // The moment a sports line calls, when it calls one (a goal, a home run, a
    // fight): see `say` in assembleSportsGraph. Most beats carry none.
    ...(result.play ? { play: result.play } : {}),
  });
}

// One beat to one viewer, on the wall set or the tablet: what leads into it, the line, its sound and
// its graphics.
function _sendAir(playerId, channelId, player, formatted, programName, result, scorebugOverlay, gamedayOverlay, standingsOverlay) {
  // Display Mode `log` — the broadcast reaches the LOG rather than a panel.
  // Without this a viewer on that rung got nothing at all: the client's
  // `broadcast` handler returns early when no TV view is open, so every
  // line, score bug and overlay was dropped on the floor. The TV was the
  // one system with no written form whatsoever.
  //
  // SYNC BY CONTRACT — this is the broadcast tick. `loggedPanelsSync` reads
  // the latch hydrated at login and never awaits (see presentation.js).
  const toLog = loggedPanelsSync(player);
  if (!toLog) _sendBefore(playerId, channelId, result);
  if (formatted) sendToPlayer(playerId, { type: 'broadcast', message: formatted, channel: channelId, style: result.style || 'raw', programName, ...(toLog ? { toLog: true } : {}), ...(result.duration != null ? { duration: result.duration } : {}), ...(result.sex ? { sex: result.sex } : {}), ...(result.excite ? { excite: result.excite } : {}), ...(result.mood ? { mood: result.mood, ...(result.moodI != null ? { moodI: result.moodI } : {}) } : {}), ...(result.crowd ? { crowd: true } : {}), ...(result.cue ? { cue: true } : {}), ...(result.vo ? { vo: true } : {}), ...(result.lex ? { lex: result.lex } : {}), ...(result.voice ? { voice: result.voice } : {}), ...(result.speaker ? { speaker: result.speaker } : {}), ...(gamedayOverlay && !gamedayOverlay.lead ? { hasGameday: true } : result.call ? { hasGameday: 'call' } : {}) });
  if (result.song) sendToPlayer(playerId, { type: 'audio_music', def: result.song, owner: 'tv', ...(result.songOnce ? { once: true } : {}) });
  if (result.sample) sendToPlayer(playerId, { type: 'audio_sample', def: result.sample });
  // A log-rung viewer has no panel to take an overlay, so the score and the
  // standings flash are written out instead (score only when it changes —
  // the bug rides every line, which would be spam in a log).
  if (toLog) { sendOverlayLines(playerId, scorebugOverlay, standingsOverlay, result.graphic); return; }
  if (scorebugOverlay) sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: scorebugOverlay });
  if (gamedayOverlay) sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: gamedayOverlay });
  if (standingsOverlay) sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: standingsOverlay });
  if (result.graphic) sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: result.graphic });
}

// (`at`: the time to run it at, for the regress; the scheduler passes nothing)
async function broadcastTick(at) {
  // Idle-gate. The zone loop below self-gates on per-zone players, but the
  // live-stage acting pass fires on `_watchedZones` (camera-observed studios) —
  // and that set is only rebuilt by refreshWatchedZones, which is itself
  // hasActivePlayers()-gated, so it goes STALE (still populated) when the last
  // player logs off. Without this gate, a stale watched studio kept
  // _getPirateMessage's per-second furniture query running on an empty server,
  // which pinned Neon's compute awake 24/7. With no players there are no TV/deck
  // watchers and no one on a spy feed, so nothing this tick does is observable.
  if (!hasActivePlayers()) return;
  const nowMs = Number.isFinite(at) ? at : Date.now();
  _noteSportsSlot(nowMs);   // see the slot turn over on the second it does (sportsSegElapsedSec)
  _pushStudioLive();
  _pushHeadlines(nowMs).catch(() => {});
  // Channels the zone loop below will drive this tick (a tuned zone with players).
  // The deck-preview pass skips these so the stateful graph walker isn't advanced
  // twice in one tick.
  const activeChannels = new Set();
  // What each channel actually resolved to this tick, so the tablet pass at the
  // bottom can deliver the SAME content without re-running the stateful VINE walker
  // (advancing it twice would make viewers skip lines).
  // tickResults.get(channelId) = { result, scorebugOverlay, gamedayOverlay, standingsOverlay }
  const tickResults = new Map();
  // "<playerId>:<channelId>" for everyone the zone pass already delivered this beat
  // to. A player can hold BOTH surfaces at once (wall set + Tablet TV app) — they're
  // separate registrations (tvWatchers / tabletTuners) by design. But the client
  // fans each `broadcast` out to every view on that channel, so if both passes send
  // the same beat, both screens render it twice, play the music twice, and stack the
  // overlays. The tablet pass skips anyone in here.
  const servedThisTick = new Set();
  for (const [zoneId, channelMap] of zoneTunings) {
    if (!getZonePlayers(zoneId).length) continue;
    for (const cid of channelMap.keys()) activeChannels.add(cid);
  }
  // What's on is worked out once a tick for each channel, then handed to every room tuned to it: the
  // walker is stateful, and working it out again for the next room moved the show on a line that the
  // first room never got (rooms on one channel split its lines between them until 2026-12-27).
  const tapeAir = new Map();   // a deck's own runtime → what it put out this tick
  for (const [zoneId, channelMap] of zoneTunings) {
    const players = getZonePlayers(zoneId);
    if (!players.length) continue;
    for (const [channelId, deviceType] of channelMap) {
      const state = channelRuntime.get(channelId);
      if (!state) continue;
      const own = _tapeRuntime(zoneId, channelId);
      let air = own ? tapeAir.get(own) : null;
      if (own && !air) tapeAir.set(own, air = await _airTick(own, nowMs, zoneId));
      if (!air || air.empty) {
        air = tickResults.get(channelId);
        if (!air) tickResults.set(channelId, air = await _airTick(state, nowMs));
      }
      _airToRoom(zoneId, players, channelId, deviceType, own && !tapeAir.get(own).empty ? own : state, air, nowMs, servedThisTick);
    }
  }

  // ── Live-stage acting (performs without a TV audience) ────────────────────
  // A talk show / live channel is ACTED in its studio by real NPC cast, and those
  // lines are spoken into the studio as a side effect of ticking the broadcast graph
  // (tickBroadcastGraph sendToZone's each line onto the stage). The zone loop above
  // only drives the graph when a TV somewhere is tuned in — so with nobody watching,
  // the cast just stand around the studio saying nothing. Drive the graph here too
  // whenever the studio ITSELF is being observed: a player standing on the stage, or a
  // working camera / sticky cam filming it (_watchedZones covers both the studio's own
  // broadcast camera and any SPECTER spy device). This makes the cast perform their
  // lines for anyone in the room or on a spy feed, not only for TV viewers.
  for (const [channelId, state] of channelRuntime) {
    if (tickResults.has(channelId)) continue;   // already driven by a tuned TV zone (a room on its own tape doesn't drive it)
    const studio = state.studioZoneId;
    if (!studio) continue;
    const observed = getZonePlayers(studio).length > 0 || _watchedZones.has(studio);
    if (!observed) continue;
    activeChannels.add(channelId);                 // claim it so the deck pass won't re-tick
    try {
      const result = await _resolveTickMessage(state.deckZoneId, state, nowMs);
      // getCurrentMessage already performed the on-stage acting via sendToZone as a
      // side effect. There are no TV watchers on this path (or the channel would be in
      // activeChannels), so we only track state and feed any deck-preview monitors.
      if (!result || result.key === state.lastMsgKey) {
        const stillWaiting = !result && state.graphBlackboard?.waitUntil > nowMs;
        if (!result && !stillWaiting) {
          state.wasActive = false;
          state.lastBeat = null;   // off air — nothing for a late tuner to catch up to
          // Raise the deck-preview dead-air card once per transition into idle.
          if (!deckIdleChannels.has(channelId)) {
            deckIdleChannels.add(channelId);
            for (const [pid, cid] of deckWatchers) if (cid === channelId)
              sendToPlayer(pid, { type: 'deck_broadcast', channel: channelId, style: 'no_broadcast' });
          }
        }
        if (!tickResults.has(channelId)) tickResults.set(channelId, { result: null, offAir: null });
        continue;
      }
      state.wasActive = true;
      state.lastMsgKey = result.key;
      // This pass advanced the walker — record the beat for the tablet pass.
      if (!tickResults.has(channelId)) tickResults.set(channelId, { result });
      if (result.style === 'overlay' || result.style === 'live_relay') continue;
      const formatted = formatMessage(result.text, 'tv', null, result.style);
      if (!formatted) continue;
      _recordDeckMessage(channelId, formatted);
      deckIdleChannels.delete(channelId);
      for (const [pid, cid] of deckWatchers) if (cid === channelId)
        sendToPlayer(pid, { type: 'deck_broadcast', message: formatted, channel: channelId, style: result.style || 'raw' });
      emit('broadcast.message', {
        channelId, zoneId: studio, text: result.text,
        programName: result.programName ?? state.currentProgramName ?? null,
        stationName: state.stationName || null,
        mode: state.currentPlaybackMode || (state.channelType === 'news' ? 'news' : null),
        style: result.style || 'raw',
        // The studio floor, not a set somebody is watching. The cast are SAYING
        // these lines in the room; nobody in there reacts to them as television.
        onStage: true,
      });
    } catch (err) {
      console.error(`[broadcast] studio-acting tick error (${channelId}):`, err.message);
    }
  }

  // ── Media-deck preview sync ──────────────────────────────────────────────
  // An operator using a deck (or previewing from the dev-panel channel window)
  // watches a live monitor of the channel. Drive any channel that has preview
  // watchers but that the zone loop above didn't already tick — the deck's own
  // room usually has no TV — so the preview tracks the live schedule. A loaded
  // cassette overrides, just like on-air. Off-air/tech-diff isn't gated here: the
  // console monitor shows what's scheduled regardless of transmitter power.
  for (const channelId of new Set(deckWatchers.values())) {
    if (activeChannels.has(channelId)) continue;
    const state = channelRuntime.get(channelId);
    if (!state) continue;
    activeChannels.add(channelId);   // claim it so the tablet pass won't re-tick
    let result;
    try {
      result = await _resolveTickMessage(state.deckZoneId, state, nowMs);
    } catch (err) {
      console.error(`[broadcast] deck-preview tick error (${channelId}):`, err.message);
      if (!tickResults.has(channelId)) tickResults.set(channelId, { result: null, offAir: null });
      continue;
    }
    if (!tickResults.has(channelId)) tickResults.set(channelId, { result: result && result.key !== state.lastMsgKey ? result : null, offAir: null });
    // Genuinely nothing on air (no live signal, no scheduled content, no tape) —
    // tell the deck monitors to raise the [NO BROADCAST] dead-air card, once per
    // transition into idle. A graph mid-wait isn't idle (content resumes shortly).
    if (!result) {
      const stillWaiting = state.graphBlackboard?.waitUntil > nowMs;
      if (!stillWaiting && !deckIdleChannels.has(channelId)) {
        deckIdleChannels.add(channelId);
        for (const [pid, cid] of deckWatchers) if (cid === channelId)
          sendToPlayer(pid, { type: 'deck_broadcast', channel: channelId, style: 'no_broadcast' });
      }
      continue;
    }
    if (result.key === state.lastMsgKey) continue;
    deckIdleChannels.delete(channelId);
    state.lastMsgKey = result.key;
    if (result.style === 'overlay') {
      for (const [pid, cid] of deckWatchers) if (cid === channelId) {
        _sendBefore(pid, channelId, result, 'deck_overlay');
        sendToPlayer(pid, { type: 'deck_overlay', channelId, overlay: result.overlay ?? null });
      }
      continue;
    }
    if (result.style === 'live_relay') continue;
    const formatted = formatMessage(result.text, 'tv', null, result.style);
    if (!formatted) continue;
    _recordDeckMessage(channelId, formatted);
    for (const [pid, cid] of deckWatchers) if (cid === channelId)
      sendToPlayer(pid, { type: 'deck_broadcast', message: formatted, channel: channelId, style: result.style || 'raw' });
  }

  // ── Tablet TV (portable tuner) ───────────────────────────────────────────
  // The Tablet TV app streams with no broadcast device in the zone, so the zone
  // loop above can never serve it. Deliver here instead: REUSE whatever beat another
  // pass already resolved for that channel this tick (the VINE graph walker is
  // stateful and must advance exactly once per tick, or viewers skip lines), and
  // only resolve fresh for a channel nothing else drove. Whole pass is skipped when
  // nobody has the app open, so it costs nothing on an idle server.
  if (tabletTuners.size) await _tabletBroadcastPass(tickResults, activeChannels, nowMs, servedThisTick);
  if (_reruns.size) _rerunPass(nowMs);
}

// Per-channel fan-out to the portable tablet tuners. Split out of broadcastTick to
// keep that already-long function readable.
async function _tabletBroadcastPass(tickResults, activeChannels, nowMs, servedThisTick = new Set()) {
  for (const channelId of new Set(tabletTuners.values())) {
    const state = channelRuntime.get(channelId);
    if (!state) continue;
    const viewers = [];
    // Anyone whose wall set is already showing this channel got this beat from the
    // zone pass; the client fans it to their tablet view too, so sending again would
    // double every line on both screens.
    for (const [pid, cid] of tabletTuners) {
      if (cid === channelId && !servedThisTick.has(`${pid}:${channelId}`)) viewers.push(pid);
    }
    if (!viewers.length) continue;

    let payload = tickResults.get(channelId);

    // Nothing else drove this channel — resolve it ourselves, mirroring the zone
    // loop's transmitter / off-air / dedup handling.
    if (!payload) {
      activeChannels.add(channelId);
      if (!channelTransmitterLive(state)) {
        if (state.wasActive) {
          state.wasActive = false;
          state.lastBeat = null;   // off air — nothing for a late tuner to catch up to
          const offAir = _offAirMessage(state, channelId);
          for (const pid of viewers) sendToPlayer(pid, offAir);
        }
        continue;
      }
      let result;
      try {
        result = await _resolveTickMessage(state.deckZoneId, state, nowMs);
      } catch (err) {
        console.error(`[broadcast] tablet tick error (${channelId}):`, err.message);
        continue;
      }
      if (!result || result.key === state.lastMsgKey) {
        const stillOn = !!result || state.graphBlackboard?.waitUntil > nowMs;
        if (!stillOn && state.wasActive) {
          state.wasActive = false;
          state.lastBeat = null;   // off air — nothing for a late tuner to catch up to
          const offAir = _offAirMessage(state, channelId);
          for (const pid of viewers) sendToPlayer(pid, offAir);
        }
        continue;
      }
      state.wasActive = true;
      state.lastMsgKey = result.key;
      payload = {
        result,
        scorebugOverlay: result.scorebug ? { overlayType: 'scorebug', ...result.scorebug } : null,
        gamedayOverlay:  result.gameday  ? { overlayType: 'gameday',  ...result.gameday  } : null,
        standingsOverlay: null,
      };
      // Same throttled league-table flash the zone loop raises during a sports airing.
      const pSport = payload.scorebugOverlay?.sport || 'baseball';
      if (payload.scorebugOverlay && seasonOf(pSport).phase !== 'worldseries'
          && nowMs - (_lastStandingsBug.get(channelId) || 0) > STANDINGS_BUG_EVERY_MS) {
        _lastStandingsBug.set(channelId, nowMs);
        const rows = await refreshStandings(nowMs, pSport);
        if (rows.length) payload.standingsOverlay = standingsBugFor(pSport, rows);
      }
      tickResults.set(channelId, payload);
    }

    // A pass ran but produced no new beat — forward only an off-air transition.
    if (!payload.result) {
      if (payload.offAir) for (const pid of viewers) sendToPlayer(pid, payload.offAir);
      continue;
    }

    const { result, scorebugOverlay = null, gamedayOverlay = null, standingsOverlay = null } = payload;

    if (result.style === 'overlay') {
      for (const pid of viewers) { _sendBefore(pid, channelId, result); sendToPlayer(pid, { type: 'tv_overlay', channelId, overlay: result.overlay ?? null }); }
      continue;
    }
    if (result.style === 'live_relay') continue;

    // The tablet is always a `tv` device — no [Radio]/[FEED] prefix.
    const formatted = formatMessage(result.text, 'tv', null, result.style);
    const isMusic = !!result.song;
    const isSample = !!result.sample;
    if (!formatted && !isMusic && !isSample) continue;
    const programName = result.programName ?? state.currentProgramName ?? null;
    _recordBeat(state, result, programName, scorebugOverlay, gamedayOverlay, nowMs);

    for (const pid of viewers) _sendAir(pid, channelId, world.players.get(pid), formatted, programName, result, scorebugOverlay, gamedayOverlay, standingsOverlay);
  }
}

// ── Catch-up: what's on screen RIGHT NOW ─────────────────────────────────────
// A channel only pushes when its graph produces the NEXT beat, and a beat holds
// for as long as its line takes to read (up to ~30s, longer for a title card or a
// theme). So a viewer who tuned in a moment after one landed used to sit in front
// of a blank set until the next one — which read as "the channel didn't come up,
// change to it again". Nothing was broken; the picture just hadn't been repainted.
//
// So the current beat is remembered per channel and replayed to whoever tunes in.
// It carries `catchUp: true`: the client renders it exactly like a live beat but
// doesn't re-speak it, because the read-aloud for that line is already part-aired.
function _recordBeat(state, result, programName, scorebugOverlay, gamedayOverlay, nowMs) {
  state.lastBeat = {
    text: result.text,
    style: result.style || 'raw',
    programName,
    duration: result.duration ?? null,
    hasGameday: !!gamedayOverlay,
    graphic: result.graphic || null,
    sex: result.sex || '',
    vo: !!result.vo,
  };
  // The score-bug is persistent (re-sent every line while a game is on air), so a
  // late tuner needs it — but only while it's still current. A stale bug from the
  // last airing must never sit over a talk show.
  if (scorebugOverlay) { state.lastScorebug = scorebugOverlay; state.lastScorebugAt = nowMs; }
  if (gamedayOverlay)  {
    state.lastGameday  = gamedayOverlay;  state.lastGamedayAt  = nowMs;
    // its venue stamp too, on its own: a first payload with no table still names the park's city
    if (gamedayOverlay.venueRev) state.lastVenue = { sport: gamedayOverlay.sport, rev: gamedayOverlay.venueRev };
    // A game's table rides only its first payload, so keep it for whoever tunes in later,
    // with its sport: a hockey game after Deadball on the same channel isn't sent it. The
    // leaders and the season ride with it and are kept the same way.
    if (Array.isArray(gamedayOverlay.standings)) {
      state.lastStandings = { sport: gamedayOverlay.sport, rows: gamedayOverlay.standings, leaders: gamedayOverlay.leaders || null, season: gamedayOverlay.season || null, venueRev: gamedayOverlay.venueRev || null };
    }
  }
}

const CATCHUP_BUG_MAX_AGE_MS = 90_000;   // a score-bug older than this is last night's

// One user gesture registers a viewer more than once: the client's lock check races
// the server echo (so two or three `tune`s go out), and every `tv_panel` echo makes
// the panel re-send its watch. Each of those is a `tv.watch`, and each used to replay
// the same beat — the line appearing three times before the next tick moved things on.
// So remember which beat was last replayed to each viewer and skip a repeat. The
// channel is part of the key, so surfing away and back still repaints the picture
// even if that station is still on the same beat.
const catchUpSent = new Map();   // playerId → { channelId, beat }

function sendCatchUp(playerId, channelId) {
  const state = _runtimeFor(playerId, channelId);
  const beat = state?.lastBeat;
  if (!beat) return;
  // Tickers scroll their own text and off-air/overlay beats are transitions, not a
  // picture — replaying either would be noise.
  if (beat.style === 'ticker' || beat.style === 'overlay' || beat.style === 'live_relay') return;
  const sent = catchUpSent.get(playerId);
  if (sent && sent.channelId === channelId && sent.beat === beat) return;
  catchUpSent.set(playerId, { channelId, beat });
  // Both surfaces that can tune are `tv` devices, so no [Radio]/[FEED] prefix.
  const formatted = formatMessage(beat.text, 'tv', null, beat.style);
  const toLog = loggedPanelsSync(world.players.get(playerId));
  if (formatted) {
    sendToPlayer(playerId, {
      type: 'broadcast', message: formatted, channel: channelId, style: beat.style,
      programName: beat.programName, catchUp: true,
      ...(toLog ? { toLog: true } : {}),
      ...(beat.duration != null ? { duration: beat.duration } : {}),
      ...(beat.hasGameday ? { hasGameday: true } : {}),
      ...(beat.sex ? { sex: beat.sex } : {}),
      ...(beat.vo ? { vo: true } : {}),
    });
  }
  // A log-rung viewer has no set to paint, so a late tuner hears the score in words.
  if (toLog) {
    const now = Date.now();
    const bug = state.lastScorebug && now - (state.lastScorebugAt || 0) < CATCHUP_BUG_MAX_AGE_MS ? state.lastScorebug : null;
    sendOverlayLines(playerId, bug, null);
    return;
  }
  if (beat.graphic) sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: beat.graphic });
  const now = Date.now();
  if (state.lastScorebug && now - (state.lastScorebugAt || 0) < CATCHUP_BUG_MAX_AGE_MS)
    sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: state.lastScorebug });
  // A break outlasts the bug's age limit, and it's still on until the period comes back. A
  // tuner joining one is told how far in it is (`aired`, s), or the rink would start it over.
  const gdAge = now - (state.lastGamedayAt || 0);
  const inBreak = state.lastGameday?.type === 'intermission' && gdAge < (state.lastGameday.cues?.find((c) => c.ev === 'resume')?.ms ?? 0);
  if (state.lastGameday && (inBreak || gdAge < CATCHUP_BUG_MAX_AGE_MS)) {
    // The game's table, leaders, season and venue stamp ride only its first payload, so a
    // late tuner gets them here.
    const gd = state.lastGameday;
    const kept = state.lastStandings && state.lastStandings.sport === gd.sport ? state.lastStandings : null;
    const table = kept ? kept.rows : gamedayStandings(gd.sport);
    const once = {};
    if (!Array.isArray(gd.standings) && table.length) once.standings = table;
    if (!gd.leaders && kept?.leaders) once.leaders = kept.leaders;
    if (!gd.season && kept?.season) once.season = kept.season;
    const venueRev = kept?.venueRev || (state.lastVenue?.sport === gd.sport ? state.lastVenue.rev : null);
    if (!gd.venueRev && venueRev) once.venueRev = venueRev;
    if (inBreak) once.aired = gdAge / 1000;
    sendToPlayer(playerId, { type: 'tv_overlay', channelId, overlay: Object.keys(once).length ? { ...gd, ...once } : gd });
  }
}

// ── Dynamic news ─────────────────────────────────────────────────────────────

function enqueueNews(category, text, priority = 'normal') {
  for (const [channelId, state] of channelRuntime) {
    if (!state.newsCategories.includes(category) && state.channelType !== 'news') continue;
    const q = newsQueue.get(channelId) || [];
    const item = { text, category, priority, ts: Date.now() };
    if (priority === 'critical') {
      q.unshift(item);
    } else {
      q.push(item);
    }
    newsQueue.set(channelId, q);
  }
}

on('player.death', ({ player }) => {
  if (!player) return;
  const zone = player.current_zone ? getZone(player.current_zone) : null;
  const zoneName = zone?.name || (player.current_zone ? player.current_zone.replace(/_/g, ' ') : 'an unknown location');
  enqueueNews('murder', `Breaking: ${player.handle} was found dead in ${zoneName}.`, 'normal');
});

on('flag.set', ({ flag, value }) => {
  if (flag === 'martial_law' && value === 'true') {
    enqueueNews('martial_law', 'EMERGENCY ALERT: Martial law has been declared across the city.', 'critical');
  }
  if (flag === 'nuclear_event' && value === 'true') {
    enqueueNews('nuclear_events', 'WARNING: Radiation spike detected. Seek shelter immediately.', 'critical');
  }
});

// The wire, opened to other plugins by NAME rather than by import. `enqueueNews`
// is module-private and fans a line out to every channel that carries the
// category (plus every channel that IS a news channel), which is exactly what a
// caller wants and nothing a caller should have to reimplement. Unrest is the
// first user; anything with a citywide announcement is the next.
registerAction({
  type: 'broadcast.newsWire',
  handler: ({ params = {} } = {}) => {
    const text = String(params.text || '').trim();
    if (!text) return { type: 'error', message: 'broadcast.newsWire requires text.' };
    enqueueNews(params.category || 'npc', text, params.priority === 'critical' ? 'critical' : 'normal');
    return { type: 'ok' };
  },
});

// NPC hosts send to a channel's queue via the BROADCAST_SAY AI action
on('npc.broadcast_say', ({ channel_id, text }) => {
  if (!channel_id || !text) return;
  const q = newsQueue.get(channel_id) || [];
  q.push({ text, category: 'npc', priority: 'normal', ts: Date.now() });
  newsQueue.set(channel_id, q);
});

// Register viewer checker so AI CHANNEL_HAS_VIEWERS condition can query synchronously
registerViewerChecker((channelId) => {
  for (const [zoneId, channelMap] of zoneTunings) {
    if (channelMap.has(channelId) && getZonePlayers(zoneId).length > 0) return true;
  }
  return false;
});

function _deskCallOn() {
  const slot = sportsSlotIndex();
  for (const state of channelRuntime.values()) for (const item of state.playlist || []) if (item.slotType === 'sports_slate' && sportsAiring(item.sportsScript, slot)) return true;
  return false;
}

// IS_BROADCAST_SCHEDULED: is this NPC in an active daily schedule slot right now?
registerNpcScheduleChecker((npcId) => {
  // Tonight's guest, when it's somebody who lives here: on shift for the show while called
  // (talkshowGuestCall). The reusable guest isn't on at all that night; it stays backstage.
  const called = callOf(npcId);
  if (called?.active) return callAiring(called);
  if (_talkshowCall.has(npcId)) return false;
  // A league man's shift is his club's game, nothing else (leagueNpcTick above).
  const league = leagueNpcWhere(npcId);
  if (league) return league === 'game';
  // The desk's cast are on while any slate has a game on, which is round the clock but for Cup day.
  if ((_deskCast ??= castOnAir(graphicsCache, { type: 'sports' })).has(npcId)) return _deskCallOn();
  const { minutes, dayOfWeek } = getEnvironmentState();
  const gameSecs = (minutes ?? 0) * 60;
  const nowMs = Date.now();
  for (const state of channelRuntime.values()) {
    // ON AIR FIRST. If the runner is currently playing a programme this NPC is anchored
    // in, they are working, whatever any window says — the show they are in the middle of
    // is the most authoritative statement of that there is.
    if (_isOnAirNow(state, npcId, nowMs)) return true;
    // Talk-show cast are on-shift for the whole @airtime block, keyed to the in-game clock
    // (not the channel's loop position) — so the guest appears + commutes and the host/sidekick
    // hold the stage exactly while the episode airs, and clear off the moment it's over.
    for (const item of (state.playlist || [])) {
      if (item.playback_mode !== 'talkshow') continue;
      // A cast member isn't on shift for an episode that doesn't air today — otherwise
      // a Friday-only talk show would commute its host to the studio all week.
      if (state.scheduleMode === 'daily' && !_slotAirsOn(item, dayOfWeek)) continue;
      // EVERYONE GETS A CALL TIME. This used to read "the guest — and only the guest — comes
      // on shift a slot early, because it's the only one with a journey to make", which stopped
      // being true the day the cast were housed: Graham Mercer sleeps in a Solenne apartment and
      // GO_TO_STUDIO walks one tile per 15s AI tick, so a host who comes on shift at the
      // instant the slot opens is a quarter of an hour of stand-by card away from the couch.
      // The guest's lead was never about the guest — it was about the walk.
      // On a daily channel the call is _staffCallSlot's below, a walk's worth. Only the guest comes a
      // whole slot early: at timeScale 1 that's three real hours, a long time to have the host off his evening.
      const lead = state.scheduleMode === 'daily' && npcId !== item.talkshowScript?.guestNpc ? 0 : TALKSHOW_GUEST_CALL_LEAD;
      // A daily slot shorter than the block lets them go when it ends.
      if (state.scheduleMode === 'daily' && gameSecs >= item.startTime + item.duration + talkshowCastTailMin() * 60) continue;
      // The tail is for the WHOLE cast, not just the guest: an episode straddling the
      // slot boundary needs everyone who is in it to still be standing there.
      if (item.npcStaff?.includes(npcId) && talkshowAiring(item.talkshowScript, lead, talkshowCastTailMin())) return true;
    }
    let item = null;
    if (state.scheduleMode === 'daily') {
      item = _pickDailySlot(state.playlist, gameSecs, dayOfWeek);
      // CALL TIME, not airtime. A daily slot opens on the in-game clock and the show starts
      // speaking on the first tick inside it, but the cast have to WALK there — one tile per
      // 15s AI tick, from wherever they sleep. Reporting for duty at the instant the slot opens
      // guaranteed an empty couch and a "has not yet arrived" card over the top of every
      // programme. So a staff NPC is also on shift during the run-up to their next slot.
      if (!item?.npcStaff?.includes(npcId)) {
        const early = _staffCallSlot(state.playlist, gameSecs, dayOfWeek, npcId);
        if (early) return true;
      }
    } else if (state.playlist.length && state.totalDuration > 0) {
      // Loop/mixed/emergency: find which playlist item is currently playing
      const elapsed = ((nowMs - state.loopOriginMs) / 1000) % state.totalDuration;
      item = state.playlist.find(i => elapsed >= i.startTime && elapsed < i.startTime + i.duration);
    }
    if (item?.playback_mode !== 'talkshow' && item?.npcStaff?.includes(npcId)) return true;
  }
  return false;
});

// How long until this NPC is next due on. Game minutes; 0 while already on shift;
// null when they're staffed on nothing that airs.
//
// Only DAILY slots have a knowable start — a loop/mixed channel has no wall-clock
// timetable to count down to, so a host on one simply reports null and anything
// scheduling against it (the pre-show ritual in npc-drugs) declines to fire rather
// than guessing.
registerNpcNextShiftLookup((npcId) => {
  // the desk's cast: on now while a slate has a game on (the schedule checker's rule)
  if ((_deskCast ??= castOnAir(graphicsCache, { type: 'sports' })).has(npcId) && _deskCallOn()) return 0;
  const { minutes, dayOfWeek } = getEnvironmentState();
  const gameSecs = (minutes ?? 0) * 60;
  const DAY_SECS = 24 * 60 * 60;
  let soonest = null;
  for (const state of channelRuntime.values()) {
    if (state.scheduleMode !== 'daily') continue;
    for (const item of (state.playlist || [])) {
      if (!item.npcStaff?.includes(npcId)) continue;
      // Already inside this slot — on shift now.
      if (gameSecs >= item.startTime && gameSecs < item.startTime + item.duration) return 0;
      // Airs today and still ahead of us? Otherwise the next airing is a future
      // day — walk forward to find which, so a Friday-only show counts down
      // across the week instead of reporting nothing for six days.
      let wait = null;
      if (_slotAirsOn(item, dayOfWeek) && item.startTime > gameSecs) {
        wait = item.startTime - gameSecs;
      } else {
        for (let ahead = 1; ahead <= 7; ahead++) {
          if (!_slotAirsOn(item, (dayOfWeek + ahead) % 7)) continue;
          wait = (ahead * DAY_SECS) + item.startTime - gameSecs;
          break;
        }
      }
      if (wait == null) continue;
      if (soonest == null || wait < soonest) soonest = wait;
    }
  }
  return soonest == null ? null : Math.round(soonest / 60);
});

// getNpcStudioZone: find the studio zone for the channel this NPC is staffed on
// This is the zone CHECK_WORK, GO_TO_WORK, AT_WORK and the guest lifecycle all walk to, so
// "first channel that happens to enumerate" is not good enough for anyone moonlighting: an
// NPC staffed on two channels with different studios would be routed to whichever the Map
// yielded first and could stand in the wrong building through their own airing. Prefer the
// studio they are due at RIGHT NOW (on air, or inside their call window); fall back to the
// soonest one they're booked on; and only then to any studio that staffs them at all — which
// is what keeps a loop/mixed channel, with no wall-clock timetable to count down to, working
// exactly as it did before.
registerNpcStudioZoneLookup((npcId) => {
  // The desk's cast are on no row's staff, so without this CHECK_WORK found no studio and sent
  // them home while the schedule checker had them on shift: they never reached the desk, and
  // deskStaffed dropped every segment of both sports. Their work is the room their show's set is in.
  if ((_deskCast ??= castOnAir(graphicsCache, { type: 'sports' })).has(npcId)) return castStage(graphicsCache, npcId, { type: 'sports' });
  const { minutes, dayOfWeek } = getEnvironmentState();
  const gameSecs = (minutes ?? 0) * 60;
  let anyStaffing = null;
  // ON LOCATION: THE CALL SHEET SAYS WHERE, NOT JUST WHEN. The slot an actor is due
  // at may name its own zone, and if it does that is where they are due — not the
  // building their channel happens to own. Without this the whole cast dutifully
  // walks to the studio while the programme is being staged in a church basement
  // across town, the presence gate finds an empty room, and the show that IS
  // happening reports that nobody turned up to it.
  const at = (state, item) => (item?.locationZoneId || state.studioZoneId);
  for (const state of channelRuntime.values()) {
    if (!state.studioZoneId) continue;
    const staffed = state.playlist.filter(i => i.npcStaff?.includes(npcId));
    if (!staffed.length) continue;
    if (!anyStaffing) anyStaffing = at(state, staffed[0]);
    if (state.scheduleMode !== 'daily') continue;
    const now = _pickDailySlot(state.playlist, gameSecs, dayOfWeek);
    if (now?.npcStaff?.includes(npcId)) return at(state, now);
    const call = _staffCallSlot(state.playlist, gameSecs, dayOfWeek, npcId);
    if (call) return at(state, call);   // _staffCallSlot returns the slot itself
  }
  return anyStaffing;
});

// What a channel is airing RIGHT NOW, from live runtime timing (same clock the
// schedule checker uses). Returns { broadcast_id, name, source } or null (off air).
// Consumed by the dev-panel Channels tab so builders can see what's on without
// opening the live CRT preview. A disabled channel has no runtime → null.
function nowBroadcastingFor(channelId) {
  const state = channelRuntime.get(channelId);
  if (!state) return null;
  const { minutes, dayOfWeek } = getEnvironmentState();
  const gameSecs = (minutes ?? 0) * 60;
  const nowMs = Date.now();
  let item = null;
  if (state.scheduleMode === 'daily') {
    item = _pickDailySlot(state.playlist, gameSecs, dayOfWeek) || _slateMagazineItem(state.playlist, gameSecs, dayOfWeek, nowMs);
    if (item?.slotType === 'relay') {
      item = _relayedItem(state, item, gameSecs, dayOfWeek);
      if (!item) return { broadcast_id: null, name: 'Relay (source off air)', source: 'relay' };
    }
  } else if (state.playlist.length && state.totalDuration > 0) {
    const elapsed = ((nowMs - state.loopOriginMs) / 1000) % state.totalDuration;
    item = state.playlist.find(i => elapsed >= i.startTime && elapsed < i.startTime + i.duration);
  }
  // A VINE-graph-driven channel tracks its own active broadcast — prefer it when set.
  const activeId = state.graphBlackboard?.activeBroadcastId || null;
  const activeItem = activeId ? state.playlist.find(i => i.broadcastId === activeId) : null;
  const chosen = activeItem || item;
  if (chosen) {
    if (chosen.slotType === 'commercial_break') return { broadcast_id: null, name: 'Commercial break', source: 'break' };
    return { broadcast_id: chosen.broadcastId, name: chosen.broadcastName || chosen.broadcastId, source: 'playlist' };
  }
  if (state.channelType === 'news')  return { broadcast_id: null, name: 'Live news feed',   source: 'news' };
  if (state.channelType === 'live')  return { broadcast_id: null, name: 'Live studio feed',  source: 'live' };
  if (state.idleBroadcast)           return { broadcast_id: null, name: 'Idle / standby',    source: 'idle' };
  return null;
}

// Viewer-facing TV guide for the tuned channel — the running order plus the current
// in-world clock, pushed to the player when they open the schedule button. Two shapes
// depending on how the channel is scheduled:
//   • daily  — each slot has a fixed in-world time of day (start_time = seconds since
//              midnight), so it reads as a real TV guide with clock times.
//   • loop   — the playlist repeats on a real-time cycle with no wall-clock anchor, so
//              we hand back the running order with a real-time "up next in M:SS" per slot.
function _fmtHHMM(mins) {
  const m = Math.max(0, Math.round(mins));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
// A nightly TV guide for a `@airtime`-locked sports channel: one row per featured slot,
// stamped with the in-game clock time it airs, the night's matchup, and — during the
// final — the finalists under the final's banner. So the final's airtime is
// obvious from the guide, matching the news posting. Continuous leagues return null (fall
// back to the generic loop schedule).
function _sportsScheduleSlots(script, cur) {
  const G = SPORTS_GAMES_PER_DAY;
  const featured = (Array.isArray(script?.airSlots) && script.airSlots.length)
    ? [...new Set(script.airSlots.map((n) => ((n % G) + G) % G))].sort((x, y) => x - y) : null;
  if (!featured) return null;
  // THIS script's sport, never a hardcoded one: a hockey-only channel's guide was
  // reading Deadball's season and captioning every Cluster Puck night "DEADBALL —",
  // so the listing named the wrong sport for the game that was actually about to air.
  const mod = sportOf(script);
  const brand = mod.brand || 'DEADBALL';
  const s = seasonOf(mod.id);
  const isWs = s.phase === 'worldseries' && s.finalistA && s.finalistB;
  const wsSlot = s.wsSlot != null ? Number(s.wsSlot) : null;
  const curDay = Math.floor(cur / G);
  return featured.map((f) => {
    let cand = curDay * G + f;
    if (cand < cur) cand += G;                       // tonight's slot already passed → tomorrow
    const dayDelta = Math.floor(cand / G) - curDay;
    const dayTag = dayDelta <= 0 ? '' : (dayDelta === 1 ? ', tomorrow' : `, in ${dayDelta}d`);
    let name;
    if (isWs && wsSlot != null && cand === wsSlot) {
      name = `${mod.finalIcon || '⚾'} ${(mod.season?.finalName || 'Final').toUpperCase()}: ${s.finalistA} vs ${s.finalistB}`;
    } else {
      const gs = sportsGameForSlot(script, cand, null);
      name = gs ? `${brand}: ${gs.game.away.name} @ ${gs.game.home.name}` : (script.title || brand);
    }
    return {
      name: name + dayTag,
      todLabel: _fmtHHMM(f * SPORTS_SLOT_GAME_MIN),
      durationSec: SPORTS_SLOT_GAME_MIN * 60,
      onNow: cand === cur,
    };
  });
}
// On-demand league table for the standings button (both TV surfaces). The table is
// the one for the sport ON THE SET — pulled from the channel this viewer is tuned to,
// not a hardcoded Deadball. Pressing it during Cluster Puck used to hand back the
// ballgame's table, with the run differential where a hockey club's points belong.
// Falls back to baseball only when nothing sporting is on that channel at all.
function sportOnChannel(channelId) {
  let state = channelId ? channelRuntime.get(channelId) : null;
  const { minutes, dayOfWeek: dow } = getEnvironmentState() || {};
  // A channel relaying another asks the source.
  const now = state ? _pickDailySlot(state.playlist, (minutes ?? 0) * 60, dow) : null;
  if (now?.slotType === 'relay') state = _relayedItem(state, now, (minutes ?? 0) * 60, dow) ? channelRuntime.get(now.sourceChannelId) : null;
  for (const i of state?.playlist || []) {
    if (i.playback_mode !== 'sports' || !i.sportsScript) continue;
    if (!sportsAiring(i.sportsScript)) continue;
    if (dow != null && !_slotAirsOn(i, dow)) continue;
    return sportOf(i.sportsScript).id;
  }
  return null;
}
async function sendTvStandings(playerId) {
  const nowMs = Date.now();
  const sport = sportOnChannel(tvWatchers.get(playerId)) || 'baseball';
  const rows = await refreshStandings(nowMs, sport).catch(() => []);
  await refreshSeason(nowMs, sport).catch(() => {});
  const spec = STANDINGS_BUG[sport] || STANDINGS_BUG.baseball;
  const s = seasonOf(sport);
  sendToPlayer(playerId, {
    type: 'tv_standings',
    sport,
    title: s.phase === 'worldseries'
      ? `${(SPORTS[sport] || BASEBALL).brand || 'DEADBALL'}: ${((SPORTS[sport] || BASEBALL).season?.finalName || 'Final').toUpperCase()}`
      : spec.title,
    phase: s.phase || 'regular',
    rows: (rows || []).map(spec.row),
  });
}

// The live matchup label for a sports slot in a running order — so a mixed channel's Deadball row
// reads "DEADBALL — Away @ Home" (the game that's actually airing) like the dedicated sports guide
// does, rather than the generic stored broadcast name. Returns null for any non-sports item.
function _sportsSlotLabel(item, slot = sportsSlotIndex()) {
  if (item.playback_mode !== 'sports' || !item.sportsScript) return null;
  // Per-item sport. KSAB carries both leagues in the same 18:00 window on different
  // nights, so a row keyed to Deadball's season would caption the hockey night with a
  // ballgame — the listing has to name the sport that slot actually airs.
  const mod = sportOf(item.sportsScript);
  const brand = mod.brand || 'DEADBALL';
  const s = seasonOf(mod.id);
  if (s.phase === 'worldseries' && s.finalistA && s.finalistB && (s.wsSlot == null || s.wsSlot === slot)) {
    return `${mod.finalIcon || '⚾'} ${(mod.season?.finalName || 'Final').toUpperCase()}: ${s.finalistA} vs ${s.finalistB}`;
  }
  // The matchup only: the guide must never simulate a score (getTeamCard's spoiler rule).
  const m = sportsMatchupForSlot(slot, item.sportsScript.teams, mod.id);
  return m ? `${brand}: ${m.away} @ ${m.home}` : (item.broadcastName || brand);
}
// A relay row's guide label: what its source airs at that time, said as a simulcast.
function _relayLabel(state, item, dow) {
  const via = _relayedItem(state, item, item.startTime, dow);
  if (!via) return 'Off air';
  return via.slotType === 'commercial_break' ? via.broadcastName
    : `${_sportsSlotLabel(via, _slotAtGameSecs(item.startTime)) || via.broadcastName.split(' · via ')[0]} · via ${channelRuntime.get(via.relayedFrom)?.name}`;
}
// The guide for a channel carrying the slate: every game today, by slot, with a Cup-day
// final under its own name. Matchups only, never a score.
function _slateScheduleSlots(state) {
  const items = state.playlist.filter((i) => i.slotType === 'sports_slate');
  const day = slotDay(sportsSlotIndex());
  const cur = sportsSlotIndex();
  const out = [];
  for (const g of sportsSlateForDay(day, items.map((i) => i.sportsScript))) {
    const item = items.find((i) => sportOf(i.sportsScript).id === g.sport);
    if (!item || (!g.away && !g.final)) continue;
    if (g.final && !postseasonOverride(g.sport, g.slot)) continue;   // a final not yet seeded has no teams to list
    out.push({ name: _sportsSlotLabel(item, g.slot), todLabel: _fmtHHMM(slateStartHour(g.sport, g.slot) * 60), durationSec: SPORTS_SLOT_GAME_MIN * 60, onNow: g.slot === cur });
  }
  return out;
}
function sendTvSchedule(playerId, channelId) {
  const state = channelId ? channelRuntime.get(channelId) : null;
  const nowMin = getEnvironmentState().minutes ?? 0;
  const base = {
    type: 'tv_schedule',
    channelId: channelId || null,
    stationName: state?.stationName || null,
    channelNumber: state?.number ?? null,
    scheduleMode: state?.scheduleMode === 'daily' ? 'daily' : 'loop',
    nowLabel: _fmtHHMM(nowMin),
    // The listing is TODAY's and only today's — say which day that is, or a
    // Thursday-only fight night reads as a permanent fixture.
    dayLabel: _dayName(getEnvironmentState().dayOfWeek),
    dateLabel: getEnvironmentState().date || null,
  };
  if (!state || !state.playlist?.length) {
    sendToPlayer(playerId, { ...base, slots: [] });
    return;
  }
  // A DEDICATED sports channel (its whole running order is Deadball) gets the special nightly
  // guide: the featured games by air-slot, with "tomorrow"/"in Nd" tags and the WS airtime. This
  // must NOT fire for a general-entertainment channel that merely CARRIES a Deadball slot among
  // its news/weather/talk shows — that would throw the rest of the day's listing away and leave
  // only the ball game showing. So gate it on the channel being sports-only.
  const nonCommercial = state.playlist.filter((i) => i.slotType !== 'commercial_break');
  const sportsOnly = nonCommercial.length > 0 && nonCommercial.every((i) => i.playback_mode === 'sports' && i.sportsScript);
  const sportsItem = sportsOnly ? nonCommercial.find((i) => i.sportsScript) : null;
  const sportsSlots = !sportsItem ? null
    : sportsItem.slotType === 'sports_slate' ? _slateScheduleSlots(state)
    : _sportsScheduleSlots(sportsItem.sportsScript, sportsSlotIndex());
  if (sportsSlots) {
    sendToPlayer(playerId, { ...base, scheduleMode: 'daily', slots: sportsSlots });
    return;
  }
  // On a mixed channel the Deadball row still reads with its live matchup, not the generic
  // broadcast name, so the guide matches what's actually on — the rest of the day is untouched.
  const nameFor = (i) => (i.slotType === 'commercial_break') ? 'Commercial break'
    : i.slotType === 'relay' ? _relayLabel(state, i, getEnvironmentState().dayOfWeek)
    : (_sportsSlotLabel(i, _slotAtGameSecs(i.startTime)) || i.broadcastName || 'Untitled');
  let slots;
  if (base.scheduleMode === 'daily') {
    const nowSec = nowMin * 60;
    // TODAY's running order, not every row in the table: a slot that doesn't air on
    // this weekday isn't in the listing at all, and where a day-specific slot covers
    // an everyday one, only the winner is listed — the guide has to read as what a
    // viewer will actually see, or the fight night shows up as two programmes at 20:00.
    const dow = getEnvironmentState().dayOfWeek;
    const onAir = state.playlist.filter(i => _slotAirsOn(i, dow) &&
      _pickDailySlot(state.playlist, i.startTime, dow) === i);
    const nowItem = _pickDailySlot(state.playlist, nowSec, dow);
    // Everyday and day-specific rows sit in ONE running order — that's what a viewer
    // actually sees. `everyday` is what the client colours by, and `dayTag` names the
    // days a restricted slot keeps ('Thu', 'Sat,Sun'), so a weekly show is legible
    // without being lifted out into a section of its own.
    slots = onAir.sort((a, b) => a.startTime - b.startTime).map(i => ({
      name: nameFor(i),
      todLabel: _fmtHHMM(i.startTime / 60),
      durationSec: i.duration,
      onNow: i === nowItem,
      everyday: _dayMask(i.days) === DAYS_ALL,
      dayTag: _dayLabel(i.days) || null,
    }));
  } else {
    // A loop channel has no fixed daily grid, but it's still tied to the wall clock
    // (loopOriginMs) and so is the in-world clock (nowMin ↔ Date.now() via timeScale).
    // Project the loop across the whole in-world day so the guide reads as a real
    // "what's on today" listing with clock times, not just a one-cycle countdown.
    const total = state.totalDuration || 1;
    const timeScale = getEnvironmentState().timeScale || 1;
    const msPerGameMin = 60000 / timeScale;
    const now = Date.now();
    const nowSec = now / 1000;
    const originSec = (state.loopOriginMs || now) / 1000;
    const t0Ms = now - nowMin * msPerGameMin;            // real time of in-world 00:00 today
    const t24Ms = t0Ms + 1440 * msPerGameMin;            // …and of tomorrow's 00:00
    const items = state.playlist.slice().sort((a, b) => a.startTime - b.startTime);
    const kStart = Math.floor((t0Ms / 1000 - originSec) / total);
    const kEnd = Math.ceil((t24Ms / 1000 - originSec) / total);
    slots = [];
    for (let k = kStart; k <= kEnd; k++) {
      for (const i of items) {
        const startSec = originSec + k * total + i.startTime;
        const gameMin = (startSec * 1000 - t0Ms) / msPerGameMin;
        if (gameMin < 0 || gameMin >= 1440) continue;
        slots.push({
          name: nameFor(i),
          todLabel: _fmtHHMM(gameMin),
          durationSec: i.duration,
          onNow: nowSec >= startSec && nowSec < startSec + i.duration,
          _sort: gameMin,
        });
      }
    }
    slots.sort((a, b) => a._sort - b._sort);
    slots = slots.slice(0, 120).map(({ _sort, ...s }) => s);
  }
  sendToPlayer(playerId, { ...base, slots });
}

// ── Behaviour-tree nodes ──────────────────────────────────────────────────────
// Broadcast-specific VINE nodes, registered into the AI runner (moved out of
// the engine's ai-behaviour.js switch — registerAICondition/registerAIAction).
// They go through the bridge getters so there's exactly one implementation of
// each check (the lambdas registered above).

registerAICondition('CHANNEL_HAS_VIEWERS', (entity, params) => hasChannelViewers(params.channel_id));

registerAICondition('IS_BROADCAST_SCHEDULED', (entity) => isNpcScheduledNow(entity.id));

registerAICondition('AT_WORK_ZONE', (entity, params, { zoneId }) => {
  const studioZone = entity.studio_zone_id || getNpcStudioZone(entity.id);
  return studioZone ? zoneId === studioZone : false;
});

registerAIAction('BROADCAST_SAY', (entity, params) => {
  const { channel_id, text } = params;
  if (!text || !channel_id) return;
  emit('npc.broadcast_say', { entity, channel_id, text: `[${entity.name}] ${text}` });
});

// ── Studio zone relay ─────────────────────────────────────────────────────────
// When a zone event fires in a studio zone, relay qualifying messages to TV watchers.
// This is what makes the TV a live camera feed of the studio.
on('zone.broadcast', ({ zoneId, msg }) => {
  const channelId = studioZoneIndex.get(zoneId);
  if (!channelId) return;
  const state = channelRuntime.get(channelId);
  if (!state) return;
  // The studio floor goes out on air whenever the channel is actually acting a show
  // there — not only on channels typed `live`. This is the audience seam: walk into
  // shot, heckle the host, knock something over, and the city sees it. It still needs
  // a working camera in the room to have a picture at all.
  // A row that plays its own script (a film, a drama) goes by its plain broadcast id and is a recording, so
  // nobody on the floor is in it. A show put together for tonight has more on the end of its id.
  const activeId = state.graphBlackboard?.activeBroadcastId;
  const acted = state.channelType === 'live' || (activeId && !state.playlist?.some((i) => i.broadcastId === activeId));
  if (!acted || !state.wasActive) return;
  // ⚠ THE AIR IS SEIZED — STAND DOWN. While an emergency override is up, no channel
  // is carrying its own content, so a studio floor's chatter is going out over a
  // frequency the Echelon now owns. This is also the dedup: the emergency's own
  // relay already puts a live camera's room on every set in the city, and if that
  // camera happens to be a channel's studio both relays would serve the same line
  // to the same viewer.
  if (emergencyOverride) return;
  if (!_camerasIn(zoneId).length) return;
  // What a camera can see is decided ONCE, in _relayableAir — never re-air the show's
  // own performance, foot traffic is not television, and a room event is HTML that has
  // to shed its transport on the way to a screen that escapes. The emergency system's
  // relay asks the same question, and two copies of it would drift into disagreeing
  // about what a camera can see.
  const airText = _relayableAir(msg);
  if (!airText) return;
  const sentDeck = new Set();
  const sentTv = new Set();
  _recordDeckMessage(channelId, airText);
  for (const [viewZoneId, channelMap] of zoneTunings) {
    if (!channelMap.has(channelId)) continue;
    const players = getZonePlayers(viewZoneId);
    for (const player of players) {
      sendToPlayer(player.id, { type: 'broadcast', message: airText, channel: channelId, style: 'raw' });
      sentTv.add(player.id);
      if (deckWatchers.get(player.id) === channelId) {
        sendToPlayer(player.id, { type: 'deck_broadcast', message: airText, channel: channelId, style: 'raw' });
        sentDeck.add(player.id);
      }
    }
  }
  // Also send to deck watchers not already covered by a tuned zone
  for (const [playerId, watchChId] of deckWatchers) {
    if (watchChId !== channelId || sentDeck.has(playerId)) continue;
    sendToPlayer(playerId, { type: 'deck_broadcast', message: airText, channel: channelId, style: 'raw' });
  }
  // Portable tuners see the studio floor too — the tablet is a receiver like any
  // other. Skip anyone the zone loop above already served, or a player holding a
  // tablet inside a tuned room gets the line twice.
  for (const [playerId, tunedId] of tabletTuners) {
    if (tunedId !== channelId || sentTv.has(playerId)) continue;
    sendToPlayer(playerId, { type: 'broadcast', message: airText, channel: channelId, style: 'raw' });
  }
  state.wasActive = true;
});

// ── The emergency system's own relay ──────────────────────────────────────────
// LIVE mode puts a camera on air, and a camera in a room with people in it should
// carry what those people DO — which is the same audience seam the studio relay is,
// pointed at every set in the city instead of one channel's. Everything about which
// room events are televisable is decided once, in `_relayableAir` below, so the two
// relays cannot drift into disagreeing about what a camera can see.
function _relayableAir(msg) {
  // Never re-air a show's own performance: those lines reach air by the graph.
  if (msg._fromBroadcast) return null;
  // Foot traffic is not television — an arrive/depart line for every body on a
  // schedule buries the moments that actually matter.
  if (msg._movement) return null;
  if (msg.type !== 'output' && msg.type !== 'zone_event' && msg.type !== 'say') return null;
  if (!msg.message) return null;
  // A room event is HTML (the log renders it with innerHTML); every screen escapes,
  // so the transport has to be shed on the way to air or the tags read as text.
  return _plainAir(msg.message) || null;
}

// Put one line on EVERY receiver in the world, which is what the seized air means.
// A player's set is on a channel and the client fans a line out to the views on that
// channel, so each line is tagged with the channel that player is actually watching
// rather than with a channel of the Echelon's own — the Echelon has none.
function _airEmergencyLine(text, style = 'raw') {
  if (!text) return;
  const sent = new Set();
  for (const [viewZoneId, channelMap] of zoneTunings) {
    const players = getZonePlayers(viewZoneId);
    if (!players.length) continue;
    for (const player of players) {
      if (sent.has(player.id)) continue;
      const chId = tvWatchers.get(player.id) || [...channelMap.keys()][0];
      if (!chId) continue;
      sent.add(player.id);
      const toLog = loggedPanelsSync(player);
      sendToPlayer(player.id, { type: 'broadcast', message: text, channel: chId, style, ...(toLog ? { toLog: true } : {}) });
      if (deckWatchers.get(player.id) === chId) {
        sendToPlayer(player.id, { type: 'deck_broadcast', message: text, channel: chId, style });
      }
    }
  }
  // A tablet is a receiver like any other; skip anyone a tuned room already served.
  for (const [playerId, tunedId] of tabletTuners) {
    if (sent.has(playerId)) continue;
    sent.add(playerId);
    sendToPlayer(playerId, { type: 'broadcast', message: text, channel: tunedId, style });
  }
}

on('zone.broadcast', ({ zoneId, msg }) => {
  const eo = emergencyOverride;
  if (!eo || eo.mode !== 'live' || eo.camZoneId !== zoneId) return;
  const airText = _relayableAir(msg);
  if (airText) _airEmergencyLine(airText);
});


// Display name for an anchor whose npc_id has no NPC row — a scripted show's
// fictional cast (`npc_vic` → "Vic"). Both the live path and the mid-show seek
// path must use this, or tuning in late attributes lines to the raw id.
function _anchorFallbackName(npcId) {
  if (!npcId) return null;
  return npcId.startsWith('npc_')
    ? npcId.slice(4).split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    : npcId;
}

// ── Behaviour graph work-phase injection ─────────────────────────────────────
// Walk a normalised broadcast VINE graph and extract a linear sequence of
// say/npc_action nodes for a specific NPC anchor. Returns an array of
// { type:'SAY'|'EMOTE', params, waitSecs } objects in script order.
function _extractNpcWorkSequence(graph, npcId) {
  if (!graph?._start || !graph?.nodes) return [];
  const edges = graph.edges || [];
  let nodeId = graph._start;
  let currentNpc = null;
  const sequence = [];
  let pendingWait = 0;
  const visited = new Set();
  while (nodeId && !visited.has(nodeId)) {
    visited.add(nodeId);
    const node = graph.nodes[nodeId];
    if (!node) break;
    const { type, data = {} } = node;
    if (type === 'npc_anchor') {
      currentNpc = data.npc_id || null;
    } else if (type === 'wait') {
      pendingWait += (data.seconds || data.duration || 5);
    } else if (type === 'say' && currentNpc === npcId) {
      sequence.push({ type: 'SAY', params: { message: data.text || '' }, waitSecs: pendingWait });
      pendingWait = 5; // default gap after a line
    } else if (type === 'npc_action' && currentNpc === npcId) {
      const msg = data.message || data.action || '';
      if (msg) sequence.push({ type: 'EMOTE', params: { message: msg }, waitSecs: pendingWait });
      pendingWait = 3;
    } else if (type === 'loop') {
      break; // one pass only
    }
    nodeId = _resolveEdge(edges, nodeId, 'next');
  }
  return sequence;
}

// Patch a NPC's behaviour graph: replace the AT_WORK + wait nodes with the
// extracted work sequence, keeping the lifecycle shell intact.
//
// ⚠ THE SHELL IS `makeDefaultStudioGraph`'S, AND CHECK_WORK IS THE WHOLE SHELL.
// This built `start → HAVE_LIFE → GO_TO_WORK → the lines → loop`, which asks nobody
// whether the show is on: an actor walked to the studio at every hour of the day and
// performed his part on a loop for ever. That is invisible until you remember the
// studio floor goes out on air — the `zone.broadcast` relay puts anything said in a
// studio zone in front of whoever is tuned to that channel — so Captain Nguyen read
// his lines from You are Not Gonna Believe This Shit over the top of Raptor News at
// eight in the morning, on the same channel, from the same room.
//
// So the sequence hangs off the goToWork branch of the same CHECK_WORK node the
// default studio graph already uses, and HAVE_LIFE goes back to the check rather
// than falling through to the studio. Off-shift, an actor goes home; the studio is
// where he works and never where he lives.
function _buildWorkPhasedGraph(sequence, studioZoneId = null) {
  const graph = {
    _start: 'n_start',
    nodes: {
      n_start: { type: 'start',  next: 'n_check' },
      n_check: { type: 'action', action_type: 'CHECK_WORK', goToWork: 'n_work', haveLife: 'n_life' },
      n_life:  { type: 'action', action_type: 'HAVE_LIFE',  next: 'n_loop' },
      n_work:  { type: 'action', action_type: 'GO_TO_WORK', params: studioZoneId ? { zone_id: studioZoneId } : {}, next: sequence.length ? 'n_w0' : 'n_atwork' },
      n_loop:  { type: 'loop',   next: 'n_start' },
    },
  };
  if (!sequence.length) {
    graph.nodes.n_atwork = { type: 'action', action_type: 'AT_WORK', next: 'n_wait' };
    graph.nodes.n_wait   = { type: 'wait', seconds: 30, next: 'n_loop' };
    return graph;
  }
  sequence.forEach((step, i) => {
    const id  = `n_w${i}`;
    const wid = `n_ww${i}`;
    const nextAction = i + 1 < sequence.length ? `n_w${i + 1}` : 'n_loop';
    graph.nodes[id]  = { type: 'action', action_type: step.type, params: step.params, next: wid };
    graph.nodes[wid] = { type: 'wait', seconds: Math.max(1, step.waitSecs || 5), next: nextAction };
  });
  return graph;
}

async function _injectWorkPhaseForPlaylistItem(item) {
  if (!item.broadcast_id || !item.npcStaff?.length) return;
  const { rows: bcRows } = await query(
    `SELECT broadcast_graph FROM media_broadcasts WHERE id=$1`, [item.broadcast_id]
  ).catch(() => ({ rows: [] }));
  if (!bcRows.length || !bcRows[0].broadcast_graph) return;
  let rawGraph = bcRows[0].broadcast_graph;
  if (typeof rawGraph === 'string') { try { rawGraph = JSON.parse(rawGraph); } catch { return; } }
  const graph = _normalizeBroadcastGraph(rawGraph);
  for (const npcId of item.npcStaff) {
    if (!npcId) continue;
    const sequence = _extractNpcWorkSequence(graph, npcId);
    if (!sequence.length) continue; // no lines for this NPC — leave existing graph alone
    const newGraph = JSON.stringify(_buildWorkPhasedGraph(sequence, item.studioZoneId || null));
    await query(
      `UPDATE npcs SET behaviour_graph=$1 WHERE id=$2`, [newGraph, npcId]
    ).catch(() => {});
    const live = world.npcs.get(npcId);
    if (live) live.behaviour_graph = _buildWorkPhasedGraph(sequence, item.studioZoneId || null);
  }
}

// Recalculate every NPC's work schedule from the current playlists: derive each
// broadcast's on-screen NPCs from its graph, merge them into the playlist item's
// npc_staff conditions, assign a studio-aware behaviour graph + work_zone_id to
// any host, and re-inject the per-broadcast work-phase actions. Idempotent.
// Auto-lock an @airtime-blocked live show to its broadcast time. Named for the talk show
// it was written for, but it reads nothing except `airSlots` — GAME SHOWS pin through it
// too. A show of this kind is ONLY available during its
// nightly @airtime block, so whenever one is saved we pin it to that block on its channel
// automatically (a daily-scheduled slot) — the builder never has to hand-place it on the
// timeline. Idempotent: re-pins THIS show's own slot(s) and leaves other broadcasts on the
// channel alone. Staffing (cast + guest graphs) is done by the caller via recalc once the
// cast NPCs exist. No @airtime ⇒ a single all-day slot (always available).
async function ensureTalkshowSlot(broadcastId, channelId, talkshowPools) {
  if (!broadcastId || !channelId) return;
  let ts = talkshowPools;
  if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch { ts = null; } }
  const BLOCK = 3 * 3600;   // one in-game 3h airtime block, in game-seconds-since-midnight
  const slots = Array.isArray(ts?.airSlots) && ts.airSlots.length ? ts.airSlots : null;
  // Pinning to a fixed time of day needs the channel in daily-schedule mode.
  await query(`UPDATE media_channels SET schedule_mode='daily' WHERE id=$1`, [channelId]).catch(() => {});
  await query('DELETE FROM media_channel_playlist WHERE channel_id=$1 AND broadcast_id=$2', [channelId, broadcastId]).catch(() => {});
  // `airDays` makes the show WEEKLY rather than nightly. It rides through the same
  // 7-bit day mask the playlist has always had, and because _pickDailySlot resolves
  // ties by specificity (fewest days set wins), a one-day row simply outranks the
  // everyday row underneath it — nothing else on the channel has to be edited or
  // gapped. Absent ⇒ 127, every day, exactly as this always behaved.
  const mask = filmDayMask(Array.isArray(ts?.airDays) && ts.airDays.length ? ts.airDays : null, 0);
  const windows = slots ? slots.map(b => [(((b % 8) + 8) % 8) * BLOCK, BLOCK]) : [[0, 24 * 3600]];
  for (const [start, dur] of windows) {
    await query(
      `INSERT INTO media_channel_playlist (id,channel_id,broadcast_id,start_time,duration_override,priority,conditions,slot_type,days)
       VALUES ($1,$2,$3,$4,$5,0,'[]'::jsonb,'broadcast',$6)`,
      [randomUUID(), channelId, broadcastId, start, dur, mask]
    ).catch(() => {});
  }
}

// How many consecutive in-game blocks a film needs to screen without being cut off.
// A block is 3 in-game hours, but its REAL length is (24h ÷ timeScale) ÷ 8 — at the
// world's default 3× clock that is sixty real minutes, and a feature does not fit in
// sixty minutes. So a picture reserves as many consecutive blocks as its runtime
// actually needs, and `@airtime 21` means "starts at 21:00", not "is over by midnight".
// Capped at the whole day; a film longer than a day is somebody else's problem.
// The 7-bit day mask for a film reel that starts `shift` days after its screening's
// weekday(s). A run that crosses midnight lands on the NEXT weekday, so a Saturday
// feature's small-hours reels are SUNDAY rows — get this wrong and the back half of
// the picture airs on the wrong day of the week entirely.
function filmDayMask(days, shift) {
  if (!Array.isArray(days) || !days.length) return 127;
  return days.reduce((m, d) => m | (1 << ((((d - 1 + shift) % 7) + 7) % 7)), 0);
}

function filmBlocksNeeded(runtimeRealSec) {
  const blockRealSec = sportsSlotMs() / 1000;
  if (!(runtimeRealSec > 0) || !(blockRealSec > 0)) return 1;
  return Math.min(SPORTS_GAMES_PER_DAY, Math.max(1, Math.ceil(runtimeRealSec / blockRealSec)));
}

// Pin a film's screening: one playlist slot per block, laid end to end from its
// @airtime, wrapping past midnight if the picture runs that long. Separate from
// ensureTalkshowSlot because a talk show wants exactly its one block and a film wants
// however many its runtime demands. Idempotent, and only touches this broadcast's rows.
async function ensureFilmSlots(broadcastId, channelId, filmMeta) {
  if (!broadcastId || !channelId) return;
  let fm = filmMeta;
  if (typeof fm === 'string') { try { fm = JSON.parse(fm); } catch { fm = null; } }
  const BLOCK = 3 * 3600;   // one in-game 3h block, in game-seconds-since-midnight
  await query(`UPDATE media_channels SET schedule_mode='daily' WHERE id=$1`, [channelId]).catch(() => {});
  await query('DELETE FROM media_channel_playlist WHERE channel_id=$1 AND broadcast_id=$2', [channelId, broadcastId]).catch(() => {});
  const slots = Array.isArray(fm?.airSlots) && fm.airSlots.length ? fm.airSlots : null;
  if (!slots) {
    // No @airtime — a single all-day slot, the same fallback every pinned type uses.
    await query(
      `INSERT INTO media_channel_playlist (id,channel_id,broadcast_id,start_time,duration_override,priority,conditions,slot_type)
       VALUES ($1,$2,$3,0,$4,0,'[]'::jsonb,'broadcast')`,
      [randomUUID(), channelId, broadcastId, 24 * 3600]
    ).catch(() => {});
    return;
  }
  const need = filmBlocksNeeded(fm?.runtime);
  // Which weekdays the picture screens. Omitted means every day, which for a feature
  // is usually wrong — nine in-game hours nightly is most of a channel — but it is the
  // schedule's existing default and this is not the place to override an author.
  const days = Array.isArray(fm?.airDays) && fm.airDays.length ? fm.airDays : null;
  const placed = new Set();
  for (const s of slots) {
    // Every row of a showing carries the showing's OWN start, so the runner never has
    // to guess where a run began — see filmRunElapsed for what guessing cost.
    const headBlock = (((s % SPORTS_GAMES_PER_DAY) + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY);
    const conditions = JSON.stringify({ film_run_start: headBlock * BLOCK });
    for (let n = 0; n < need; n++) {
      const absolute = headBlock + n;
      const block = absolute % SPORTS_GAMES_PER_DAY;
      if (placed.has(block)) continue;   // a later showing would overlap an earlier one — first wins
      placed.add(block);
      // A run that crosses midnight lands on the NEXT weekday, so a Saturday-night
      // feature's small-hours reels are Sunday rows. Getting this wrong would put the
      // back half of the picture on the wrong day of the week entirely.
      const dayShift = Math.floor(absolute / SPORTS_GAMES_PER_DAY);
      const mask = filmDayMask(days, dayShift);
      await query(
        `INSERT INTO media_channel_playlist (id,channel_id,broadcast_id,start_time,duration_override,priority,conditions,slot_type,days)
         VALUES ($1,$2,$3,$4,$5,0,$6::jsonb,'broadcast',$7)`,
        [randomUUID(), channelId, broadcastId, block * BLOCK, BLOCK, conditions, mask]
      ).catch(() => {});
    }
  }
}

// Game-seconds a film's CURRENT screening has been running, counting from the head of
// its contiguous run of slots rather than from the slot the clock happens to be in.
// Without this a three-block picture restarts from the distributor card every hour:
// each block is its own playlist row, and every other type genuinely wants per-slot
// elapsed. Handles a run that wraps past midnight (a 21:00 feature ending at 03:00).
// The head is STAMPED on every row of a run (`conditions.film_run_start`) by
// ensureFilmSlots, not inferred from which slots happen to touch. Inference looked
// tidier and was wrong twice over: two separate one-block screenings that happen to
// abut (`@airtime 9 12`) merged into a single six-hour run, so the second showing
// seeked past its own ending and played nothing; and a picture reserving all eight
// blocks formed a ring with no head at all. A stamp has neither failure and is a
// straight modular subtraction. Rows with no stamp (a hand-placed slot from the dev
// panel) fall back to per-slot elapsed, which is right for a lone slot.
function filmRunElapsed(item, gameSecondsSinceMidnight) {
  const DAY = 24 * 3600;
  const head = Number.isFinite(item?.filmRunStart) ? item.filmRunStart : item.startTime;
  return (((gameSecondsSinceMidnight - head) % DAY) + DAY) % DAY;
}

async function recalculateNpcSchedules() {
  const plItems = await packedRows('broadcast_schedules', `
    SELECT p.id, p.channel_id, p.broadcast_id, p.conditions,
           b.broadcast_graph, b.playback_mode, b.talkshow_pools, b.morning_pools, b.gameshow_pools, b.weather_pools,
           b.location_zone_id, b.acted,
           c.channel_type, c.studio_zone_id
    FROM media_channel_playlist p
    JOIN media_broadcasts b ON b.id = p.broadcast_id
    JOIN media_channels c ON c.id = p.channel_id
    WHERE p.broadcast_id IS NOT NULL
  `);

  let updatedItems = 0;
  let updatedNpcs  = 0;
  // Authoritative set of NPCs that legitimately staff a studio (live shows +
  // weather forecasts), with the studio they belong to. Used for the self-heal pass.
  const liveStaff = new Map();
  // Every distinct stage each staffed NPC is called to, across the whole grid. A
  // crew member with more than one is the case `work_zone_id` cannot express, and
  // pinning them to whichever slot happened to be reconciled first is how Neil
  // McManistan ended up permanently employed in a church basement.
  const stagesByNpc = new Map();

  for (const row of plItems) {
    let graph = row.broadcast_graph;
    if (!graph) continue;
    if (typeof graph === 'string') { try { graph = JSON.parse(graph); } catch { continue; } }
    const normalized = _normalizeBroadcastGraph(graph);

    // Collect all unique npc_anchor ids from the graph
    const npcIds = [];
    for (const node of Object.values(normalized.nodes || {})) {
      const nid = node.data?.npc_id || node.npc_id;
      if (node.type === 'npc_anchor' && nid && !npcIds.includes(nid)) npcIds.push(nid);
    }

    // A talk show's stored graph is start-only (the episode is assembled live), so its cast
    // can't be read from npc_anchor nodes — it comes from talkshow_pools instead: the resident
    // host + sidekick, plus the reusable guest. All three staff the studio; the guest gets its
    // own roaming lifecycle graph + a backstage "home" it vanishes to between episodes.
    const isTalkshow = row.playback_mode === 'talkshow';
    let guestNpcId = null;
    if (isTalkshow) {
      let ts = row.talkshow_pools;
      if (typeof ts === 'string') { try { ts = JSON.parse(ts); } catch { ts = null; } }
      guestNpcId = ts?.guestNpc || null;
      npcIds.length = 0;
      for (const id of [ts?.host, ts?.sidekick, ts?.guestNpc]) if (id && !npcIds.includes(id)) npcIds.push(id);
    }

    // A morning show's stored graph is start-only too (assembled per airing from the live
    // world), so its couch comes from morning_pools: the two resident hosts. Both staff the
    // studio and commute in on the show's daily slot — no roaming guest, no backstage.
    const isMorning = row.playback_mode === 'morning';
    if (isMorning) {
      let mn = row.morning_pools;
      if (typeof mn === 'string') { try { mn = JSON.parse(mn); } catch { mn = null; } }
      npcIds.length = 0;
      for (const id of [mn?.host, mn?.cohost]) if (id && !npcIds.includes(id)) npcIds.push(id);
    }

    // A game show's stored graph is start-only as well (the lots are dealt live from the item
    // catalog), so its cast comes from gameshow_pools: the host and an optional sidekick who
    // reads the prize copy. Both commute in on the show's slot. The CONTESTANTS are not NPCs
    // at all — they're name strings spoken as attribution, so there is nothing to staff for
    // them and no backstage.
    const isGameshow = row.playback_mode === 'gameshow';
    if (isGameshow) {
      let gs = row.gameshow_pools;
      if (typeof gs === 'string') { try { gs = JSON.parse(gs); } catch { gs = null; } }
      npcIds.length = 0;
      for (const id of [gs?.host, gs?.sidekick]) if (id && !npcIds.includes(id)) npcIds.push(id);
    }

    // A weather forecast's stored graph is start-only as well — the bulletin is assembled
    // from the live forecast at airtime — so its weathercaster comes from weather_pools.host.
    // Without this branch the derivation found no npc_anchor, bailed on the empty-cast guard
    // below, and the caster was never staffed anywhere: assembleWeatherGraph still emitted an
    // npc_anchor and stamped _requireHost, so the forecast was presence-gated on an NPC who
    // had no work_zone_id, no studio graph and no reason to ever walk in. The channel then
    // held a PLEASE STAND BY card over its entire slot, every day, forever — and the self-heal
    // pass at the bottom actively reverted any hand-patched fix.
    const isWeather = row.playback_mode === 'weather';
    if (isWeather) {
      let wx = row.weather_pools;
      if (typeof wx === 'string') { try { wx = JSON.parse(wx); } catch { wx = null; } }
      npcIds.length = 0;
      for (const id of [wx?.host]) if (id && !npcIds.includes(id)) npcIds.push(id);
    }

    // Only LIVE channels, WEATHER forecasts, TALK SHOWS, MORNING SHOWS and GAME SHOWS
    // physically staff the studio. For a scripted show, npc_anchor is speaker attribution
    // only — never staff it, and strip any stale staffing a previous (buggy) pass merged
    // into its conditions.
    //
    // ⚠ …AND A LOCATION SHOOT, WHICH IS THE ONE THAT DOES NOT FOLLOW THE CHANNEL.
    // `location_zone_id` means the show is MADE somewhere real — a crew goes to a room
    // and films in it — and that is a fact about the production, not about who airs it.
    // Cooking Shit With Neil McManistan is scripted and was only ever staffed because it
    // sat on a `live` channel; the day it moved to KSAB (a `playlist` channel) the rule
    // above would have quietly emptied its call sheet, and per the regress suite that
    // means "the show airs to a dark room and resolves as technical difficulties, which
    // looks like an engine fault and is a casting mistake". Staffing follows the SHOOT.
    const isLocationShoot = !!row.location_zone_id;
    // ⚠ …AND AN ACTED PROGRAMME, WHICH IS THE OTHER ONE THAT DOES NOT FOLLOW THE
    // CHANNEL. `acted` says the cast are really in a room; that is a fact about the
    // production, and KSAB carries 28 slots of which most are films. Without this a
    // show written to be performed can only become performed by moving it to a live
    // channel, which drags every ball game and feature on that channel onto the
    // presence gate with it.
    const staffsNpcs = row.channel_type === 'live' || isLocationShoot || !!row.acted
      || isWeather || isTalkshow || isMorning || isGameshow;

    // ⚠ AND THE CREW GO TO THE LOCATION, NOT TO THE STUDIO. A network channel carries a
    // real `studio_zone_id`, so without this the call sheet would send the cast to KSAB
    // on the Tuesday and their lines would come out of an empty room — precisely the
    // failure the suite pins with "the producer is routed by the call sheet, not by a
    // pinned studio". On a live channel with no studio of its own this changes nothing,
    // because the fallback is what was already being used.
    const studioZoneId = row.location_zone_id || row.studio_zone_id || null;

    // Reconcile npc_staff in the item's conditions (merge for live/weather/talkshow, clear otherwise)
    let cond = row.conditions;
    if (typeof cond === 'string') { try { cond = JSON.parse(cond); } catch { cond = {}; } }
    if (Array.isArray(cond) || !cond) cond = {};
    const existing = Array.isArray(cond.npc_staff) ? cond.npc_staff : [];
    const desired  = staffsNpcs ? [...new Set([...existing, ...npcIds])] : [];
    const staffChanged = !(desired.length === existing.length && desired.every((v, i) => v === existing[i]));
    if (staffChanged) {
      if (desired.length) cond.npc_staff = desired; else delete cond.npc_staff;
      await query(`UPDATE media_channel_playlist SET conditions=$1 WHERE id=$2`, [JSON.stringify(cond), row.id]);
      updatedItems++;
    }

    if (!staffsNpcs || !npcIds.length) continue;

    // Assign default behaviour graph (with studio zone) to any staff NPC, and ensure
    // work_zone_id points at the studio so GO_TO_WORK resolves. The guest is special: it
    // gets the roaming lifecycle graph and a hidden backstage home instead.
    const backstageZone = isTalkshow && guestNpcId ? await ensureBackstageZone() : null;
    const defaultGraph = JSON.stringify(makeDefaultStudioGraph(studioZoneId));
    const guestGraph   = JSON.stringify(makeTalkshowGuestGraph(studioZoneId));
    for (const npcId of npcIds) {
      liveStaff.set(npcId, studioZoneId);
      if (studioZoneId) {
        if (!stagesByNpc.has(npcId)) stagesByNpc.set(npcId, new Set());
        stagesByNpc.get(npcId).add(studioZoneId);
      }
      const isGuest = isTalkshow && npcId === guestNpcId;
      // Always overwrite — ensures zone_id is populated even for existing graphs; set work_zone_id
      // so GO_TO_WORK resolves without graph params. The guest also gets its backstage home_zone.
      const { rowCount } = isGuest
        ? await query(
            `UPDATE npcs SET behaviour_graph=$1, work_zone_id=$2, home_zone=$3 WHERE id=$4`,
            [guestGraph, studioZoneId, backstageZone, npcId]
          ).catch(() => ({ rowCount: 0 }))
        : await query(
            `UPDATE npcs SET behaviour_graph=$1, work_zone_id=COALESCE(work_zone_id,$2) WHERE id=$3`,
            [defaultGraph, studioZoneId, npcId]
          ).catch(() => ({ rowCount: 0 }));
      if (rowCount) {
        updatedNpcs++;
        const npc = world.npcs.get(npcId);
        if (npc) {
          if (isGuest) { npc.behaviour_graph = JSON.parse(guestGraph); npc.work_zone_id = studioZoneId; npc.home_zone = backstageZone; npc._ai = null; }
          else if (!npc.work_zone_id) npc.work_zone_id = studioZoneId;
        }
      }
    }

    // Re-inject work-phase actions from the broadcast graph. Skipped for talk shows,
    // morning shows and forecasts — the episode is assembled live, so there's no baked
    // per-NPC line sequence to extract, and the guest's lifecycle graph must not be
    // overwritten.
    if (!isTalkshow && !isMorning && !isWeather) await _injectWorkPhaseForPlaylistItem({ broadcast_id: row.broadcast_id, npcStaff: npcIds, studioZoneId });
  }

  // ⚠ UNPIN ANYONE WHO WORKS IN MORE THAN ONE BUILDING. `work_zone_id` holds one
  // room, but `GO_TO_WORK` resolves params → work_zone_id → studio_zone_id →
  // getNpcStudioZone, and only that last one reads the call sheet. So a pinned zone
  // WINS over the schedule: the crew walk to the studio on the day the show is in a
  // church, and the lines come out of an empty room.
  //
  // The pin was self-inflicted. The staffing write above is COALESCE, so the first
  // pass to reconcile a two-show NPC wrote one stage into a null column and every
  // pass after it preserved that value for good — which is how Neil McManistan and
  // Phil McCracken both came to have `work_zone_id = zone_stgarneau_basement` while
  // their content files (correctly) carry null.
  //
  // Null it for the multi-stage case ONLY. A single-stage NPC keeps the pin, which
  // is what lets an ordinary resident anchor commute without a per-slot lookup, and
  // leaves every vendor with an authored work zone completely alone.
  for (const [npcId, stages] of stagesByNpc) {
    if (stages.size < 2) continue;
    await query(`UPDATE npcs SET work_zone_id=NULL WHERE id=$1 AND work_zone_id IS NOT NULL`, [npcId])
      .catch(() => {});
    const live = world.npcs.get(npcId);
    if (live) live.work_zone_id = null;
  }

  // Self-heal: any NPC still routed to a studio zone but no longer legitimately
  // staffed (e.g. a scripted show's attributed speaker that a prior buggy pass
  // commuted on-stage) is reset to a plain wander graph so it stops appearing.
  const { rows: szRows } = await query(`SELECT studio_zone_id FROM media_channels WHERE studio_zone_id IS NOT NULL`);
  const studioZoneIds = new Set(szRows.map(r => r.studio_zone_id));
  if (studioZoneIds.size) {
    // world.npcs carries work_zone_id: every writer of it (this pass, the dev
    // panel's NPC save) patches the live NPC alongside the row.
    const strays = [...world.npcs.values()].filter(n => n.work_zone_id && studioZoneIds.has(n.work_zone_id));
    const neutral = JSON.stringify(makeWanderGraph());
    for (const npc of strays) {
      if (liveStaff.has(npc.id)) continue; // legitimately staffed — leave alone
      await query(`UPDATE npcs SET behaviour_graph=$1, work_zone_id=NULL WHERE id=$2`, [neutral, npc.id]).catch(() => {});
      const live = world.npcs.get(npc.id);
      if (live) { live.behaviour_graph = JSON.parse(neutral); live.work_zone_id = null; }
      updatedNpcs++;
    }
  }

  await loadChannelRuntimes();
  return { updatedItems, updatedNpcs };
}

// ── Graph walker (VINE broadcast graphs) ─────────────────────────────────────

function _resolveEdge(edges, fromNode, fromPort) {
  return edges.find(e => e.fromNode === fromNode && e.fromPort === fromPort)?.toNode || null;
}

function _normalizeBroadcastGraph(graph) {
  if (!graph || !graph.nodes || graph._normalized) return graph;
  const edges = [];
  const nodes = {};
  for (const [id, node] of Object.entries(graph.nodes)) {
    const { type, next, ifTrue, ifFalse, _vine, ...fields } = node;
    if (next)    edges.push({ fromNode: id, fromPort: 'next',    toNode: next });
    if (ifTrue)  edges.push({ fromNode: id, fromPort: 'ifTrue',  toNode: ifTrue });
    if (ifFalse) edges.push({ fromNode: id, fromPort: 'ifFalse', toNode: ifFalse });
    for (const k of Object.keys(fields)) {
      if (k.startsWith('branch_') && fields[k]) {
        edges.push({ fromNode: id, fromPort: k, toNode: fields[k] });
        delete fields[k];
      }
    }
    nodes[id] = { type: type || 'say', data: fields };
  }
  return { _start: graph._start, nodes, edges, _normalized: true };
}

function _evalBroadcastCondition(node, channelId, nowMs) {
  const { condition_type: type, params = {} } = node.data;
  switch (type) {
    case 'IS_DAYTIME': {
      const { timePhase } = getEnvironmentState();
      return timePhase === 'day' || timePhase === 'dawn' || timePhase === 'dusk';
    }
    case 'FLAG_SET': {
      // Synchronous world-flag check (best-effort from DB cache not available here; use channel blackboard flag)
      return false; // async world flags not feasible in sync tick; use SET_FLAG to track state
    }
    case 'VIEWERS_PRESENT': {
      const id = params.channel_id || channelId;
      for (const [zoneId, channelMap] of zoneTunings) {
        if (channelMap.has(id) && getZonePlayers(zoneId).length > 0) return true;
      }
      return false;
    }
    case 'OTHER_VIEWERS_PRESENT': {
      const id = params.channel_id || channelId;
      return _otherViewers(id) > 0;
    }
    case 'NEWS_AVAILABLE': {
      const q = newsQueue.get(channelId) || [];
      if (!params.category) return q.length > 0;
      return q.some(i => i.category === params.category);
    }
    case 'HOUR_RANGE': {
      const { hour } = getEnvironmentState();
      if (hour == null) return false;
      const from = params.from ?? 0;
      const to = params.to ?? 23;
      return from <= to ? (hour >= from && hour <= to) : (hour >= from || hour <= to);
    }
    // Is this actor actually standing on the studio floor right now? The say-node room-authority
    // rule already refuses to put words in an absent mouth, but it does it SILENTLY — fine for a
    // stray line, useless for a whole segment built around one person, which just becomes the
    // host talking to a chair. This lets a graph ask FIRST and play something else instead.
    // No studio bound to the channel ⇒ presence isn't modelled here, so answer yes rather than
    // cutting a segment on a technicality.
    case 'NPC_IN_STUDIO': {
      const npcId = params.npc_id;
      if (!npcId) return false;
      const zoneId = channelRuntime.get(params.channel_id || channelId)?.studioZoneId;
      if (!zoneId) return true;
      return !!getZone(zoneId)?.npcs?.has(npcId);
    }
    case 'RANDOM_CHANCE':
      return Math.random() < (params.chance ?? 0.5);
    default:
      return false;
  }
}

// Walk the VINE graph for one tick. Returns { text, key, style } or null.
// Broadcast tick interval — the graph walker (tickBroadcastGraph) emits at most one
// message per tick, and node holds are honored at tick granularity (a node advances on
// the first tick past its hold). Kept fine (1s) so the text-scaled spoken-line holds
// (nodeHoldMs) land close to their target + 1s buffer; the tick only re-evaluates, never skips.
const BROADCAST_TICK_MS = 1000;

// One-pass length (ms) of a theme, before it loops. A tracker song's natural end is
// its longest channel × the per-step duration (tempo → 16th notes, STEPS_PER_BEAT = 4,
// mirroring the client's makeSongPlayer). Recorded samples carry no server-side length,
// so they fall back to the standard 8 s music hold. Returns 0 when the name resolves to
// nothing (missing theme ⇒ caller uses the plain title-card hold).
function _themeDurationMs(name) {
  const song = getSongDefByName(name);
  if (song) {
    const channels = Array.isArray(song.channels) ? song.channels : [];
    const steps = channels.reduce((m, ch) => Math.max(m, Array.isArray(ch) ? ch.length : 0), 0);
    if (steps > 0) return Math.round(steps * (60 / (song.tempo || 120) / 4) * 1000);
  }
  if (getSampleDefByName(name)) return 8000;
  return 0;
}

// Canonical on-air hold (ms) for a content node, before tick-quantization. This is the
// single source of truth for how long each node type stays up, shared by the live walker
// (tickBroadcastGraph sets bb.waitUntil = nowMs + nodeHoldMs(node)) and the late-tune
// seeker (_seekGraph) — so a viewer tuning in mid-program lands where playback actually is.
// Nothing that puts a PICTURE on screen (title card, credits card, tech-diff slate)
// may hold for less than this. Matches the client's own card floor in tv.js.
const CARD_MIN_HOLD_MS = 2600;

const CROWD_EVENTS = new Set(['LAUGHTER', 'APPLAUSE', 'CHEERING', 'BOOING', 'GASPING', 'MURMURING']);
const UNSEEN_EVENTS = new Set(['COMMERCIAL_BREAK', 'DISSOLVE', 'RETURN_FROM_BREAK', 'FADE_IN']);
// What a spoken line holds past its own reading: the voice's head start (SIBYL's lead), the breath the
// set leaves between two lines (tv.js lineGap), and a little over, so a show's holds never run
// shorter than its voices and the set's queue never builds.
const LINE_AIR_MS = 550;
const _readMs = (text, who) => Math.max(1300, readSeconds(text, who) * 1000 + LINE_AIR_MS);

// `who` is the name the line airs under, since people talk at their own pace.
function nodeHoldMs(node, who = '') {
  const d = node.data || {};
  switch (node.type) {
    // the audience's laugh, and a fade or a hush: a beat, not a scene. A break, a dissolve or the picture
    // coming back draws nothing itself in either picture, so it's gone by the next tick.
    case 'event': {
      const ev = String(d.event_type || '').toUpperCase();
      return CROWD_EVENTS.has(ev) ? 2000 : UNSEEN_EVENTS.has(ev) ? 500 : 1500;
    }
    case 'npc_action': {
      const act = d.message || d.action || '';
      return act ? Math.max(1500, _readMs(`${who || ''} ${act}`)) : 0;
    }
    case 'music':
      if (d.holdMs != null) return d.holdMs;
      return (getSongDefByName(d.song) || getSampleDefByName(d.song)) ? 8000 : 5000;
    case 'title_card':
      // A title card carrying a theme holds for the theme's full length, so its intro
      // song plays out before the first spoken line drops (title-card / theme sync).
      if (d.theme) { const t = _themeDurationMs(d.theme); if (t > 0) return Math.max(CARD_MIN_HOLD_MS, t); }
      // Floored: a card is a picture that has to be READ. An authored duration of 0 (or a
      // fraction of a second) put the logo on screen and took it away in the same breath.
      return Math.max(CARD_MIN_HOLD_MS, (d.duration ?? 10) * 1000);
    // The script compiler writes a WAIT's length as `duration`, a graph built here as `seconds`. Only
    // `seconds` was read until 2026-12-27, so every WAIT 1 in a script was five seconds of nothing.
    case 'wait':
      return (d.seconds ?? d.duration ?? 5) * 1000;
    case 'credits':
    case 'tech_difficulties':
      return Math.max(CARD_MIN_HOLD_MS, (d.duration ?? 10) * 1000);
    case 'show_overlay':
    case 'overlay': {
      if (d.holdMs != null) return d.holdMs;
      const overlayType = d.overlayType || d.overlay_type
        || (node.type === 'overlay' && !d.graphic_id ? 'text_card' : 'lower_third');
      // The letterbox matte is a persistent layer, not a card: it holds no airtime at
      // all (duration_s 0) and stays up until something switches it off.
      const ms = (d.duration_s ?? (overlayType === 'text_card' ? 5 : 6)) * 1000;
      // A lower third is a caption over the picture. It stays up for its own duration and
      // the show carries on under it.
      return overlayType === 'lower_third' ? Math.min(ms, LOWER_THIRD_AIR_MS) : ms;
    }
    // the ticker crawls along the bottom while the show goes on over it
    case 'ticker':
      return TICKER_AIR_MS;
    // A script's CAM line names no room and takes no airtime: it goes up with whatever comes
    // next. A cut to a real room is a picture to read.
    case 'camera_cut':
      return d.zone_id ? 5000 : 0;
    default: {
      // A line holds for as long as the voice takes to say it (client/shared/read-time.js, fitted
      // to the voice itself) and LINE_AIR_MS. The set's own queue starts each line as the last one
      // ends, so a small miss either way is a breath more or less and never a word cut off.
      // Sports lines and the sports desk pass an explicit holdMs and keep it.
      //
      // Until 2026-12-27 this was 64 ms a character and 450, fitted to the slowest voice, and it
      // left 1.4 s of nothing after the average line.
      if (d.holdMs != null) return d.holdMs;
      const text = typeof d.text === 'string' ? d.text : '';
      if (!text) return 2000;
      if (d.style === 'ticker') return TICKER_AIR_MS;
      // "The camera pulls back." is the picture's to do: nobody reads it out or sees it written
      if (d.style === 'narration' && !d.vo && isCameraLine(text)) return 1300;
      if (d.style === 'verbatim') { const m = /^(.+?) says, "([\s\S]*)"$/.exec(text); if (m) return _readMs(m[2], m[1]); }
      return _readMs(text, d.style === 'narration' || d.style === 'ambient' ? '' : who);
    }
  }
}
const LOWER_THIRD_AIR_MS = 2000;
const TICKER_AIR_MS = 1500;
// The most a line nobody says is held for when every set on the channel has its 3-D picture up.
// The picture performs the line and doesn't read it out or caption it, so holding it for a
// reading was half a minute of a still room.
const STAGED_AIR_MS = 2400;
// The most any other beat with nobody speaking holds while every set is in 3-D (_quietMs). What the
// script gave a length of its own to (a card, an intermission, the credits, a text card) keeps it.
const QUIET_CARD_MS = 5000;     // a title card nobody timed, which is otherwise 10 s
const QUIET_ACT_CARD_MS = 4000; // ACT 1, and the plates before a film
const QUIET_MUSIC_MS = 3000;    // the song goes on playing under what comes next
const QUIET_WAIT_MS = 3000;
const QUIET_TICKER_MS = 500;    // it crawls under what comes next
const QUIET_CROWD_MS = 1000;    // a second reaction on top of the first
function _quietMs(node, ms) {
  const d = node.data || {};
  switch (node.type) {
    case 'title_card': return d.duration == null && !(d.theme && _themeDurationMs(d.theme) > 0) ? Math.min(ms, QUIET_CARD_MS) : ms;
    case 'tech_difficulties': return d.duration == null ? Math.min(ms, QUIET_CARD_MS) : ms;
    case 'music': return Math.min(ms, QUIET_MUSIC_MS);
    case 'wait': return Math.min(ms, QUIET_WAIT_MS);
    case 'ticker': return Math.min(ms, QUIET_TICKER_MS);
    case 'npc_action': return Math.min(ms, STAGED_AIR_MS);
    default: return ms;
  }
}
// The people a graph gives lines to, by the names they air under: who the 3-D picture can have do something.
const _casts = new WeakMap();
function _castOf(graph) {
  let names = _casts.get(graph);
  if (names) return names;
  names = new Set();
  for (const { type, data: d = {} } of Object.values(graph.nodes || {})) {
    if (type === 'npc_anchor') names.add(_anchorName(d));
    else if (type === 'say' && d.style === 'verbatim') names.add(/^(.+?) says, "/.exec(d.text || '')?.[1]);
  }
  names.delete(null); names.delete(undefined);
  _casts.set(graph, names);
  return names;
}
// How early a line is sent when it follows another. The tick only looks once a second, so a line
// sent on time arrives anything up to a second late, and the voice stops and waits for it. The
// set queues a line that comes early (tv.js appendMessage) and starts it as the last one ends.
const LINE_LEAD_MS = BROADCAST_TICK_MS;

// The name an anchor's lines air under.
const _anchorName = (d) => d?.display || world.npcs?.get(d?.npc_id)?.name || _anchorFallbackName(d?.npc_id) || null;
// A node's hold in the graph it's in. A game's own length is counted in whole ticks
// (assembleSportsGraph holdOf), so a game is walked in whole ticks too.
function _airMs(graph, node, who) {
  const ms = nodeHoldMs(node, who);
  return graph?._game ? Math.ceil(ms / BROADCAST_TICK_MS) * BROADCAST_TICK_MS : ms;
}
// Whether what follows `nodeId` on air is another ordinary line, past whatever takes no airtime.
function _nextIsLine(graph, nodeId) {
  for (let i = 0; i < 12 && nodeId; i++) {
    const node = graph.nodes[nodeId], d = node?.data || {};
    if (!node) return false;
    if (node.type === 'say') return d.holdMs == null && d.style !== 'ticker';
    if (!(node.type === 'staging' || node.type === 'npc_anchor' || (node.type === 'camera_cut' && !d.zone_id))) return false;
    nodeId = _resolveEdge(graph.edges || [], nodeId, 'next');
  }
  return false;
}

// Real-time length of ONE lap of an assembled graph, in seconds, measured with the same
// holds the live walker uses. This is what an acted-live show actually occupies on air —
// unlike _vineDuration, which bills every line a flat `interval` and walks `node.next` (a
// property a normalized graph no longer has). 0 when nothing in the graph holds airtime.
const _laps = new WeakMap();   // graph → { sec, at }: asked every tick, and a feature is a thousand nodes
function _graphLapSec(graph) {
  if (!graph?._start || !graph?.nodes) return 0;
  const kept = _laps.get(graph);
  if (kept && Date.now() - kept.at < 30_000) return kept.sec;
  const edges = graph.edges || [];
  const TIMED = new Set(['say', 'ticker', 'camera_cut', 'overlay', 'show_overlay', 'title_card',
    'event', 'npc_action', 'music', 'credits', 'tech_difficulties', 'wait']);
  let total = 0, nodeId = graph._start, who = null;
  const seen = new Set();
  while (nodeId && !seen.has(nodeId)) {
    seen.add(nodeId);
    const node = graph.nodes[nodeId];
    if (!node) break;
    if (node.type === 'npc_anchor') who = _anchorName(node.data);
    if (TIMED.has(node.type) && !(node.type === 'overlay' && node.data?.overlayType === 'letterbox')) total += _airMs(graph, node, who);
    nodeId = _resolveEdge(edges, nodeId, 'next');
  }
  _laps.set(graph, { sec: total / 1000, at: Date.now() });
  return total / 1000;
}

// Seek offset for an ACTED-LIVE show in a daily slot, in real seconds.
//
// A daily slot is authored on the IN-GAME clock (start_time is seconds since midnight), but an
// assembled show is a REAL-TIME performance: every node hold in it is real milliseconds. So the
// in-game seconds into the slot have to be divided back down by the time scale before they can
// be used as a seek offset, then wrapped onto one lap — a four-minute breakfast show replaying
// inside a two-hour block. Handing the seeker raw in-game seconds (as this did) ran it
// `timeScale` times too far and, because _seekGraph wraps implicitly, dropped viewers at an
// effectively arbitrary phase — most often the back third: two lines and the credits, over and
// over, on a show nobody had actually missed. The film branch has always guarded this (see
// filmRunElapsed); every other assembled mode was walking in the wrong currency.
function _actedSeekSec(graph, segElapsedGameSec) {
  const ts = getEnvironmentState()?.timeScale || 1;
  const real = Math.max(0, segElapsedGameSec) / (ts > 0 ? ts : 1);
  const lap = _graphLapSec(graph);
  return lap > 0 ? real % lap : real;
}

// Daily-slot counterpart to _loopFillOrNull, and the reason it has to exist: a daily
// slot carries no item.loop flag, because looping there is IMPLICIT — _actedSeekSec
// ends in `real % lap`. That modulo will happily start a pass that cannot finish
// before the slot ends, so a 12-minute bulletin in a 20-minute slot restarts at
// minute 12 and is guillotined mid-sentence at minute 20. Same policy as everywhere
// else instead: replay only whole passes, and give the remainder to the ad pool.
// Units are the trap — a daily slot's duration is in GAME seconds while a graph's lap
// is measured in REAL seconds, so the slot is divided down by timeScale before either
// is compared to the other.
// Returns { seek } to air the show at that offset, or { ad } to air a commercial
// instead (ad may be null when the pool is empty — dead air beats a truncated show).
function _dailyLoopFill(state, item, graph, segElapsedGameSec, nowMs) {
  const ts = getEnvironmentState()?.timeScale || 1;
  const scale = ts > 0 ? ts : 1;
  const real = Math.max(0, segElapsedGameSec) / scale;
  const lap = _graphLapSec(graph);
  if (!(lap > 0) || !(item.duration > 0)) return { seek: real };
  const passesAvailable = Math.max(1, Math.floor((item.duration / scale) / lap));
  const showWindow = passesAvailable * lap;
  const early = _overEarly(state, graph, showWindow - real, lap, item.duration / scale - real, nowMs);
  if (early == null && real < showWindow) return { seek: real % lap };
  // Park the graph so tomorrow's airing seeks cleanly from the top rather than
  // resuming mid-pass, and free the blackboard for the ad's own graph to use.
  _parkGraph(state, graph);
  state.currentProgramName = null;
  state.currentPlaybackMode = null;
  return { ad: _fillCommercialTail(early ?? real - showWindow, state.commercialBroadcasts || [], state, nowMs) };
}
function _parkGraph(state, graph) {
  const bb = state.graphBlackboard;
  if (!bb || bb.activeBroadcastId !== graph._broadcastId) return;
  bb.currentNode = null;
  bb.waitUntil = null;
  bb.activeBroadcastId = null;
}
// Seconds since a show finished its last pass ahead of the clock, or null while it's still on. The
// 3-D picture doesn't wait out a line nobody says (STAGED_AIR_MS), so a show watched there gets to
// its end early, and what's left of its time is too short for another pass. Without this it put its
// title card up again and was cut off a minute in.
function _overEarly(state, graph, leftSec, lapSec, slotLeftSec, nowMs) {
  const id = graph._broadcastId, over = state.passOver;
  if (over?.id === id && nowMs < over.until) return (nowMs - over.at) / 1000;
  const bb = state.graphBlackboard;
  const done = bb?.activeBroadcastId === id && bb.airedAny && !bb.currentNode && !bb.tangent && !(bb.waitUntil > nowMs);
  if (!done || leftSec <= 0 || leftSec > lapSec * 0.75) return null;
  state.passOver = { id, at: nowMs, until: nowMs + slotLeftSec * 1000 };
  return 0;
}

// Walk a VINE graph forward by segElapsedMs, setting bb.currentNode / bb.waitUntil
// so the channel appears mid-program when a viewer tunes in late.
function _seekGraph(graph, bb, segElapsedMs, nowMs) {
  const edges = graph.edges || [];
  let nodeId = graph._start;
  let remaining = segElapsedMs, who = null;
  bb.moods = null;
  bb.midway = false;

  // Node types that occupy on-air time (produce a message + a hold). Everything else
  // (start/condition/loop/anchor/random/set_flag/inject_news/break/clear_overlay) is
  // instantaneous during a walk.
  const CONTENT_TYPES = ['say', 'ticker', 'camera_cut', 'overlay', 'show_overlay', 'title_card',
    'event', 'npc_action', 'music', 'credits', 'tech_difficulties'];
  // Step budget scales with the graph: a feature-length film is thousands of nodes,
  // and a fixed 2000-step cap would strand a late viewer partway through the picture
  // instead of at the shot that's actually on.
  const maxSteps = Math.max(2000, Object.keys(graph.nodes || {}).length * 2);
  for (let step = 0; step < maxSteps && remaining > 0; step++) {
    if (!nodeId) {
      // Graph exhausted without a loop node — wrap back to _start (implicit looping)
      nodeId = graph._start;
    }
    const node = graph.nodes[nodeId];
    if (!node) break;
    if (node.type === 'wait') {
      // Wait produces no message; after it, playback advances to the next node.
      const waitMs = _airMs(graph, node, who);
      if (remaining >= waitMs) { remaining -= waitMs; nodeId = _resolveEdge(edges, nodeId, 'next'); }
      else { bb.waitUntil = nowMs + (waitMs - remaining); bb.currentNode = _resolveEdge(edges, nodeId, 'next'); return; }
    } else if (node.type === 'overlay' && (node.data?.overlayType === 'letterbox')) {
      // The matte is a persistent LAYER, not a card: it holds no airtime, so the seeker
      // would walk straight past it and a late viewer — which, for a 175-minute feature,
      // is nearly every viewer — would watch the picture unframed and ungraded. Record
      // the state as we pass it so the walker can raise it on the first tick.
      bb.pendingLetterbox = !!node.data?.on;
      nodeId = _resolveEdge(edges, nodeId, 'next');
    } else if (CONTENT_TYPES.includes(node.type)) {
      const holdMs = _airMs(graph, node, who);
      if (remaining >= holdMs) { remaining -= holdMs; nodeId = _resolveEdge(edges, nodeId, 'next'); }
      // (`midway`: this one is on now, so the walker puts it up at once. See tickBroadcastGraph.)
      else { bb.waitUntil = nowMs + (holdMs - remaining); bb.currentNode = nodeId; bb.midway = true; return; }
    } else if (node.type === 'loop') {
      nodeId = _resolveEdge(edges, nodeId, 'next') || graph._start;
    } else if (node.type === 'npc_anchor') {
      // Track speaker so early say nodes have the correct anchor after seeking
      bb.npcAnchor = who = _anchorName(node.data);
      bb.npcAnchorId = node.data?.npc_id || null;
      nodeId = _resolveEdge(edges, nodeId, 'next');
    } else if (node.type === 'staging') {
      // the moods set on the way here still hold, for the voices and for the faces stageFor sends
      if (node.data?.mood) _setMood(bb, node.data.npc_id || node.data.name, node.data.mood, node.data.i);
      // a film's beat: which one is on, and since when, if this is where the walk stops
      if (node.data?.cue) bb.reelCue = { bid: graph._broadcastId || null, id: node.data.cue, at: nowMs - remaining };
      nodeId = _resolveEdge(edges, nodeId, 'next');
    } else {
      nodeId = _resolveEdge(edges, nodeId, 'next'); // start/condition — no time cost
    }
  }
  bb.currentNode = nodeId || null;
}

// ── Live-text tokens for scripted broadcasts ─────────────────────────────────
// Scripted say/ticker/credits/title-card text may embed {tokens} that resolve at
// airtime from live world state — the "smart trick" that lets a fixed graph speak
// the actual clock, weekday, weather, and a per-airing viewer count. Unknown tokens
// are left verbatim, and any text with no '{' skips the whole pass (the common case),
// so this is free for the vast majority of lines. Mirrors the weather/sports
// assemblers' {token} idiom (wxLine/sportsLine), but for hand-authored graphs.
const _DOW_NAMES = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Live count of sets tuned to this channel right now (zone devices + tablet tuners).
function _liveWatchers(channelId) {
  let n = 0;
  for (const [zoneId, channelMap] of zoneTunings) {
    if (channelMap.has(channelId)) n += getZonePlayers(zoneId).length;
  }
  for (const chId of tabletTuners.values()) if (chId === channelId) n++;
  return n;
}

// Words for the time left until the 04:00 morning service ("1 hour and 13 minutes").
function _untilFour(minutes) {
  let d = 4 * 60 - (minutes ?? 0);
  if (d <= 0) d += 24 * 60;
  const h = Math.floor(d / 60), m = d % 60;
  const parts = [];
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  return parts.join(' and ') || 'no time at all';
}

// How many OTHER sets are tuned to this channel right now, excluding the set the
// spoken line is addressing — the "watching this with you" count.
function _otherViewers(channelId) {
  return Math.max(0, _liveWatchers(channelId) - 1);
}

function _scriptedTokens(channelId, state, bb) {
  const env = getEnvironmentState();
  return {
    clock:      env.time || '02:00',
    year:       /^\d{4}/.test(env.date || '') ? env.date.slice(0, 4) : '',   // the Tonight Show card's sign
    weekday:    _DOW_NAMES[env.dayOfWeek] || 'a night with no name',
    season:     String(env.season || '').replace(/_/g, ' '),
    weather:    String(env.currentWeatherType || env.weatherType || 'still').replace(/_/g, ' '),
    tempc:      Math.round(env.tempC ?? 0),
    viewers:    _otherViewers(channelId).toLocaleString('en-US'),
    watching:   _liveWatchers(channelId),
    until_four: _untilFour(env.minutes),
    // Game-show outcome tokens — who was in the studio, what they said, who took it.
    // Always strings, even off-round (a late tuner can land on a reveal line).
    ...gameshowTokens(channelId),
  };
}

function _subTokens(text, channelId, state, bb) {
  if (!text || text.indexOf('{') === -1) return text;
  const tok = _scriptedTokens(channelId, state, bb);
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in tok ? String(tok[k]) : m));
}

function tickBroadcastGraph(channelId, graph, state, nowMs, segElapsedSec = 0) {
  if (!state.graphBlackboard) return null;
  const bb = state.graphBlackboard;
  // ── WHERE THIS PROGRAMME IS BEING MADE ──────────────────────────────────────
  // Everything below used to read state.studioZoneId directly, which hard-wired the
  // idea that a channel has ONE room and every show it airs happens in it. A show
  // shot on location is the same programme in a different room, so it is one
  // substitution here rather than a second staging path: the cameras that matter,
  // the presence gate, the lines the acting layer puts in a room, the stand-by card
  // and the tangent co-hosts all follow the stage, because they all read this.
  //
  // Null location (which is almost everything) is the channel studio, so nothing
  // that already worked has to know the concept exists.
  const stageZoneId = graph._locationZone || state.studioZoneId;
  // A broadcast is "acted live" when it runs on a live channel OR the graph demands a
  // present host (weather forecasts set graph._requireHost). Such broadcasts are
  // presence-gated — the host NPC must be in the studio or the channel falls to
  // camera-idle → technical difficulties — and their lines are spoken in the studio.
  // An ad break is never performed: a commercial is film that rolls whatever the studio
  // floor is doing, so it must not be presence-gated or staged as spoken lines in-studio.
  const liveActed = !graph._adBreak && (state.channelType === 'live' || !!graph._requireHost);
  // Scripted daily-schedule content plays through with no host gating — unless the
  // graph explicitly requires a present host (weather), which is gated everywhere.
  const skipPresence = state.scheduleMode === 'daily' && !graph._requireHost;

  // Reset blackboard if a different broadcast is now active
  if (bb.activeBroadcastId !== graph._broadcastId) {
    bb.currentNode = null;
    bb.waitUntil = null;
    bb.npcAnchor = null;
    bb.npcAnchorId = null;
    bb.anchorPresent = true;
    bb.hostAbsent = false;
    bb.absentDetectedAt = null; bb.absentSpoke = false;
    bb.techDiffMode = false;
    // A fresh programme has aired nothing yet, so the delay card is back to
    // "has not yet arrived" until this one puts a frame out.
    bb.airedAny = false;
    // A digression belongs to the programme it derailed. The next show starts on
    // script even if the last one ended mid-sentence about somebody's ex-wife.
    bb.tangent = null;
    bb.tangentCooldownUntil = 0;
    bb.activeBroadcastId = graph._broadcastId;
    bb.breakSet = null;
    // Seek to mid-program position if tuning in partway through
    if (segElapsedSec > 0) {
      _seekGraph(graph, bb, segElapsedSec * 1000, nowMs);
      // Joined partway through a line or a card: it goes up now, from its top. It used to wait out what
      // was left of the hold with nothing on the screen and then start the same line over. A game waits,
      // because its plays land on the clock.
      if (!bb.midway || graph._game) return null;
      bb.waitUntil = null;
    }
  }

  // ── TRANSMISSION IS NOT PRESENCE ────────────────────────────────────────────
  //
  // Two different questions that used to share one gate. `skipPresence` says: do not
  // ask whether the cast are standing there. That is right for a scheduled programme,
  // because a daily slot is a promise the station has already made and a viewer should
  // not be shown a stand-by card because an actor is four tiles from the door.
  //
  // It was ALSO switching off a question that has nothing to do with the cast: is there
  // a camera in this room, and does its picture reach the gallery? A show can be
  // perfectly staffed and still be going out to nobody because somebody carried the
  // deck up the stairs.
  //
  // So the transmission check applies to every ACTED programme now, scheduled or not.
  // It wants a working camera in the room — a bolted-down unit, a camcorder, or a droid
  // that walked there — and, anywhere that is not the channel's own wired studio, a
  // portable mediadeck to get the signal home. Either missing is a transmission failure
  // and reads as one; both heal by themselves the moment the missing piece comes back.
  // That is what makes the kit a dependency somebody can interfere with rather than
  // set dressing standing in a basement.
  if (liveActed && stageZoneId) {
    const onAir = !!_camerasIn(stageZoneId).length && _uplinkOk(state, stageZoneId);
    if (!onAir) {
      bb.techDiffMode = true;
      bb.cameraBlackout = true;
      return _techDiffMessage(state, channelId, nowMs);
    }
    // Back up — lift the blackout we raised, never a tech-diff some other failure owns.
    if (bb.cameraBlackout) { bb.cameraBlackout = false; bb.techDiffMode = false; }
  }

  // Tech-diff / show-delay only apply to truly-live unscripted channels
  if (!skipPresence) {
    // This programme is on air right now and these people are in it — hold them on set
    // for as long as that stays true. See ON_AIR_CAST_HOLD_MS.
    if (liveActed) _stampOnAirCast(state, graph, nowMs);
    // Recover the instant the full cast is back on the studio floor.
    // The stage is no longer empty — start the show, even if it's short-handed.
    if (bb.hostAbsent && stageZoneId && _anyCastPresent(graph, stageZoneId)) {
      bb.hostAbsent = false;
      bb.absentDetectedAt = null; bb.absentSpoke = false;
      bb.techDiffMode = false;
    }
    // The stand-by delay card is a duration-0 overlay — it hangs on the client until
    // something takes it down, and nothing downstream in the graph does. So the tick
    // we stop holding it (the cast walked in), take it down explicitly, or the show
    // plays on underneath a PLEASE STAND BY card.
    if (bb.standbyCardUp && !bb.hostAbsent) {
      bb.standbyCardUp = false;
      return { overlay: null, key: `absent-delay-clear:${channelId}:${nowMs}`, style: 'overlay' };
    }
    if (bb.techDiffMode) {
      if (bb.npcAnchorId && stageZoneId) {
        const zone = getZone(stageZoneId);
        if (zone?.npcs?.has(bb.npcAnchorId)) {
          bb.techDiffMode = false;
          bb.hostAbsent = false;
          bb.absentDetectedAt = null; bb.absentSpoke = false;
        }
      }
    }
    if (bb.techDiffMode) {
      return _techDiffMessage(state, channelId, nowMs);
    }
    if (bb.hostAbsent) {
      // NO-SHOW POLICY. `absentDetectedAt` has been stamped since the presence gate was
      // written and never once read, which meant "please stand by" was an unbounded
      // promise: a cast member who was dead, jailed, or standing on the wrong side of a
      // path that doesn't exist held a duration-0 card over the channel for the entire
      // slot, and the only recovery was somebody physically walking in. A station does not
      // apologise for two hours. Once the grace expires the programme is abandoned and the
      // channel falls to its own stand-in slate (`fallback_messages` — the same slate a
      // transmitter fault raises, which is the honest read: the show is not coming).
      //
      // Handing over takes two ticks by construction: the stand-by card is an overlay with
      // duration 0, so it hangs on the client until something takes it down, and nothing
      // downstream does. Clear it first, slate second — otherwise the fallback text plays
      // underneath a PLEASE STAND BY the viewer can never get rid of.
      //
      // Recovery is unchanged and still automatic: the `_anyCastPresent` check at the top
      // of this block clears hostAbsent, techDiffMode and this timer the moment anyone
      // reaches the floor, so a cast member who turns up late still gets their show back.
      if (bb.absentDetectedAt && nowMs - bb.absentDetectedAt > NO_SHOW_GRACE_MS) {
        if (bb.standbyCardUp) {
          bb.standbyCardUp = false;
          return { overlay: null, key: `absent-giveup-clear:${channelId}:${nowMs}`, style: 'overlay' };
        }
        bb.techDiffMode = true;
        return _techDiffMessage(state, channelId, nowMs);
      }
      // A scheduled cast member hasn't reached the studio yet. Don't spam empty-studio
      // camera shots and don't drop to technical-difficulties (which reads as "signal
      // lost") — hold a clean, apologetic delay card naming who we're waiting on, and
      // keep holding it until they arrive. Re-sent on a 5s slot so late-tuners see it.
      bb.waitUntil = nowMs + 5000;
      bb.standbyCardUp = true;
      const missing = _absentCastNames(graph, stageZoneId);
      const who = missing.length ? _joinNames(missing) : (bb.npcAnchor || 'a cast member');
      const verb = missing.length > 1 ? 'have' : 'has';
      const slot = Math.floor(nowMs / 5000);
      // "HAS NOT YET ARRIVED" IS ONLY TRUE BEFORE THE SHOW STARTS. This card was
      // written for an empty stage at airtime and then reused for the cast walking
      // OFF mid-show, which is a different sentence: viewers watched Graham announce
      // John, watched the crowd applaud, and were then told nobody had turned up.
      // `bb.airedAny` is set the first time a frame actually goes out, so the card
      // can say the true thing in both cases.
      const text = bb.airedAny
        ? `PLEASE STAND BY\n\nWe have lost the studio floor: ${who} ${verb} left the set.\n\nWe apologise for the interruption and hope to resume shortly.`
        : `PLEASE STAND BY\n\nTonight's programme is delayed: ${who} ${verb} not yet arrived in the studio.\n\nWe apologise for the inconvenience and thank you for your patience.`;
      return {
        style: 'overlay',
        key: `absent-delay:${channelId}:${slot}`,
        overlay: { overlayType: 'text_card', text, duration: 0 },
      };
    }
  }

  // A matte the seeker walked past on the way in — raise it before anything else, so a
  // viewer who joined mid-picture is framed the same as one who watched from the top.
  if (bb.pendingLetterbox !== undefined) {
    const on = bb.pendingLetterbox;
    bb.pendingLetterbox = undefined;
    return {
      overlay: { overlayType: 'letterbox', on, text: '', duration: 0 },
      key: `letterbox:${channelId}:${on}:${nowMs}`, style: 'overlay', free: true,
    };
  }

  const due = bb.waitUntil;
  if (due && nowMs < due - (bb.lineNext ? LINE_LEAD_MS : 0)) return null;
  bb.waitUntil = null;
  bb.lineNext = false;
  // The next hold runs from when this beat was DUE, not from the tick that got to it, so what a tick
  // is late by comes off the next hold instead of adding up to half a second of nothing on every beat.
  // After a real gap (nobody watching, a stall) it starts from now.
  let from = due && Math.abs(nowMs - due) < 2 * BROADCAST_TICK_MS ? due : nowMs;

  // ── A tangent in progress outranks the script ───────────────────────────────
  // Drained a beat per tick BEFORE the graph is read, so the running order simply
  // waits: `bb.currentNode` is already pointing at the next scripted node and is
  // not touched here. That is the whole reason a tangent needs no branch in the
  // graph and works on every acted programme ever written, including the ones
  // authored years before this existed.
  if (bb.tangent) {
    const t = bb.tangent;
    const host = world.npcs?.get(t.hostId);
    const beat = t.beats[t.i];
    const hostGone = !host || (liveActed && !skipPresence && bb.anchorPresent === false);
    // Nobody finishes a digression they have walked out on, or passed out during.
    if (!beat || hostGone || _actorImpairment(t.hostId).out) {
      bb.tangent = null;
      bb.tangentCooldownUntil = nowMs + TANGENT_COOLDOWN_MS;
    } else {
      t.i++;
      const speaker = beat.who === 'cohost' ? world.npcs?.get(t.cohostId) : host;
      // Each speaker is degraded by their OWN condition: the producer hauling him
      // back reads clean while the host slurs, unless the producer has had a drink
      // too, in which case this is a different and much worse show.
      const sImp = _actorImpairment(speaker?.id);
      const text = sImp.out ? null
        : _garbleLine(beat.text, sImp.level, sImp.state, speaker, { noDerail: true });
      // On air he is whoever the programme bills him as; PRODUCER is a stage name,
      // and the man himself is an ordinary named NPC the moment he leaves the floor.
      const billing = (speaker && (_anchorDisplayFor(graph, speaker.id) || speaker.name)) || null;
      if (text && speaker) {
        bb.airedAny = true;
        bb.shotHeld = bb.waited = false;
        const holdMs = _readMs(text, billing);
        bb.waitUntil = from + holdMs;
        bb.lineNext = true;
        if (stageZoneId) {
          _stageLine(stageZoneId, `<span style="color:var(--yellow)">${billing} says, "${text}"</span>`);
        }
        const wrapped = `${billing} says, "${text}"`;
        return {
          text: wrapped, key: `tangent:${channelId}:${t.hostId}:${t.i}:${nowMs}`,
          style: 'raw', duration: holdMs / 1000,
          speech: true, speechText: wrapped, ...(speaker.sex ? { sex: speaker.sex } : {}),
        };
      }
      // A beat with no one to say it is skipped rather than aired as narration.
      bb.waitUntil = nowMs + 800;
      return null;
    }
  }

  // Whether nobody is reading what nobody says, so the show doesn't stop for it. `bb.shotHeld` is that the set
  // has been held on with nobody speaking since the last line or card: the 3-D picture has nothing to do with a
  // line that names nobody on it but hold the shot, and it holds one shot once, however many of them there are.
  // `bb.waited` is the same for the script's pauses.
  const in3d = !graph._game && _allIn3d(channelId);
  const airMs = (node) => { const ms = _airMs(graph, node, bb.npcAnchor); return in3d && node.data?.holdMs == null ? _quietMs(node, ms) : ms; };

  const nodes = graph.nodes;
  const edges = graph.edges || [];
  let nodeId = bb.currentNode || graph._start;
  bb.currentNode = null;

  let steps = 0;
  while (nodeId && steps++ < 50) {
    const node = nodes[nodeId];
    if (!node) break;

    try { switch (node.type) {
      case 'start':
        bb.moods = null;   // a show that comes round again starts with everybody as they are
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;

      case 'say': {
        let raw = _subTokens(node.data?.text || '', channelId, state, bb);
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        const holdFor = (text) => _airMs(graph, text === node.data?.text ? node : { ...node, data: { ...node.data, text } }, bb.npcAnchor);
        let holdMs_say = holdFor(raw);
        bb.waitUntil = from + holdMs_say;
        // Room authority: a line belongs to whoever is standing there to say it. If
        // this anchor has walked off set mid-show, the line is not deferred and not
        // covered for — it simply never happens. Dead air, and the show moves on.
        if (liveActed && !skipPresence && bb.npcAnchorId && bb.anchorPresent === false
            && node.data?.style !== 'narration' && node.data?.style !== 'ambient') {
          bb.waitUntil = nowMs + 1200;
          nodeId = bb.currentNode; bb.currentNode = null;
          break;
        }
        // Every line is attempted live; the actor's condition decides what lands.
        if (liveActed && bb.npcAnchorId) {
          const imp = _actorImpairment(bb.npcAnchorId);
          if (imp.out) {
            // Nothing to broadcast — but the studio sees exactly why.
            _stageLine(stageZoneId, `<span style="color:var(--text-dim);font-style:italic">${bb.npcAnchor || 'The host'} ${_collapseLine(imp.state, world.npcs?.get(bb.npcAnchorId))}</span>`);
            bb.waitUntil = nowMs + 2500;
            nodeId = bb.currentNode; bb.currentNode = null;
            break;
          }
          raw = _garbleLine(raw, imp.level, imp.state, world.npcs?.get(bb.npcAnchorId));
          // The line still goes out; the thread goes AFTER it. Rolled here rather
          // than at the top of the tick so a tangent always hangs off something
          // that was actually being said — a digression from nothing is just a
          // monologue.
          _maybeStartTangent(bb, graph, state, imp, nowMs);
          holdMs_say = holdFor(raw);
        }
        bb.airedAny = true;   // something has now gone out; see the delay card
        // A line that moves its speaker first (the talk show's host to the star for the monologue).
        const bk = node.data?.blocking, bkWho = bk?.npc || bb.npcAnchorId;
        const blocking = bk && bkWho ? _block(bb, stageZoneId, bkWho, bk.to || bk) : null;
        const key_say = `graph:${channelId}:${nodeId}:${nowMs}`;
        const style_say = node.data?.style || 'raw';
        const isNarration = style_say === 'narration';
        const isAmbient   = style_say === 'ambient';
        // 'verbatim' — a pre-rendered line that already carries its own speaker
        // (e.g. a surveillance microreel frame, `Bob says, "…"`). It airs exactly
        // as captured (never re-wrapped by an anchor) but still leaks to bystanders
        // as [TV] speech, just like genuine dialogue on air.
        const isVerbatim  = style_say === 'verbatim';
        if (liveActed && stageZoneId) {
          if (isNarration) {
            // Unseen announcer — no one is on stage saying this, so it comes over
            // the studio speakers (a NARRATOR:/ANNOUNCER: line, or a SHOT block).
            _stageLine(stageZoneId, `<span style="color:var(--yellow)">The studio speakers announce, "${raw}"</span>`);
          } else if (!isAmbient && bb.npcAnchor) {
            _stageLine(stageZoneId, `<span style="color:var(--yellow)">${bb.npcAnchor} says, "${raw}"</span>`);
          } else if (isAmbient) {
            _stageLine(stageZoneId, `<span style="color:var(--text-dim);font-style:italic">${raw}</span>`);
          }
        }
        const text_say = style_say === 'ticker'
          ? `>> ${bb.npcAnchor ? `${bb.npcAnchor}: ` : ''}${raw} <<`
          : (!isVerbatim && !isNarration && !isAmbient && bb.npcAnchor ? `${bb.npcAnchor} says, "${raw}"` : raw);
        // Verbatim lines (microreel dialogue) leak as speech without needing an anchor.
        const isSpeech = (!isNarration && !isAmbient && style_say !== 'ticker' && !!bb.npcAnchor) || isVerbatim;
        // a line nobody says is the 3-D picture's to perform, not to wait out
        // A voice-over (a script's NARRATOR: line, `vo`) is read out in both pictures, so it's talk like any other.
        const isVo = isNarration && !!node.data?.vo;
        if (isSpeech || isVo) bb.shotHeld = bb.waited = false;
        else if (in3d && node.data?.holdMs == null && style_say !== 'ticker') {
          const cast = _castOf(graph);
          // (the walk has a limit of nodes a tick, so a very long run still airs one now and then)
          if (bb.shotHeld && cast.size && steps < 40 && !isCameraLine(raw) && !speakerOf(raw, cast)) {
            bb.waitUntil = null;
            nodeId = bb.currentNode; bb.currentNode = null;
            break;
          }
          holdMs_say = Math.min(holdMs_say, STAGED_AIR_MS);
          bb.shotHeld = true;
        }
        bb.waitUntil = from + holdMs_say;
        bb.lineNext = !!bb.tangent || !!graph._reel || (node.data?.holdMs == null && _nextIsLine(graph, bb.currentNode));
        const nd_say = node.data || {}, own = nd_say.excite || nd_say.voice || nd_say.lex || nd_say.gameday || nd_say.call;
        const mood_say = nd_say.mood ? { m: nd_say.mood, i: nd_say.moodI } : isSpeech && !isVerbatim && !own ? _lineMood(bb, raw) : null;
        // whose line it is: the name written on it (a film's, a desk's), or the anchor's
        const saidBy = /^(.+?) says, "/.exec(text_say)?.[1] || '', sex_say = saidBy ? _sexOnAir(graph, saidBy === bb.npcAnchor ? bb.npcAnchorId : null, saidBy) : '';
        return { text: text_say, key: key_say, style: isAmbient ? 'ambient' : 'raw', duration: holdMs_say / 1000, ...(isSpeech ? { speech: true, speechText: text_say } : {}), ...(isVo ? { vo: true } : {}), ...(sex_say ? { sex: sex_say } : {}), ...(node.data?.scorebug ? { scorebug: node.data.scorebug } : {}), ...(node.data?.graphic ? { graphic: wxGraphicOnAir(node.data.graphic, state) } : blocking ? { graphic: blocking } : {}), ...(node.data?.gameday ? { gameday: gamedayOnAir(node.data.gameday, graph) } : {}), ...(node.data?.excite ? { excite: node.data.excite } : {}), ...(mood_say ? { mood: mood_say.m, ...(mood_say.i != null ? { moodI: mood_say.i } : {}) } : {}), ...(node.data?.crowd ? { crowd: true } : {}), ...(node.data?.lex ? { lex: node.data.lex } : {}), ...(node.data?.voice ? { voice: node.data.voice } : {}), ...(node.data?.speaker ? { speaker: node.data.speaker } : {}), ...(node.data?.play ? { play: node.data.play } : {}), ...(node.data?.call ? { call: true } : {}), ...sayMusic(node) };
      }

      case 'music': {
        const songName = node.data?.song || '';
        const text = node.data?.text || '';
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        const songDef = getSongDefByName(songName);
        // A theme may name a recorded sample (audio_samples) instead of a tracker
        // song — play it once as a one-shot sting rather than a looping tracker bed.
        const sampleDef = songDef ? null : getSampleDefByName(songName);
        const key_music = `music:${channelId}:${nodeId}:${nowMs}`;
        if (songDef || sampleDef) {
          bb.waitUntil = from + airMs(node);
          if (graph._reel) bb.lineNext = from > nowMs;
          const audioMsg = songDef ? { type: 'audio_music', def: songDef } : { type: 'audio_sample', def: sampleDef };
          if (liveActed && stageZoneId) {
            sendToZone(stageZoneId, audioMsg);
          }
          return { text, song: songDef || null, sample: sampleDef || null, key: key_music, style: 'music', ...(graph._reel ? { free: true } : {}) };
        }
        logBroadcast(channelId, 'info', `Song '${songName}' not found — ${text ? 'showing cue text' : 'skipped'}`, nodeId);
        // (words for a tune there isn't are a line nobody says)
        if (!text || (in3d && bb.shotHeld && steps < 40)) { nodeId = bb.currentNode; bb.currentNode = null; bb.waitUntil = null; break; }
        bb.waitUntil = from + Math.min(airMs(node), in3d ? STAGED_AIR_MS : Infinity);
        bb.shotHeld = true;
        return { text, key: key_music, style: 'raw' };
      }

      case 'npc_action': {
        const emote = node.data?.message || node.data?.action || '';
        if (!emote) { nodeId = _resolveEdge(edges, nodeId, 'next'); break; }
        // Nobody there to do it — the beat doesn't happen (see `say`).
        if (liveActed && !skipPresence && bb.npcAnchorId && bb.anchorPresent === false) {
          nodeId = _resolveEdge(edges, nodeId, 'next');
          break;
        }
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from + airMs(node);
        bb.shotHeld = true;
        const key_act = `action:${channelId}:${nodeId}:${nowMs}`;
        const emoteText = bb.npcAnchor ? `${bb.npcAnchor} ${emote}` : emote;
        const felt = bb.npcAnchor ? moodOfLine(emote) : null;
        if (felt) _moodsOf(bb).next[bb.npcAnchorId || bb.npcAnchor] = felt;
        if (state.channelType === 'live' && stageZoneId) {
          _stageLine(stageZoneId, `<span style="color:var(--text-dim);font-style:italic">${emoteText}</span>`);
        }
        return { text: emoteText, key: key_act, style: 'raw' };
      }

      case 'ticker': {
        if (bb.hostAbsent) { nodeId = _resolveEdge(edges, nodeId, 'next'); break; }
        const text = `>> ${_subTokens(node.data?.text || '', channelId, state, bb)} <<`;
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from + airMs(node);
        return { text, key: `ticker:${channelId}:${nodeId}`, style: 'ticker' };
      }

      case 'npc_anchor': {
        const npcId = node.data?.npc_id;
        bb.npcAnchor = _anchorName(node.data);
        bb.npcAnchorId = npcId || null;
        // Presence check — for live channels and any host-required graph (weather).
        // Two different failures, two different outcomes: nobody at all on the studio
        // floor is a show that can't start (stand-by card); this particular actor
        // missing while the rest are working is just a hole in the programme, and the
        // show carries on around them.
        if (!skipPresence && npcId && liveActed && stageZoneId) {
          const zone = getZone(stageZoneId);
          bb.anchorPresent = !!zone?.npcs?.has(npcId);
          if (bb.anchorPresent) {
            bb.hostAbsent = false;
          } else if (!bb.hostAbsent && !_anyCastPresent(graph, stageZoneId)) {
            bb.hostAbsent = true;
            bb.absentDetectedAt = nowMs;
          } else if (!bb.anchorPresent) {
            // The stage is not empty — this one actor is missing and the rest are
            // standing there waiting for them. That is the case worth a reaction:
            // an empty stage has nobody in it to react.
            _absentReaction(graph, stageZoneId, bb);
          }
        } else {
          bb.anchorPresent = true;
        }
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      case 'inject_news': {
        const cat = node.data?.category;
        const q = newsQueue.get(channelId) || [];
        const idx = cat ? q.findIndex(i => i.category === cat) : 0;
        let text = node.data?.fallback_text || null;
        if (idx >= 0) {
          text = q[idx].text;
          q.splice(idx, 1);
          newsQueue.set(channelId, q);
        }
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        if (text) return { text, key: `inject:${channelId}:${nowMs}`, style: 'raw' };
        nodeId = bb.currentNode; // no item — skip
        break;
      }

      // A script's MARK, MOOD or ANIM line (bsm-format.md): where somebody stands, the face they keep and an
      // act played by name. Only a 3-D stage has bodies to move, so it goes to the sets as a `staging` overlay
      // (sequence-player.js liveStaging) and the text picture ignores it.
      case 'staging': {
        const d = node.data || {};
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        // A film's beat (film-reel.js reelGraph). The tick comes once a second and a cut can't wait for one, so it goes
        // out early with how long until it's due (`wait`), and the set makes the cut on time (tv.js takeOverlay).
        if (d.cue) {
          // (the first shot after a card is held for its cue, so its time runs from when that goes, or it's cut short)
          if (d.gate && from < nowMs && nowMs - from < 2500) from = nowMs;
          bb.reelCue = { bid: bb.activeBroadcastId || null, id: d.cue, at: from };
          bb.waitUntil = from; bb.lineNext = true; bb.shotHeld = bb.waited = false;
          return { style: 'overlay', free: true, overlay: { overlayType: 'staging', cue: d.cue, ...(from > nowMs ? { wait: from - nowMs } : {}) }, key: `reel:${channelId}:${nodeId}:${nowMs}` };
        }
        // (and its moods are only for the voices: the faces are in the reel)
        if (graph._reel) { if (d.mood) _setMood(bb, d.npc_id || d.name, d.mood, d.i); nodeId = bb.currentNode; bb.currentNode = null; break; }
        // SCENE / PROP / STRIKE dress the stage (client/shared/stage-dress.js): kept for the broadcast on
        // air, so stageFor sends a late viewer the stage as it's dressed now, and sent to the sets as it airs
        // SCREEN: what a booth's screens show, kept the same way so a late viewer sees them as they are now
        if (d.screens) {
          const bid = bb.activeBroadcastId || null;
          bb.screens = { bid, screens: { ...(bb.screens?.bid === bid ? bb.screens.screens : {}), ...d.screens } };
          bb.waitUntil = from; bb.lineNext = from > nowMs;
          return { style: 'overlay', free: true, overlay: { overlayType: 'staging', screens: d.screens }, key: `scr:${channelId}:${nodeId}:${nowMs}` };
        }
        if (d.scene || d.prop || d.strike) {
          const bid = bb.activeBroadcastId || null;
          bb.dress = { bid, dress: applyDress(bb.dress?.bid === bid ? bb.dress.dress : {}, { scene: d.scene, time: d.time, weather: d.weather, prop: d.prop, strike: d.strike }) };
          bb.waitUntil = from; bb.lineNext = from > nowMs;
          const change = { ...(d.scene ? { scene: d.scene, time: d.time || '', weather: d.weather || '' } : {}), ...(d.prop ? { prop: d.prop } : {}), ...(d.strike ? { strike: d.strike } : {}) };
          return { style: 'overlay', free: true, overlay: { overlayType: 'staging', dress: change }, key: `drs:${channelId}:${nodeId}:${nowMs}` };
        }
        // a film's people are its cast, by name, with no NPC behind them (bsm-format.md, Films)
        const name = d.name || world.npcs.get(d.npc_id)?.name || '';
        if (!name || !(d.mark || d.mood || d.anim)) { nodeId = bb.currentNode; bb.currentNode = null; break; }
        if (d.mood) _setMood(bb, d.npc_id || name, d.mood, d.i);
        bb.waitUntil = from; bb.lineNext = from > nowMs;
        // the show's own two places are the talk show's blocking, kept so a late viewer is seated to match
        const to = String(d.mark || '').toLowerCase();
        if (to === 'standup' || to === 'seat') {
          return { style: 'overlay', free: true, overlay: _block(bb, stageZoneId, d.npc_id, to), key: `blk:${channelId}:${nodeId}:${nowMs}` };
        }
        const overlay = { overlayType: 'staging', name, ...(d.mark ? { mark: d.mark } : {}), ...(d.mood ? { mood: d.mood, ...(d.i != null ? { i: d.i } : {}) } : {}), ...(d.anim ? { anim: d.anim } : {}) };
        return { style: 'overlay', free: true, overlay, key: `stg:${channelId}:${nodeId}:${nowMs}` };
      }

      case 'camera_cut': {
        const zoneId = node.data?.zone_id;
        const label = node.data?.label || zoneId;
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        // A script's CAM line names no room ("CAM — 2 — SNAP_TIGHT on Neil"): there's no unit to fire, so it
        // goes to the sets as a direction, and a 3-D stage cuts to it (tv-stage.js). The text picture ignores it.
        if (!zoneId) {
          if (!label) { nodeId = bb.currentNode; bb.currentNode = null; break; }
          bb.waitUntil = from; bb.lineNext = from > nowMs;
          return { style: 'overlay', free: true, overlay: { overlayType: 'direction', label }, key: `dir:${channelId}:${nodeId}:${nowMs}` };
        }
        // A camera direction is executed by a physical unit or not at all. Pick a
        // working camera actually registered in the target zone; with none there,
        // the shot has no source. Losing the studio's own feed is a transmission
        // failure (tech difficulties); losing a remote feed just kills that cut.
        // Before asking what can shoot this, send something that can. A fixed unit
        // cannot move and will not be asked to; a droid is the direction made physical.
        if (zoneId && liveActed) _dispatchDroid(zoneId, stageZoneId, label, state);
        const cam = zoneId ? _pickCamera(zoneId, state) : null;
        if (!cam) {
          if (zoneId === stageZoneId && !skipPresence) {
            bb.techDiffMode = true;
            return _techDiffMessage(state, channelId, nowMs);
          }
          nodeId = bb.currentNode; bb.currentNode = null;
          break;
        }
        const snap = buildCameraSnapshot(zoneId);
        if (!snap) { nodeId = bb.currentNode; bb.currentNode = null; break; }
        bb.waitUntil = from + _airMs(graph, node, bb.npcAnchor);
        // Act the cut out where it physically happens: the crew on the studio floor
        // see the unit take the shot, and anyone standing in a remote zone being cut
        // to sees the lens find them.
        if (liveActed) {
          // A droid does what it was told, in words: the script says SNAP_TIGHT and
          // the thing in the room snaps tight. A fixed unit keeps the old line, because
          // a camera bolted to a wall does not perform.
          const order = _shotOrder(label);
          const actor = cam.droid ? (world.npcs?.get(String(cam.id).slice(6))?.name || cam.label) : cam.label;
          _stageLine(stageZoneId, cam.droid && order.verb
            ? `<span style="color:var(--text-dim);font-style:italic">${actor} takes the ${order.verb}; its tally light blinks red.</span>`
            : `<span style="color:var(--text-dim);font-style:italic">${cam.label} swings around and takes ${zoneId === stageZoneId ? label : `the feed from ${label}`}; its tally light blinks red.</span>`);
          if (zoneId !== stageZoneId) _stageLine(zoneId, `<span style="color:var(--text-dim);font-style:italic">A camera in the corner pivots to face the room. Its tally light comes on.</span>`);
        }
        return { text: `[${cam.label}: ${label}] ${snap}`, key: `cam:${channelId}:${zoneId}:${nowMs}`, style: 'raw' };
      }

      case 'break': {
        // Natural interruption point — drain queued item if available
        const q = newsQueue.get(channelId) || [];
        if (q.length) {
          const item = q.shift();
          newsQueue.set(channelId, q);
          bb.currentNode = _resolveEdge(edges, nodeId, 'next');
          return { text: item.text, key: `break:${channelId}:${item.ts}`, style: 'raw' };
        }
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      case 'condition': {
        const result = _evalBroadcastCondition(node, channelId, nowMs);
        nodeId = _resolveEdge(edges, nodeId, result ? 'ifTrue' : 'ifFalse');
        break;
      }

      case 'wait': {
        // one pause to a quiet stretch: the rest were there to space out narration the 3-D picture doesn't read
        if (!(in3d && bb.waited && node.data?.holdMs == null)) from += airMs(node);
        bb.waited = true;
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        if (graph._reel) bb.lineNext = true;   // (its next cut goes out ahead)
        if (from > nowMs && !(graph._reel && from - nowMs <= LINE_LEAD_MS)) { bb.waitUntil = from; return null; }
        // already over, counting from when it was due: on with the show, or the tick reads as dead air
        nodeId = bb.currentNode; bb.currentNode = null;
        break;
      }

      case 'loop':
        nodeId = _resolveEdge(edges, nodeId, 'next') || graph._start;
        break;

      case 'random': {
        const branches = node.data?.branches || [];
        if (!branches.length) { nodeId = null; break; }
        const total = branches.reduce((s, b) => s + (b.weight ?? 1), 0);
        let roll = Math.random() * total;
        let chosen = 0;
        for (let i = 0; i < branches.length; i++) {
          roll -= branches[i].weight ?? 1;
          if (roll <= 0) { chosen = i; break; }
        }
        nodeId = _resolveEdge(edges, nodeId, `branch_${chosen}`);
        break;
      }

      case 'set_flag': {
        const { flag, value } = node.data || {};
        // Route through setFlag so the write-through world-flag cache stays in
        // sync; fire-and-forget because the graph walker is synchronous.
        if (flag) setFlag('world', flag, value)
          .then(() => emit('flag.set', { scope: 'world', flag, value: value == null ? 'true' : String(value) }))
          .catch(() => {});
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      // ── Game-show round control ─────────────────────────────────────────────
      // Both are INSTANTANEOUS side-effect nodes (like set_flag), not holds: the guess
      // window is the host's own patter between them, so there's never dead air waiting
      // on a timer. _seekGraph walks straight past them without firing, which is exactly
      // right — a late tuner must not open or resolve a round they weren't present for.
      case 'gameshow_round': {
        gameshowOpenRound(channelId, node, stageZoneId);
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      case 'gameshow_reveal': {
        gameshowResolveRound(channelId);
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      // The episode is over. The block it airs in is longer than the show, so the walker
      // is about to wrap to _start and play it again — this bumps the pass counter so what
      // it wraps to is a NEW deal, rather than tonight's answers handed out a second time.
      case 'gameshow_endpass': {
        gameshowEndPass(channelId);
        nodeId = _resolveEdge(edges, nodeId, 'next');
        break;
      }

      case 'title_card': {
        const gid = node.data?.graphic_id;
        const graphic = gid ? graphicsCache.get(gid) : null;
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from + airMs(node);
        if (graphic && (graphic.content || '').trim()) {
          bb.shotHeld = bb.waited = false;
          const cardContent = _subTokens(graphic.content, channelId, state, bb);
          const caption = node.data?.caption ? `\n${_subTokens(node.data.caption, channelId, state, bb)}` : '';
          // A theme rides the card: the intro song starts the moment the card appears,
          // and the card holds for the theme's length (see nodeHoldMs) so no spoken line
          // drops until it ends. song/sample defs ride the result for broadcastTick to play.
          const themeName = node.data?.theme;
          const themeSong = themeName ? getSongDefByName(themeName) : null;
          const themeSample = themeSong ? null : (themeName ? getSampleDefByName(themeName) : null);
          // A theme is played ONCE (`songOnce`): it's the card's sting, and the card ends
          // when it does. A song otherwise loops until the set goes off, so every theme
          // used to carry on round and round under the anchor for the rest of the show.
          if ((themeSong || themeSample) && liveActed && stageZoneId) {
            sendToZone(stageZoneId, themeSong ? { type: 'audio_music', def: themeSong, once: true } : { type: 'audio_sample', def: themeSample });
          }
          // a card that opens an advert puts the 3-D stage on the advert's set
          const adSet = breakSetFor(graphicsCache, gid);
          if (adSet) bb.breakSet = { bid: bb.activeBroadcastId, id: adSet };
          const swapTo = adSet ? _stageSwap(channelId, state) : null;
          // a game's open tells the set which sport follows, so its 3-D view compiles its shaders while
          // the theme plays (tv.js, the `warm` overlay); it draws nothing
          const warm = !swapTo && node.data?.warm ? { overlayType: 'warm', sport: node.data.warm } : null;
          return { text: cardContent + caption, key: `graphic:${channelId}:${gid}:${nowMs}`, style: graphicStyle(graphic), ...(swapTo ? { graphic: swapTo } : warm ? { graphic: warm } : {}), ...(themeSong ? { song: themeSong, songOnce: true } : {}), ...(themeSample ? { sample: themeSample } : {}) };
        }
        // Graphic missing or empty — log it and skip straight to the next card this
        // tick (no dead 5s hold on a card that can't render).
        // A MISS is usually a STALE CACHE, not a missing row: graphicsCache is only refilled at
        // boot and by the graphics CRUD routes, so a card authored in git and loaded with
        // `content:import` against a running server is invisible until a restart (which is how a
        // perfectly good title card silently never shows). Kick an async refill — the walker is
        // synchronous so this card is still skipped, but the next airing finds it.
        if (gid && !graphic) loadGraphicsCache().catch(() => {});
        logBroadcast(channelId, 'warn', `Title-card graphic '${gid || '(none)'}' ${graphic ? 'is empty' : 'not found'} — skipped to next card`, nodeId);
        nodeId = bb.currentNode;
        bb.waitUntil = null;
        break;
      }

      case 'credits': {
        const creditsText = _subTokens(node.data?.text || '', channelId, state, bb);
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from + airMs(node);
        bb.shotHeld = bb.waited = false;
        return { text: creditsText, key: `credits:${channelId}:${nodeId}:${nowMs}`, style: 'credits', duration: node.data?.duration ?? null };
      }

      case 'show_overlay':
      case 'overlay': {
        const overlayType = node.data?.overlayType || node.data?.overlay_type
          || (node.type === 'overlay' && !node.data?.graphic_id ? 'text_card' : 'lower_third');
        const overlay = {
          overlayType,
          text: node.data?.text || '',
          subtext: node.data?.subtext || '',
          duration: node.data?.duration_s ?? (overlayType === 'text_card' ? 5 : 6),
          clearScreen: overlayType === 'text_card' || overlayType === 'act_card' || overlayType === 'intermission',
          // Film layers carry their own switch: `on` for the persistent letterbox
          // matte, `fade` for the direction of an optical transition.
          ...(node.data?.on !== undefined ? { on: !!node.data.on } : {}),
          ...(node.data?.fade ? { fade: node.data.fade } : {}),
        };
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        let overlayMs = _airMs(graph, node, bb.npcAnchor);
        if (in3d && overlayType === 'act_card') { overlayMs = Math.min(overlayMs, QUIET_ACT_CARD_MS); overlay.duration = Math.min(overlay.duration, overlayMs / 1000); }
        if (overlay.clearScreen) bb.shotHeld = bb.waited = false;
        // a film's SLUG is a lower third: when it names another backlot set, the 3-D stage moves there with it
        // A film that dresses its own stage (SCENE lines) stays on the volume stage: its SLUGs are captions only.
        if (overlayType === 'lower_third' && overlay.text && !graph._reel && _itemOnAir(state)?.playback_mode === 'film' && !_dressesStage(graph)) {
          const sid = sceneSetFor(graphicsCache, { broadcast: bb.activeBroadcastId, slug: `${overlay.text} | ${overlay.subtext}` });
          if (sid && !(bb.sceneSet && bb.sceneSet.bid === bb.activeBroadcastId && bb.sceneSet.id === sid)) {
            bb.sceneSet = { bid: bb.activeBroadcastId, id: sid };
            const swap = _stageSwap(channelId, state);
            if (swap?.set) overlay.stage = swap;
          }
        }
        // In 3-D a caption goes up with what follows it. One that moves the show to another set gets a moment there.
        if (overlay.stage) bb.shotHeld = bb.waited = false;
        else if (in3d && overlayType === 'lower_third' && node.data?.holdMs == null) overlayMs = 0;
        bb.waitUntil = from + overlayMs;
        // a layer that holds no airtime (the matte) goes up with whatever follows it
        const free = overlayMs <= 0 && !overlay.clearScreen;
        if (free) bb.lineNext = from > nowMs;
        return { overlay, key: `overlay:${channelId}:${nodeId}:${nowMs}`, style: 'overlay', ...(free ? { free } : {}) };
      }

      case 'clear_overlay': {
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from; bb.lineNext = from > nowMs;
        return { overlay: null, key: `clear_overlay:${channelId}:${nowMs}`, style: 'overlay', free: true };
      }

      case 'event': {
        const evType = (node.data?.event_type || '').toUpperCase();
        const EVENT_MESSAGES = {
          LAUGHTER:         'The audience laughs.',
          APPLAUSE:         'The audience applauds.',
          CHEERING:         'The audience cheers.',
          BOOING:           'The crowd boos!',
          GASPING:          'The crowd gasps!',
          MURMURING:        'Murmurs ripple through the crowd.',
          SILENCE:          'A hush falls over the crowd.',
          FADE_OUT:         'The camera slowly fades to black.',
          FADE_IN:          'The camera fades back in.',
          RETURN_FROM_BREAK:'The scene cuts back in from a commercial break.',
        };
        const evText = EVENT_MESSAGES[evType] || `${evType.charAt(0) + evType.slice(1).toLowerCase()} from the crowd.`;
        // an advert's scene change, and the show coming back from it: the 3-D stage changes set
        let swap = null;
        if (bb.breakSet && evType === 'DISSOLVE') {
          const next = breakStage(graphicsCache, bb.breakSet.id, (id) => world.npcs.get(id))?.dissolve;
          if (next) { bb.breakSet = { ...bb.breakSet, id: next }; swap = _stageSwap(channelId, state); }
        } else if (bb.breakSet && evType === 'RETURN_FROM_BREAK') { bb.breakSet = null; swap = _stageSwap(channelId, state); }
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        const crowdMs = CROWD_EVENTS.has(evType) ? nowMs : 0;
        bb.waitUntil = from + (in3d && crowdMs && bb.crowdAt && nowMs - bb.crowdAt < 3500 ? QUIET_CROWD_MS : airMs(node));
        bb.crowdAt = crowdMs;
        if (swap) bb.shotHeld = bb.waited = false;
        // Only relay to room for truly-live channels — never live_relay for recordings
        if (state.channelType === 'live' && stageZoneId) {
          _stageLine(stageZoneId, `<span style="color:var(--text-dim);font-style:italic">${evText}</span>`);
        }
        // a crowd reaction is flagged so the set plays the audience (tv.js playCrowd) instead of reading the words
        const crowdEv = ['LAUGHTER', 'APPLAUSE', 'CHEERING', 'BOOING', 'GASPING', 'MURMURING'].includes(evType);
        // every EVENT is direction (the audience's cue, a fade): acted on by the set, never read out
        return { text: evText, key: `event:${channelId}:${nodeId}:${nowMs}`, style: 'raw', cue: true, ...(crowdEv ? { crowd: true } : {}), ...(swap ? { graphic: swap } : {}) };
      }

      case 'tech_difficulties': {
        const graphic = state.offlineGraphicId ? graphicsCache.get(state.offlineGraphicId) : null;
        bb.currentNode = _resolveEdge(edges, nodeId, 'next');
        bb.waitUntil = from + airMs(node);
        bb.shotHeld = bb.waited = false;
        const text = graphic ? graphic.content : '[TECHNICAL DIFFICULTIES] Please stand by.';
        return { text, key: `techdiff-node:${channelId}:${nodeId}:${nowMs}`, style: graphicStyle(graphic) };
      }

      default:
        // Unparseable/unknown node — ignore it, show nothing, log it, move on.
        logBroadcast(channelId, 'warn', `Unknown node type '${node.type}' — skipped`, nodeId);
        nodeId = _resolveEdge(edges, nodeId, 'next');
    } } catch (err) {
      // The node couldn't be run or safely skipped — log it and this tick surface
      // technical difficulties with the specific error as an on-screen card, then
      // advance so the graph recovers on the next tick.
      console.error(`[broadcast] graph node error (${channelId}/${nodeId}):`, err.message);
      logBroadcast(channelId, 'error', `Node error: ${err.message}`, nodeId);
      bb.currentNode = _resolveEdge(edges, nodeId, 'next');
      bb.waitUntil = nowMs + BROADCAST_TICK_MS;
      return {
        style: 'overlay',
        overlay: { overlayType: 'text_card', text: `TECHNICAL DIFFICULTIES\n${err.message}`, duration: 5 },
        key: `techdiff-err:${channelId}:${nodeId}:${nowMs}`,
      };
    }
  }
  return null;
}

// ── Actions ──────────────────────────────────────────────────────────────────

// Shared tuning core for both the TUNE_DEVICE action and the `tune` command: rewrite the
// device's flags, sync the zoneTunings / furnitureChannelIndex caches, and (on a real
// tune-on) emit device.tuned. channelNumber 0 = off. Returns a status the caller acts on
// for its own side effects (text output vs tv_off/panel) so the two can't drift on the core.
// NB: the off-path device.tuned emit is left to the caller — cmdTune deliberately stays
// silent there (no tv_relay_click on manual power-off) while TUNE_DEVICE emits.
// Powering off is NOT channel 0 — channel 0 is the VCR input, the same as every
// television that ever had a tape deck under it. The set is switched off by the
// power button (hold), which routes here with TV_OFF.
export const TV_OFF = -1;

async function _applyTuning(device, channelNumber, zoneId) {
  const flags = typeof device.flags === 'object' ? { ...device.flags } : JSON.parse(device.flags || '{}');

  // Remove any existing tuning from the cache.
  const old = furnitureChannelIndex.get(device.id);
  if (old) {
    const zMap = zoneTunings.get(old.zoneId);
    if (zMap) { zMap.delete(old.channelId); if (!zMap.size) zoneTunings.delete(old.zoneId); }
    furnitureChannelIndex.delete(device.id);
  }

  if (channelNumber === TV_OFF) {
    delete flags.tuned_channel;
    await updateFurniture(device.id, { flags: JSON.stringify(flags) });
    return { status: 'off' };
  }

  const { rows: chRows } = await query('SELECT * FROM media_channels WHERE number=$1 AND enabled=1', [channelNumber]);
  if (!chRows.length) return { status: 'not_found' };
  const channel = chRows[0];

  flags.tuned_channel = channelNumber;
  flags.tv_dial_freq = channelNumber;
  await updateFurniture(device.id, { flags: JSON.stringify(flags) });

  const deviceType = flags.broadcast_device_type || 'tv';
  if (!zoneTunings.has(zoneId)) zoneTunings.set(zoneId, new Map());
  zoneTunings.get(zoneId).set(channel.id, deviceType);
  furnitureChannelIndex.set(device.id, { zoneId, channelId: channel.id, deviceType, dialFrequency: channelNumber });

  emit('device.tuned', { furnitureId: device.id, channelNumber, channelId: channel.id });
  return { status: 'tuned', channel };
}

registerAction({
  type: 'TUNE_DEVICE',
  handler: async ({ actor, params }) => {
    const { furniture_id, channel_number } = params;
    if (!furniture_id || channel_number == null) {
      return { type: 'error', message: 'TUNE_DEVICE requires furniture_id and channel_number.' };
    }
    const furniture = getFurnitureById(furniture_id);
    if (!furniture) return { type: 'error', message: 'Device not found.' };

    const result = await _applyTuning(furniture, channel_number, furniture.zone_id);
    if (result.status === 'off') {
      emit('device.tuned', { furnitureId: furniture_id, channelNumber: 0 });
      return { type: 'output', message: 'Device turned off.' };
    }
    if (result.status === 'not_found') return { type: 'output', message: `No channel ${channel_number}.` };
    return { type: 'output', message: `Tuned to channel ${channel_number}: ${result.channel.name}.` };
  },
});

registerAction({
  type: 'CAMERA_RECORD',
  handler: async ({ actor, params }) => {
    const { camera_id } = params;
    if (!camera_id) return { type: 'error', message: 'CAMERA_RECORD requires camera_id.' };
    const { rows } = await query('SELECT * FROM media_cameras WHERE id=$1', [camera_id]);
    if (!rows.length) return { type: 'error', message: 'Camera not found.' };
    const cam = rows[0];
    if (!cam.zone_id) return { type: 'error', message: 'Camera has no zone assigned.' };

    const text = buildCameraSnapshot(cam.zone_id);
    if (!text) return { type: 'error', message: 'Nothing to record.' };

    const buf = Array.isArray(cam.recording_buffer) ? cam.recording_buffer : JSON.parse(cam.recording_buffer || '[]');
    buf.push({ ts: Date.now(), text });
    const limit = cam.storage_limit || 200;
    if (buf.length > limit) buf.splice(0, buf.length - limit);

    await query('UPDATE media_cameras SET recording_buffer=$1 WHERE id=$2', [JSON.stringify(buf), camera_id]);
    emit('camera.recorded', { cameraId: camera_id, zoneId: cam.zone_id });
    return { type: 'output', message: 'Camera recorded a frame.' };
  },
});

registerAction({
  type: 'CAMERA_STREAM',
  handler: async ({ actor, params }) => {
    const { camera_id, channel_id, enabled } = params;
    if (!camera_id) return { type: 'error', message: 'CAMERA_STREAM requires camera_id.' };
    const isOn = enabled !== false && enabled !== 0;
    await query(
      'UPDATE media_cameras SET is_streaming=$1, streaming_channel_id=$2 WHERE id=$3',
      [isOn ? 1 : 0, isOn ? (channel_id || null) : null, camera_id]
    );
    await loadChannelRuntimes();
    return { type: 'output', message: isOn ? `Camera streaming to channel.` : 'Camera stream stopped.' };
  },
});

// The full DEADBALL roster — the union of team names across every sports broadcast's
// pools. Content owns the roster (media_broadcasts.sports_pools.teams), so this is the
// authoritative, complete list; the gossip plugin reads it through this seam to pin
// each NPC's favourite team to a fixed set (no table coupling, mirrors getStandings).
// `rivals` pairs each club with its one rival inside its own league (rivalOf, the
// pairing the hockey sim plays harder), and `sports` says which league it's in, so
// a fan can be wound up by the right name.
registerAction({
  type: 'broadcast.getSportsTeams',
  handler: async () => {
    const teams = new Set();
    const rivals = {};
    const sports = {};
    for (const sp of await sportsLibrary()) {
      const league = [];
      for (const t of (Array.isArray(sp.teams) ? sp.teams : [])) {
        const name = typeof t === 'string' ? t : t?.name;
        if (name) { teams.add(name); league.push(name); }
      }
      for (const name of league) {
        const rival = rivalOf(name, league);
        if (rival) rivals[name] = rival;
        if (sp.sport) sports[name] = sp.sport;
      }
    }
    return { teams: [...teams], rivals, sports };
  },
});

// The loaded sports script (teams + players + pools). Prefer a live channel runtime;
// fall back to the library (sportsLibrary, cached) so standings can be computed
// before any channel is tuned.
// Resolve a script BY SPORT. Grabbing "the first sports script found" would hand
// hockey the baseball roster the moment both are on the air — the standings would
// be right for one league and nonsense for the other, with no error anywhere.
async function anySportsScript(sport) {
  for (const { script } of sportsChannels()) {
    if (!script?.teams) continue;
    if (!sport || (script.sport || 'baseball') === sport) return script;
  }
  // Fall back to the library, still filtered on the sport when one was asked for.
  for (const sp of await sportsLibrary()) {
    if (!Array.isArray(sp.teams)) continue;
    if (!sport || (sp.sport || 'baseball') === sport) return sp;
  }
  return null;
}

// One league as the trading cards need it (plugins/cards/sports.js): its clubs, its men,
// every club's look, and for a league with fixed rosters (hockey) who each club dresses.
// Read off the library, which is held in RAM, so a pack costs no round trip.
registerAction({
  type: 'broadcast.getSportsLeague',
  handler: async ({ params = {} } = {}) => {
    const sport = params.sport || 'baseball';
    const sp = await anySportsScript(sport);
    if (!sp) return null;
    const teams = (Array.isArray(sp.teams) ? sp.teams : []).map(t => (typeof t === 'string' ? t : t?.name)).filter(Boolean);
    const players = Array.isArray(sp.players) ? sp.players : [];
    let rosters = null;
    if (sport === 'hockey') rosters = Object.fromEntries(teams.map(t => [t, rosterFor(t, teams, players)]));
    else if (SPORTS[sport]?.clubRosters) {
      // this season's thirteen a club, each as { name, pos, since } (since: the season he joined)
      const mod = SPORTS[sport];
      const R = mod.clubRosters(teams, players, mod.seasonOfDay(slotDay(sportsSlotIndex())), { firstGen: !!sp.sim?.firstGen });
      if (R) rosters = Object.fromEntries(teams.map(t => [t, [...R.clubs[t].lineup, ...R.clubs[t].rotation, ...R.clubs[t].bench]]));
    }
    return { sport, teams, players, clubs: sp.clubs || {}, rosters };
  },
});

// The global clock — the sportsleague plugin reads this to know "which slot are we in"
// so it can bound the standings window and time seasons/World-Series to the schedule.
registerAction({
  type: 'broadcast.getSportsClock',
  handler: async () => ({ slot: sportsSlotIndex(), slotMs: sportsSlotMs(), gamesPerDay: SPORTS_GAMES_PER_DAY, ready: !!getEnvironmentState()?.date }),
});

// The season calendar around `slot` for one sport. A season is the in-game month and its
// final is played on the month's last day, in the sport's last slot (the slate's
// `slateFinalSlot`). A season opened on Cup day belongs to the next month, since the only
// games that day are the finals. `nextSlot` is the sport's next slot after `slot`, where a
// final forced by staff is played. Pure; the sportsleague plugin reads it through
// `broadcast.getSeasonCalendar`.
function seasonCalendar(sport, slot) {
  const G = SPORTS_GAMES_PER_DAY, day = slotDay(slot);
  const m0 = monthStartDay(day), end = monthEndDay(day), cup = isCupDay(day);
  const startDay = cup ? day + 1 : m0;
  let nextSlot = null;
  for (let c = slot + 1; c <= slot + G * 2 && nextSlot == null; c++) if (slateSportAt(slotDay(c), slotSod(c)) === sport) nextSlot = c;
  return {
    day, dayOfMonth: day - m0 + 1, monthDays: end - m0 + 1, isCupDay: cup,
    monthStartSlot: m0 * G, cupDayStartSlot: end * G, finalSlot: slateFinalSlot(sport, slot),
    seasonStartSlot: startDay * G, seasonStartDate: slateDate(startDay).toISOString().slice(0, 10),
    nextSlot,
  };
}
registerAction({
  type: 'broadcast.getSeasonCalendar',
  handler: async ({ params = {} } = {}) => {
    const slot = Number.isFinite(params.slot) ? params.slot : sportsSlotIndex();
    return seasonCalendar(params.sport || SLATE_SPORTS[0], slot);
  },
});

// When a slot airs, as the in-game calendar has it: its date, its hour, and how many
// in-game days off it is. The Sports app states a final's date and time with it.
registerAction({
  type: 'broadcast.slotWhen',
  handler: async ({ params = {} } = {}) => {
    const slot = Number(params.slot);
    if (!Number.isFinite(slot)) return null;
    const now = sportsSlotIndex();
    return {
      slot, date: slateDate(slotDay(slot)).toISOString().slice(0, 10),
      hour: slateStartHour(params.sport || slateSportAt(slotDay(slot), slotSod(slot)), slot),
      daysAway: slotDay(slot) - slotDay(now), slotsAway: slot - now,
    };
  },
});

// Each club's look for a screen that lists them: its authored colours (else none) and the
// three-letter abbreviation the scorebug uses.
registerAction({
  type: 'broadcast.getClubLook',
  handler: async ({ params = {} } = {}) => {
    const script = await anySportsScript(params.sport || 'baseball');
    if (!script) return { clubs: {} };
    const clubs = {};
    for (const name of sportsTeamNames(script.teams)) {
      const c = script.clubs?.[name];
      clubs[name] = { abbr: sportsAbbr(name), colours: Array.isArray(c?.colours) ? c.colours.slice(0, 2) : null };
    }
    return { clubs };
  },
});

// Which sports have a show that can actually be scheduled. The league plugin asks so it
// never opens a season for a sport whose broadcast was never imported.
registerAction({
  type: 'broadcast.getSports',
  handler: async () => {
    const ids = new Set();
    for (const { script } of sportsChannels()) if (script?.teams) ids.add(script.sport || 'baseball');
    if (ids.size) return { sports: [...ids] };
    // Nothing airing this minute — fall back to what exists in the library, so a league
    // still ticks over on a schedule where its show only airs in the evening. The
    // library is held in RAM (sportsLibrary), so the league's minute tick costs no
    // round trip outside airtime.
    for (const sp of await sportsLibrary()) {
      if (Array.isArray(sp.teams)) ids.add(sp.sport || 'baseball');
    }
    return { sports: [...ids] };
  },
});

// ZERO-WRITE STANDINGS. Every game is a pure function of its slot, so the league table
// for any window is just a fold over the deterministic schedule — no per-game DB rows.
// Result-only (no narration graph), so it's cheap enough to recompute on demand. The
// sportsleague plugin passes its season window and caches the result.
registerAction({
  type: 'broadcast.computeStandings',
  handler: async ({ params = {} } = {}) => {
    // `sport` selects which league is being computed — each sport runs its own season
    // over its own schedule, and each counts different things (see `SEASON` in
    // sports/<name>.js). Omitting it keeps the original Deadball behaviour.
    const { startSlot, endSlot, sport = 'baseball' } = params;
    const script = await anySportsScript(sport);
    if (!script) return { rows: [] };
    const season = sportOf(script).season;
    if (!season) return { rows: [] };
    let from = Number.isFinite(startSlot) ? startSlot : 0;
    const to = Number.isFinite(endSlot) ? endSlot : sportsSlotIndex();
    if (to - from > 100000) { console.warn(`[broadcast] computeStandings window ${to - from} slots — clamping`); from = to - 100000; }
    const table = new Map();
    const acc = {};
    // Walk the window IN ORDER carrying the injury ledger, so the table is folded from
    // the same games the broadcast aired — a club that lost three men to the boards is
    // short in the standings for exactly the games it was short on air. A sport whose
    // sim ignores `unavailable` (baseball) is unaffected by any of this.
    const out = new Map();
    // Every game's result in order, for a club's form and the season series between two clubs
    // (the final's package, sports/final-package.js). About 120 a month, and it stays on the server.
    const results = [];
    for (let slot = from; slot < to; slot++) {
      for (const [name, heal] of out) if (heal <= slot) out.delete(name);
      // A street death counts in his toll as well as keeping him off the ice.
      for (const d of bookStreetDeaths(sport, slot, out, null)) season.foldStreetDeath?.(acc, d);
      const unavailable = new Set(out.keys());
      const gs = sportsGameForSlot(script, slot, null, unavailable);   // regular schedule only
      if (!gs) continue;
      for (const c of gs.game.casualties || []) {
        const heal = healSlot(c, slot);
        if (heal > (out.get(c.name) || 0)) out.set(c.name, heal);
      }
      season.fold(table, gs.game);
      season.foldExtras(acc, gs.game);
      const g = gs.game;
      results.push({ s: slot, a: g.away.name, h: g.home.name, as: g.awayScore, hs: g.homeScore, ...(g.overtime ? { ot: 1 } : {}) });
    }
    return { rows: season.sort([...table.values()]), sport, columns: season.columns, ...season.summariseExtras(acc), results };
  },
});

// A team's card: how they've been going, and when they're next on.
//
// SPOILER RULE — the one thing that makes this action delicate. Every game is a
// pure function of its slot, so a FUTURE fixture can be simulated right now and
// would hand back a final score for a game nobody has watched. So upcoming games
// return the matchup and the airtime ONLY; the scores are computed (there is no
// way not to) and deliberately dropped on the floor. Past games return results,
// because those already aired.
//
// Bounded on both sides: this runs on a tablet tap, not a tick, and each slot
// inspected is a full game sim.
registerAction({
  type: 'broadcast.getTeamCard',
  handler: async ({ params = {} } = {}) => {
    // A club plays about every other day (the slate's double round robin), never more than
    // five days apart, so fourteen days back is enough for five games of form and six ahead
    // always finds the next one. Only the club's own slots are simulated: the matchup is
    // read off the slate first, which costs nothing.
    const { sport = 'baseball', team, back = 112, ahead = 48 } = params;
    if (!team) return null;
    const script = await anySportsScript(sport);
    if (!script) return null;
    const now = sportsSlotIndex();
    const isOurs = (g) => g && (g.away.name === team || g.home.name === team);
    const plays = (slot) => { const m = sportsMatchupForSlot(slot, script.teams, sportOf(script).id); return !!m && (m.away === team || m.home === team); };

    // Form, newest first. Only games this club actually played.
    const form = [];
    for (let slot = now - 1; slot >= Math.max(0, now - back) && form.length < 5; slot--) {
      if (!plays(slot)) continue;
      const gs = sportsGameForSlot(script, slot, null);
      if (!isOurs(gs?.game)) continue;
      const g = gs.game;
      const home = g.home.name === team;
      const us = home ? g.homeScore : g.awayScore;
      const them = home ? g.awayScore : g.homeScore;
      form.push({
        slot, home, opponent: home ? g.away.name : g.home.name,
        us, them, won: us > them, overtime: !!g.overtime,
      });
    }

    // The next time they're on. Matchup and airtime only — see the spoiler rule.
    let next = null;
    for (let slot = now; slot < now + ahead; slot++) {
      if (!plays(slot)) continue;
      const gs = sportsGameForSlot(script, slot, null);
      if (!isOurs(gs?.game)) continue;
      const g = gs.game;
      next = {
        slot,
        home: g.home.name === team,
        opponent: g.home.name === team ? g.away.name : g.home.name,
        hour: ((slot % SPORTS_GAMES_PER_DAY) + SPORTS_GAMES_PER_DAY) % SPORTS_GAMES_PER_DAY * (24 / SPORTS_GAMES_PER_DAY),
        slotsAway: slot - now,
        live: slot === now,
      };
      break;
    }

    // Current streak, read off the form we already have — no extra simulation.
    let streak = 0, streakWon = null;
    for (const f of form) {
      if (streakWon === null) { streakWon = f.won; streak = 1; continue; }
      if (f.won !== streakWon) break;
      streak++;
    }

    return { sport, team, form, next, streak, streakWon };
  },
});

// One specific slot's result — used to crown a final from the finalists' game
// (pass their names as `teams` so the WS override, not the regular schedule, is simmed).
registerAction({
  type: 'broadcast.getSlotResult',
  handler: async ({ params = {} } = {}) => {
    const { slot, teams, sport = 'baseball' } = params;
    const script = await anySportsScript(sport);
    if (!script || !Number.isFinite(slot)) return null;
    const override = (Array.isArray(teams) && teams.length === 2) ? { teams, worldSeries: true } : null;
    const gs = sportsGameForSlot(script, slot, override);
    if (!gs) return null;
    const { away, home, awayScore, homeScore } = gs.game;
    const winner = awayScore === homeScore ? '' : (awayScore > homeScore ? away.name : home.name);
    // `overtime` matters to the caller: a final decided past regulation pays the loser
    // a point in a hockey table, so the crowning result has to carry how it was settled.
    return { away: away.name, home: home.name, awayScore, homeScore, winner, overtime: !!gs.game.overtime, shootout: !!gs.game.shootout };
  },
});

// The ONE game the schedule puts on next — not a fixture list. Walks forward from
// the current slot over the sports items on every channel's grid, clearing both
// gates a real airing clears (the script's `airSlots` hour AND the item's day
// mask), and stops at the first one that qualifies. That's what makes this "what
// you could sit down and watch", rather than "every game the round-robin plays
// today", most of which nobody ever sees.
//
// SPOILER RULE, same as getTeamCard and for the same reason: a future game is a
// pure function of its slot and its score is therefore already computable. A game
// that has not started returns matchup + airtime only. A game currently ON AIR
// returns the score AS FAR AS IT HAS BEEN CALLED — indexed off the same shared
// clock the play-by-play is seeked by — so the widget knows what the announcer has
// said and not one beat more. Once the slot's play-out is done it's a FINAL.
//
// Query-free: channel grids, the season and the environment clock are all in
// memory, and only the one matching slot is ever simulated. Safe on a home screen.
registerAction({
  type: 'broadcast.getNextOnAir',
  handler: async ({ params = {} } = {}) => {
    const wantSport = params.sport || null;
    const wantTeam = (params.team || '').trim() || null;
    const G = SPORTS_GAMES_PER_DAY;
    const now = sportsSlotIndex();
    const dow0 = getEnvironmentState()?.dayOfWeek;

    const cands = [];
    for (const [channelId, state] of channelRuntime) {
      for (const i of state.playlist || []) {
        if (i.playback_mode !== 'sports' || !i.sportsScript) continue;
        const sport = sportOf(i.sportsScript)?.id || 'baseball';
        if (wantSport && sport !== wantSport) continue;
        cands.push({ channelId, number: state.number ?? null, item: i, script: i.sportsScript, sport });
      }
    }
    if (!cands.length) return null;

    const LOOKAHEAD = G * 8;   // a week and a day of slots — beyond that, say nothing
    for (let slot = now; slot < now + LOOKAHEAD; slot++) {
      const sod = ((slot % G) + G) % G;
      // Day-of-week walks with the slot so a Tuesday-only show isn't matched
      // against today's mask when the slot we're testing lands on Thursday.
      const dow = dow0 == null ? null : ((Number(dow0) - 1 + Math.floor(slot / G) - Math.floor(now / G)) % 7 + 7) % 7 + 1;
      for (const c of cands) {
        const slots = c.script.airSlots;
        if (c.script._slate) { if (!sportsAiring(c.script, slot)) continue; }   // a slate item: its own sport's games
        else if (Array.isArray(slots) && slots.length && !slots.includes(sod)) continue;
        if (dow != null && !_slotAirsOn(c.item, dow)) continue;
        const gs = sportsGameForSlot(c.script, slot, overrideFor(c.script, slot));
        if (!gs) continue;
        const g = gs.game;
        if (wantTeam && g.away.name !== wantTeam && g.home.name !== wantTeam) continue;

        const out = {
          sport: c.sport,
          channel: c.number,
          slot,
          slotsAway: slot - now,
          hour: slateStartHour(c.sport, slot),
          away: g.away.name, home: g.home.name,
          awayAbbr: sportsAbbr(g.away.name), homeAbbr: sportsAbbr(g.home.name),
          live: false, final: false,
          awayScore: null, homeScore: null,
          status: null,
        };
        if (slot !== now) {
          out.status = out.slotsAway === 1 ? 'Up next' : `${String(Math.floor(out.hour)).padStart(2, '0')}:00`;
          return out;
        }
        // On air. How far in are we? The play-by-play fills SPORTS_GAME_FILL of the
        // slot and the rest is post-game, so past that the score is the final one.
        const frac = (sportsSlotElapsedMin() / SPORTS_SLOT_GAME_MIN) / SPORTS_GAME_FILL;
        const beats = Array.isArray(g.beats) ? g.beats : [];
        if (frac >= 1 || !beats.length) {
          out.final = true;
          out.awayScore = g.awayScore; out.homeScore = g.homeScore;
          out.status = 'FINAL';
          return out;
        }
        const b = beats[Math.min(beats.length - 1, Math.max(0, Math.floor(frac * beats.length)))];
        out.live = true;
        out.awayScore = b.awayScore ?? 0;
        out.homeScore = b.homeScore ?? 0;
        // Sport-agnostic status line: baseball beats carry half/inning, hockey beats
        // carry period + clock. A sport with neither still gets an honest "LIVE".
        out.status = b.inning != null ? `${b.half === 'bottom' ? 'BOT' : 'TOP'} ${sportsOrdinal(b.inning)}`
          : b.period ? `P${b.period}${b.clockStr ? ' ' + b.clockStr : ''}`
          : 'LIVE';
        return out;
      }
    }
    return null;
  },
});

// ── Media Deck: load/eject cassettes ─────────────────────────────────────────

function _findDeckInZone(zoneId) {
  return _zoneDeck(zoneId);
}

// Deep clone: decks are now served from the live world.furniture cache, so a
// caller mutating nested flag objects (pirate_queue, deck_ejected_slots) must
// never share references with the cached row — updateFurniture's RETURNING row
// is the only thing allowed to change the cache.
function _deckFlags(deck) {
  if (deck.flags && typeof deck.flags === 'object') return structuredClone(deck.flags);
  return typeof deck.flags === 'string' ? JSON.parse(deck.flags || '{}') : {};
}

// The shape the pirate paths used to SELECT (furniture LEFT JOIN zones for the
// room name), built from the cached row. A new object, so a caller that sets
// deck.flags on it leaves the cache alone.
function _deckView(f) {
  if (!f) return null;
  return { id: f.id, name: f.name, flags: f.flags, zone_id: f.zone_id, zone_name: (f.zone_id && getZone(f.zone_id)?.name) ?? null };
}

// ── Broadcast Piracy (SPECTER) ────────────────────────────────────────────────
// A media deck is a station's transmitter. With the pirate firmware flashed onto
// their tablet, a player can hijack the deck (the Signal Hijack minigame) and
// seize the frequency: while `pirate_owner` is set the deck answers only to them,
// its citywide `deck_active` override is theirs to run, and the legit control
// interface is locked to everyone else. Persistent until reclaimed (counter-hack
// for now; engineer-NPC reboot + wanted-heat drop land in later phases). Seizure
// state lives on the deck's own furniture flags, so it survives restarts.
const PIRACY_FLAG = 'piracy_installed';
async function isPiracyInstalled(player) {
  const v = await getFlag('player', PIRACY_FLAG, player);
  return v === '1' || v === 1 || v === true;
}

function _isDeckAdmin(player) { return player?.role === 'admin' || player?.role === 'dev'; }

// Who may legitimately operate a deck's controls: an admin/dev (the station-owner
// proxy until corp ownership exists) or the current pirate. An un-seized deck is
// otherwise locked — the firmware+hijack is the only way in for everyone else.
function canOperateDeck(dflags, player) {
  if (_isDeckAdmin(player)) return true;
  // A consumer deck is an appliance in someone's flat, not a transmitter — there
  // is no frequency to seize, so whoever is standing in front of it works it.
  // Without this a resident couldn't put a tape in their own machine.
  if (dflags.mini_deck) return true;
  return !!dflags.pirate_owner && dflags.pirate_owner === player?.id;
}

// Shared gate for the deck-operate handlers (load/eject/select/use). Returns an
// error result to short-circuit on, or null when the player may operate the deck.
function _deckLockError(dflags, player) {
  if (canOperateDeck(dflags, player)) return null;
  const hint = dflags.pirate_owner
    ? 'Someone else has pirated this deck. Take it back with <b>pirate</b>.'
    : 'Its control interface is locked. Flash pirate firmware and <b>pirate</b> it to seize the frequency.';
  return { type: 'error', message: `The deck won't answer to you. ${hint}` };
}

// ⚠ TAMPER dead-man ping to a previous owner when a deck is seized out from under
// them (mirrors surveillance's tamperPing; kept local to avoid importing it).
function _deckTamperPing(ownerId, actorId, stationName, zoneName, reason) {
  if (!ownerId || ownerId === actorId) return;
  sendToPlayer(ownerId, { type: 'system', message: `<span class="text-red">⚠ TAMPER</span>: ${stationName || 'a station'} at ${zoneName || 'unknown'} ${reason}` });
}

const PIRACY_LOCKOUT_MS = 5 * 60 * 1000;
const pendingPirate = new Map(); // playerId -> { deckId, ts }
const pirateLockout = new Map(); // playerId -> untilTs

// use <pirate firmware> — flash the piracy firmware onto the tablet, consuming it.
async function doInstallPiracyFirmware(args, raw, player) {
  if (!player) return undefined;
  const nameHint = args.join(' ').trim().toLowerCase();
  const it = await resolveInventoryItem(player, { tag: 'piracy_firmware', name: nameHint || undefined });
  if (!it) return undefined; // not carrying one / named something else — let other handlers try
  if (await isPiracyInstalled(player)) {
    return { type: 'error', message: 'The pirate firmware is already flashed onto your tablet.' };
  }
  if (it.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [it.inv_id]);
  else await query('DELETE FROM player_inventory WHERE id=$1', [it.inv_id]);
  await setFlag('player', PIRACY_FLAG, '1', player);
  return { type: 'output', message: `You slot the ${it.name} into the tablet. A flasher tears through the signature check and burns a pirate transmitter stack into ROM. <span class="item-grant">Signal piracy online. Find a station's media deck and <b>pirate</b> it.</span>` };
}

// pirate <deck> — arm a Signal Hijack on a station's media deck. Result returns
// via `pirateresolve`. Requires the firmware; on-site (the deck's zone).
async function cmdPirate(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const until = pirateLockout.get(player.id) || 0;
  if (Date.now() < until) return { type: 'error', message: `Your rig is locked out. ${Math.ceil((until - Date.now()) / 1000)}s remaining.` };
  if (!(await isPiracyInstalled(player))) {
    return { type: 'error', message: 'You need the pirate firmware flashed onto your tablet to hijack a media deck.' };
  }
  const nameHint = args.join(' ').trim().toLowerCase();
  const zoneDecks = getZoneFurniture(player.current_zone).filter(f => f.flags && 'media_deck' in f.flags);
  const deck = nameHint ? zoneDecks.find(f => f.name?.toLowerCase().includes(nameHint)) : zoneDecks[0];
  if (!deck) return { type: 'error', message: "There's no media deck here to pirate." };
  const dflags = _deckFlags(deck);
  if (canOperateDeck(dflags, player)) return { type: 'error', message: `You already control the ${deck.name}.` };
  // Firmware AND hardware. The firmware (above) is what makes a transmitter stack
  // *possible*; the deck is what you breach the station's deck WITH, and it's what
  // `hack_difficulty` reads from on the next line. Every other breach in the game
  // demands one, so this one does too — the two gates aren't redundant, they're the
  // program and the machine that runs it.
  if (!(await hasHackDeck(player.id))) {
    return { type: 'error', message: `The firmware is flashed and ready, but the ${deck.name} still needs something jacked into it. You need a hacking device.` };
  }

  const skill = await effectiveSkill(player, 'hacking');
  const difficulty = await hackDifficulty(player.id, dflags.hack_difficulty);
  const stationName = channelRuntime.get(dflags.channel_id)?.stationName || deck.name;
  pendingPirate.set(player.id, { deckId: deck.id, ts: Date.now() });
  return textRender(player, { type: 'signal_hijack', deckId: deck.id, deckName: deck.name, stationName, skill, difficulty,
    resultWords: { won: [`You ride the carrier until ${stationName || 'the station'} is yours.`, 'On air.'], lost: ['You lose the carrier in the noise.', 'Dead air.'] } });
}

// What a won Signal Hijack does to the deck's flags (pure; the caller saves them).
function _seizeDeckFlags(dflags, captorId, nowMs) {
  dflags.pirate_owner = captorId;
  dflags.pirate_since = nowMs;
  // Seed the pirate queue from the station's own library so there's something on
  // air the instant it's seized; the captor edits it from the console.
  const lib = Array.isArray(dflags.deck_cassettes) ? [...dflags.deck_cassettes] : [];
  dflags.pirate_queue = Array.isArray(dflags.pirate_queue) && dflags.pirate_queue.length ? dflags.pirate_queue : lib;
  dflags.pirate_cursor = 0;
  dflags.pirate_loop = dflags.pirate_loop || 'queue';
  dflags.pirate_playing = true;
  dflags.pirate_started_ms = nowMs;
  delete dflags.pirate_engineer_at; // fresh defend window for the new captor
  // The crawl is the last captor's taunt, typed by them. It doesn't pass to the
  // rival who took the air off them: their console opens on an empty field.
  delete dflags.pirate_crawl;
  return dflags;
}

// pirateresolve <deckId> <1|0> — silent; the Signal Hijack overlay fires this.
async function cmdPirateResolve(args, raw, player) {
  if (!player) return { type: 'noop' };
  const deckId = args[0];
  const win = args[1] === '1';
  const pending = pendingPirate.get(player.id);
  pendingPirate.delete(player.id);
  if (!pending || pending.deckId !== deckId || Date.now() - pending.ts > 180000) return { type: 'noop' };

  const deck = _deckView(getFurnitureById(deckId));
  if (!deck) return { type: 'error', message: 'The deck is gone.' };
  const dflags = _deckFlags(deck);
  const stationName = channelRuntime.get(dflags.channel_id)?.stationName || deck.name;

  if (!win) {
    pirateLockout.set(player.id, Date.now() + PIRACY_LOCKOUT_MS);
    // The trace costs the deck condition, as it does on every other failed breach.
    await damageHackDeck(player.id);
    return { type: 'error', message: 'The carrier slips your lock and the station traces your transmitter. Rig lockout: 5 minutes.' };
  }

  const priorOwner = dflags.pirate_owner || null;
  _seizeDeckFlags(dflags, player.id, Date.now());
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  _evictDeckZone(deck.zone_id);
  _pirateCache.delete(deck.zone_id);
  await awardSkillUse(player.id, 'hacking', await breachMargin(player, dflags.hack_difficulty));
  // Citywide takeover is self-reporting heat (broadcast_piracy, witness 'always').
  await dispatchAction({ type: 'CHARGE_CRIME', actor: player, params: { key: 'broadcast_piracy', zoneId: deck.zone_id } }).catch(() => {});
  _deckTamperPing(priorOwner, player.id, stationName, deck.zone_name || deck.zone_id, 'was HIJACKED out from under you: you no longer control it.');
  return { type: 'output', message: `<span class="ip-gain">CARRIER SEIZED.</span> ${stationName} answers to you now: open the pirate console with <b>air</b>. But the station logged the breach: an engineer is en route to the deck. Hold the deck in person or lose the air.` };
}

// ── Reclaim: the station fights back (Phase 4) ───────────────────────────────
// Three active paths, no auto-timer: (1) an engineer response reboots the deck
// unless the captor is holding it in person; (2) dying/arrest drops every seizure;
// (3) counter-hack — a rival runs Signal Hijack on a deck they don't own (already
// handled by cmdPirate/cmdPirateResolve, which reset the defend window).
const ENGINEER_DELAY_MS = 120000; // defend window before the station's engineer arrives
const ENGINEER_RETRY_MS = 90000;  // repelled in person → the engineer tries again later
const PIRATE_KEYS = ['pirate_owner', 'pirate_since', 'pirate_queue', 'pirate_cursor', 'pirate_loop',
  'pirate_playing', 'pirate_started_ms', 'pirate_crawl', 'pirate_mode', 'pirate_live_source', 'pirate_engineer_at'];

// When the engineer arrives (pure): due once the defend window (or a repel retry)
// has elapsed since the seizure.
function _engineerDueAt(dflags) {
  return dflags.pirate_engineer_at || (dflags.pirate_since || 0) + ENGINEER_DELAY_MS;
}

// Wipe every pirate_* flag → the deck falls back to its channel's own programming.
async function _clearSeizure(deck, dflags) {
  for (const k of PIRATE_KEYS) delete dflags[k];
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) }).catch(() => {});
  _evictDeckZone(deck.zone_id);
  _pirateCache.delete(deck.zone_id);
}

// Release every station a player holds (death / arrest drops the seizure).
async function _releaseSeizuresBy(ownerId, reasonToOwner) {
  if (!ownerId) return;
  const decks = [...world.furniture.values()].filter(f => f.flags && 'media_deck' in f.flags && f.flags.pirate_owner === ownerId);
  for (const deck of decks) {
    const dflags = _deckFlags(deck);
    const station = channelRuntime.get(dflags.channel_id)?.stationName || deck.name;
    await _clearSeizure(deck, dflags);
    if (reasonToOwner) sendToPlayer(ownerId, { type: 'system', message: `<span class="text-red">⚠ SIGNAL LOST</span>: ${station} slipped your grip (${reasonToOwner}).` });
    sendToZone(deck.zone_id, { type: 'zone_event', message: `The deck reboots itself; normal programming resumes.` });
  }
}

// Engineer response tick: reboot any deck whose defend window has elapsed, unless
// the captor is standing at the deck (they run the engineer off — retry later).
async function engineerTick() {
  const decks = [...world.furniture.values()].filter(f => f.flags && 'media_deck' in f.flags && f.flags.pirate_owner != null);
  const now = Date.now();
  for (const deck of decks) {
    const dflags = _deckFlags(deck);
    if (!dflags.pirate_owner || now < _engineerDueAt(dflags)) continue;
    const station = channelRuntime.get(dflags.channel_id)?.stationName || deck.name;
    const present = getZonePlayers(deck.zone_id).some(p => p.id === dflags.pirate_owner);
    if (present) {
      dflags.pirate_engineer_at = now + ENGINEER_RETRY_MS;
      await updateFurniture(deck.id, { flags: JSON.stringify(dflags) }).catch(() => {});
      sendToPlayer(dflags.pirate_owner, { type: 'system', message: `<span class="text-amber">⚠ You run a station engineer off the ${deck.name}.</span> They'll be back. Don't leave the deck.` });
      sendToZone(deck.zone_id, { type: 'zone_event', message: `A station engineer edges toward the deck, sees it's guarded, and retreats.` }, dflags.pirate_owner);
      continue;
    }
    const owner = dflags.pirate_owner;
    await _clearSeizure(deck, dflags);
    sendToPlayer(owner, { type: 'system', message: `<span class="text-red">⚠ SIGNAL LOST</span>: a station engineer reached the ${deck.name} and rebooted ${station}. You no longer hold the air.` });
    sendToZone(deck.zone_id, { type: 'zone_event', message: `A station engineer reboots the deck. Normal programming resumes.` });
  }
}
// ── The keyholder's pre-show act ──────────────────────────────────────────────
//
// A location shoot happens in somebody else's building, and the person whose
// building it is has their own relationship with it being filmed in. This is the
// seam for that: an NPC carrying `flags.preshow_act` performs an authored set of
// beats when a programme staged in the zone they keep enters its CALL WINDOW, and
// another set once that programme is off the air again.
//
// Deliberately generic rather than a hook for one church door, because "the owner
// of the place does a thing when the crew turn up" is the shape of every location
// shoot the station will ever do.
//
// Three decisions:
//
//   • IT IS THE CALL WINDOW, NOT AIRTIME. The act belongs to the run-up — the crew
//     are unloading, nothing is live, and whatever is being said by doing it is
//     being said to nobody. Reuses `_staffCallLeadGameSec`, the same lead the cast
//     themselves are walked in on, so a station that retunes its call time moves
//     this with it rather than drifting away from it.
//
//   • THE BEATS PLAY WHERE THE ACT IS, WHICH IS NOT WHERE THE SHOW IS. `zone` is
//     authored separately from `stage` because the two are rarely the same room:
//     the shoot is in a basement and the thing being done is over the front door.
//
//   • EDGE-TRIGGERED, and the state lives in RAM. It fires on the transition into
//     the window and on the transition out, never for as long as the condition
//     holds — the level-triggered version reads as a man unscrewing the same four
//     screws every forty seconds for two hours.
const PRESHOW_ACT_BEAT_MS = [5000, 9000];
const preshowActState = new Map();   // npcId -> 'idle' | 'call' | 'air'

// Is anything staged in this zone right now, and if so where in its life is it?
function _locationCallState(stageZoneId) {
  if (!stageZoneId) return 'idle';
  const { minutes, dayOfWeek } = getEnvironmentState();
  const gameSecs = (minutes ?? 0) * 60;
  const DAY = 86400;
  const lead = _staffCallLeadGameSec();
  for (const state of channelRuntime.values()) {
    for (const i of state.playlist || []) {
      if (i.locationZoneId !== stageZoneId) continue;
      if (gameSecs >= i.startTime && gameSecs < i.startTime + i.duration && _slotAirsOn(i, dayOfWeek)) return 'air';
      const until = ((i.startTime - gameSecs) % DAY + DAY) % DAY;
      if (until === 0 || until > lead) continue;
      const airsOn = (gameSecs + until >= DAY) ? (dayOfWeek + 1) % 7 : dayOfWeek;
      if (_slotAirsOn(i, airsOn)) return 'call';
    }
  }
  return 'idle';
}

function _playActBeats(zoneId, lines) {
  if (!zoneId || !lines?.length) return;
  let i = 0;
  const step = () => {
    if (i >= lines.length) return;
    sendToZone(zoneId, { type: 'zone_event', message: lines[i++] });
    setTimeout(step, PRESHOW_ACT_BEAT_MS[0] + Math.random() * (PRESHOW_ACT_BEAT_MS[1] - PRESHOW_ACT_BEAT_MS[0]));
  };
  step();
}

function preshowActTick() {
  if (!hasActivePlayers()) return;
  const hosts = getNpcsByFlag('preshow_act');
  if (!hosts?.length) return;
  for (const npc of hosts) {
    const act = npc.flags?.preshow_act;
    if (!act?.stage) continue;
    if (npc.hp != null && npc.hp <= 0) continue;
    const now = _locationCallState(act.stage);
    const was = preshowActState.get(npc.id) || 'idle';
    if (now === was) continue;
    preshowActState.set(npc.id, now);
    // Into the window: they do the thing. Back to idle after it: they undo it.
    if (was === 'idle' && now === 'call') _playActBeats(act.zone || npc.zone_id, act.before);
    else if (now === 'idle' && was !== 'idle') _playActBeats(act.zone || npc.zone_id, act.after);
  }
}
schedule('30s', () => { try { preshowActTick(); } catch (e) { console.error('[broadcast] preshow act error:', e.message); } });

schedule('15s', () => engineerTick().catch(e => console.error('[broadcast] engineer tick error:', e.message)));

// Death (which covers a downing/arrest) drops every station the victim held.
on('player.death', ({ player }) => {
  if (player?.id) _releaseSeizuresBy(player.id, 'you were taken down').catch(() => {});
});

// ── Pirate console (Phase 2) ─────────────────────────────────────────────────
// Find the deck this player currently pirates — prefer one in their zone (so the
// on-site captor edits the deck in front of them), else the single one they hold
// (remote control), else null with an ambiguity flag.
async function _findPiratedDeck(player) {
  // Key presence on media_deck (the old jsonb_exists), text match on pirate_owner.
  const rows = [];
  for (const f of world.furniture.values()) {
    const fl = f.flags;
    if (fl && 'media_deck' in fl && fl.pirate_owner != null && String(fl.pirate_owner) === String(player.id)) rows.push(_deckView(f));
  }
  if (!rows.length) return { deck: null };
  const here = rows.find(r => r.zone_id === player.current_zone);
  if (here) return { deck: here };
  if (rows.length === 1) return { deck: rows[0] };
  return { deck: null, ambiguous: true };
}

// The cameras the captor can cut to live (Phase 3): the station's own studio cam
// plus any SPECTER camera they control. Every source is just a zone we render
// with buildCameraSnapshot — no surveillance import, only a read of its device
// table. `key` = 'station' | 'specter:<deviceId>'.
async function _liveSources(dflags, player) {
  const out = [];
  const studio = channelRuntime.get(dflags.channel_id)?.studioZoneId;
  if (studio) out.push({ key: 'station', label: 'Station Studio Cam', zoneId: studio });
  const { rows } = await query(
    `SELECT d.id, d.zone_id, f.name, z.name AS zone_name FROM security_devices d
       JOIN furniture f ON f.id = d.id LEFT JOIN zones z ON z.id = d.zone_id
      WHERE d.owner_id=$1 AND d.device_kind IN ('sticky_cam','drone')`, [player.id]
  ).catch(() => ({ rows: [] }));
  for (const r of rows) out.push({ key: `specter:${r.id}`, label: `${r.name}${r.zone_name ? ` @ ${r.zone_name}` : ''}`, zoneId: r.zone_id });
  return out;
}

// Assemble the console payload: the pirate queue (named), the content pool the
// captor can add from (carried cassettes/microreels + the station's own library
// not already queued), and the live transport state.
async function buildPirateConsole(deck, player) {
  const dflags = _deckFlags(deck);
  const queueIds = Array.isArray(dflags.pirate_queue) ? dflags.pirate_queue : [];
  const lib = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];

  // Carried cassettes (media_cassette items in inventory — includes SPECTER
  // microreels, which are cassette-tagged datachips).
  const { rows: invRows } = await query(
    `SELECT DISTINCT COALESCE(i.tags->>'broadcast_id', i.flags->>'broadcast_id') AS bid, i.name
       FROM player_inventory pi JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id=$1 AND pi.container_id IS NULL
        AND (jsonb_exists(i.tags,'media_cassette') OR (i.flags->>'media_cassette')='true')`,
    [player.id]
  ).catch(() => ({ rows: [] }));

  // Resolve display names + surveillance-clip (MicroReel) flag for every id we
  // reference (queue + library).
  const allIds = [...new Set([...queueIds, ...lib])].filter(Boolean);
  let nameById = new Map();
  if (allIds.length) {
    const { rows: bcRows } = await query(`SELECT id, name, category FROM media_broadcasts WHERE id = ANY($1)`, [allIds]).catch(() => ({ rows: [] }));
    for (const b of bcRows) nameById.set(b.id, { name: b.name, mini: String(b.id).startsWith('bc_clip_') || b.category === 'surveillance' });
  }
  const label = (id) => nameById.get(id) || { name: id, mini: String(id).startsWith('bc_clip_') };

  const queue = queueIds.map(id => ({ id, ...label(id) }));
  // Pool = carried cassettes + station library not already in the queue, deduped.
  const inQueue = new Set(queueIds);
  const pool = [];
  const seen = new Set();
  for (const r of invRows) {
    if (!r.bid || seen.has(r.bid)) continue;
    seen.add(r.bid);
    pool.push({ id: r.bid, name: r.name?.replace(/^Cassette:\s*/i, '') || r.bid, mini: String(r.bid).startsWith('bc_clip_'), src: 'carried' });
  }
  for (const id of lib) {
    if (seen.has(id) || inQueue.has(id)) continue;
    seen.add(id);
    pool.push({ id, ...label(id), src: 'library' });
  }

  const cursor = Math.min(Math.max(0, dflags.pirate_cursor | 0), Math.max(0, queue.length - 1));
  const mode = dflags.pirate_mode === 'live' ? 'live' : 'recorded';
  const sources = await _liveSources(dflags, player);
  const liveSource = dflags.pirate_live_source || null;
  const nowAiring = mode === 'live'
    ? `LIVE · ${liveSource?.label || sources[0]?.label || 'no camera'}`
    : (queue[cursor]?.name || null);
  return {
    type: 'pirate_console',
    deckId: deck.id,
    stationName: channelRuntime.get(dflags.channel_id)?.stationName || deck.name,
    playing: dflags.pirate_playing !== false,
    mode,
    liveSource,
    sources,
    loop: dflags.pirate_loop || 'queue',
    crawl: dflags.pirate_crawl || '',
    cursor,
    nowAiring,
    queue,
    pool,
  };
}

// air [open|play|stop|skip|loop <mode>|recorded|live [src]|source <src>|add <name>|remove <n>|move <n> <m>|crawl <text|off>|close]
// The pirate console — run the seized station's schedule from anywhere.
async function cmdAir(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const sub = (args[0] || 'open').toLowerCase();
  if (sub === 'close') return { type: 'pirate_console_close' };

  const { deck, ambiguous } = await _findPiratedDeck(player);
  if (ambiguous) return { type: 'error', message: 'You hold more than one station: stand at the deck you want to run.' };
  if (!deck) return { type: 'error', message: "You don't control any station. Pirate a media deck first (pirate <deck>)." };
  const dflags = _deckFlags(deck);
  const q = Array.isArray(dflags.pirate_queue) ? [...dflags.pirate_queue] : [];
  let touched = true;

  switch (sub) {
    case 'open': touched = false; break;
    case 'play': dflags.pirate_playing = true; dflags.pirate_started_ms = Date.now(); break;
    case 'stop': dflags.pirate_playing = false; break;
    case 'recorded': dflags.pirate_mode = 'recorded'; dflags.pirate_playing = true; dflags.pirate_started_ms = Date.now(); break;
    case 'live': {
      const sources = await _liveSources(dflags, player);
      if (!sources.length) return { type: 'error', message: 'You control no camera to route: the station has no studio cam and you hold no SPECTER cameras.' };
      const hint = args.slice(1).join(' ').trim().toLowerCase();
      let src = dflags.pirate_live_source || null;
      if (hint) src = sources.find(s => s.key.toLowerCase() === hint || s.label.toLowerCase().includes(hint)) || src;
      if (!src) src = sources[0]; // default to the studio cam (or first camera)
      dflags.pirate_mode = 'live';
      dflags.pirate_live_source = { key: src.key, label: src.label, zoneId: src.zoneId };
      dflags.pirate_playing = true;
      break;
    }
    case 'source': {
      const hint = args.slice(1).join(' ').trim().toLowerCase();
      if (!hint) return { type: 'error', message: 'Route which camera? air source <name>.' };
      const sources = await _liveSources(dflags, player);
      const src = sources.find(s => s.key.toLowerCase() === hint || s.label.toLowerCase().includes(hint));
      if (!src) return { type: 'error', message: `No camera matches "${hint}".` };
      dflags.pirate_live_source = { key: src.key, label: src.label, zoneId: src.zoneId };
      dflags.pirate_mode = 'live';
      dflags.pirate_playing = true;
      break;
    }
    case 'skip': {
      if (!q.length) break;
      dflags.pirate_cursor = _nextCursor(dflags.pirate_cursor | 0, q.length, 'queue').cursor; // skip always advances/wraps
      dflags.pirate_started_ms = Date.now();
      dflags.pirate_playing = true;
      break;
    }
    case 'loop': {
      const mode = (args[1] || '').toLowerCase();
      if (!['off', 'item', 'queue'].includes(mode)) return { type: 'error', message: 'Loop mode: off | item | queue.' };
      dflags.pirate_loop = mode;
      break;
    }
    case 'add': {
      const hint = args.slice(1).join(' ').trim().toLowerCase();
      if (!hint) return { type: 'error', message: 'Add what? air add <name>.' };
      const console0 = await buildPirateConsole(deck, player);
      const match = console0.pool.find(p => p.id.toLowerCase() === hint || p.name.toLowerCase().includes(hint));
      if (!match) return { type: 'error', message: `Nothing in your pool matches "${hint}".` };
      q.push(match.id);
      dflags.pirate_queue = q;
      break;
    }
    case 'remove': {
      const n = parseInt(args[1], 10);
      if (!(n >= 1 && n <= q.length)) return { type: 'error', message: `Remove which? 1–${q.length}.` };
      const idx = n - 1;
      q.splice(idx, 1);
      dflags.pirate_queue = q;
      const cur = dflags.pirate_cursor | 0;
      if (idx < cur) dflags.pirate_cursor = cur - 1;
      else if (idx === cur) dflags.pirate_started_ms = Date.now(); // now points at the next item
      break;
    }
    case 'move': {
      const from = parseInt(args[1], 10) - 1, to = parseInt(args[2], 10) - 1;
      if (!(from >= 0 && from < q.length && to >= 0 && to < q.length)) return { type: 'error', message: `Move which? air move <n> <m> (1–${q.length}).` };
      const [it] = q.splice(from, 1);
      q.splice(to, 0, it);
      dflags.pirate_queue = q;
      break;
    }
    case 'crawl': {
      // From `raw` — `args` is built off `raw.toLowerCase()`, and a breaking-news
      // crawl that arrives in lower case is not the taunt anybody typed. Same rule
      // the emergency console's ticker follows.
      const text = String(raw || '').replace(/^\s*air\s+\S+\s*/i, '').trim();
      dflags.pirate_crawl = (!text || text.toLowerCase() === 'off') ? null : text.slice(0, 200);
      break;
    }
    default:
      return { type: 'error', message: 'air [open|play|stop|skip|loop <mode>|add <name>|remove <n>|move <n> <m>|crawl <text|off>|close]' };
  }

  if (touched) {
    if (dflags.pirate_cursor > Math.max(0, q.length - 1)) dflags.pirate_cursor = Math.max(0, q.length - 1);
    await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
    _evictDeckZone(deck.zone_id);
    _pirateCache.delete(deck.zone_id);
    deck.flags = dflags; // reflect edits in the console payload below
  }
  return buildPirateConsole(deck, player);
}

async function cmdLoadCassette(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  // Usage: load cassette [<name>]  — lists carried cassettes; loads by name if given
  const { rows: invRows } = await query(
    `SELECT pi.id AS inv_id, i.id AS item_id, i.name, i.flags, i.tags FROM player_inventory pi
       JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id=$1 AND pi.is_equipped=0 AND pi.container_id IS NULL
        AND (jsonb_exists(i.tags,'media_cassette') OR (i.flags->>'media_cassette')='true')
      ORDER BY i.name`,
    [player.id]
  );
  if (!invRows.length) return { type: 'output', message: 'You have no cassette to load.' };

  // Strip the media-format keywords to get an optional name filter, so both
  // `load cassette <show>` and `load chip <zone>` narrow to the right item.
  const FORMAT_WORDS = new Set(['cassette', 'chip', 'datachip', 'footage']);
  const nameFilter = args.filter(a => !FORMAT_WORDS.has(a.toLowerCase())).join(' ').trim().toLowerCase();

  if (invRows.length > 1 && !nameFilter) {
    const lines = invRows.map((r, i) =>
      `  <span class="action-link" data-action="load" data-target="cassette ${r.name}">${i + 1}. ${r.name}</span>`
    ).join('\n');
    return { type: 'output', message: `You have multiple cassettes. Which one?\n${lines}` };
  }

  let cassette = invRows[0];
  if (nameFilter) {
    const match = invRows.find(r => r.name.toLowerCase().includes(nameFilter));
    if (!match) return { type: 'output', message: `You don't have a cassette matching "${nameFilter}".` };
    cassette = match;
  }
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return { type: 'output', message: "There's no media deck here." };
  const dflags = _deckFlags(deck);
  const lock = _deckLockError(dflags, player);
  if (lock) return lock;
  const broadcastId = cassette.tags?.broadcast_id || cassette.flags?.broadcast_id;
  if (!broadcastId) return { type: 'output', message: 'That cassette has no broadcast loaded.' };

  // A surveillance chip's broadcast is minted lazily — only here, when it's
  // actually loaded into a deck — so unaired chips don't pile hidden broadcasts
  // up in the library. Rebuild it from the clip's frames on demand.
  const clipId = cassette.tags?.clip_id || cassette.flags?.clip_id;
  if (clipId) {
    const { rows: cl } = await query(
      `SELECT c.frames, z.name AS zone_name FROM security_clips c
         LEFT JOIN zones z ON z.id = c.zone_id WHERE c.id=$1`, [clipId]);
    if (!cl.length) return { type: 'output', message: 'That datachip is corrupted: its footage is gone.' };
    const frames = Array.isArray(cl[0].frames) ? cl[0].frames : [];
    await ensureClipBroadcast(broadcastId, `Footage: ${cl[0].zone_name || 'UNKNOWN'}`, frames, 4);
  }

  const cassettes = Array.isArray(dflags.deck_cassettes) ? [...dflags.deck_cassettes] : [];
  if (!cassettes.includes(broadcastId)) cassettes.push(broadcastId);
  dflags.deck_cassettes = cassettes;
  dflags.deck_active = broadcastId;
  // One input at a time — putting a tape in pulls any patched camera feed.
  if (dflags.deck_cam_source) { dflags.deck_cam_source = null; _camPatchCache.delete(deck.id); }

  // Restore any schedule slots that were saved when this cassette was ejected.
  const channelId = dflags.channel_id || null;
  const ejected = typeof dflags.deck_ejected_slots === 'object' && !Array.isArray(dflags.deck_ejected_slots)
    ? dflags.deck_ejected_slots
    : {};
  const slotsToRestore = ejected[broadcastId] || [];
  if (slotsToRestore.length && channelId) {
    for (const slot of slotsToRestore) {
      await query(
        `INSERT INTO media_channel_playlist (id,channel_id,broadcast_id,start_time,duration_override,priority,conditions,slot_type)
         VALUES ($1,$2,$3,$4,$5,0,$6,$7)
         ON CONFLICT DO NOTHING`,
        [randomUUID(), channelId, broadcastId, slot.start_time, slot.duration_override || null,
         JSON.stringify(slot.conditions || []), slot.slot_type || 'broadcast']
      );
    }
    delete ejected[broadcastId];
    dflags.deck_ejected_slots = ejected;
  }

  // Un-hide the broadcast in the library now that its cassette is back in a deck.
  await query(`UPDATE media_broadcasts SET tags = COALESCE(tags,'{}')::jsonb - 'cassette_ejected' WHERE id=$1`, [broadcastId]);

  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  if (channelId && slotsToRestore.length) await loadChannelRuntimes();
  // Move the cassette item into the deck container rather than destroying it.
  await query('UPDATE player_inventory SET container_id=$1 WHERE id=$2', [deck.id, cassette.inv_id]);
  _evictDeckZone(player.current_zone);
  _pushTvDeckSafe(player);
  return { type: 'output', message: `You slide the cassette into the deck. It clunks into place and starts playing.` };
}

function _slugify(name) {
  return String(name || '').toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'untitled';
}

// Upsert the canonical cassette item for a broadcast (deterministic id
// item_cassette_<showname>) so the eject path and the dev-panel import path converge on
// one item definition rather than creating duplicates. Only one cassette may exist per
// broadcast — no numbered variants — so a name collision with a *different* broadcast
// throws instead of overwriting. Returns the item id.
async function _ensureCassetteItem(broadcastId, broadcastName) {
  const itemId = `item_cassette_${_slugify(broadcastName)}`;
  const existing = getItem(itemId);
  if (existing) {
    const existingBroadcastId = existing.tags?.broadcast_id;
    if (existingBroadcastId && existingBroadcastId !== broadcastId) {
      const err = new Error(`A cassette named "${broadcastName}" already exists for a different broadcast. Rename the broadcast to create a distinct cassette.`);
      err.code = 'CASSETTE_NAME_COLLISION';
      throw err;
    }
  }
  await query(
    `INSERT INTO items (id, name, description, type, weight, value, tags)
     VALUES ($1,$2,$3,'media',100,0,$4)
     ON CONFLICT (id) DO UPDATE SET name=$2, tags=$4`,
    [itemId, `Cassette: ${broadcastName}`, `A media cassette labeled "${broadcastName}".`,
     JSON.stringify({ media_cassette: true, broadcast_id: broadcastId, unique: true })]
  );
  await reloadItem(itemId);
  return itemId;
}

// Materialize a surveillance clip as a hidden, loop-playing scripted broadcast so
// its datachip doubles as a "mini-cassette": loadable in any media deck and played
// on the zone's TVs. enabled=0 keeps it out of the scheduled library — it only
// airs when someone physically loads the chip. Called from the surveillance
// plugin (physicalizeClip) via dynamic import; idempotent per clip.
export async function ensureClipBroadcast(broadcastId, name, frames, intervalSec = 4) {
  // Each captured frame is a fully-rendered zone line — dialogue (`kind:'say'`,
  // e.g. `Bob says, "…"`) or narrated activity (`kind:'event'` — arrivals, exits,
  // emotes, actions). Preserve that distinction so the reel airs like a broadcast.
  const lines = (frames || [])
    .map(f => (typeof f === 'string'
      ? { text: f, kind: 'event' }
      : { text: f?.text, kind: f?.kind === 'say' ? 'say' : 'event' }))
    .filter(l => l.text);
  if (!lines.length) return;

  // Flat messages kept for back-compat + duration fallback; the graph is what
  // actually airs. Build a linked say-node chain (the same shape the BSM compiler
  // emits) so playback walks it through tickBroadcastGraph exactly like an authored
  // broadcast: dialogue frames use style 'verbatim' — aired as captured AND leaked
  // to bystanders as [TV] speech — while narrated action/arrival frames air as
  // plain lines (no bystander leak, mirroring an npc_action node). holdMs matches
  // message_interval so the graph's measured duration lines up with real pacing
  // (pirate auto-advance, deck loop).
  const messages = lines.map(l => ({ text: l.text }));
  const nodes = { start: { type: 'start', next: lines.length ? 'clip_0' : null } };
  lines.forEach((l, i) => {
    nodes[`clip_${i}`] = {
      type: 'say',
      text: l.text,
      style: l.kind === 'say' ? 'verbatim' : 'raw',
      holdMs: intervalSec * 1000,
      next: i < lines.length - 1 ? `clip_${i + 1}` : null,
    };
  });
  const graph = { _start: 'start', nodes };

  await query(
    `INSERT INTO media_broadcasts (id, name, description, category, playback_mode, messages, message_interval, broadcast_graph, loop, enabled)
     VALUES ($1,$2,$3,'surveillance','scripted',$4::jsonb,$5,$6::jsonb,1,0)
     ON CONFLICT (id) DO UPDATE SET name=$2, messages=$4::jsonb, message_interval=$5, broadcast_graph=$6::jsonb`,
    [broadcastId, name, 'Recovered surveillance footage.', JSON.stringify(messages), intervalSec, JSON.stringify(graph)]
  );
}

async function cmdEjectCassette(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return { type: 'output', message: "There's no media deck here." };
  const dflags = _deckFlags(deck);
  const lock = _deckLockError(dflags, player);
  if (lock) return lock;
  if (!dflags.deck_active) return { type: 'output', message: 'The deck is empty.' };
  const broadcastId = dflags.deck_active;

  // Pop the cassette back into the player's hands — find it in the deck container first.
  const { rows: bcNameRows } = await query('SELECT name FROM media_broadcasts WHERE id=$1', [broadcastId]);
  const broadcastName = bcNameRows[0]?.name || 'Untitled';
  const itemId = `item_cassette_${_slugify(broadcastName)}`;

  const { rows: deckInv } = await query(
    `SELECT pi.id FROM player_inventory pi WHERE pi.container_id=$1 AND pi.item_id=$2 LIMIT 1`,
    [deck.id, itemId]
  );
  if (deckInv.length) {
    // Move existing cassette item from deck container back to player inventory.
    await query('UPDATE player_inventory SET container_id=NULL, player_id=$1, is_equipped=0 WHERE id=$2', [player.id, deckInv[0].id]);
  } else {
    // Fallback for decks loaded before the container migration: create a fresh item.
    try {
      await _ensureCassetteItem(broadcastId, broadcastName);
    } catch (err) {
      if (err.code === 'CASSETTE_NAME_COLLISION') return { type: 'error', message: err.message };
      throw err;
    }
    const { rows: existingInv } = await query(
      `SELECT id FROM player_inventory WHERE player_id=$1 AND item_id=$2 LIMIT 1`,
      [player.id, itemId]
    );
    if (!existingInv.length) {
      await query('INSERT INTO player_inventory (id, player_id, item_id, quantity) VALUES ($1,$2,$3,1)',
        [randomUUID(), player.id, itemId]);
    }
  }

  // Mark the broadcast as cassette-ejected so it disappears from the library until reloaded.
  await query(`UPDATE media_broadcasts SET tags = COALESCE(tags,'{}')::jsonb || '{"cassette_ejected":true}' WHERE id=$1`, [broadcastId]);

  // Pull every occurrence of this broadcast from the channel's schedule and remember the slots
  // so they can be restored if the cassette is reloaded.
  // …unless the deck is on the VCR input, which has no schedule to pull from. Every
  // VCR shares that one channel row, so this delete used to be able to wipe slots a
  // different deck across town was reading. See isDeckInputChannel.
  const channelId = isDeckInputChannel(dflags.channel_id) ? null : (dflags.channel_id || null);
  if (channelId) {
    const { rows: plRows } = await query(
      `SELECT start_time, duration_override, conditions, slot_type FROM media_channel_playlist
        WHERE channel_id=$1 AND broadcast_id=$2`,
      [channelId, broadcastId]
    );
    if (plRows.length) {
      const ejected = typeof dflags.deck_ejected_slots === 'object' && !Array.isArray(dflags.deck_ejected_slots)
        ? { ...dflags.deck_ejected_slots }
        : {};
      ejected[broadcastId] = plRows.map(r => ({
        start_time:        r.start_time,
        duration_override: r.duration_override,
        conditions:        typeof r.conditions === 'string' ? JSON.parse(r.conditions) : (r.conditions || []),
        slot_type:         r.slot_type || 'broadcast',
      }));
      dflags.deck_ejected_slots = ejected;
      await query('DELETE FROM media_channel_playlist WHERE channel_id=$1 AND broadcast_id=$2', [channelId, broadcastId]);
    }
  }

  // Remove it from the deck's library entirely — the program stops, the deck goes idle.
  dflags.deck_cassettes = (Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [])
    .filter(id => id !== broadcastId);
  dflags.deck_active = null;
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  if (channelId) await loadChannelRuntimes();
  _evictDeckZone(player.current_zone);
  _pushTvDeckSafe(player);
  return { type: 'output', message: `You eject the cassette. The screen dissolves into static.` };
}

// ── uplink [on|off] — the switch on the flight case ──────────────────────────
//
// `deck_off` shipped as a flag with no way to reach it. The kit was documented as
// something a person could switch off, the transmission check read the flag, and
// nothing in the game could write it — the only writer in the repo was the regress
// suite. This is that switch.
//
// It is deliberately NOT owner-gated the way `load`/`eject`/`pirate` are. Those
// answer to a station's control interface; this is a flight case standing open on a
// church floor, and somebody walking past and killing it is precisely the
// interference the whole on-location model exists to make possible. Taking a
// programme off air by reaching down and flipping a switch should not require
// pirate firmware.
//
// No SIFT: a room has one of these or it has none.
//
// The same switch is on a ground's OB deck (`flags.ob_deck`), the rack in the pressbox
// that sends the game to KSAB5. Killing it takes the ground's picture off KSAB5 and the
// ch 7 relay; the game goes on (groundCoverage).
async function cmdUplink(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const deck = (getZoneFurniture(player.current_zone) || []).find(f => f?.flags?.portable_mediadeck || f?.flags?.ob_deck);
  if (!deck) return { type: 'output', message: "There's no portable mediadeck here." };

  const dflags = _deckFlags(deck);
  const ob = !!dflags.ob_deck && !dflags.portable_mediadeck;
  const isOff = !!dflags.deck_off;
  const want = String(args?.[0] || '').toLowerCase();

  if (want !== 'on' && want !== 'off') {
    if (ob) return { type: 'output', message: isOff
      ? `The ${deck.name} is dark and its line lamp is out. ${teachVerb('uplink on')} brings it back.`
      : `The ${deck.name} is running, its line lamp lit green. ${teachVerb('uplink off')} kills it.` };
    return { type: 'output', message: isOff
      ? `The ${deck.name} stands dark, its pairing lights out. ${teachVerb('uplink on')} wakes it.`
      : `The ${deck.name} is running, pairing lights stepping down one side. ${teachVerb('uplink off')} kills it.` };
  }

  const turnOff = want === 'off';
  if (turnOff === isOff) {
    return { type: 'output', message: turnOff ? "It's already off." : "It's already running." };
  }
  if (turnOff) dflags.deck_off = true; else delete dflags.deck_off;
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });

  const noun = ob ? 'OB deck' : 'mediadeck';
  sendToZone(player.current_zone, { type: 'zone_event', message: turnOff
    ? `${player.handle} reaches down and kills the ${noun}. Its lights go out one after another.`
    : `${player.handle} wakes the ${noun}. Its lights come up one after another and settle.` }, player.id);

  return { type: 'output', message: turnOff
    ? 'You kill the uplink. Whatever this room was sending stops here.'
    : `You bring the uplink up. The lights settle and the ${ob ? 'deck' : 'case'} starts talking to the studio.` };
}

// Silent panel re-push for an already-open deck panel. `load` and `eject` both
// change what the machine is holding but answered with prose only, so the panel
// they were pressed from went stale — the ejected tape stayed drawn in the slot
// and stayed listed in the library until the player closed and re-opened the
// deck. The client fires this once its transport animation has finished, so the
// authoritative state lands after the cassette has visibly left the machine.
// Returns null (never an error line): this is client automation, and a player who
// walked out of the room mid-animation should get silence, not a complaint.
async function cmdDeckRefresh(args, raw, player) {
  if (!player) return null;
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return null;
  if (_deckLockError(_deckFlags(deck), player)) return null;
  await buildMediaDeckPanel(deck.id, player);   // pushes mediadeck_panel; message discarded
  return null;
}

// Select a cassette already in the deck's library (no need to carry it again).
async function cmdSelectCassette(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const broadcastId = args[0];
  if (!broadcastId) return { type: 'error', message: 'Select which cassette? Use the deck panel or "select <id>".' };
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return { type: 'output', message: "There's no media deck here." };
  const dflags = _deckFlags(deck);
  const lock = _deckLockError(dflags, player);
  if (lock) return lock;
  const cassettes = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
  if (!cassettes.includes(broadcastId)) return { type: 'output', message: "That cassette isn't in this deck." };
  dflags.deck_active = broadcastId;
  if (dflags.deck_cam_source) { dflags.deck_cam_source = null; _camPatchCache.delete(deck.id); }
  _evictDeckZone(player.current_zone);
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  // `selectcassette <id> tv` — pressed from the set's own strip, which is not a
  // reason to throw the full deck chassis up over the television the player is
  // watching. Refresh the strip in place instead.
  if ((args[1] || '').toLowerCase() === 'tv') {
    await pushTvDeck(player);
    return { type: 'noop' };
  }
  return buildMediaDeckPanel(deck.id, player);
}

// ── Cam patch: a SPECTER feed as the deck's input ─────────────────────────────
// A consumer deck takes one input at a time. Normally that's a cassette; with
// SPECTER installed it can be one of your own cameras instead, and the set in the
// room shows the live feed. Deliberately mini-deck only: a domestic deck
// transmits nothing, so patching a cam into it puts the feed on YOUR wall and
// nowhere else. Putting a spy cam on a city channel stays the piracy route
// (`pirate` → `live`), which is a crime and should keep costing what it costs.
const _CAM_PATCH_TTL = 4000;
let _specterMod = null;
async function _specter() {
  if (!_specterMod) _specterMod = await import('../surveillance/index.js').catch(() => null);
  return _specterMod;
}

// deckId -> { ts, snap } — the frame path runs on the 5s channel tick, so the
// resolved frame is memoized. surveillance's own helpers are cache-backed too,
// so a patched deck adds no query per tick.
const _camPatchCache = new Map();
async function _camPatchSnap(deckId, src) {
  const now = Date.now();
  const hit = _camPatchCache.get(deckId);
  if (hit && now - hit.ts < _CAM_PATCH_TTL) return hit.snap;
  const mod = await _specter();
  // No owner id is passed (or stored on the flag): furniture flags are content, and
  // a player id has no business in an exportable row. Ownership was checked when the
  // jack went in, and the device row remains the authority on who owns the camera.
  const snap = mod ? await mod.camPatchFrame(src.deviceId, null) : null;
  _camPatchCache.set(deckId, { ts: now, snap });
  return snap;
}

// The line a patched deck puts on the set. Null when the feed is dark, which the
// TV renders as static — the same thing an empty deck does.
async function _camPatchMessage(deck, dflags, nowMs) {
  const src = dflags.deck_cam_source;
  if (!src?.deviceId) return null;
  const snap = await _camPatchSnap(deck.id, src);
  const slot = Math.floor(nowMs / 5000);
  if (!snap) {
    // The camera is gone for good (burnt out, smashed, retrieved) — drop the patch
    // rather than leaving a dead input wired in. Lazy, so nothing has to know to
    // come and tidy up after a device dies; the branch runs at most once.
    const dead = _deckFlags(deck);
    dead.deck_cam_source = null;
    await updateFurniture(deck.id, { flags: JSON.stringify(dead) });
    _camPatchCache.delete(deck.id);
    _evictDeckZone(deck.zone_id);
    return { text: `[CAM · ${src.label || 'FEED'}] ◌ NO SIGNAL: the camera is gone.`, style: 'raw', key: `campatch:${slot}` };
  }
  if (snap.status !== 'ok' && snap.status !== 'spoofed') {
    const label = snap.status === 'jammed' ? 'JAMMED' : snap.status === 'damaged' ? 'DAMAGED' : snap.status === 'painted' ? 'PAINTED OVER' : 'NO SIGNAL';
    return { text: `[CAM · ${snap.label}] ▓ ${label}`, style: 'raw', key: `campatch:${slot}` };
  }
  if (!snap.frame) return null;
  return { text: `[CAM · ${snap.label}] ${snap.frame}`, style: 'raw', key: `campatch:${slot}` };
}

// patch <cam name> | patch tape | patch off
async function cmdPatch(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return { type: 'output', message: "There's no media deck here." };
  const dflags = _deckFlags(deck);
  if (!dflags.mini_deck) {
    return { type: 'output', message: 'Station decks take their feed from the gallery, not from you. Cut a camera live from the pirate console instead.' };
  }
  const lock = _deckLockError(dflags, player);
  if (lock) return lock;

  const mod = await _specter();
  if (!mod || !(await mod.isSpecterInstalled(player))) {
    return { type: 'output', message: 'The deck has a spare input jack, but nothing to plug into it. You would need SPECTER on your tablet to see a camera at all.' };
  }

  const wanted = args.join(' ').trim().toLowerCase();
  const clear = !wanted || wanted === 'off' || wanted === 'tape' || wanted === 'cassette' || wanted === 'none';

  if (clear && dflags.deck_cam_source) {
    dflags.deck_cam_source = null;
    await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
    _camPatchCache.delete(deck.id);
    _evictDeckZone(player.current_zone);
    _pushTvDeckSafe(player);
    return { type: 'output', message: `You pull the jack. The ${deck.name} goes back to its own tape.` };
  }

  const sources = await mod.camSourcesFor(player.id);
  if (!sources.length) {
    return { type: 'output', message: 'You have no cameras out there to watch. Plant one first.' };
  }
  if (clear) {
    const lines = sources.map((s, i) =>
      `  <span class="action-link" data-action="patch" data-target="${s.label}">${i + 1}. ${s.label}</span>`
    ).join('\n');
    return { type: 'output', message: `Patch which feed into the ${deck.name}?\n${lines}` };
  }
  const pick = sources.find(s => s.label.toLowerCase().includes(wanted));
  if (!pick) return { type: 'output', message: `You have no camera matching "${wanted}".` };

  // One input at a time: patching a feed in stops the tape (the cassette stays in
  // the deck's library, so pulling the jack resumes exactly where it was).
  dflags.deck_cam_source = { deviceId: pick.deviceId, label: pick.label, zoneId: pick.zoneId };
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  _camPatchCache.delete(deck.id);
  _evictDeckZone(player.current_zone);
  _pushTvDeckSafe(player);

  const state = dflags.channel_id ? channelRuntime.get(dflags.channel_id) : null;
  const chan = state?.number != null ? ` Put the set on channel ${state.number}.` : '';
  return { type: 'output', message: `You thumb the input over. The ${deck.name} takes the feed from <b>${pick.label}</b>.${chan}` };
}

// ── Cam patch: the SPECTER app's seam ────────────────────────────────────────
// The tablet's SPECTER app patches a focused camera straight into the deck in the
// room, so the flow is "see the cam, send it to the screen" without typing. Both
// helpers are the app's ONLY route in — the gates (mini deck only, SPECTER
// installed, cam is yours) stay in this file rather than being restated there.

// The consumer deck in this zone, if any — what the app needs to know whether to
// offer the output at all. Reads the live furniture cache; no query.
export function miniDeckHere(zoneId) {
  const deck = _zoneDeck(zoneId);
  if (!deck) return null;
  const dflags = deck.flags && typeof deck.flags === 'object' ? deck.flags : {};
  if (!dflags.mini_deck) return null;
  return { deckId: deck.id, name: deck.name, camDeviceId: dflags.deck_cam_source?.deviceId || null };
}

// Patch (or unpatch) one camera by id. Returns a short line for the app to echo.
export async function patchCamToDeck(player, deviceId) {
  const here = miniDeckHere(player.current_zone);
  if (!here) return "There's no deck here to take the feed.";
  const mod = await _specter();
  if (!mod || !(await mod.isSpecterInstalled(player))) return "SPECTER isn't installed.";
  const deck = getFurnitureById(here.deckId);
  if (!deck) return "There's no deck here to take the feed.";
  const dflags = _deckFlags(deck);

  if (here.camDeviceId === deviceId) {
    dflags.deck_cam_source = null;
  } else {
    const src = (await mod.camSourcesFor(player.id)).find(s => s.deviceId === deviceId);
    if (!src) return "That camera isn't yours.";
    dflags.deck_cam_source = { deviceId: src.deviceId, label: src.label, zoneId: src.zoneId };
    dflags.deck_active = dflags.deck_active || null;
  }
  await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
  _camPatchCache.delete(deck.id);
  _evictDeckZone(player.current_zone);
  return dflags.deck_cam_source
    ? `Feed patched into the ${deck.name}.`
    : `Feed pulled from the ${deck.name}.`;
}

// ── Media Deck panel (client overlay) ─────────────────────────────────────────

function _deckLightState(channelType, deckActive) {
  if (channelType === 'live') return 'green';
  if (deckActive || channelType) return 'orange'; // scripted/news channel or tape inserted
  return 'red';
}

// A consumer tape player transmits nothing, so LIVE/ON AIR is meaningless on it —
// the only question it can answer is whether the tape is actually running, and
// that needs the SET as well as the tape: loaded and ready is still not playing
// if the television above it is showing a station. Same rule the examine readout
// uses (server/engine/commands/world.js), so the panel and the room agree.
function _miniDeckPlayback(deck, dflags, deckNumber) {
  // A patched camera counts as an input: there's no tape running, but the deck is
  // feeding the set, so "not playing — nothing loaded" would be a lie.
  const cam = dflags.deck_cam_source?.deviceId ? dflags.deck_cam_source : null;
  const isLoad = cam ? true : !!dflags.deck_active;
  const tuned = getZoneFurniture(deck.zone_id)
    .map(x => Number(x.flags?.tuned_channel))
    .filter(n => Number.isFinite(n));
  const onInput = deckNumber != null && tuned.includes(deckNumber);
  const camLabel = cam?.label || null;
  if (!isLoad) return { playing: false, whyNot: 'nothing loaded', camLabel };
  if (!tuned.length) return { playing: false, whyNot: 'the set is off', camLabel };
  if (!onInput) return { playing: false, whyNot: `the set is on channel ${tuned[0]}`, camLabel };
  return { playing: true, whyNot: null, camLabel };
}

async function buildMediaDeckPanel(deckId, player) {
  const deck = getFurnitureById(deckId);
  if (!deck) return { type: 'error', message: 'Deck not found.' };
  const dflags = _deckFlags(deck);
  const channelId = dflags.channel_id || null;
  const state = channelId ? channelRuntime.get(channelId) : null;

  const cassetteIds = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
  let cassettes = [];
  if (cassetteIds.length) {
    const { rows: bcRows } = await query(
      `SELECT id, name, category FROM media_broadcasts WHERE id = ANY($1)`,
      [cassetteIds]
    );
    cassettes = cassetteIds
      .map(id => bcRows.find(b => b.id === id))
      .filter(Boolean)
      // A surveillance clip loaded as a cassette is a MicroReel — a compact tape
      // that seats inside a full shell. The client renders it as a nested
      // mini-cassette. Flagged by the clip broadcast id/category, not the name.
      .map(b => ({ ...b, mini: String(b.id).startsWith('bc_clip_') || b.category === 'surveillance' }));
    // Prune dangling cassette ids whose broadcast was deleted, so stale
    // raw ids (e.g. "bc_1234567890") don't linger in the deck's library.
    if (cassettes.length !== cassetteIds.length) {
      dflags.deck_cassettes = cassettes.map(c => c.id);
      if (dflags.deck_active && !dflags.deck_cassettes.includes(dflags.deck_active)) dflags.deck_active = null;
      await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
    }
  }

  // Read-only schedule preview — today's playlist slots for the linked channel.
  let schedule = [];
  if (channelId) {
    const { rows: plRows } = await query(
      `SELECT p.start_time, p.duration_override, p.days, b.name AS broadcast_name
         FROM media_channel_playlist p LEFT JOIN media_broadcasts b ON b.id = p.broadcast_id
        WHERE p.channel_id=$1 ORDER BY p.start_time`,
      [channelId]
    );
    // TODAY's running order — the whole grid is every day of the week, so a slot that
    // doesn't air on this weekday has no business in a "today" preview. Without this,
    // the two shows that share KSAB's 18:00 window both listed every night and the
    // deck advertised the one that wasn't on.
    const dow = getEnvironmentState()?.dayOfWeek;
    schedule = plRows.filter(r => dow == null || _slotAirsOn(r, dow)).map(r => ({
      startTime: r.start_time,
      name: r.broadcast_name || '(untitled)',
    }));
  }

  let channelType = state?.channelType ?? null;
  if (!channelType && channelId) {
    const { rows: chTypeRows } = await query('SELECT channel_type FROM media_channels WHERE id=$1 AND enabled=1', [channelId]);
    channelType = chTypeRows[0]?.channel_type ?? null;
  }
  const lightState = _deckLightState(channelType, dflags.deck_active);

  // A branded consumer unit reports on its own terms: no LIVE lamp, no transport
  // window, one amber bar. `deck_brand` is content, so an unbranded deck sends
  // nothing new here and the client keeps the studio chassis it always had.
  const isMini = !!dflags.mini_deck;
  const brand = typeof dflags.deck_brand === 'string' ? dflags.deck_brand.trim() : '';
  let miniState = null;
  if (isMini) {
    let deckNumber = state?.number ?? null;
    if (deckNumber == null && channelId) {
      const { rows: nRows } = await query('SELECT number FROM media_channels WHERE id=$1', [channelId]);
      deckNumber = nRows[0]?.number ?? null;
    }
    miniState = _miniDeckPlayback(deck, dflags, deckNumber);
  }

  const { rows: invRows } = await query(
    `SELECT i.name FROM player_inventory pi
       JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id=$1 AND pi.is_equipped=0 AND pi.container_id IS NULL
        AND (jsonb_exists(i.tags,'media_cassette') OR (i.flags->>'media_cassette')='true')
      ORDER BY i.name`,
    [player.id]
  );

  // Only a consumer deck has a spare input, and only a SPECTER user can use it.
  let specterOn = false;
  if (isMini) {
    const mod = await _specter();
    specterOn = mod ? await mod.isSpecterInstalled(player).catch(() => false) : false;
  }

  sendToPlayer(player.id, {
    type: 'mediadeck_panel',
    deckId: deck.id,
    deckName: deck.name,
    channelId,
    channelName: state?.name || null,
    channelNumber: state?.number ?? null,
    channelType,
    lightState,
    isMini,
    brand: brand || null,
    // Branding, cabinet and noise are three separate axes on purpose: a cheap
    // branded unit is loud with chunky piano keys, and an expensive one takes the
    // cassette from you without a sound. Inferring silence from "is it branded"
    // would make every future budget deck a whisper-quiet slab.
    deckStyle: brand ? (dflags.deck_style || 'slab') : null,
    silent: !!dflags.deck_silent,
    playing: miniState ? miniState.playing : null,
    whyNot: miniState ? miniState.whyNot : null,
    camLabel: miniState ? miniState.camLabel : null,
    // Whether to offer the spare input at all. A player without SPECTER never sees
    // the row, so the deck doesn't advertise a surface they can't reach.
    specter: specterOn,
    activeCassetteId: dflags.deck_active || null,
    cassettes,
    schedule,
    inventoryCassettes: invRows.map(r => ({ name: r.name })),
    isAdminOrDev: player.role === 'admin' || player.role === 'dev',
  });
  return { type: 'output', message: `You examine the ${deck.name}.` };
}

// ── The deck AS PART OF THE SET ───────────────────────────────────────────────
// A consumer tape player under a television is one appliance to the person in the
// room, so the room pane stops listing it (server/engine/commands/describe.js,
// `attachChildren`) and the television's own display carries a REDUCED transport
// instead: what's in it, what else is on the shelf, eject, and put a tape in.
//
// Reduced is the point. The full `mediadeck_panel` chassis — the studio LIVE lamp,
// the schedule preview, the SPECTER cam input, the pirate console — stays behind
// `use <deck>`; nothing here is a second implementation of it, every control is a
// verb string the player could have typed.
//
// Same derivation rule as the room pane, and deliberately so: absorb only where a
// mis-attribution is impossible (exactly one consumer deck, exactly one set, or a
// pinned `flags.attached_to`). Anything ambiguous keeps its own furniture row and
// gets no strip, rather than the two surfaces disagreeing about which set the
// deck is under.
function _absorbedDeckFor(zoneId) {
  const pieces = getZoneFurniture(zoneId) || [];
  const receivers = pieces.filter(f => f.flags?.tv && f.flags?.broadcast_receiver);
  if (receivers.length !== 1) return null;
  const decks = pieces.filter(f => f.flags?.mini_deck && f.flags && 'media_deck' in f.flags)
    .filter(f => !f.flags.attached_to || f.flags.attached_to === receivers[0].id);
  if (decks.length !== 1) return null;
  return decks[0];
}

// Push (or clear) the set's deck strip. Fire-and-forget from every path that
// changes what the machine is holding; the client draws nothing when there's no
// deck, so a room with a bare television gets an explicit null rather than a
// stale strip left over from the last flat you stood in.
async function pushTvDeck(player) {
  if (!player || loggedPanelsSync(player)) return;
  const deck = _absorbedDeckFor(player.current_zone);
  if (!deck) { sendToPlayer(player.id, { type: 'tv_deck', deck: null }); return; }
  const dflags = _deckFlags(deck);
  const ids = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
  let cassettes = [];
  if (ids.length) {
    const { rows } = await query('SELECT id, name FROM media_broadcasts WHERE id = ANY($1)', [ids]);
    cassettes = ids.map(id => rows.find(r => r.id === id)).filter(Boolean);
  }
  const { rows: invRows } = await query(
    `SELECT i.name FROM player_inventory pi
       JOIN items i ON i.id = pi.item_id
      WHERE pi.player_id=$1 AND pi.is_equipped=0 AND pi.container_id IS NULL
        AND (jsonb_exists(i.tags,'media_cassette') OR (i.flags->>'media_cassette')='true')
      ORDER BY i.name`,
    [player.id]
  );
  const channelId = dflags.channel_id || null;
  const deckNumber = channelId ? (channelRuntime.get(channelId)?.number ?? null) : null;
  const playback = _miniDeckPlayback(deck, dflags, deckNumber);
  // The spare input, offered only to a player who has something to plug into it.
  // A player without SPECTER never sees the row, so the set doesn't advertise a
  // surface they can't reach — the same rule the full deck panel follows.
  const specterMod = await _specter();
  const specterOn = specterMod ? await specterMod.isSpecterInstalled(player).catch(() => false) : false;
  sendToPlayer(player.id, {
    type: 'tv_deck',
    deck: {
      deckId: deck.id,
      deckName: deck.name,
      brand: typeof dflags.deck_brand === 'string' ? dflags.deck_brand.trim() || null : null,
      // The strip is drawn on a set the player is standing at, so the lock is the
      // same one the verbs enforce — a locked deck draws its state and refuses,
      // rather than offering controls that answer with an error line.
      locked: !canOperateDeck(dflags, player),
      activeCassetteId: dflags.deck_active || null,
      camLabel: playback.camLabel,
      specter: specterOn,
      playing: playback.playing,
      whyNot: playback.whyNot,
      // The channel the tape actually comes out on — a loaded deck shows nothing
      // until the set is tuned to it, which is the single most confusing thing
      // about a VCR and the one the strip can just fix with a button.
      deckChannel: deckNumber,
      cassettes: cassettes.map(c => ({ id: c.id, name: c.name })),
      carrying: invRows.map(r => ({ name: r.name })),
    },
  });
}

// Never let a strip refresh take down the verb that triggered it.
function _pushTvDeckSafe(player) { pushTvDeck(player).catch(() => {}); }

async function doUseMediaDeck(args, raw, player) {
  if (!player) return undefined;
  const nameHint = args.join(' ').toLowerCase();
  const zoneDecks = getZoneFurniture(player.current_zone).filter(f => f.flags && 'media_deck' in f.flags);
  const deck = nameHint ? zoneDecks.find(f => f.name?.toLowerCase().includes(nameHint)) : zoneDecks[0];
  if (!deck) return undefined;
  const dflags = _deckFlags(deck);
  const lock = _deckLockError(dflags, player);
  if (lock) return lock;
  // The captor gets the pirate console; an admin/dev gets the legacy management panel.
  // ⚠ THE PIRATE CHECK STAYS FIRST. The Echelon's console carries `media_deck`, so it
  // has always been a legal target for `pirate`, and a captor holding it must go on
  // getting the console their seizure earned them rather than an admin surface they
  // cannot work.
  if (dflags.pirate_owner === player.id) return buildPirateConsole({ ...deck, zone_id: player.current_zone }, player);
  // The emergency console is a different machine wearing the same flag: no channel, no
  // schedule, no transport, and every control on it is about what the city sees when
  // the switch is thrown. It gets its own surface.
  if ('emergency_deck' in dflags) return _emergencyReply(deck, player);
  return buildMediaDeckPanel(deck.id, player);
}

// ── Media Deck schedule-sync tick ─────────────────────────────────────────────
// Keeps a deck's active cassette aligned with the channel's current playlist
// slot, when that slot's broadcast is already in the deck's library. A deck
// with no matching cassette in its library is left alone (no auto-load of
// untouched/never-inserted tapes).
async function mediaDeckSyncTick() {
  // Decks come from the write-funneled world.furniture Map. This was a
  // `flags::text LIKE '%"media_deck"%'` full-table scan (casting every row's
  // JSONB to text, unindexable) every 30s. Key-presence match, exactly as the
  // LIKE tested — `media_deck` is only ever written `true`, so the two agree.
  // NOTE this tick stays periodic on purpose: it aligns a deck to whichever
  // playlist slot the GAME CLOCK has reached, and no edit event fires when time
  // rolls from one slot into the next. There is nothing to event-drive it off.
  const decks = [...world.furniture.values()].filter(f => f.flags && 'media_deck' in f.flags);
  if (!decks.length) return;
  const { minutes } = getEnvironmentState();
  const gameSecondsSinceMidnight = minutes * 60;

  // Each deck's channel slots come from _deckSyncSlots, built by
  // loadChannelRuntimes. This was a SELECT on media_channel_playlist every 30s,
  // which kept the database awake for as long as anyone was online, though the
  // playlist only changes when something writes it and every writer reloads.
  const deckStates = decks.map(deck => ({ deck, dflags: _deckFlags(deck) }));

  for (const { deck, dflags } of deckStates) {
    const channelId = dflags.channel_id;
    const cassettes = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
    if (!channelId || !cassettes.length) continue;
    if (isDeckInputChannel(channelId)) continue; // a VCR plays its own tape, not a timetable
    if (dflags.pirate_owner) continue; // a pirated deck answers only to its captor — don't auto-align it to the schedule

    const plRows = _deckSyncSlots.get(channelId) || [];
    const slot = plRows.find(p => gameSecondsSinceMidnight >= p.start_time && gameSecondsSinceMidnight < p.start_time + p.duration);
    if (!slot?.broadcast_id) continue;
    if (!cassettes.includes(slot.broadcast_id)) continue;
    if (dflags.deck_active === slot.broadcast_id) continue;

    dflags.deck_active = slot.broadcast_id;
    await updateFurniture(deck.id, { flags: JSON.stringify(dflags) }).catch(() => {});
  }
}

schedule('30s', () => mediaDeckSyncTick().catch(e => console.error('[broadcast] media deck sync error:', e.message)));

// ── Commands ─────────────────────────────────────────────────────────────────

// The receiver in a room, from the write-funneled world.furniture Map rather
// than a `flags::text LIKE '%broadcast_receiver%'` query. That LIKE cast every
// furniture row's JSONB to text (unindexable, and it matched keys AND values
// alike) on a per-command path; `broadcast_receiver` is only ever written
// `true`, so a truthy flag read is the same test the SQL was making — and it is
// the same read describe.js and _isTvOn already do.
function _zoneReceiver(zoneId) {
  return getZoneFurniture(zoneId).find(f => f.flags?.broadcast_receiver) || null;
}

async function cmdTune(args, raw, player, broadcast) {
  if (!player) return { type: 'error', message: 'No character.' };
  // `0` is the tape deck, not the off switch — the power button owns off (tap to
  // close the view, hold to switch the set off room-wide; see tv.js).
  const word = String(args[0] || '').toLowerCase();
  const channelNumber = word === 'off' ? TV_OFF : parseInt(args[0], 10);
  if (isNaN(channelNumber)) return { type: 'output', message: 'Usage: tune <channel number>. 0 is the tape deck. Hold the power button to switch the set off.' };

  // Find a broadcast_receiver furniture in the player's current zone
  const device = _zoneReceiver(player.current_zone);
  if (!device) return { type: 'output', message: "There's no broadcast-capable device here." };

  const result = await _applyTuning(device, channelNumber, player.current_zone);
  if (result.status === 'off') {
    sendToPlayer(player.id, { type: 'tv_off' });
    return { type: 'output', message: 'Device turned off.' };
  }
  if (result.status === 'not_found') return { type: 'output', message: `Channel ${channelNumber} not found.` };

  buildTvPanel(result.channel.id, player, channelNumber);
  return null; // silent — the TV panel itself reflects the new channel
}

function _furnitureEntryForZoneChannel(zoneId, channelId) {
  for (const entry of furnitureChannelIndex.values()) {
    if (entry.zoneId === zoneId && entry.channelId === channelId) return entry;
  }
  return null;
}

// The chassis skin of the (first) TV device in a zone, from its `tv_skin` flag.
// Falls back to 'crt' (the base chassis) for untuned/unknown sets.
function _tvSkinForZone(zoneId) {
  for (const entry of furnitureChannelIndex.values()) {
    if (entry.zoneId === zoneId && entry.deviceType === 'tv') return entry.skin || 'crt';
  }
  return 'crt';
}

// Whether a channel has something on this minute, for the dial's list (`onAir`). It's read off the running order, since
// `wasActive` is only kept by the tick for a channel somebody's tuned to. ⚠ Having a running order isn't having a
// programme: KSAB7 counted as on the air through its empty hours, so a set coming on, which skips a dark station
// (room-tv.js), sat on its off-air card with a game on KSAB5.
function _hasProgrammeNow(state, gameSecs, dayOfWeek) {
  if (emergencyOverride) return true;
  const playlist = state.playlist || [];
  if (state.scheduleMode !== 'daily' || !playlist.length) return !!state.wasActive || playlist.length > 0;
  const item = _pickDailySlot(playlist, gameSecs, dayOfWeek) || _slateMagazineItem(playlist, gameSecs, dayOfWeek);
  if (item) return item.slotType !== 'relay' || !!_relayedItem(state, item, gameSecs, dayOfWeek);
  return !!state.idleBroadcast?.messages?.length;
}

/** How many channels have something on this minute, of how many there are: memory only (plugins/blackdamp's pens). */
export function channelsOnAir() {
  const { minutes, dayOfWeek } = getEnvironmentState(), all = [...channelRuntime.values()].filter((s) => s.number != null);
  return { of: all.length, on: all.filter((s) => channelTransmitterLive(s) && _hasProgrammeNow(s, (minutes ?? 0) * 60, dayOfWeek)).length };
}

// `dest` picks the client surface: undefined/'panel' opens the standalone CRT set,
// 'tablet' feeds the Tablet TV app's viewport. A tablet has no furniture backing it,
// so dial/skin fall back to sane defaults instead of a zone device lookup.
function buildTvPanel(channelId, player, dialFrequency, dest) {
  // Display Mode `log` — no set opens; the broadcast arrives as log lines instead.
  //
  // ⚠ THE PANEL IS WHAT REGISTERS A VIEWER. `tv.watch` is emitted by the client
  // when the TV panel mounts (client/game/js/panels/tv.js `watchMsg`), so
  // suppressing the panel without doing this leaves the player unregistered — they
  // fall through to the rate-limited `[TV]` overheard line that non-watchers get,
  // which looks like the feature half-working and is worse than it plainly failing.
  // Caught in a browser; the comment that used to sit here asserted the opposite.
  //
  // So register directly and fire the same catch-up the panel would have got, which
  // is also exactly right for tuning in: you hear what's on NOW, not from the next
  // beat.
  if (loggedPanelsSync(player)) {
    const s = channelRuntime.get(channelId);
    tvWatchers.set(player.id, channelId);
    sendCatchUp(player.id, channelId);
    sendToPlayer(player.id, {
      type: 'output',
      message: s
        ? `<span class="msg-system">Tuned to <b>${s.number != null ? `${s.number} · ` : ''}${escAttr(s.stationName || s.name || channelId)}</b>. It plays out below: <b>tv off</b> to stop.</span>`
        : '<span class="msg-system">The set warms up on an empty channel.</span>',
    });
    // `noop`, never null: two callers return this value straight to the dispatcher
    // (`tv`, and the console path), and a null there reads as "no handler took the
    // verb" — the player would get `Unknown command` for a `tv` that had in fact
    // worked. The line above is pushed rather than returned so the fire-and-forget
    // callers (watch, the tablet tuner) tell the player too.
    return { type: 'noop' };
  }
  const state = channelRuntime.get(channelId);
  if (!state) return null;
  const isTablet = dest === 'tablet';
  const { minutes, dayOfWeek } = getEnvironmentState();
  const channelList = [...channelRuntime.values()]
    .filter(s => s.number != null)
    .sort((a, b) => a.number - b.number)
    .map(s => ({ number: s.number, name: s.name, channelId: s.channelId, onAir: channelTransmitterLive(s) && _hasProgrammeNow(s, (minutes ?? 0) * 60, dayOfWeek) }));
  // Resolve dialFrequency + chassis skin from the zone's TV device if not passed directly
  const fEntry = isTablet ? null : _furnitureEntryForZoneChannel(player.current_zone, channelId);
  if (dialFrequency === undefined) dialFrequency = fEntry?.dialFrequency ?? 0;
  sendToPlayer(player.id, {
    type: 'tv_panel',
    ...(isTablet ? { dest: 'tablet' } : {}),
    channelId,
    channelName: state.name || channelId,
    stationName: state.stationName || state.name || channelId,
    channelNumber: state.number ?? 0,
    // The VCR input is channel 0, and a set with no station resolves to 0 as well
    // (`state.number ?? 0`) — so the number alone can't tell "tape playing" from
    // "dial parked at 0.0". The client drew static for both. Say which one it is.
    deckInput: isDeckInputChannel(channelId),
    dialFrequency,
    skin: isTablet ? 'tablet' : (fEntry?.skin || _tvSkinForZone(player.current_zone)),
    channelType: state.channelType || 'playlist',
    theme: state.theme || null,
    channelList,
    sounds: {
      hum:      getAmbientDefByName('amb_tv_hum'),
      static:   getAmbientDefByName('amb_tv_static'),
      powerOn:  getSfxDefByName('tv_power_on'),
      powerOff: getSfxDefByName('tv_power_off'),
    },
  });
  // The set carries the tape player under it (see pushTvDeck). Tablet only: a
  // tablet has no furniture beneath it, so there is nothing to absorb.
  if (!isTablet) _pushTvDeckSafe(player);
  // If the channel is currently off-air, signal it immediately rather than waiting for the next tick
  if (!state.wasActive) {
    sendToPlayer(player.id, _offAirMessage(state, channelId));
  }
  return { type: 'output', message: 'You turn to the television.' };
}

// `tablettune <n>` — the Tablet TV app's dial. Unlike `tune`, it resolves the channel
// straight out of the in-memory runtime with no furniture lookup, because the tablet
// is its own receiver. `0` powers the app's screen down (drops the tuner registration).
async function cmdTabletTune(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  // Same dial as the wall set: `0` is the tape deck, `off` powers the app's
  // screen down. Keeping these consistent matters — a tablet standing in a room
  // with a deck in it should be able to watch the tape on 0 like anything else.
  const word = String(args[0] || '').toLowerCase();
  const channelNumber = word === 'off' ? TV_OFF : parseInt(args[0], 10);
  if (isNaN(channelNumber)) return { type: 'output', message: 'Usage: tablettune <channel number>, or <b>tablettune off</b>.' };

  if (channelNumber === TV_OFF) {
    // Just drop the tuner. Deliberately NO `tv_off` push: that message is the ROOM
    // set's power-off and the client routes it to the standalone CRT panel, so
    // sending it here would switch off the wall television because you turned your
    // tablet's screen down. The tablet's own power button closes its view locally.
    emit('tablet_tv.unwatch', { playerId: player.id });
    return null;
  }

  const state = [...channelRuntime.values()].find(s => s.number === channelNumber);
  if (!state) return null;   // silent — the dial sweeps across dead frequencies

  tabletTuners.set(player.id, state.channelId);
  buildTvPanel(state.channelId, player, channelNumber, 'tablet');
  return null; // silent — the tablet's TV viewport reflects the new channel
}

// The channel dial listing, for the Tablet TV app's screen. In-memory only — never
// a DB read (this is called on every tablet nav).
export function getTvChannelList() {
  return [...channelRuntime.values()]
    .filter(s => s.number != null)
    .sort((a, b) => a.number - b.number)
    .map(s => ({ number: s.number, name: s.stationName || s.name, channelId: s.channelId }));
}

export function getTabletTunedChannel(playerId) {
  return tabletTuners.get(playerId) || null;
}

function buildTvOffPanel(player, skin) {
  const channelList = [...channelRuntime.values()]
    .filter(s => s.number != null)
    .sort((a, b) => a.number - b.number)
    .map(s => ({ number: s.number, name: s.name, channelId: s.channelId }));
  sendToPlayer(player.id, {
    type: 'tv_panel',
    channelId: null,
    channelNumber: 0,
    channelName: '',
    stationName: '',
    channelType: null,
    theme: null,
    skin: skin || _tvSkinForZone(player.current_zone),
    channelList,
  });
  return { type: 'output', message: 'You turn to the television.' };
}

// The words a player uses for "the set" rather than for a specific piece of
// furniture. `use tv` / `watch the telly` must find a set named "battered
// television" or "wall screen", so these never become a name filter.
const TV_WORDS = new Set(['tv', 'tvs', 'television', 'televisions', 'set', 'monitor', 'screen', 'tele', 'telly', 'box']);

// Strip the article/preposition noise a clickable link or a natural phrasing
// carries ("watch on wall screen", "use the tv") and drop a purely generic
// noun so it doesn't get used as a name filter.
function _tvNameHint(args) {
  const words = (args || [])
    .map(w => String(w).toLowerCase())
    .filter(w => !['on', 'at', 'the', 'a', 'an', 'my'].includes(w));
  if (!words.length) return '';
  if (words.every(w => TV_WORDS.has(w))) return '';
  return words.join(' ');
}

// Any furniture in the zone that is a television: the `broadcast_receiver` flag
// (what the tuner actually keys off), the `tv` tag (what the action registry
// gates on), or simply something named like a set. Kept in one place so the
// `tv`, `watch` and `use` paths can never disagree about what counts.
// Read from the world.furniture Map, not SQL: this was three `flags::text LIKE`
// clauses OR'd together, which cast every row's JSONB to text on a per-command
// path. `tv` is a tag (tags live in the same flags bag) and `broadcast_receiver`
// is a flag, so both are plain key reads here.
function _isTvFurniture(f) {
  return !!(f.flags?.broadcast_receiver || f.flags?.tv || /television/i.test(f.name || ''));
}

function _findTvFurniture(zoneId, nameHint) {
  const hint = nameHint ? String(nameHint).toLowerCase() : null;
  return getZoneFurniture(zoneId).find(f =>
    _isTvFurniture(f) && (!hint || (f.name || '').toLowerCase().includes(hint))
  ) || null;
}

// Specialized action: use <tv-furniture>
async function doUseTv(args, raw, player) {
  if (!player) return undefined;
  const nameHint = _tvNameHint(args);

  const row = _findTvFurniture(player.current_zone, nameHint);
  const rows = row ? [row] : [];
  if (!rows.length) return undefined;

  // If this set is already tuned (emitting the ambient noise the room overhears),
  // open the console straight onto that channel rather than dark — same as `tv`.
  const entry = furnitureChannelIndex.get(rows[0].id);
  if (entry?.channelId && channelRuntime.has(entry.channelId)) {
    return buildTvPanel(entry.channelId, player);
  }

  const flags = typeof rows[0].flags === 'object' ? rows[0].flags : JSON.parse(rows[0].flags || '{}');
  return buildTvOffPanel(player, flags.tv_skin || 'crt');
}

async function cmdTv(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };

  // `tv off` — stop watching. This is the log rung's equivalent of closing the
  // panel: with no set on screen there is otherwise no way to stop the broadcast
  // arriving in your log, and the panel's ✕ is what fires `tv.unwatch` for
  // everyone else. Deliberately NOT the same as `tune 0` — that switches the
  // physical set off for the whole room, and wanting to stop reading is not
  // wanting to take the television away from everybody present.
  if (/^(off|stop)$/i.test((args[0] || '').trim())) {
    if (!tvWatchers.has(player.id)) return { type: 'error', message: "You aren't watching anything." };
    tvWatchers.delete(player.id);
    catchUpSent.delete(player.id);
    // Forget the last score line, so tuning back in re-prints it rather than
    // suppressing it as 'unchanged' and leaving them with no score at all.
    _lastBugLine.delete(player.id);
    sendToPlayer(player.id, { type: 'tv_off' });
    return { type: 'output', message: 'You stop watching.' };
  }

  const zoneMap = zoneTunings.get(player.current_zone);

  // A tuned TV in the zone is already emitting a broadcast (the ambient noise the
  // room overhears) — open the set straight onto that channel rather than dark.
  if (zoneMap) {
    for (const [channelId, deviceType] of zoneMap) {
      if (deviceType !== 'tv') continue;
      if (channelRuntime.has(channelId)) return buildTvPanel(channelId, player);
    }
  }

  // No tuned TV — check for any TV furniture in the zone (TV exists but is off).
  const row = _findTvFurniture(player.current_zone, '');
  if (row) {
    const flags = typeof row.flags === 'object' ? row.flags : JSON.parse(row.flags || '{}');
    return buildTvOffPanel(player, flags.tv_skin || 'crt');
  }
  return { type: 'output', message: "There's no television here." };
}

async function cmdWatch(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };

  // `watch`, `watch tv`, `watch on the wall screen` — anything that names (or
  // implies) a television in the room opens that set, exactly like `use` does.
  // Only when nothing here is a television do we fall back to the read-out of
  // whatever broadcast devices (a radio, say) the zone has running.
  // A set some other plugin draws (the stands' big screen) claims the sentence first.
  const claimed = await fireHook('watch.furniture', { player, args });
  if (claimed !== undefined) return claimed;
  const panel = await doUseTv(args, raw, player);
  if (panel !== undefined) return panel;
  if (TV_WORDS.has((args[0] || '').toLowerCase())) return cmdTv([], raw, player);

  return _broadcastListing(player);
}

// The zone's running broadcast devices and what each is currently carrying.
async function _broadcastListing(player) {
  const zoneMap = zoneTunings.get(player.current_zone);
  if (!zoneMap || !zoneMap.size) return { type: 'output', message: 'No active broadcast device in this area.' };

  const lines = [];
  for (const [channelId, deviceType] of zoneMap) {
    const state = channelRuntime.get(channelId);
    if (!state) continue;
    const result = await getCurrentMessage(state, Date.now()).catch(() => null);
    const zone = getZone(player.current_zone);
    const formatted = result ? formatMessage(result.text, deviceType, zone) : '(no signal)';
    lines.push(`Channel ${state.number}: ${formatted}`);
  }
  return { type: 'output', message: lines.length ? lines.join('\n') : 'No active broadcasts right now.' };
}

// Internal command — client sends this when TV panel closes to persist the float dial position
async function cmdTvFreq(args, raw, player) {
  if (!player) return null;
  const freq = parseFloat(args[0]);
  if (!isFinite(freq) || freq < 0) return null;
  const device = _zoneReceiver(player.current_zone);
  if (!device) return null;
  const flags = typeof device.flags === 'object' ? { ...device.flags } : JSON.parse(device.flags || '{}');
  flags.tv_dial_freq = freq;
  await updateFurniture(device.id, { flags: JSON.stringify(flags) });
  const entry = furnitureChannelIndex.get(device.id);
  if (entry) entry.dialFrequency = freq;
  return null; // silent — no output to player
}

async function cmdRestartBroadcast(args, raw, player) {
  if (!player || (player.role !== 'admin' && player.role !== 'dev')) {
    return { type: 'error', message: 'Access denied.' };
  }
  const deck = await _findDeckInZone(player.current_zone);
  if (!deck) return { type: 'error', message: 'No media deck in this zone.' };
  const dflags = typeof deck.flags === 'object' ? deck.flags : JSON.parse(deck.flags || '{}');
  const channelId = dflags.channel_id || null;
  if (!channelId) return { type: 'error', message: "Deck isn't linked to a channel." };
  const ok = restartChannelBroadcast(channelId);
  return ok
    ? { type: 'output', message: 'Broadcast restarted from the top.' }
    : { type: 'error', message: 'Channel not found in runtime.' };
}

// Read-only peek at what a zone's TV is currently showing, for other plugins
// (e.g. the bartender reacting to the set). Returns null when no TV in the zone
// is tuned/on — a zone only appears in zoneTunings while a set is powered — so a
// caller naturally stays quiet about a dark screen. Non-destructive: it reads the
// program name the real broadcastTick already computed (never pops the news queue).
export function getZoneNowPlaying(zoneId) {
  const tunings = zoneTunings.get(zoneId);
  if (!tunings || tunings.size === 0) return null;
  let channelId = null;
  for (const [cid, deviceType] of tunings) { if (deviceType === 'tv') { channelId = cid; break; } }
  if (!channelId) channelId = [...tunings.keys()][0];
  const state = channelRuntime.get(channelId);
  if (!state) return null;
  return {
    channelId,
    channelName: state.name || state.stationName || null,
    stationName: state.stationName || null,
    number: state.number ?? null,
    channelType: state.channelType || null,
    program: state.currentProgramName || null,
    // The playback_mode of the item on air — 'sports', 'news', 'gameshow',
    // 'sermon', 'film', … A news CHANNEL has no playlist item at all, so fall
    // back to its type; that's the one case where the two agree by definition.
    mode: state.currentPlaybackMode || (state.channelType === 'news' ? 'news' : null),
    // The last line the channel actually put out, so a caller can react to the
    // BEAT rather than only to the programme's name. Never popped, never stale
    // by more than one beat — `_recordBeat` overwrites it every pass.
    lastLine: state.lastBeat?.text || null,
  };
}

// The engine cannot import a plugin, and npc-banter wants to know what's on the
// screen in the room a scene is starting in. Same shape as the direct export.
registerAction({
  type: 'broadcast.getZoneNowPlaying',
  handler: ({ params = {} } = {}) => getZoneNowPlaying(params.zoneId) || {},
});

// ── Emergency Broadcast System (the Echelon's special MediaDeck) ───────────────
//
// One console, one switch, and everything else on it is set-up for what happens
// when the switch is thrown. The whole surface is `ebs` sub-verbs and the panel is a
// skin over them: every control the client draws sends a string a player could have
// typed, which is what keeps the Display Mode rungs honest — at the bottom rung the
// verbs ARE the console and nothing has to be re-implemented for them.
//
// SOURCE is the interesting half. CASSETTE plays the loaded bulletin, which is what
// the deck has always done. LIVE cuts to a camera on the studio floor and airs both
// the picture and the ROOM, so somebody has to stand in front of it and speak, and
// what they say goes out over every set in Architect. That is deliberately not a
// recording: the price of speaking to the city live is that the city hears whatever
// actually happens in the room.
const EB_SOURCES = ['cassette', 'live'];

// The console's deck. Key presence off the world.furniture Map, exactly what the old
// `flags::text LIKE '%"emergency_deck"%'` scan tested.
function _emergencyDeckIn(zoneId) {
  return (getZoneFurniture(zoneId) || []).find(f => f.flags && 'emergency_deck' in f.flags) || null;
}

// The cameras this console can cut to. A studio is WIRED: its cameras are on the end
// of a cable that reaches the gallery, and the gallery is this room, so the console
// offers the cameras standing in the room with it and nothing else. A camera across
// the city is a location shoot, which is the portable mediadeck's job and not this
// machine's. `_camerasIn` is the one roster reader in the plugin, so a camera droid
// that walks in is offered here for free.
function _emergencyCameras(deck) {
  return _camerasIn(deck.zone_id).map((c, i) => ({
    key: c.id,
    label: c.label || `Camera ${i + 1}`,
    direction: c.direction || 'all',
    zoneId: deck.zone_id,
    droid: !!c.droid,
  }));
}

// Which camera the console is cut to: the one the operator chose if it is still
// there, else whatever is left. A camera that has been unplugged or smashed falls
// back rather than taking the feed down, because the alternative is a console that
// reports a source it cannot air.
function _emergencyCamera(deck, dflags) {
  const cams = _emergencyCameras(deck);
  if (!cams.length) return null;
  return cams.find(c => c.key === dflags.eb_cam) || cams[0];
}

function _ebMode(dflags) { return dflags.eb_mode === 'live' ? 'live' : 'cassette'; }

// Assemble the console payload. The on-air half is read from the LIVE override, so
// the readout can never be a second guess at what the city is watching.
async function buildEmergencyConsole(deck) {
  const dflags = _deckFlags(deck);
  const live = emergencyStatus();
  const mode = _ebMode(dflags);
  const cams = _emergencyCameras(deck);
  const cam = _emergencyCamera(deck, dflags);
  const lib = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
  let cassettes = [];
  if (lib.length) {
    const { rows } = await query('SELECT id, name FROM media_broadcasts WHERE id = ANY($1)', [lib]).catch(() => ({ rows: [] }));
    cassettes = lib.map(id => rows.find(r => r.id === id)).filter(Boolean);
  }
  const activeName = cassettes.find(c => c.id === dflags.deck_active)?.name || null;
  return {
    type: 'emergency_console',
    deckId: deck.id,
    deckName: deck.name,
    on: !!live,
    mode,
    // What the switch is SET to do against what it is DOING. The two differ for
    // exactly as long as it takes to throw it, and the console says so rather than
    // pretending an edit went to air on its own.
    airingMode: live?.mode || null,
    airingSource: live
      ? (live.mode === 'live' ? (live.camLabel || 'STUDIO CAM') : (activeName || live.broadcastId || 'bulletin'))
      : null,
    ticker: dflags.eb_ticker || '',
    airingTicker: live?.ticker || '',
    cameras: cams,
    camera: cam?.key || null,
    cassettes,
    activeCassetteId: dflags.deck_active || null,
    activeCassetteName: activeName,
    tickerMax: EB_TICKER_MAX,
  };
}

// The written form, for the Display Mode `log` rung. The panel is a skin over the
// verbs, so at this rung the verbs are all there is and the readout has to carry
// everything the panel would have drawn.
function _emergencyConsoleText(c) {
  const L = [];
  const camLabel = c.cameras.find(x => x.key === c.camera)?.label;
  L.push('<span class="msg-system">▓▓ EMERGENCY BROADCAST SYSTEM ▓▓</span>');
  L.push(`  SYSTEM   ${c.on ? '<b>● ON AIR</b>: every set in Architect' : '○ OFF: carrying nothing'}`);
  L.push(`  SOURCE   ${c.mode === 'live' ? 'LIVE CAMERA' : 'CASSETTE'}`);
  L.push(`  FEED     ${escAttr(c.mode === 'live' ? (camLabel || 'no camera in this room') : (c.activeCassetteName || 'nothing loaded'))}`);
  L.push(`  TICKER   ${c.ticker ? `"${escapeHtml(c.ticker)}"` : '(none)'}`);
  if (c.cameras.length) {
    L.push(`  CAMERAS  ${c.cameras.map((x, i) => `${i + 1}. ${escAttr(x.label)}${x.key === c.camera ? ' &lt;' : ''}`).join('   ')}`);
  }
  if (c.cassettes.length) {
    L.push(`  TAPES    ${c.cassettes.map((x, i) => `${i + 1}. ${escAttr(x.name)}${x.id === c.activeCassetteId ? ' &lt;' : ''}`).join('   ')}`);
  }
  L.push('<span class="msg-dim">  ebs on | ebs off | ebs source cassette|live | ebs cam &lt;n&gt; | ebs tape &lt;n&gt; | ebs ticker &lt;text|off&gt;</span>');
  return { type: 'output', message: L.join('<br>') };
}

// Either the panel or its written form, decided once so every sub-verb inherits it.
async function _emergencyReply(deck, player) {
  const c = await buildEmergencyConsole(deck);
  return loggedPanelsSync(player) ? _emergencyConsoleText(c) : c;
}

// Throw the switch. ONE implementation, shared by `ebs on` and the older
// `airemergency`: two ways in, never two sets of rules about what goes to air.
async function _engageEmergency(deck, player, broadcast, broadcastIdArg) {
  const dflags = _deckFlags(deck);
  const ticker = dflags.eb_ticker || null;
  if (_ebMode(dflags) === 'live') {
    const cam = _emergencyCamera(deck, dflags);
    if (!cam) return { type: 'error', message: 'No camera answers in here. Put one in the studio, or cut the source back to the tape: <b>ebs source cassette</b>.' };
    const r = await startEmergency(null, { mode: 'live', ticker, camZoneId: cam.zoneId, camLabel: cam.label, deckId: deck.id });
    if (!r.ok) return { type: 'error', message: `Can't go to air: ${r.error}.` };
    broadcast?.(player.current_zone, { type: 'zone_event', message: `${player.handle} throws the EMERGENCY BROADCAST switch. The ON AIR lamp floods the room red and ${cam.label} swings round to face it.` }, player.id);
    return { type: 'system', message: `⚠ EMERGENCY BROADCAST ENGAGED. LIVE on ${cam.label}. Every tuned television in Architect is watching this room, and hearing it. Type ENDEMERGENCY to release the airwaves.` };
  }
  const broadcastId = broadcastIdArg || dflags.deck_active || dflags.emergency_broadcast_id;
  if (!broadcastId) return { type: 'error', message: 'Load an emergency bulletin into the deck first, or name one: airemergency <broadcast id>.' };
  const r = await startEmergency(broadcastId, { mode: 'cassette', ticker, deckId: deck.id });
  if (!r.ok) return { type: 'error', message: `Can't go to air: ${r.error}.` };
  broadcast?.(player.current_zone, { type: 'zone_event', message: `${player.handle} throws the EMERGENCY BROADCAST switch. The ON AIR lamp floods the room red.` }, player.id);
  return { type: 'system', message: '⚠ EMERGENCY BROADCAST ENGAGED. Every tuned television in Architect now carries your feed. Type ENDEMERGENCY to release the airwaves.' };
}

function _releaseEmergency(player, broadcast) {
  const r = stopEmergency();
  if (!r.wasActive) return { type: 'system', message: 'No emergency broadcast is currently on air.' };
  broadcast?.(player.current_zone, { type: 'zone_event', message: `${player.handle} cuts the emergency feed. The ON AIR lamp dies.` }, player.id);
  return { type: 'system', message: 'Emergency broadcast ended. Normal programming resumes across the city.' };
}

async function cmdAirEmergency(args, raw, player, broadcast) {
  if (!_isDeckAdmin(player)) return { type: 'error', message: 'Only station administrators can seize the airwaves.' };
  const deck = _emergencyDeckIn(player.current_zone);
  if (!deck) return { type: 'error', message: "There's no emergency broadcast deck here. This can only be done from the Echelon." };
  return _engageEmergency(deck, player, broadcast, args?.[0]);
}

function cmdEndEmergency(args, raw, player, broadcast) {
  if (!_isDeckAdmin(player)) return { type: 'error', message: 'Only station administrators can release the airwaves.' };
  return _releaseEmergency(player, broadcast);
}

// ebs [open|on|off|source <cassette|live>|cam <n|name>|tape <n|name>|ticker <text|off>|close]
async function cmdEbs(args, raw, player, broadcast) {
  if (!player) return { type: 'error', message: 'No character.' };
  const sub = (args[0] || 'open').toLowerCase();
  if (sub === 'close') return { type: 'emergency_console_close' };
  if (!_isDeckAdmin(player)) return { type: 'error', message: 'Only station administrators can work the emergency broadcast system.' };
  const deck = _emergencyDeckIn(player.current_zone);
  if (!deck) return { type: 'error', message: "There's no emergency broadcast console here. This can only be done from the Echelon." };
  const dflags = _deckFlags(deck);
  let touched = false;

  switch (sub) {
    case 'open': case 'status': break;
    case 'on': case 'air': {
      const r = await _engageEmergency(deck, player, broadcast, null);
      if (r.type === 'error') return r;
      sendToPlayer(player.id, r);
      break;
    }
    case 'off': case 'end':
      sendToPlayer(player.id, _releaseEmergency(player, broadcast));
      break;
    case 'source': {
      const want = (args[1] || '').toLowerCase();
      if (!EB_SOURCES.includes(want)) return { type: 'error', message: 'Source: <b>ebs source cassette</b> or <b>ebs source live</b>.' };
      dflags.eb_mode = want;
      touched = true;
      // ⚠ AN EDIT MADE WHILE THE SWITCH IS THROWN HAS TO REACH THE AIR. The override
      // snapshots its source when it is engaged, so writing the flag alone would
      // leave the console reporting LIVE while the city went on watching the tape.
      // Re-engaging is the whole of the fix and it reuses the one engage path, so a
      // source that cannot go to air (live, no camera) refuses here in the same
      // words it refuses in anywhere else.
      if (emergencyActive()) {
        const re = await _engageEmergency({ ...deck, flags: dflags }, player, broadcast, null);
        if (re.type === 'error') return re;
      }
      break;
    }
    case 'cam': case 'camera': {
      const cams = _emergencyCameras(deck);
      if (!cams.length) return { type: 'error', message: 'No camera answers in here.' };
      const hint = args.slice(1).join(' ').trim().toLowerCase();
      const byNum = /^\d+$/.test(hint) ? cams[parseInt(hint, 10) - 1] : null;
      const cam = byNum || cams.find(c => c.key.toLowerCase() === hint || c.label.toLowerCase().includes(hint));
      if (!cam) return { type: 'error', message: `No camera matches "${escAttr(hint) || '(nothing)'}". Cameras: ${cams.map((c, i) => `${i + 1}. ${c.label}`).join(', ')}.` };
      dflags.eb_cam = cam.key;
      dflags.eb_mode = 'live';
      touched = true;
      // Cutting between cameras is the one edit that must NOT re-engage: re-engaging
      // restarts the bulletin, and a vision mix during a live address should not
      // interrupt the address. The live override carries the source as plain fields,
      // so re-pointing it is the whole operation.
      _syncOverride({ mode: 'live', camZoneId: cam.zoneId, camLabel: cam.label });
      break;
    }
    case 'tape': case 'cassette': {
      const lib = Array.isArray(dflags.deck_cassettes) ? dflags.deck_cassettes : [];
      if (!lib.length) return { type: 'error', message: 'The console holds no bulletin.' };
      const hint = args.slice(1).join(' ').trim().toLowerCase();
      const { rows } = await query('SELECT id, name FROM media_broadcasts WHERE id = ANY($1)', [lib]).catch(() => ({ rows: [] }));
      const named = lib.map(id => rows.find(r => r.id === id)).filter(Boolean);
      const byNum = /^\d+$/.test(hint) ? named[parseInt(hint, 10) - 1] : null;
      const pick = byNum || named.find(b => b.id.toLowerCase() === hint || b.name.toLowerCase().includes(hint));
      if (!pick) return { type: 'error', message: `No bulletin matches "${escAttr(hint) || '(nothing)'}".` };
      dflags.deck_active = pick.id;
      dflags.eb_mode = 'cassette';
      touched = true;
      if (emergencyActive()) {
        const re = await _engageEmergency({ ...deck, flags: dflags }, player, broadcast, null);
        if (re.type === 'error') return re;
      }
      break;
    }
    case 'ticker': case 'crawl': {
      // ⚠ FROM `raw`, NEVER FROM `args`. The dispatcher builds `args` off
      // `raw.toLowerCase()`, so a crawl taken from there goes out over every screen
      // in the city as "stay indoors. this is not a drill." — which reads as a
      // shouted sentence somebody muttered, and is not a thing a console could do
      // wrong in life. Everything else here is an enum or an index and does not care.
      const text = String(raw || '').replace(/^\s*ebs\s+\S+\s*/i, '').trim();
      const off = !text || text.toLowerCase() === 'off';
      dflags.eb_ticker = off ? null : text.slice(0, EB_TICKER_MAX);
      touched = true;
      // The ticker is the one setting that can be re-cut without re-engaging: it
      // rides its own slot rather than being baked into the source.
      _syncOverride({ ticker: dflags.eb_ticker || null });
      sendToPlayer(player.id, { type: 'system', message: off
        ? 'Ticker cleared. The strip along the bottom goes dark.'
        : `Ticker set: "${escapeHtml(dflags.eb_ticker)}"${emergencyActive() ? ': it is scrolling across the city now.' : ': it scrolls the moment the system goes to air.'}` });
      break;
    }
    default:
      return { type: 'error', message: 'ebs [open|on|off|source &lt;cassette|live&gt;|cam &lt;n&gt;|tape &lt;n&gt;|ticker &lt;text|off&gt;|close]' };
  }

  if (touched) {
    await updateFurniture(deck.id, { flags: JSON.stringify(dflags) });
    deck.flags = dflags;   // reflect the edit in the console payload below
  }
  return _emergencyReply(deck, player);
}

export const commands = {
  tune:  cmdTune,
  watch: cmdWatch,
  // `listen` is SHARED, the same way `cook` is shared with synthesis: in a room
  // with a radio or a screen it means "what's on", and everywhere else — which
  // is most of the world — it means the sense. Broadcast owns the verb because
  // plugins beat engine builtins, so the fallthrough has to live here; the
  // engine's own `listen` entry would never be reached otherwise.
  //
  // `watch` deliberately does NOT fall through. Watching is a visual act and
  // belongs to the screen; only listening has a second, older meaning.
  listen: async (args, raw, player) => {
    // Listening never opens a screen — it reads out what the room's devices are
    // carrying, and falls through to the sense when nothing is on the air.
    if (!player) return { type: 'error', message: 'No character.' };
    const r = await _broadcastListing(player);
    if (r?.message === 'No active broadcast device in this area.') return cmdListen(args, raw, player);
    return r;
  },
  tv:    cmdTv,
  airemergency: cmdAirEmergency,
  endemergency: cmdEndEmergency,
  ebs:   cmdEbs,
  load:  (args, raw, player) => {
    // A surveillance chip is a mini-cassette (media_cassette tag + a hidden
    // scripted broadcast of its footage), so `load chip`/`load footage …` plays a
    // clip on the zone's TVs the same way `load cassette …` plays a show.
    const r = raw.toLowerCase();
    if (r.includes('cassette') || r.includes('chip') || r.includes('footage')) return cmdLoadCassette(args, raw, player);
    return null; // pass to next handler
  },
  eject: cmdEjectCassette,
  uplink: cmdUplink,
  selectcassette: cmdSelectCassette,
  patch: cmdPatch,
  pirate: cmdPirate,
  pirateresolve: cmdPirateResolve,
  air: cmdAir,
  tablettune: cmdTabletTune,
};

export const specializedActions = [
  // Gated on EITHER marker: `tv` is the authored tag, `broadcast_receiver` is the
  // flag the tuner keys off. A set carrying only one of them still advertises
  // `use` on examine, and the handler itself accepts both plus a set that's
  // simply named like a television.
  { verb: 'use', requiredTag: 'tv', requiredFlag: 'broadcast_receiver', handler: doUseTv },
  // Declaration-only: `watch` stays the plugin's own command, but the row makes
  // it visible as an affordance on every television.
  { verb: 'watch', requiredTag: 'tv', requiredFlag: 'broadcast_receiver', handler: null },
  { verb: 'use', requiredTag: 'media_deck', handler: doUseMediaDeck },
  // Declaration-only, like `watch` above: `uplink` stays the plugin's own command,
  // but the row puts it on the case's examine line so a player who has never heard
  // of it can still find the switch.
  { verb: 'uplink', requiredFlag: 'portable_mediadeck', handler: null },
  { verb: 'uplink', requiredFlag: 'ob_deck', handler: null },   // the same switch on a ground's OB deck
  { verb: 'use', requiredTag: 'piracy_firmware', handler: doInstallPiracyFirmware },
];

// Test seam (never loaded in production) — the pure piracy gate helpers, so the
// regress suite can assert the deck-lock logic without a live furniture row.
export const _piracyTest = { canOperateDeck, deckLockError: _deckLockError, nextCursor: _nextCursor, engineerDueAt: _engineerDueAt, seizeDeckFlags: _seizeDeckFlags };

// Test seam (never loaded in production) — the deterministic league engine, so the
// regress suite can assert same-slot reproducibility and the round-robin schedule.
export const _test = {
  graphicsCache, stageFor, stageOf: (state, item) => { const s = state.graphBlackboard; state.graphBlackboard = { ...(s || {}), activeBroadcastId: item.broadcastId }; try { return stageFor(state.channelId); } finally { state.graphBlackboard = s; } },
  // Lets the regress suite drive a tick by hand and assert what actually reached a
  // player — the Tablet TV's portable tuner has no zone furniture, so "did a program
  // come out the other end" is only observable this way.
  venueLit, refreshVenueLights, venueRoof, refreshVenueRoofs, roofDecide, _roofState, setVenueRoof,
  broadcastTick, tickBroadcastGraph, tabletTuners, _reruns, _rerunPass, sexOnAir: _sexOnAir,
  // Exported so regress can assert what actually rides the wire to the Gameday
  // sub-screen — the half-inning changeover payload has no other observable.
  assembleSportsGraph,
  // the sport's script as the venue and club handlers find it
  anySportsScript,
  sportsGameForSlot, sportsMatchupForSlot, roundRobinRounds, sportsSlotIndex,
  sportsSlotMs, sportsAiring, SPORTS_GAMES_PER_DAY, seasonCalendar,
  // a slot timed from the moment this server saw it turn over (sportsSegElapsedSec)
  slotTurnAfter: _slotTurnAfter, slotTurnElapsedSec: _slotTurnElapsedSec, SPORTS_TURN_SEEN_MS, SPORTS_TOP_GRACE_S, sportsSlateForDay, sportDaySlate, slateSportAt, isCupDay, monthStartDay, monthPlan, SLATE_GAME_SODS,
  assembleNewsGraph, newsFill, newsSceneNames,
  // The weather report had no test seam at all, which is how a two-line handover and a
  // 2am airing greeting you with "Afternoon, survivors" both shipped: the only thing that
  // ever ran an assembly was a player standing in front of a television.
  assembleWeatherGraph, wxJoinLead, wxTimeOfDayKey,
  assembleTalkshowGraph, talkshowAiring, talkshowPersonaFor, talkshowAthleteFor, _standingsCaches, talkshowRealGuest, makeRealGuestGraph, talkshowFill, makeTalkshowGuestGraph, ensureTalkshowSlot,
  talkshowHeartbeat,   // regress drives the nightly rename by hand to prove it stays out of the DB
  talkshowDraw, splitTurns, topicPick, TALKSHOW_GUEST_CALL_LEAD,
  assembleMorningGraph, morningRunInKey,
  assembleGameshowGraph, gameshowAiring, gameshowDayBucket, gameshowPool, gameshowOpenRound,
  gameshowResolveRound, gameshowTokens, gameshowPassIndex, gameshowEndPass,
  parseGuess, scorePrice, scoreOverUnder, scoreLot,
  scoreShowcase, gameshowTest: _gameshowTest, normalizeGraph: _normalizeBroadcastGraph,
  getGameshowSubject, gameshowSubjectIds,
  subTokens: _subTokens, scriptedTokens: _scriptedTokens, untilFour: _untilFour, otherViewers: _otherViewers,
  garbleLine: _garbleLine, actorImpairment: _actorImpairment,
  collapseLine: _collapseLine, slurLine: _slurLine, deliveryStyle: _deliveryStyle, DELIVERY: _DELIVERY,
  tangentCohosts: _tangentCohosts, anchorDisplayFor: _anchorDisplayFor,
  // a deck that keeps a programme
  deckShowing: _deckShowing, deckWants: _deckWants,
  camerasIn: _camerasIn, uplinkOk: _uplinkOk, feedDeckLive: _feedDeckLive,
  groundCoverage, groundCameraLive: _groundCameraLive, sportsOnAir: _sportsOnAir, lostPictureLine: _lostPictureLine,
  feedMonitorLines: _feedMonitorLines,
  // The power seam: regress blacks out one ground without booting the environment.
  // Pass null to put the real lookup back.
  setPowerLookup: (fn) => { _powerLookup = typeof fn === 'function' ? fn : getZonePowerStatus; },
  channelTransmitterLive, absentReaction: _absentReaction, ABSENT_HOUSE, dispatchDroid: _dispatchDroid, shotOrder: _shotOrder, channelDroids: _channelDroids, locationCallState: _locationCallState, preshowActTick, maybeStartTangent: _maybeStartTangent,
  TANGENT_FLOOR, TANGENT_CHANCE,
  cameraLabel: _cameraLabel, pickCamera: _pickCamera, anyCastPresent: _anyCastPresent, zoneCameras,
  plainAir: _plainAir, relayableAir: _relayableAir,
  // The Emergency Broadcast System. `emergencyMessage` is the only way to assert what
  // the seized air is actually carrying without standing a player in front of a set,
  // and the ticker cadence is arithmetic that no amount of watching would prove.
  emergencyMessage: _emergencyMessage, emergencyDeckIn: _emergencyDeckIn,
  emergencyCameras: _emergencyCameras, emergencyCamera: _emergencyCamera,
  buildEmergencyConsole, EB_TICKER_MAX,
  graphCastIds: _graphCastIds, stampOnAirCast: _stampOnAirCast, isOnAirNow: _isOnAirNow, ON_AIR_CAST_HOLD_MS,
  seekGraph: _seekGraph, nodeHoldMs, broadcastDuration, filmBlocksNeeded, filmRunElapsed,
  graphLapSec: _graphLapSec, actedSeekSec: _actedSeekSec, stage3d, tvWatchers, zoneTunings, airTick: _airTick, withFreeBeats: _withFreeBeats,
  envTimeScale: () => getEnvironmentState()?.timeScale || 1,
  staffCallSlot: _staffCallSlot, staffCallLeadGameSec: _staffCallLeadGameSec, STAFF_CALL_LEAD_REAL_MIN,
  morningPlug: _morningPlug, RUNTIME_TOKENS,
  channelRuntime, recordBeat: _recordBeat, sendCatchUp, gamedayOnAir,
  // The sim switch: the pure decision, the slot's version, and a seam to set the record in memory.
  // The injury chain and the vat, folded for any script and window, and the memo to clear after.
  ledgerAt, vatReturnsAt, inVatAt, injuryChains: _injuryChains,
  // League players who are NPCs: the slot's state, applying it, and the checker's answer.
  leagueNpcState, applyLeagueNpcState, leagueNpcWhere,
  getLeagueNpcState: () => _leagueNpcState, setLeagueNpcState: (s) => { _leagueNpcState = s; },
  // Street deaths: the kill handler, the record in RAM, who's in the vat, and the last write.
  onLeagueNpcKilled, streetDeaths: _streetDeaths, streetVatAt, streetSaved: () => _streetSave,
  STREET_DEATHS_KEY,
  simVersionFor, nextSimSwitch, getSimSwitch: (sport, ver = 2) => _simSwitch.get(simKey(sport, ver)) || null, setSimSwitch: (sport, v, ver = 2) => (v ? _simSwitch.set(simKey(sport, ver), v) : _simSwitch.delete(simKey(sport, ver))),
  filmDayMask,
  // The call-sheet graph an actor is actually given. Exposed because the only other
  // way to see an actor performing off-shift is to watch a channel at 08:00 and
  // notice a line from a show that airs at midnight.
  buildWorkPhasedGraph: _buildWorkPhasedGraph, extractNpcWorkSequence: _extractNpcWorkSequence,
  makeDefaultStudioGraph,
  assembleSermonGraph, getSermonGraph,
  fillCommercialTail: _fillCommercialTail, getCurrentMessage,
  adDurationSec: _adDurationSec, adAt: _adAt, graphDurationSec: _graphDurationSec,
  normalizeBroadcastGraph: _normalizeBroadcastGraph, CARD_MIN_HOLD_MS,
  pickDailySlot: _pickDailySlot, dayMask: _dayMask, dayLabel: _dayLabel, slotAirsOn: _slotAirsOn,
  // KSAB5's slate row and KSAB-TV's relay (docs/proposals/daily-slate.md).
  holdingAt: _holdingAt, holdNext: _holdNext, slateGameDone: _slateGameDone, SLATE_BUFFER_SODS,
  // the sports desk between games
  magazineFinished, assembleSportsMagazine, assembleHighlightShows, highlightShowAt, slateSportAt, magazineNext: _magazineNext, slateMagazineItem: _slateMagazineItem, slateStartOffsetMin, slateStartHour, slateFinalSlot, finalSodOf,
  scheduleRowItems: _scheduleRowItems, relayedItem: _relayedItem, hasProgrammeNow: _hasProgrammeNow, slateHasGame, sportsHeartbeat, sportsHeartbeatSeen: _sportsHeartbeat, slateScheduleSlots: _slateScheduleSlots,
  sportsSlotLabel: _sportsSlotLabel, sportsScheduleSlots: _sportsScheduleSlots,
  // The log-rung overlay renderers. Pure over a payload, so the suite can assert
  // them without waiting for a ballgame to be scheduled.
  scorebugLine, standingsLines, pregameFx, pregameLines,
  // The live season cache. Exposed ONLY so the guide-caption suite can pin the
  // phase it is asserting: `_sportsSlotLabel` takes the final's branch when
  // one is pending, which is correct behaviour but made the test depend on
  // whatever phase the dev DB happened to be sitting in. Booting the server once
  // was enough to flip it and turn the suite red for a reason that had nothing to
  // do with the code. The suite now sets this and restores it.
  seasonCaches: _seasonCaches,
  // the league histories the booth's club lore reads (sports/club-lore.js)
  historyCaches: _historyCaches,
  // and the standings cache, so the final's package (finalPackageFor) can be built off a season
  // the suite folds itself, with packageLines for the log rung
  standingsCaches: _standingsCaches, finalPackageFor, packageLines,
  zoneDeck: _zoneDeck,
  // The cassette player itself. Exposed because the only other way to see a tape
  // shadowing the schedule is to watch a channel at the right hour on the right
  // weekday, on the one surface that resolves against the deck's own room.
  playDeckItem: _playDeckItem, sportOnChannel,
};

// ── Route handler (CRUD) ─────────────────────────────────────────────────────

export const routeHandler = async (path, method, body, auth) => {
  if (!path.startsWith('/broadcast')) return null;
  // Reads too: these are raw table dumps (SELECT * FROM media_broadcasts) for the
  // dev panel. The game gets broadcasts over the socket.
  if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };

  const parts = path.split('/').filter(Boolean); // ['broadcast', resource, id?, sub?]
  const resource = parts[1];
  const id = parts[2];
  const sub = parts[3];

  try {
    // ── Broadcasts ──────────────────────────────────────────────────────────
    if (resource === 'broadcasts') {
      if (!id && method === 'GET') {
        const { rows } = await query(`SELECT * FROM media_broadcasts WHERE (tags->>'cassette_ejected') IS DISTINCT FROM 'true' ORDER BY name`);
        return { status: 200, body: rows };
      }
      if (!id && method === 'POST') {
        const bid = body.id || `bc_${Date.now()}`;
        const graph = body.broadcast_graph ? JSON.stringify(body.broadcast_graph) : null;
        const wxPools = body.weather_pools ? JSON.stringify(body.weather_pools) : null;
        const spPools = body.sports_pools ? JSON.stringify(body.sports_pools) : null;
        const nwPools = body.news_pools ? JSON.stringify(body.news_pools) : null;
        const tsPools = body.talkshow_pools ? JSON.stringify(body.talkshow_pools) : null;
        const mnPools = body.morning_pools ? JSON.stringify(body.morning_pools) : null;
        const gsPools = body.gameshow_pools ? JSON.stringify(body.gameshow_pools) : null;
        const fmMeta = body.film_meta ? JSON.stringify(body.film_meta) : null;
        const smPools = body.sermon_pools ? JSON.stringify(body.sermon_pools) : null;
        await query(
          `INSERT INTO media_broadcasts (id,name,description,category,tags,playback_mode,messages,message_interval,override_duration,loop,enabled,created_by,updated_at,broadcast_graph,channel_id,fallback_messages,weather_pools,sports_pools,news_pools,talkshow_pools,morning_pools,gameshow_pools,film_meta,sermon_pools,location_zone_id,acted)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,EXTRACT(EPOCH FROM NOW()),$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
          [bid, body.name || 'Untitled', body.description || '', body.category || 'general',
           JSON.stringify(body.tags || []), body.playback_mode || 'scripted',
           JSON.stringify(body.messages || []), body.message_interval || 5,
           body.override_duration || null, body.loop ? 1 : 0, body.enabled !== false ? 1 : 0,
           auth?.playerId || 'unknown', graph, body.channel_id || null,
           JSON.stringify(body.fallback_messages || []), wxPools, spPools, nwPools, tsPools, mnPools, gsPools, fmMeta, smPools, body.location_zone_id || null, !!body.acted]
        );
        if (body.playback_mode === 'talkshow' && body.channel_id) await ensureTalkshowSlot(bid, body.channel_id, tsPools);
        // Same @airtime pinning path — a game show owns its block just like a talk show.
        if (body.playback_mode === 'gameshow' && body.channel_id) await ensureTalkshowSlot(bid, body.channel_id, gsPools);
        // A film screens at a fixed hour for the same reason, but through its own door:
        // the pinned block is what gives the picture a start time to be late for, and a
        // feature needs a RUN of them rather than a talk show's single block.
        if (body.playback_mode === 'film' && body.channel_id) await ensureFilmSlots(bid, body.channel_id, fmMeta);
        // A sermon pins like a talk show — one block — but weekly, via airDays.
        if (body.playback_mode === 'sermon' && body.channel_id) await ensureTalkshowSlot(bid, body.channel_id, smPools);
        await loadChannelRuntimes();
        return { status: 201, body: { id: bid } };
      }
      if (id && method === 'PUT') {
        const graph = body.broadcast_graph ? JSON.stringify(body.broadcast_graph) : null;
        const wxPools = body.weather_pools ? JSON.stringify(body.weather_pools) : null;
        const spPools = body.sports_pools ? JSON.stringify(body.sports_pools) : null;
        const nwPools = body.news_pools ? JSON.stringify(body.news_pools) : null;
        const tsPools = body.talkshow_pools ? JSON.stringify(body.talkshow_pools) : null;
        const mnPools = body.morning_pools ? JSON.stringify(body.morning_pools) : null;
        const gsPools = body.gameshow_pools ? JSON.stringify(body.gameshow_pools) : null;
        const fmMeta = body.film_meta ? JSON.stringify(body.film_meta) : null;
        const smPools = body.sermon_pools ? JSON.stringify(body.sermon_pools) : null;
        await query(
          `UPDATE media_broadcasts SET name=$1,description=$2,category=$3,tags=$4,playback_mode=$5,
           messages=$6,message_interval=$7,override_duration=$8,loop=$9,enabled=$10,broadcast_graph=$11,
           channel_id=$12,fallback_messages=$13,weather_pools=$14,sports_pools=$15,news_pools=$16,talkshow_pools=$17,morning_pools=$19,gameshow_pools=$20,film_meta=$21,sermon_pools=$22,location_zone_id=$23,acted=$24,updated_at=EXTRACT(EPOCH FROM NOW()) WHERE id=$18`,
          [body.name||'Untitled', body.description||'', body.category||'general',
           JSON.stringify(body.tags||[]), body.playback_mode||'scripted',
           JSON.stringify(body.messages||[]), body.message_interval||5,
           body.override_duration||null, body.loop?1:0, body.enabled!==false?1:0, graph,
           body.channel_id||null, JSON.stringify(body.fallback_messages||[]), wxPools, spPools, nwPools, tsPools, id, mnPools, gsPools, fmMeta, smPools, body.location_zone_id || null, !!body.acted]
        );
        if (body.playback_mode === 'talkshow' && body.channel_id) await ensureTalkshowSlot(id, body.channel_id, tsPools);
        if (body.playback_mode === 'gameshow' && body.channel_id) await ensureTalkshowSlot(id, body.channel_id, gsPools);
        if (body.playback_mode === 'film'     && body.channel_id) await ensureFilmSlots(id, body.channel_id, fmMeta);
        if (body.playback_mode === 'sermon'   && body.channel_id) await ensureTalkshowSlot(id, body.channel_id, smPools);
        await loadChannelRuntimes();
        return { status: 200, body: { id } };
      }
      if (id && method === 'DELETE') {
        if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
        await query('DELETE FROM media_broadcasts WHERE id=$1', [id]);
        await loadChannelRuntimes();
        return { status: 200, body: { message: 'Deleted' } };
      }
    }

    // ── Channels ────────────────────────────────────────────────────────────
    if (resource === 'channels') {
      // Ejected slots sub-resource — decks linked to this channel that have saved ejected slots
      if (id && sub === 'ejected-slots' && method === 'GET') {
        const deckRows = [...world.furniture.values()].filter(f => f.flags && 'media_deck' in f.flags && f.flags.channel_id === id);
        const result = [];
        for (const d of deckRows) {
          const df = d.flags;
          const slots = typeof df.deck_ejected_slots === 'object' && !Array.isArray(df.deck_ejected_slots)
            ? df.deck_ejected_slots : {};
          for (const [bcId, bcSlots] of Object.entries(slots)) {
            for (const slot of bcSlots) {
              result.push({ broadcast_id: bcId, deck_id: d.id, ...slot });
            }
          }
        }
        // Enrich with broadcast names
        const bcIds = [...new Set(result.map(r => r.broadcast_id))];
        let nameMap = {};
        if (bcIds.length) {
          const { rows: names } = await query(`SELECT id, name, category FROM media_broadcasts WHERE id = ANY($1)`, [bcIds]);
          for (const b of names) nameMap[b.id] = b;
        }
        // A ghost slot means "this cassette is out of the deck, hold its schedule for
        // when it comes back". If the broadcast itself has been DELETED it can never
        // come back, so the saved slot is junk — drop it rather than show an author a
        // dashed block named after a raw id they can do nothing about.
        const live = result.filter(r => nameMap[r.broadcast_id]);
        return { status: 200, body: live.map(r => ({ ...r, broadcast_name: nameMap[r.broadcast_id].name, broadcast_category: nameMap[r.broadcast_id].category || 'general' })) };
      }

      // Discard a ghost (ejected) slot — forget the saved schedule for a cassette
      // that's no longer in the deck. Needs deck_id + broadcast_id in the body.
      if (id && sub === 'ejected-slots' && method === 'DELETE') {
        const deckId = body?.deck_id;
        const broadcastId = body?.broadcast_id;
        if (!deckId || !broadcastId) return { status: 400, body: { error: 'deck_id and broadcast_id required' } };
        const deckRow = getFurnitureById(deckId);
        if (!deckRow) return { status: 404, body: { error: 'Deck not found' } };
        const df = _deckFlags(deckRow); // a clone: the delete below must not touch the cache
        const ejected = typeof df.deck_ejected_slots === 'object' && !Array.isArray(df.deck_ejected_slots)
          ? df.deck_ejected_slots : {};
        if (!(broadcastId in ejected)) return { status: 200, body: { message: 'Nothing to remove' } };
        delete ejected[broadcastId];
        df.deck_ejected_slots = ejected;
        await updateFurniture(deckId, { flags: JSON.stringify(df) });
        return { status: 200, body: { message: 'Removed' } };
      }

      // Playlist sub-resource
      if (id && sub === 'playlist') {
        if (method === 'GET') {
          const { rows } = await query(
            `SELECT p.*, b.name AS broadcast_name, b.playback_mode, b.messages, b.message_interval, b.override_duration, b.broadcast_graph, b.fallback_messages
               FROM media_channel_playlist p
               LEFT JOIN media_broadcasts b ON b.id = p.broadcast_id
              WHERE p.channel_id=$1 ORDER BY p.start_time`,
            [id]
          );
          return { status: 200, body: rows };
        }
        if (method === 'PUT') {
          // Replace entire playlist for channel
          await query('DELETE FROM media_channel_playlist WHERE channel_id=$1', [id]);
          const items = Array.isArray(body) ? body : [];
          for (const item of items) {
            const pid = item.id || `pl_${randomUUID()}`;
            const slotType = item.slot_type || 'broadcast';
            const cond = item.conditions || [];
            await query(
              `INSERT INTO media_channel_playlist (id,channel_id,broadcast_id,start_time,duration_override,priority,conditions,slot_type,days,source_channel_id)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
              [pid, id, item.broadcast_id || null, item.start_time || 0,
               item.duration_override || null, item.priority || 0,
               JSON.stringify(cond), slotType, _dayMask(item.days), slotType === 'relay' ? (item.source_channel_id || null) : null]
            );
          }
          // Single authority for NPC staffing: recalc derives each broadcast's hosts
          // from its graph and staffs the studio ONLY for live shows + weather
          // forecasts (scripted shows never put NPCs on-stage). It also self-heals
          // any NPC a prior pass wrongly commuted to a studio.
          await recalculateNpcSchedules();
          return { status: 200, body: { message: 'Playlist updated' } };
        }
      }

      if (id && sub === 'restart' && method === 'POST') {
        const ok = restartChannelBroadcast(id);
        return ok
          ? { status: 200, body: { message: 'Channel broadcast restarted.' } }
          : { status: 404, body: { error: 'Channel not found or not running.' } };
      }

      // Broadcast debugger: scan a channel's scheduled day for problems that
      // would cause skips / technical difficulties, plus the live runtime log.
      if (id && sub === 'debug' && method === 'GET') {
        if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
        const report = await scanChannelDay(id);
        return report ? { status: 200, body: report } : { status: 404, body: { error: 'Channel not found' } };
      }

      if (!id && method === 'GET') {
        const { rows: channels } = await query('SELECT * FROM media_channels ORDER BY number');
        const { rows: pl } = await query(
          `SELECT p.*, b.name AS broadcast_name, b.playback_mode, b.messages, b.message_interval, b.override_duration
             FROM media_channel_playlist p
             JOIN media_broadcasts b ON b.id = p.broadcast_id
            ORDER BY p.channel_id, p.start_time`
        );
        const plByChannel = {};
        for (const item of pl) {
          if (!plByChannel[item.channel_id]) plByChannel[item.channel_id] = [];
          plByChannel[item.channel_id].push(item);
        }
        return { status: 200, body: channels.map(c => ({ ...c, playlist: plByChannel[c.id] || [], now_broadcasting: nowBroadcastingFor(c.id) })) };
      }
      if (!id && method === 'POST') {
        const cid = body.id || `ch_${Date.now()}`;
        await query(
          `INSERT INTO media_channels (id,name,number,description,station_name,theme_id,enabled,loop_playlist,priority,channel_type,idle_broadcast_id,news_categories,commercial_pool,studio_zone_id,schedule_mode,updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'daily',EXTRACT(EPOCH FROM NOW()))`,
          [cid, body.name || 'Untitled Channel', body.number || null, body.description || '',
           body.station_name || '', body.theme_id || null,
           body.enabled !== false ? 1 : 0, body.loop_playlist !== false ? 1 : 0,
           body.priority || 0, body.channel_type || 'playlist',
           body.idle_broadcast_id || null, JSON.stringify(body.news_categories || []),
           JSON.stringify(body.commercial_pool || []), body.studio_zone_id || null]
        );
        // Auto-create streaming camera when studio_zone_id is provided with the new channel
        if (body.studio_zone_id) {
          await query(
            `INSERT INTO media_cameras (id, zone_id, streaming_channel_id, is_streaming, is_powered)
             VALUES ($1, $2, $3, 1, 1)
             ON CONFLICT (id) DO NOTHING`,
            [`cam_studio_${cid}`, body.studio_zone_id, cid]
          ).catch(() => {});
        }
        await loadChannelRuntimes();
        return { status: 201, body: { id: cid } };
      }
      if (id && !sub && method === 'PUT') {
        await query(
          `UPDATE media_channels SET name=$1,number=$2,description=$3,station_name=$4,theme_id=$5,
           enabled=$6,loop_playlist=$7,priority=$8,channel_type=$9,idle_broadcast_id=$10,news_categories=$11,
           schedule_mode=$12,studio_zone_id=$13,offline_graphic_id=$14,commercial_pool=$15,
           updated_at=EXTRACT(EPOCH FROM NOW()) WHERE id=$16`,
          [body.name || 'Untitled Channel', body.number || null, body.description || '',
           body.station_name || '', body.theme_id || null,
           body.enabled !== false ? 1 : 0, body.loop_playlist !== false ? 1 : 0,
           body.priority || 0, body.channel_type || 'playlist',
           body.idle_broadcast_id || null, JSON.stringify(body.news_categories || []),
           'daily', body.studio_zone_id || null,
           body.offline_graphic_id || null, JSON.stringify(body.commercial_pool || []), id]
        );
        await loadChannelRuntimes();
        return { status: 200, body: { id } };
      }
      if (id && !sub && method === 'DELETE') {
        if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
        // Look up studio zone before deleting the channel row
        const { rows: chRows } = await query('SELECT studio_zone_id FROM media_channels WHERE id=$1', [id]);
        const studioZoneId = chRows[0]?.studio_zone_id || null;
        await query('DELETE FROM media_cameras WHERE streaming_channel_id=$1', [id]);
        await deleteFurnitureWhere('DELETE FROM furniture WHERE object_type=\'media_deck\' AND flags->>\'channel_id\'=$1', [id]);
        await query('UPDATE media_broadcasts SET channel_id=NULL WHERE channel_id=$1', [id]);
        await query('DELETE FROM media_channels WHERE id=$1', [id]);
        // Cascade: delete the studio zone and its entire map (production, utility rooms, etc.)
        if (studioZoneId) await apiDeleteZone(studioZoneId).catch(err => console.warn('[broadcast] studio zone cleanup:', err.message));
        await loadChannelRuntimes();
        await loadZoneTunings();
        return { status: 200, body: { message: 'Deleted' } };
      }
    }

    // ── Cameras ─────────────────────────────────────────────────────────────
    if (resource === 'cameras') {
      if (!id && method === 'GET') {
        const { rows } = await query(
          `SELECT c.*, z.name AS zone_name, ch.name AS channel_name, ch.number AS channel_number
             FROM media_cameras c
             LEFT JOIN zones z ON z.id = c.zone_id
             LEFT JOIN media_channels ch ON ch.id = c.streaming_channel_id
            ORDER BY z.name, c.id`
        );
        return { status: 200, body: rows };
      }
      if (!id && method === 'POST') {
        const camId = body.id || `cam_${Date.now()}`;
        await query(
          `INSERT INTO media_cameras (id,zone_id,direction,is_powered,is_recording,is_streaming,streaming_channel_id,storage_limit,permissions,flags)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [camId, body.zone_id || null, body.direction || 'north',
           body.is_powered !== false ? 1 : 0, body.is_recording ? 1 : 0, body.is_streaming ? 1 : 0,
           body.streaming_channel_id || null, body.storage_limit || 200,
           body.permissions || 'public', JSON.stringify(body.flags || {})]
        );
        // Create matching broadcast_camera furniture so players can interact with it
        if (body.zone_id) {
          const camNum = body.id ? (body.id.match(/_(\d+)_\d+$/) || [])[1] : null;
          const camLabel = camNum ? `Broadcast Camera ${camNum}` : 'Broadcast Camera';
          await insertFurniture({
            id: `${camId}_furn`, zone_id: body.zone_id, name: camLabel,
            description: 'A broadcast-grade studio camera on a heavy-duty motorised mount. A small red light glows when streaming.',
            object_type: 'broadcast_camera',
            flags: JSON.stringify({ broadcast_transmitter: true, camera_id: camId, channel_id: body.streaming_channel_id || null }),
          }, 'ON CONFLICT (id) DO NOTHING');
        }
        await loadChannelRuntimes();
        return { status: 201, body: { id: camId } };
      }
      if (id && method === 'PUT') {
        await query(
          `UPDATE media_cameras SET zone_id=$1,direction=$2,is_powered=$3,is_recording=$4,is_streaming=$5,
           streaming_channel_id=$6,storage_limit=$7,permissions=$8,flags=$9 WHERE id=$10`,
          [body.zone_id || null, body.direction || 'north',
           body.is_powered !== false ? 1 : 0, body.is_recording ? 1 : 0, body.is_streaming ? 1 : 0,
           body.streaming_channel_id || null, body.storage_limit || 200,
           body.permissions || 'public', JSON.stringify(body.flags || {}), id]
        );
        await loadChannelRuntimes();
        return { status: 200, body: { id } };
      }
      if (id && method === 'DELETE') {
        if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
        await query('DELETE FROM media_cameras WHERE id=$1', [id]);
        recordingCache.delete(id);
        await loadChannelRuntimes();
        return { status: 200, body: { message: 'Deleted' } };
      }
      // Clear recording buffer
      if (id && sub === 'clear-buffer' && method === 'POST') {
        await query('UPDATE media_cameras SET recording_buffer=$1 WHERE id=$2', ['[]', id]);
        recordingCache.delete(id);
        return { status: 200, body: { message: 'Buffer cleared' } };
      }
    }

    // ── Convert recording to broadcast ──────────────────────────────────────
    if (resource === 'cameras' && id && sub === 'to-broadcast' && method === 'POST') {
      const { rows } = await query('SELECT * FROM media_cameras WHERE id=$1', [id]);
      if (!rows.length) return { status: 404, body: { error: 'Camera not found' } };
      const cam = rows[0];
      const buf = Array.isArray(cam.recording_buffer) ? cam.recording_buffer : JSON.parse(cam.recording_buffer || '[]');
      if (!buf.length) return { status: 400, body: { error: 'No recording to convert' } };
      const bid = `bc_rec_${id}_${Date.now()}`;
      const messages = buf.map(e => ({ text: e.text }));
      await query(
        `INSERT INTO media_broadcasts (id,name,description,category,playback_mode,messages,message_interval,enabled,created_by,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,EXTRACT(EPOCH FROM NOW()))`,
        [bid, body.name || `Recording from camera ${id}`, body.description || '',
         'recording', 'recorded', JSON.stringify(messages), 5, 1, auth?.playerId || 'unknown']
      );
      await loadChannelRuntimes();
      return { status: 201, body: { id: bid, message_count: messages.length } };
    }

    // ── Themes ──────────────────────────────────────────────────────────────
    if (resource === 'themes') {
      if (!id && method === 'GET') {
        const { rows } = await query('SELECT * FROM media_themes ORDER BY name');
        return { status: 200, body: rows };
      }
      if (!id && method === 'POST') {
        const tid = body.id || `theme_${Date.now()}`;
        await query(
          `INSERT INTO media_themes (id,name,description,preset,bg_color,border_color,text_color,header_color,accent_color,live_color,ticker_color,scanlines,flags,created_at,updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,EXTRACT(EPOCH FROM NOW()),EXTRACT(EPOCH FROM NOW()))`,
          [tid, body.name||'Untitled', body.description||'', body.preset||'corporate',
           body.bg_color||'', body.border_color||'', body.text_color||'', body.header_color||'',
           body.accent_color||'', body.live_color||'', body.ticker_color||'',
           body.scanlines ?? 1, JSON.stringify(body.flags||{})]
        );
        await loadChannelRuntimes();
        return { status: 201, body: { id: tid } };
      }
      if (id && method === 'PUT') {
        await query(
          `UPDATE media_themes SET name=$1,description=$2,preset=$3,bg_color=$4,border_color=$5,text_color=$6,
           header_color=$7,accent_color=$8,live_color=$9,ticker_color=$10,scanlines=$11,flags=$12,
           updated_at=EXTRACT(EPOCH FROM NOW()) WHERE id=$13`,
          [body.name||'Untitled', body.description||'', body.preset||'corporate',
           body.bg_color||'', body.border_color||'', body.text_color||'', body.header_color||'',
           body.accent_color||'', body.live_color||'', body.ticker_color||'',
           body.scanlines ?? 1, JSON.stringify(body.flags||{}), id]
        );
        await loadChannelRuntimes();
        return { status: 200, body: { id } };
      }
      if (id && method === 'DELETE') {
        if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
        await query('DELETE FROM media_themes WHERE id=$1', [id]);
        await loadChannelRuntimes();
        return { status: 200, body: { message: 'Deleted' } };
      }
    }

    // ── Orphan cleanup ──────────────────────────────────────────────────────
    if (resource === 'cleanup-orphans' && method === 'POST') {
      if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
      const report = {};

      // Playlist entries whose broadcast no longer exists (null broadcast_id on a broadcast-type slot)
      const { rows: orphanSlots } = await query(
        `SELECT p.id FROM media_channel_playlist p
         WHERE p.broadcast_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM media_broadcasts b WHERE b.id = p.broadcast_id)`
      );
      if (orphanSlots.length) {
        await query(
          `DELETE FROM media_channel_playlist WHERE id = ANY($1::text[])`,
          [orphanSlots.map(r => r.id)]
        );
        report.playlistSlotsRemoved = orphanSlots.length;
      }

      // Broadcasts pointing at a deleted channel
      const { rows: orphanBcChannel } = await query(
        `SELECT id FROM media_broadcasts
         WHERE channel_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM media_channels c WHERE c.id = channel_id)`
      );
      if (orphanBcChannel.length) {
        await query(
          `UPDATE media_broadcasts SET channel_id=NULL WHERE id = ANY($1::text[])`,
          [orphanBcChannel.map(r => r.id)]
        );
        report.broadcastChannelRefsCleared = orphanBcChannel.length;
      }

      // Channels with idle_broadcast_id pointing at a deleted broadcast
      const { rows: orphanIdleBc } = await query(
        `SELECT id FROM media_channels
         WHERE idle_broadcast_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM media_broadcasts b WHERE b.id = idle_broadcast_id)`
      );
      if (orphanIdleBc.length) {
        await query(
          `UPDATE media_channels SET idle_broadcast_id=NULL WHERE id = ANY($1::text[])`,
          [orphanIdleBc.map(r => r.id)]
        );
        report.channelIdleBcRefsCleared = orphanIdleBc.length;
      }

      // Channels with studio_zone_id pointing at a deleted zone
      const { rows: orphanStudio } = await query(
        `SELECT id FROM media_channels
         WHERE studio_zone_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM zones z WHERE z.id = studio_zone_id)`
      );
      if (orphanStudio.length) {
        await query(
          `UPDATE media_channels SET studio_zone_id=NULL WHERE id = ANY($1::text[])`,
          [orphanStudio.map(r => r.id)]
        );
        report.channelStudioZoneRefsCleared = orphanStudio.length;
      }

      // Cameras pointing at a deleted zone
      const { rows: orphanCamZone } = await query(
        `SELECT id FROM media_cameras
         WHERE zone_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM zones z WHERE z.id = zone_id)`
      );
      if (orphanCamZone.length) {
        await query(
          `DELETE FROM media_cameras WHERE id = ANY($1::text[])`,
          [orphanCamZone.map(r => r.id)]
        );
        report.camerasRemovedDeadZone = orphanCamZone.length;
      }

      // Cameras streaming to a deleted channel
      const { rows: orphanCamCh } = await query(
        `SELECT id FROM media_cameras
         WHERE streaming_channel_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM media_channels c WHERE c.id = streaming_channel_id)`
      );
      if (orphanCamCh.length) {
        await query(
          `UPDATE media_cameras SET streaming_channel_id=NULL WHERE id = ANY($1::text[])`,
          [orphanCamCh.map(r => r.id)]
        );
        report.cameraChannelRefsCleared = orphanCamCh.length;
      }

      // Dead surveillance-clip broadcasts (`bc_clip_*`): one hidden enabled=0
      // entry is minted per datachip so a chip can play on a zone's TVs. When the
      // security_clips row is gone AND no chip for it is held in any inventory,
      // the broadcast can never air again — reap it plus its unheld chip item.
      // A clip whose chip is still held is LEFT ALONE (it's the last copy).
      const { rows: deadClipBc } = await query(
        `SELECT b.id FROM media_broadcasts b
          WHERE b.id LIKE 'bc_clip_%'
            AND NOT EXISTS (SELECT 1 FROM security_clips c WHERE ('bc_clip_'||c.id) = b.id)
            AND NOT EXISTS (
              SELECT 1 FROM items i JOIN player_inventory pi ON pi.item_id = i.id
               WHERE i.tags->>'broadcast_id' = b.id)`
      );
      if (deadClipBc.length) {
        const ids = deadClipBc.map(r => r.id);
        const { rows: deadChips } = await query(
          `SELECT id FROM items
             WHERE tags->>'broadcast_id' = ANY($1::text[])
               AND NOT EXISTS (SELECT 1 FROM player_inventory pi WHERE pi.item_id = items.id)`,
          [ids]
        );
        await query(`DELETE FROM media_broadcasts WHERE id = ANY($1::text[])`, [ids]);
        if (deadChips.length) {
          await query(`DELETE FROM items WHERE id = ANY($1::text[])`, [deadChips.map(r => r.id)]);
          for (const r of deadChips) deleteItemCache(r.id);
        }
        report.clipBroadcastsReaped = deadClipBc.length;
        report.clipChipsReaped = deadChips.length;
      }

      await loadChannelRuntimes();
      const total = Object.values(report).reduce((s, n) => s + n, 0);
      return { status: 200, body: { message: total ? `Cleaned ${total} orphaned reference(s)` : 'Nothing to clean — no orphans found', report } };
    }

    // ── Graphics ────────────────────────────────────────────────────────────
    // ── Studio Info — inspect an exterior zone for existing studio rooms ────────
    if (resource === 'studio-info' && method === 'POST') {
      const exteriorZoneId = body?.exterior_zone_id;
      if (!exteriorZoneId) return { status: 400, body: { error: 'exterior_zone_id required' } };

      // Find interior map for this exterior zone
      const { rows: maps } = await query(
        'SELECT id FROM maps WHERE parent_zone_id=$1 LIMIT 1', [exteriorZoneId]
      );
      if (!maps.length) return { status: 200, body: { hasMap: false } };
      const mapId = maps[0].id;

      // Find all interior zones on this map
      const { rows: zones } = await query(
        'SELECT id, grid_x, grid_y, grid_z, exits, flags FROM zones WHERE map_id=$1', [mapId]
      );
      // Stage = grid 0,0,0 or has is_building flag
      const stage = zones.find(z => z.grid_z === 0 && z.grid_x === 0 && z.grid_y === 0)
        || zones.find(z => z.flags?.is_building);
      if (!stage) return { status: 200, body: { hasMap: true, noStage: true } };

      const stageExits = stage.exits || {};
      const utilityId  = stageExits.down || null;
      const productionId = stageExits.up || null;

      return { status: 200, body: {
        hasMap: true,
        stage_zone_id:      stage.id,
        utility_zone_id:    utilityId,
        production_zone_id: productionId,
        missingUtility:     !utilityId,
        missingProduction:  !productionId,
      }};
    }

    // ── Ensure Studio — attach to existing building, create missing rooms ────────
    if (resource === 'ensure-studio' && method === 'POST') {
      if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
      const { exterior_zone_id, studio_name, channel_id, studio_zone_id, grid_x, grid_y } = body || {};

      const ts = Date.now();
      let exteriorZoneId = exterior_zone_id || null;
      let mapId = null, studioZoneId = null, studioExits = null;
      let stageX = 0, stageY = 0, stageZ = 0;
      const touchedNeighbors = [];

      // Resolve from an existing stage zone when given (a list-picked studio, or
      // a channel that already points at its studio). The stage is authoritative;
      // derive its map + exterior from it so we only backfill what's missing.
      if (studio_zone_id) {
        const { rows: stRows } = await query(
          'SELECT id, map_id, grid_x, grid_y, grid_z, exits, flags FROM zones WHERE id=$1', [studio_zone_id]
        );
        if (stRows.length) {
          const st = stRows[0];
          studioZoneId = st.id;
          mapId        = st.map_id;
          studioExits  = st.exits || {};
          stageX = st.grid_x ?? 0; stageY = st.grid_y ?? 0; stageZ = st.grid_z ?? 0;
          if (!exteriorZoneId) exteriorZoneId = st.flags?.world_exit_zone || studioExits.out || null;
        }
      }

      // Otherwise resolve/create the exterior world tile from grid coords
      // (empty-cell "place new" path), wiring it to orthogonal neighbours.
      if (!exteriorZoneId && !studioZoneId && grid_x != null && grid_y != null) {
        const existing = _worldTileAt(grid_x, grid_y, true);
        if (existing) {
          exteriorZoneId = existing.id;
        } else {
          exteriorZoneId = `zone_ext_${ts}`;
          const tileColor = await _studioTileColor();
          const NEIGHBOR_DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
          const NEIGHBOR_OPP = { north: 'south', south: 'north', east: 'west', west: 'east' };
          const newExits = {};
          for (const [dir, [dx, dy]] of Object.entries(NEIGHBOR_DIRS)) {
            const { rows: nb } = await query(
              `SELECT id, exits FROM zones WHERE map_id='map_world' AND grid_x=$1 AND grid_y=$2 AND COALESCE(grid_z,0)=0 LIMIT 1`,
              [grid_x + dx, grid_y + dy]
            );
            if (!nb.length) continue;
            newExits[dir] = nb[0].id;
            const nbExits = { ...(nb[0].exits || {}), [NEIGHBOR_OPP[dir]]: exteriorZoneId };
            await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(nbExits), nb[0].id]);
            touchedNeighbors.push(nb[0].id);
          }
          await query(
            `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,marker,color,flags,exits)
             VALUES ($1,$2,$3,'map_world',$4,$5,0,$6,$7,'{}',$8)`,
            [exteriorZoneId, studio_name || 'Studio', `Exterior of ${studio_name || 'the studio'}.`,
             grid_x, grid_y, (studio_name || 'ST').slice(0, 2).toUpperCase(), tileColor, JSON.stringify(newExits)]
          );
        }
      }

      if (!exteriorZoneId && !studioZoneId) {
        return { status: 400, body: { error: 'exterior_zone_id, studio_zone_id, or grid_x+grid_y required' } };
      }

      // Find or create interior map (the stage path already resolved mapId).
      if (!mapId) {
        const { rows: maps } = await query('SELECT id FROM maps WHERE parent_zone_id=$1 LIMIT 1', [exteriorZoneId]);
        if (maps.length) {
          mapId = maps[0].id;
        } else {
          mapId = `map_int_${ts}`;
          await query('INSERT INTO maps (id,name,parent_zone_id) VALUES ($1,$2,$3)',
            [mapId, studio_name || 'Studio Interior', exteriorZoneId]);
        }
      }

      // Find or create stage zone (skip when already resolved from studio_zone_id).
      if (!studioZoneId) {
        const { rows: stageRows } = await query(
          'SELECT id, exits FROM zones WHERE map_id=$1 AND grid_z=0 AND grid_x=0 AND grid_y=0 LIMIT 1', [mapId]
        );
        if (stageRows.length) {
          studioZoneId = stageRows[0].id;
          studioExits  = stageRows[0].exits || {};
        } else {
          studioZoneId = `zone_studio_${ts}`;
          const stageName = `${studio_name || 'Studio'} — Stage`;
          await query(
            `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
             VALUES ($1,$2,$3,$4,0,0,0,$5,$6)`,
            [studioZoneId, stageName, 'The main studio stage floor.', mapId,
             JSON.stringify({ is_interior: true, is_building: true, world_exit_zone: exteriorZoneId }),
             JSON.stringify(exteriorZoneId ? { out: exteriorZoneId } : {})]
          );
          // Wire exterior → stage
          if (exteriorZoneId) {
            const { rows: extRows } = await query('SELECT exits FROM zones WHERE id=$1', [exteriorZoneId]);
            const extExits = JSON.stringify({ ...(extRows[0]?.exits || {}), in: studioZoneId });
            await query('UPDATE zones SET exits=$1 WHERE id=$2', [extExits, exteriorZoneId]);
          }
          studioExits = exteriorZoneId ? { out: exteriorZoneId } : {};
          await insertFurniture({
            id: `furn_light_stage_${ts}`, zone_id: studioZoneId,
            name: 'Overhead Light', description: 'A recessed overhead light panel.',
            object_type: 'light', light_type: 'overhead', light_on: 1, light_on_intended: 1,
            power_draw_kw: 0.02, lumen_output: 1200, flags: '{}',
          });
        }
      }

      // Find or create utility room (down)
      let utilityZoneId = studioExits.down || null;
      if (!utilityZoneId) {
        utilityZoneId = `zone_util_${ts}`;
        await query(
          `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [utilityZoneId, `${studio_name || 'Studio'} — Power Room`,
           'Utility room housing the building junction box.', mapId,
           stageX, stageY, stageZ - 1,
           JSON.stringify({ is_interior: true }), JSON.stringify({ up: studioZoneId })]
        );
        studioExits = { ...studioExits, down: utilityZoneId };
        await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(studioExits), studioZoneId]);
        await insertFurniture({
          id: `furn_light_util_${ts}`, zone_id: utilityZoneId,
          name: 'Overhead Light', description: 'A recessed overhead light panel.',
          object_type: 'light', light_type: 'overhead', light_on: 1, light_on_intended: 1,
          power_draw_kw: 0.02, lumen_output: 1200, flags: '{}',
        });

        const { rows: plants } = await query(`SELECT id FROM generators WHERE generator_type='city_plant' AND status='online' LIMIT 1`);
        const cityGenId = plants[0]?.id || null;
        const jboxId = `gen_${utilityZoneId}_${ts}`;
        await query(
          `INSERT INTO generators (id,zone_id,name,generator_type,capacity_kw,status,city_generator_id,remaining_kw)
           VALUES ($1,$2,$3,'junction_box',500,'online',$4,500)`,
          [jboxId, utilityZoneId, `${studio_name || 'Studio'} Junction Box`, cityGenId]
        );
        await query(
          `INSERT INTO power_zones (id,name,source_type,generator_id,capacity_kw,current_load_kw,status,available_kw,max_capacity_kw)
           VALUES ($1,$2,'junction_box',$3,500,0,'powered',500,500) ON CONFLICT (id) DO NOTHING`,
          [utilityZoneId, `${studio_name || 'Studio'} Power Room`, jboxId]
        );
        // Physical, destructible junction-box furniture linked to the generator row.
        await insertFurniture({
          id: `furn_jbox_${utilityZoneId}_${ts}`, zone_id: utilityZoneId,
          name: `${studio_name || 'Studio'} Junction Box`,
          description: 'A grey steel junction cabinet of breakers and humming busbars, feeding the building. A small sealed hacking port sits below the latch.',
          object_type: 'junction_box', flags: JSON.stringify({ destructible: true, generator_id: jboxId }),
          hp: 1200, hp_max: 1200,
        }, 'ON CONFLICT (id) DO NOTHING');
      }

      // Find or create production/control room (up)
      let productionZoneId = studioExits.up || null;
      if (!productionZoneId) {
        productionZoneId = `zone_prod_${ts}`;
        await query(
          `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [productionZoneId, `${studio_name || 'Studio'} — Production`,
           'Media deck and broadcast control room.', mapId,
           stageX, stageY, stageZ + 1,
           JSON.stringify({ is_interior: true }), JSON.stringify({ down: studioZoneId })]
        );
        studioExits = { ...studioExits, up: productionZoneId };
        await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(studioExits), studioZoneId]);
        await insertFurniture({
          id: `furn_light_prod_${ts}`, zone_id: productionZoneId,
          name: 'Overhead Light', description: 'A recessed overhead light panel.',
          object_type: 'light', light_type: 'overhead', light_on: 1, light_on_intended: 1,
          power_draw_kw: 0.02, lumen_output: 1200, flags: '{}',
        });
      }

      // Ensure power_zones for stage and production exist
      for (const [zid, zname] of [[studioZoneId, 'Stage'], [productionZoneId, 'Production']]) {
        const { rows: genRows } = await query(`SELECT generator_id FROM power_zones WHERE id=$1`, [utilityZoneId]);
        const jboxRef = genRows[0]?.generator_id || null;
        await query(
          `INSERT INTO power_zones (id,name,source_type,generator_id,capacity_kw,current_load_kw,status,available_kw,max_capacity_kw)
           VALUES ($1,$2,'junction_box',$3,500,0,'powered',500,500) ON CONFLICT (id) DO NOTHING`,
          [zid, zname, jboxRef]
        );
      }

      // Ensure exterior zone has a street light (idempotent — skip if one already exists)
      if (exteriorZoneId) {
        // Every furniture write in this route goes through insertFurniture, so the
        // cache already holds anything created above.
        const hasStreetLight = getZoneFurniture(exteriorZoneId).some(f => f.light_type === 'streetlight');
        if (!hasStreetLight) {
          await insertFurniture({
            id: `furn_light_ext_${ts}`, zone_id: exteriorZoneId,
            name: 'Street Light', description: 'A tall metal post topped with a flickering sodium lamp.',
            object_type: 'light', light_type: 'streetlight', light_on: 0,
            power_draw_kw: 0.2, lumen_output: 8000, flags: '{}',
          });
        }
      }

      // Upsert lighting_states for all three interior zones so their lights register
      for (const zid of [studioZoneId, utilityZoneId, productionZoneId]) {
        const { rows: lc } = await query(
          `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(COALESCE(lumen_output,0)),0)::int AS lm
             FROM furniture WHERE zone_id=$1 AND object_type='light' AND light_on=1`, [zid]
        );
        await query(
          `INSERT INTO lighting_states (zone_id,has_emergency_lighting,artificial_light_level,fixture_count,total_lumens)
           VALUES ($1,0,0,$2,$3) ON CONFLICT (zone_id) DO UPDATE SET fixture_count=$2, total_lumens=$3`,
          [zid, lc[0]?.cnt || 0, lc[0]?.lm || 0]
        ).catch(() => {});
      }

      await Promise.all(
        [studioZoneId, utilityZoneId, productionZoneId, exteriorZoneId, ...touchedNeighbors]
          .filter(Boolean).map(reloadZone)
      );
      await recomputePower().catch(() => {});
      await resyncAllLightingStates().catch(() => {});

      return { status: 200, body: {
        exterior_zone_id: exteriorZoneId, studio_zone_id: studioZoneId,
        utility_zone_id: utilityZoneId, production_zone_id: productionZoneId,
      }};
    }

    // ── Create Studio (zone + power room + junction box) ────────────────────────
    if (resource === 'create-studio' && method === 'POST') {
      if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
      const { studio_name, exterior_zone_id, grid_x, grid_y, channel_id } = body || {};
      if (!studio_name) return { status: 400, body: { error: 'studio_name is required' } };

      const ts = Date.now();
      let exteriorZoneId = exterior_zone_id;
      let createdExterior = false;

      // Track created entities for cleanup on failure
      const created = { exterior: null, map: null, studio: null, utility: null, production: null, jbox: null };
      const touchedNeighbors = [];

      try {
        // If grid coords given, create or reuse the exterior world-map zone
        if (!exteriorZoneId && grid_x != null && grid_y != null) {
          const existing = _worldTileAt(grid_x, grid_y, false);
          if (existing) {
            exteriorZoneId = existing.id;
          } else {
            exteriorZoneId = `zone_ext_${ts}`;
            const tileColor = await _studioTileColor();
            await query(
              `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,marker,color,flags,exits)
               VALUES ($1,$2,$3,'map_world',$4,$5,0,$6,$7,'{}','{}')`,
              [exteriorZoneId, studio_name, `Exterior of ${studio_name}.`,
               grid_x, grid_y, studio_name.slice(0, 2).toUpperCase(), tileColor]
            );
            created.exterior = exteriorZoneId;
            createdExterior = true;

            // Auto-connect the new world tile to orthogonally adjacent world
            // zones (both directions), matching the map-overview drag behaviour.
            const NEIGHBOR_DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
            const NEIGHBOR_OPP = { north: 'south', south: 'north', east: 'west', west: 'east' };
            const newExits = {};
            for (const [dir, [dx, dy]] of Object.entries(NEIGHBOR_DIRS)) {
              const { rows: nb } = await query(
                `SELECT id, exits FROM zones WHERE map_id='map_world' AND grid_x=$1 AND grid_y=$2 AND COALESCE(grid_z,0)=0 LIMIT 1`,
                [grid_x + dx, grid_y + dy]
              );
              if (!nb.length) continue;
              newExits[dir] = nb[0].id;
              const nbExits = { ...(nb[0].exits || {}), [NEIGHBOR_OPP[dir]]: exteriorZoneId };
              await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(nbExits), nb[0].id]);
              touchedNeighbors.push(nb[0].id);
            }
            if (Object.keys(newExits).length) {
              await query('UPDATE zones SET exits=$1 WHERE id=$2', [JSON.stringify(newExits), exteriorZoneId]);
            }
          }
        }
        if (!exteriorZoneId) return { status: 400, body: { error: 'exterior_zone_id or grid_x+grid_y required' } };

        // Create interior map linked to the exterior zone
        const mapId = `map_int_${ts}`;
        await query(
          `INSERT INTO maps (id, name, parent_zone_id, entry_zone_id) VALUES ($1,$2,$3,$4)`,
          [mapId, `${studio_name} — Interior`, exteriorZoneId, null]
        );
        created.map = mapId;

        // Create studio zone (floor 0 of interior map, grid 0,0)
        const studioZoneId = `zone_studio_${ts}`;
        const stageName = `${studio_name} Stage`;
        await query(
          `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
           VALUES ($1,$2,$3,$4,0,0,0,$5,$6)`,
          [studioZoneId, stageName,
           `Broadcast stage for ${studio_name}.`,
           mapId,
           JSON.stringify({ is_interior: true, is_building: true, world_exit_zone: exteriorZoneId }),
           JSON.stringify({ out: exteriorZoneId })]
        );
        created.studio = studioZoneId;

        // Patch map entry_zone_id
        await query(`UPDATE maps SET entry_zone_id=$1 WHERE id=$2`, [studioZoneId, mapId]);

        // Link exterior zone → studio
        const { rows: extRows } = await query('SELECT exits FROM zones WHERE id=$1', [exteriorZoneId]);
        const mergedExits = JSON.stringify({ ...(extRows[0]?.exits || {}), in: studioZoneId });
        await query('UPDATE zones SET exits=$1 WHERE id=$2', [mergedExits, exteriorZoneId]);

        // Create utility/power room below (grid 0,0,-1)
        const utilityZoneId = `zone_util_${ts}`;
        await query(
          `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
           VALUES ($1,$2,$3,$4,0,0,-1,$5,$6)`,
          [utilityZoneId, `${studio_name} — Power Room`,
           'Utility room housing the building junction box.',
           mapId,
           JSON.stringify({ is_interior: true }),
           JSON.stringify({ up: studioZoneId })]
        );
        created.utility = utilityZoneId;

        // Create production/control room above stage (grid 0,0,1)
        const productionZoneId = `zone_prod_${ts}`;
        const productionName = `${studio_name} — Production`;
        await query(
          `INSERT INTO zones (id,name,description,map_id,grid_x,grid_y,grid_z,flags,exits)
           VALUES ($1,$2,$3,$4,0,0,1,$5,$6)`,
          [productionZoneId, productionName,
           'Media deck and broadcast control room.',
           mapId,
           JSON.stringify({ is_interior: true }),
           JSON.stringify({ down: studioZoneId })]
        );
        created.production = productionZoneId;

        // Add down exit from studio to utility room and up exit to production
        const { rows: stRows } = await query('SELECT exits FROM zones WHERE id=$1', [studioZoneId]);
        const studioExits = JSON.stringify({ ...(stRows[0]?.exits || {}), down: utilityZoneId, up: productionZoneId });
        await query('UPDATE zones SET exits=$1 WHERE id=$2', [studioExits, studioZoneId]);

        // Find city plant generator
        const { rows: plants } = await query(
          `SELECT id FROM generators WHERE generator_type='city_plant' AND status='online' LIMIT 1`
        );
        const cityGenId = plants[0]?.id || null;

        // Create junction_box generator in utility room
        const jboxId = `gen_${utilityZoneId}_${ts}`;
        await query(
          `INSERT INTO generators (id,zone_id,name,generator_type,capacity_kw,status,city_generator_id,remaining_kw)
           VALUES ($1,$2,$3,'junction_box',500,'online',$4,500)`,
          [jboxId, utilityZoneId, `${studio_name} Junction Box`, cityGenId]
        );
        created.jbox = jboxId;
        // Physical, destructible junction-box furniture linked to the generator row.
        await insertFurniture({
          id: `furn_jbox_${utilityZoneId}_${ts}`, zone_id: utilityZoneId,
          name: `${studio_name} Junction Box`,
          description: 'A grey steel junction cabinet of breakers and humming busbars, feeding the building. A small sealed hacking port sits below the latch.',
          object_type: 'junction_box', flags: JSON.stringify({ destructible: true, generator_id: jboxId }),
          hp: 1200, hp_max: 1200,
        }, 'ON CONFLICT (id) DO NOTHING');

        // Register zones in power_zones
        for (const [zid, zname] of [
          [studioZoneId,     stageName],
          [utilityZoneId,    `${studio_name} Power Room`],
          [productionZoneId, productionName],
        ]) {
          await query(
            `INSERT INTO power_zones (id,name,source_type,generator_id,capacity_kw,current_load_kw,status,available_kw,max_capacity_kw)
             VALUES ($1,$2,'junction_box',$3,500,0,'powered',500,500)
             ON CONFLICT (id) DO NOTHING`,
            [zid, zname, jboxId]
          );
        }

        // Overhead lights in each interior zone
        for (const [zid, lightSuffix] of [[studioZoneId, 'stage'], [utilityZoneId, 'util'], [productionZoneId, 'prod']]) {
          await insertFurniture({
            id: `furn_light_${lightSuffix}_${ts}`, zone_id: zid,
            name: 'Overhead Light', description: 'A recessed overhead light panel.',
            object_type: 'light', light_type: 'overhead', light_on: 1, light_on_intended: 1,
            power_draw_kw: 0.02, lumen_output: 1200, flags: '{}',
          });
        }

        // Street light on the exterior zone (day/night managed — light_on_intended stays NULL)
        await insertFurniture({
          id: `furn_light_ext_${ts}`, zone_id: exteriorZoneId,
          name: 'Street Light', description: 'A tall metal post topped with a flickering sodium lamp.',
          object_type: 'light', light_type: 'streetlight', light_on: 0,
          power_draw_kw: 0.2, lumen_output: 8000, flags: '{}',
        });

        // If a channel_id is supplied and that channel exists, link the studio zone and create a streaming camera
        if (channel_id) {
          const { rows: chRows } = await query(`SELECT id FROM media_channels WHERE id=$1`, [channel_id]);
          if (chRows.length) {
            await query(`UPDATE media_channels SET studio_zone_id=$1 WHERE id=$2 AND studio_zone_id IS NULL`, [studioZoneId, channel_id]);
            await query(
              `INSERT INTO media_cameras (id, zone_id, streaming_channel_id, is_streaming, is_powered)
               VALUES ($1, $2, $3, 1, 1)
               ON CONFLICT (id) DO NOTHING`,
              [`cam_studio_${ts}`, studioZoneId, channel_id]
            );
          }
        }

        // Load new zones into the world
        await Promise.all([
          reloadZone(studioZoneId),
          reloadZone(utilityZoneId),
          reloadZone(productionZoneId),
          reloadZone(exteriorZoneId),
          ...touchedNeighbors.map(reloadZone),
        ]);
        // Fix power connections and lighting now that junction box and zones are in place
        await fixZonePowerConnections().catch(() => {});
        await fixBuildingPowerConnections().catch(() => {});
        await recomputePower().catch(() => {});
        await resyncAllLightingStates().catch(() => {});
        if (channel_id) await loadChannelRuntimes();

        return { status: 201, body: {
          exterior_zone_id:    exteriorZoneId,
          studio_zone_id:      studioZoneId,
          utility_zone_id:     utilityZoneId,
          production_zone_id:  productionZoneId,
          map_id:              mapId,
          junction_box_id:     jboxId,
        }};

      } catch (err) {
        // Attempt to clean up any partially created entities
        const cleanup = [];
        if (created.jbox)       cleanup.push(query('DELETE FROM generators WHERE id=$1',    [created.jbox]));
        if (created.production) cleanup.push(query('DELETE FROM power_zones WHERE id=$1',   [created.production]));
        if (created.production) cleanup.push(query('DELETE FROM zones WHERE id=$1',         [created.production]));
        if (created.utility)    cleanup.push(query('DELETE FROM power_zones WHERE id=$1',   [created.utility]));
        if (created.utility)    cleanup.push(query('DELETE FROM zones WHERE id=$1',         [created.utility]));
        if (created.studio)     cleanup.push(query('DELETE FROM power_zones WHERE id=$1',   [created.studio]));
        if (created.studio)     cleanup.push(query('DELETE FROM zones WHERE id=$1',         [created.studio]));
        if (created.map)        cleanup.push(query('DELETE FROM maps WHERE id=$1',          [created.map]));
        if (created.exterior)   cleanup.push(query('DELETE FROM zones WHERE id=$1',         [created.exterior]));
        await Promise.allSettled(cleanup);
        markPowerTopologyDirty(); // rolled back power_zones/generators rows
        return { status: 500, body: { error: `Studio creation failed: ${err.message}` } };
      }
    }

    // ── Deck management for a channel ───────────────────────────────────────────
    if (resource === 'deck') {
      // GET /broadcast/deck/:channel_id — get the deck for a channel
      if (id && method === 'GET') {
        const deck = _channelDeck(id);
        let cameras = [];
        if (deck?.zone_id) {
          cameras = getZoneFurniture(deck.zone_id).filter(f => _jsonTrue(f.flags?.broadcast_transmitter));
        }
        const { rows: mediaCameras } = await query(
          `SELECT mc.*, z.name AS zone_name FROM media_cameras mc
             LEFT JOIN zones z ON z.id = mc.zone_id
            WHERE mc.streaming_channel_id=$1`,
          [id]
        );
        return { status: 200, body: { deck, cameras, mediaCameras } };
      }
      // POST /broadcast/deck — spawn a media deck in a zone and link to channel
      if (!id && method === 'POST') {
        if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
        const { channel_id, zone_id, name, auto_place, no_camera } = body || {};
        if (!channel_id) return { status: 400, body: { error: 'channel_id is required' } };

        let targetZoneId = zone_id;
        let stageZoneId  = null;

        if (auto_place || !zone_id) {
          // Derive production zone from channel's studio_zone_id (stage floor) → exits.up
          const { rows: chRows } = await query(
            'SELECT studio_zone_id FROM media_channels WHERE id=$1', [channel_id]
          );
          if (!chRows.length) return { status: 404, body: { error: 'Channel not found' } };
          stageZoneId = chRows[0].studio_zone_id;
          if (!stageZoneId) return { status: 400, body: { error: 'Channel has no studio zone. Run studio setup first.' } };

          const { rows: stageRows } = await query('SELECT exits FROM zones WHERE id=$1', [stageZoneId]);
          const exits = stageRows[0]?.exits || {};
          targetZoneId = exits.up;
          if (!targetZoneId) return { status: 400, body: { error: 'No production room found (up from stage). Run studio setup first.' } };
        }
        if (!targetZoneId) return { status: 400, body: { error: 'zone_id required (or use auto_place: true)' } };

        // Reuse the channel's existing deck if it already has one — move/rename
        // it in place rather than orphaning it and spawning a duplicate.
        const existingDeck = _channelDeck(channel_id);
        let deckId;
        const ts = Date.now();
        if (existingDeck) {
          deckId = existingDeck.id;
          const dflags = _deckFlags(existingDeck);
          await updateFurniture(deckId, { zone_id: targetZoneId, name: name || 'Media Deck' });
          // Ensure flags carry channel_id/media_deck even if an older row lost them
          dflags.media_deck = true;
          dflags.channel_id = channel_id;
          if (!Array.isArray(dflags.deck_cassettes)) dflags.deck_cassettes = [];
          await updateFurniture(deckId, { flags: JSON.stringify(dflags) });
        } else {
          deckId = `furn_deck_${channel_id}_${ts}`;
          await insertFurniture({
            id: deckId, zone_id: targetZoneId, name: name || 'Media Deck',
            description: 'Broadcast transmission hardware. Plays cassettes and routes live camera feeds.',
            flags: JSON.stringify({ media_deck: true, channel_id, deck_cassettes: [], deck_active: null }),
            power_draw_kw: 2.0, object_type: 'media_deck',
          });
        }
        await query(`UPDATE media_channels SET studio_zone_id=$1 WHERE id=$2`, [stageZoneId || targetZoneId, channel_id]);

        let cameraId = null;
        if (auto_place && stageZoneId && !no_camera) {
          // Create broadcast_transmitter furniture in stage zone
          const camFurnId = `furn_cam_${channel_id}_${ts}`;
          await insertFurniture({
            id: camFurnId, zone_id: stageZoneId, name: 'Studio Camera',
            description: 'Broadcast camera positioned on the stage floor.',
            flags: JSON.stringify({ broadcast_transmitter: true, channel_id }),
            object_type: 'camera',
          });
          // Register in media_cameras, streaming to this channel
          cameraId = `cam_${channel_id}_${ts}`;
          await query(
            `INSERT INTO media_cameras (id,zone_id,direction,is_powered,is_recording,is_streaming,streaming_channel_id,storage_limit,permissions,flags)
             VALUES ($1,$2,'south',1,0,1,$3,200,'public','{}')`,
            [cameraId, stageZoneId, channel_id]
          );
        }

        await loadChannelRuntimes();
        return { status: 201, body: { id: deckId, zone_id: targetZoneId, channel_id, camera_id: cameraId } };
      }
    }

    // ── Cassette: create a physical item for a broadcast and register it in the
    // channel's media deck library ────────────────────────────────────────────
    if (resource === 'cassette') {
      if (!id && method === 'POST') {
        if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
        const { broadcast_id, channel_id } = body || {};
        if (!broadcast_id) return { status: 400, body: { error: 'broadcast_id is required' } };

        const { rows: bcRows } = await query('SELECT name FROM media_broadcasts WHERE id=$1', [broadcast_id]);
        if (!bcRows.length) return { status: 404, body: { error: 'Broadcast not found' } };
        const broadcastName = bcRows[0].name;

        let itemId;
        try {
          itemId = await _ensureCassetteItem(broadcast_id, broadcastName);
        } catch (err) {
          if (err.code === 'CASSETTE_NAME_COLLISION') return { status: 409, body: { error: err.message } };
          throw err;
        }

        let invId = null;
        if (channel_id) {
          // Place the cassette directly into the linked deck's container and register it
          // in deck_cassettes so playback/scheduling can use it immediately.
          const chDeck = _channelDeck(channel_id);
          if (chDeck) {
            const deckId = chDeck.id;
            const dflags = _deckFlags(chDeck);
            const cassettes = Array.isArray(dflags.deck_cassettes) ? [...dflags.deck_cassettes] : [];
            if (!cassettes.includes(broadcast_id)) {
              cassettes.push(broadcast_id);
              dflags.deck_cassettes = cassettes;
              await updateFurniture(deckId, { flags: JSON.stringify(dflags) });
            }
            // Insert item into the deck container (or update if it already exists there).
            const { rows: existingInv } = await query(
              `SELECT pi.id FROM player_inventory pi WHERE pi.container_id=$1 AND pi.item_id=$2 LIMIT 1`,
              [deckId, itemId]
            );
            if (existingInv.length) {
              invId = existingInv[0].id;
            } else {
              invId = randomUUID();
              await query(
                `INSERT INTO player_inventory (id, player_id, item_id, quantity, container_id) VALUES ($1,$2,$3,1,$4)`,
                [invId, `_deck_${deckId}`, itemId, deckId]
              );
            }
          }
        }

        return { status: 201, body: { item_id: itemId, inv_id: invId } };
      }
    }

    if (resource === 'graphics') {
      if (!id && method === 'GET') {
        const { rows } = await query('SELECT * FROM media_graphics ORDER BY name');
        return { status: 200, body: rows };
      }
      if (!id && method === 'POST') {
        const gid = body.id || `graphic_${Date.now()}`;
        await query(
          `INSERT INTO media_graphics (id,name,description,type,content,tags,created_at,updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,EXTRACT(EPOCH FROM NOW()),EXTRACT(EPOCH FROM NOW()))`,
          [gid, body.name||'Untitled', body.description||'', body.type||'ascii',
           body.content||'', JSON.stringify(body.tags||[])]
        );
        await loadGraphicsCache();
        return { status: 201, body: { id: gid } };
      }
      if (id && method === 'PUT') {
        await query(
          `UPDATE media_graphics SET name=$1,description=$2,type=$3,content=$4,tags=$5,
           updated_at=EXTRACT(EPOCH FROM NOW()) WHERE id=$6`,
          [body.name||'Untitled', body.description||'', body.type||'ascii',
           body.content||'', JSON.stringify(body.tags||[]), id]
        );
        await loadGraphicsCache();
        return { status: 200, body: { id } };
      }
      if (id && method === 'DELETE') {
        if (auth?.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };
        await query('DELETE FROM media_graphics WHERE id=$1', [id]);
        await loadGraphicsCache();
        return { status: 200, body: { message: 'Deleted' } };
      }
    }
  } catch (err) {
    return { status: 400, body: { error: err.message } };
  }

  // ── Recalculate NPC work schedules ────────────────────────────────────────
  if (resource === 'recalculate-schedules' && method === 'POST') {
    if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
    const { updatedItems, updatedNpcs } = await recalculateNpcSchedules();
    return { status: 200, body: { message: `Updated ${updatedItems} schedule item(s), ${updatedNpcs} NPC behaviour graph(s).` } };
  }

  return null;
};

// ── Startup ──────────────────────────────────────────────────────────────────

await loadSimSwitches();   // before anything simulates a game
await loadStreetDeaths();  // likewise: the chain books them
await loadChannelRuntimes();
await loadZoneTunings();
await loadGraphicsCache();

// STAFFING IS DERIVED, SO DERIVE IT AT BOOT. `conditions.npc_staff` on a playlist row is
// the only thing that makes a cast member "on shift" — CHECK_WORK, the call-time lookahead
// and the sleep wake-up all read it, and nothing else writes it. Until now its only writers
// were the playlist PUT handler and a dev-panel button, while every shipped playlist row in
// `content/` carries `conditions: []` (the content pipeline doesn't own that key). So a
// database seeded from git had no staffing at all: nobody was ever on the clock, nobody
// commuted, and EVERY acted show sat on a PLEASE STAND BY card until a human remembered to
// click Recalculate. Deriving it here makes a fresh seed and a restart behave like a
// dev-panel save. It's a converging pass — it writes only rows whose staffing actually
// changed — and it ends by reloading the channel runtimes, so the tick below starts on
// correct state. Awaited (the first slot can open seconds after boot) but never fatal: a
// broadcast plugin that can't staff its studios must still put pictures out.
try {
  const { updatedItems, updatedNpcs } = await recalculateNpcSchedules();
  if (updatedItems || updatedNpcs) console.log(`[broadcast] staffing derived at boot: ${updatedItems} schedule item(s), ${updatedNpcs} NPC graph(s)`);
} catch (err) {
  console.warn('[broadcast] boot staffing recalculation failed:', err.message);
}

schedule('1s', broadcastTick);   // BROADCAST_TICK_MS

// Register _tvfreq as a silent internal command (not listed in plugin.json, invisible to HELP)
registerCommand('_tvfreq', cmdTvFreq);
registerCommand('_restartbroadcast', cmdRestartBroadcast);
registerCommand('_deckrefresh', cmdDeckRefresh);

// `guess` — the game-show answer verb. gameshow.js owns the parsing and scoring; it needs
// to know which channels are staging a show in the room the player is standing in, and
// channelRuntime lives here, so the lookup is injected rather than imported (which would
// be circular).
registerCommand('guess', makeGuessCommand((zoneId) => {
  if (!zoneId) return [];
  const out = [];
  for (const [channelId, state] of channelRuntime) {
    if (state.studioZoneId === zoneId) out.push({ channelId, studioZoneId: zoneId });
  }
  return out;
}));

// The studio audience door: a doorman NPC checking dated passes on the way into
// a live taping. Everything it needs lives in this file's runtime maps, so it's
// injected rather than imported (which would be circular).
installAudienceGate({
  channelRuntime, studioZoneIndex, sportsSlotIndex, gamesPerDay: SPORTS_GAMES_PER_DAY,
  registerMoveGate, registerPurchaseStamp, getEnvironmentState, getZoneNpcs, getZone,
  resolveInventoryItem,
});

console.log(`[broadcast] Plugin loaded. ${channelRuntime.size} channel(s), ${zoneTunings.size} tuned zone(s), ${graphicsCache.size} graphic(s).`);

// ── The proprietor puts their tape back on ───────────────────────────────────
//
// A deck may name an owner (`flags.deck_owner_npc`) and the thing it is supposed
// to be playing (`flags.deck_default`). Anyone is free to stop it or tune the set
// to an actual station — and while the owner is standing there, they will put it
// back, every time, with a line about it.
//
// Deliberately general rather than a Grind House special case: any shopkeeper who
// cares what is on their own television gets this by authoring two flags.
//
// Scoped to zones that currently contain a PLAYER. A tape reverting in an empty
// room is both unobservable and a pointless write, and iterating ~5,800 zones a
// minute to find out would be worse than the feature is worth.
const OWNER_REVERT_LINES = [
  '$npc reaches past you without a word, thumbs the tape back in, and hits PLAY.',
  '"No." $npc puts the tape back on. "You can watch the news at home."',
  "$npc glances up, sees what's on, and fixes it. The fuzz guitar starts again.",
];

// The same instinct, applied to a television rather than a tape deck. A set may
// carry `flags.owner_npc` + `flags.channel_default` (a channel NUMBER): change it,
// or switch it off, and while that NPC is behind the bar it goes straight back.
// Switching it off is covered by the same check — `tuned_channel` simply becomes
// absent, which is not the default either.
const CHANNEL_REVERT_LINES = [
  '$npc doesn\'t look up from the glass he is drying. "Game\'s on." The dial goes back.',
  '$npc puts the game back on with the wet end of a bar towel. Nobody argues.',
  '"That stays where it is." $npc retunes the set without breaking stride.',
  '$npc reaches up and thumbs it back to the game, and gives you a long look about it.',
];

export const hooks = {
  // The car park's news bays: the room's own prose can't say whether the vans are in.
  'zone.describeRoom': (zone) => {
    if (zone?.flags?.media_lot?.part !== 'parking') return undefined;
    return _newsOutNow()
      ? "KSAB's two bays are empty, with oil on the concrete where the vans stand. The news is on."
      : 'Two KSAB news vans stand nose-out in their bays with their masts folded.';
  },
  // KSAB5's feed monitors say which grounds are live (see _feedMonitorLines).
  'furniture.describe': (f) => _describeFeedMonitors(f),
  'venue.lit': venueLit,
  'venue.roof': venueRoof,
  'tick.minute': async () => {
    const zones = new Set();
    for (const p of world.players.values()) if (p?.current_zone) zones.add(p.current_zone);

    for (const zoneId of zones) {
      const npcsHere = getZoneNpcs(zoneId);
      const pick = arr => arr[Math.floor(Math.random() * arr.length)];

      for (const f of getZoneFurniture(zoneId)) {
        const fl = f.flags || {};

        // A tape deck whose owner wants their tape on: the default, or the showing a programme
        // has on now (see _deckShowing).
        const deckOwner = fl.deck_owner_npc;
        const wants = _deckWants(fl);
        if (deckOwner && wants && fl.deck_active !== wants) {
          const npc = npcsHere.find(n => n.id === deckOwner);
          if (npc) {
            const next = { ...fl, deck_active: wants };
            const lib = Array.isArray(next.deck_cassettes) ? next.deck_cassettes : [];
            if (!lib.includes(wants)) next.deck_cassettes = [...lib, wants];
            await updateFurniture(f.id, { flags: next }).catch(() => {});
            sendToZone(zoneId, { type: 'zone_event', message: pick(OWNER_REVERT_LINES).replace(/\$npc/g, npc.name) });
          }
        }

        // A television whose owner wants the game on. Covers being retuned AND
        // being switched off — `tuned_channel` absent is not the default either,
        // which is why you cannot turn a barkeep's set off and walk away.
        const tvOwner = fl.owner_npc;
        const wantCh = Number(fl.channel_default) || 0;
        if (tvOwner && wantCh && Number(fl.tuned_channel) !== wantCh) {
          const npc = npcsHere.find(n => n.id === tvOwner);
          if (npc) {
            // Route through the real tune path so `zoneTunings` and the furniture
            // channel index stay in step — writing the flag alone would leave the
            // set showing one thing and the runtime believing another.
            const res = await _applyTuning(f, wantCh, zoneId).catch(() => null);
            if (res?.status === 'tuned') {
              sendToZone(zoneId, { type: 'zone_event', message: pick(CHANNEL_REVERT_LINES).replace(/\$npc/g, npc.name) });
            }
          }
        }
      }
    }
  },
};
