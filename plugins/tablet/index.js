// Tablet OS (Phase 1) — the shell + app registry.
//
// `tablet`/`os` opens the CRT-style shell by returning a `tablet_panel` payload
// from the command handler, the same push mechanism ATM/Corp Console already use
// (a plugin command handler's return value IS the message sent back to the
// invoking player — see plugins/atm/index.js `cmdAtm` / plugins/corps/index.js
// `buildConsolePayload`). No new WS message type is needed for that direction.
//
// Inbound nav/action from the client reuses the exact same mechanism in reverse:
// silent commands (`tabletnav <screen> [params...]`, `tabletaction <appId> <action>
// [params...]`) sent via sendCmdSilent, mirroring how trade.js/atm.js relay button
// clicks back as ordinary verbs. This avoids inventing a new WS routing layer.
//
// registerTabletApp(appDef) (registry.js — split out to dodge an ESM import-
// hoisting TDZ, see that file's header) is a simple in-memory registry — an
// array + a function, matching the codebase's existing registerAction pattern —
// that other plugins (quests, jobboard, flight/contracts, atm, apartments) call
// at their own module init time to add a Home-screen tile.
//
// appDef shape:
//   {
//     id, name, icon, category,
//     buildHome(player) -> summary data shown as the Home-screen tile (optional extra),
//     buildWidget(player) -> a small card under the Home app grid (optional),
//     buildScreen(player, screenId, params) -> full screen payload for this app,
//   }
//
// Widgets are OPT-IN on the client (Settings → Layout → Home Widgets, off by
// default), but the server builds them regardless — the payload is the same either
// way and the client simply doesn't draw them. Don't be tempted to gate this end on
// a preference the server doesn't own.
//
// buildWidget CONTRACT — read it before writing one. A widget is rendered on every
// single Home render, which is the most-opened screen in the game, so it must be
// **query-free**: serve it from the live player object, the world Maps or an
// in-memory engine getter (getHUDPayload and friends). If a card needs a round
// trip it doesn't belong here — put the number on the app's own screen and let the
// tile badge (buildHome's `notify`) point at it. Return null to omit the card this
// render; that's how a widget stays quiet until it has something to say.
// (CPU is a separate budget from round trips: the Sports card simulates exactly one
// game slot, which is bounded and local. A widget that sims a WINDOW isn't.)
//
// PREFER A PICTURE. A home card is glanced at, not read — so reach for a shape that
// carries the meaning before the words do (a drawn proportion, a big glyph, a bar)
// and let the text confirm it. A card that is three sentences long is a screen, and
// belongs on the app's own screen.
//
// Widget shape: { id, title, kind, nav?, ...kindFields } where kind is one of
//   'meters' — rows: [{ label, pct, band }]        (band: good|warn|bad)
//   'stat'   — icon, big, sub, note                (icon renders large)
//   'bar'    — segments: [{ pct, tone, label }], note — one stacked proportion with
//              a keyed legend; tone is good|warn|bad
//   'lines'  — lines: [{ text, sub }], icon?       (icon renders as a large glyph
//              beside the lines; the first line is promoted to a headline)
// The client renders those three kinds (renderHomeWidgets in tablet-os.js); adding
// a fourth means adding a renderer there too. `nav` is an appId — tapping the card
// opens that app.
//
// A card is TIED TO ITS TILE, but only to a tile the player THREW AWAY: fling the
// app off the home screen and its card goes with it. An app that merely sits in the
// default stash (anything outside TABLET_DEFAULT_HOME_APPS is stashed on a first
// login) still gets to put its card up — otherwise an app's own widget preference
// could never take effect without the player first hunting the tile out of ⊕.
// `alwaysOn: true` opts out of even that, and is for ALARMS only — a card
// whose job is to appear uninvited (the Wanted card is the one that has it, because
// heat you have to subscribe to is not a warning). Don't set it to make a widget
// feel important; the player arranged their home screen on purpose.

import { query } from '../../server/models/db.js';
import { getOrg, getPlayerMembership, getZone } from '../../server/engine/world.js';
import { getGameDateTime, getHUDPayload, getZoneWeather } from '../../server/engine/environment.js';
import { getNetXp } from '../../server/engine/ip.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getTabletApps, findTabletApp } from './registry.js';

// Every "simple" app registers itself with registry.js at import time.
import './quests-app.js';
import './skills-app.js';
import './bank-app.js';
import './crafting-app.js';
import './cookbook-app.js';
import './bar-app.js';
import './vehicles-app.js';
import './sports-app.js';
import './properties-app.js';
import './storefront-app.js';
import './library-app.js';
import './calendar-app.js';
import './alarm-app.js';
import './settings-app.js';
import './help-app.js';
import './corp-app.js';
import './surveillance-app.js';
import './crime-app.js';
import './chat-app.js';
import './cb-app.js';
import './news-app.js';
import './map-app.js';
import './gear-app.js';
import './health-app.js';
import './arcade-app.js';
import './tv-app.js';
import './codex-app.js';
import './party-app.js';
import './frontier-app.js';
import './accolades-app.js';
import './binder-app.js';

import { buildTextIndex } from './text-index.js';
import { prefersLoggedPanelsOrDefault } from '../../server/engine/presentation.js';

export { registerTabletApp, getTabletApps } from './registry.js';

// ── Home screen ──────────────────────────────────────────────────────────────

// "HH:MM" → minutes past midnight, for the wallpaper's sun position. The clock
// string is already formatted for display, so this reuses it rather than reaching
// back into environment state for a second copy of the same number.
function hudMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  return m ? (+m[1] * 60 + +m[2]) : 720;
}

async function buildHomePayload(player) {
  const { rows } = await query('SELECT credits, bank_credits FROM players WHERE id=$1', [player.id]);
  const p = rows[0] || {};
  const { total } = await getNetXp(player.id).catch(() => ({ total: 0 }));

  const membership = getPlayerMembership(player.id);
  const org = membership ? getOrg(membership.org_id) : null;

  const zone = getZone(player.current_zone);
  const { date, time } = getGameDateTime();

  const appTiles = [];
  const widgets = [];
  for (const app of getTabletApps()) {
    // Optional per-player gate: an app can hide its Home tile when it's not relevant
    // (e.g. DEADHEAD only when you have a Leviathan live in the world). On error, show it.
    if (typeof app.visible === 'function') { try { if (!(await app.visible(player))) continue; } catch { /* default visible */ } }
    let extra = null;
    if (typeof app.buildHome === 'function') {
      try { extra = await app.buildHome(player); } catch { extra = null; }
    }
    appTiles.push({ id: app.id, name: app.name, icon: app.icon || '▫', category: app.category || 'General', ...(extra || {}) });
    // …and the optional home-screen card. Same visibility gate as the tile: an app
    // you can't see doesn't get to put a widget on your home screen.
    if (typeof app.buildWidget === 'function') {
      try {
        const w = await app.buildWidget(player);
        if (w) widgets.push({ nav: app.id, ...w });
      } catch { /* a broken widget must never cost you the home screen */ }
    }
  }

  // Everything the animated wallpaper needs to draw the sky behind the grid. All
  // of it is in-memory engine state (no query), and it's a snapshot — the client
  // animates from it and re-syncs on the next home render.
  const hud = getHUDPayload() || {};
  // Outdoors it is the sky over your tile: rain only falls under a cell, and the day's
  // headline rained on the wallpaper of every dry street. Indoors keeps the city's day.
  const zw = zone && !zone.flags?.is_interior ? getZoneWeather(player.current_zone) : null;
  const sky = {
    phase: hud.timePhase || 'day',
    minutes: hudMinutes(time),
    weather: zw ? zw.current : (hud.currentWeatherType || hud.weatherType || 'clear'),
    intensity: zw ? (zw.intensity || null) : (hud.currentIntensity || null),
    tempC: Math.round(hud.tempC ?? 0),
    windKph: Math.round(hud.windKph ?? 0),
    indoors: !!zone?.flags?.is_interior,   // the environment model's own indoors flag
  };

  return {
    type: 'tablet_panel',
    screen: 'home',
    player: {
      handle: player.handle,
      corp: org ? { name: org.name } : null,
      xp: total,
      credits: p.credits ?? player.credits ?? 0,
      bank_credits: p.bank_credits ?? player.bank_credits ?? 0,
    },
    time: { date, time },
    location: zone?.name || player.current_zone,
    apps: appTiles,
    widgets,
    sky,
  };
}

// An app the player has just EARNED — the library scan, a contract unlock, anything
// whose appDef `visible` gate has this moment flipped true. Pushes the home screen
// with `install: <appId>` on it, which makes the client bring the tablet up, page to
// wherever that tile landed, and run the install fill on it before it can be tapped.
//
// Deliberately a PUSH and not something the client infers by diffing rosters: only
// the unlock site knows the app arrived *now* rather than three logins ago, and a
// diff would also fire for an app that merely became relevant again.
//
// Safe to call for a player with no tablet (the prologue corridor) — it just doesn't
// send, so an unlock that happens early is simply seen the next time Home is built.
export async function installTabletApp(player, appId) {
  if (!player?.id || !appId) return false;
  if (noTablet(player)) return false;
  if (!findTabletApp(appId)) return false;
  let payload;
  try { payload = await buildHomePayload(player); } catch { return false; }
  // The gate is re-evaluated inside buildHomePayload; if the app still isn't
  // visible to this player, the flag hasn't been written yet and animating a tile
  // that isn't in the payload would just pop an empty tablet.
  if (!payload.apps?.some(a => a.id === appId)) return false;
  sendToPlayer(player.id, { ...payload, install: appId });
  return true;
}

async function cmdTablet(args, raw, player) {
  if (!player) return { type: 'error', message: 'No character.' };
  // You don't have a tablet yet in The Inbetween. The prologue corridor issues it
  // at the clone vat on the other side (plugins/prologue/index.js firstClothing),
  // so the device arrives as a thing the city hands you rather than something you
  // mysteriously already own while standing in a room with no floor. Gated on the
  // zone's own `prologue` flag, not a player flag: nobody who has ever left that
  // corridor can get back into it, so this can't strand an existing character.
  const none = noTablet(player);
  if (none) return none;
  // At the `log` rung the shell is unreadable — and the switch that put the player
  // there lives inside it. Both doors in (`tablet`/`os` typed, and the smartbar
  // Tablet chip, which sends the literal verb) land on the typed index instead.
  // `tablet verbs` forces it at ANY rung, so a player in visual mode can read the
  // same list to somebody who is not.
  if ((args || [])[0] === 'verbs') return buildTextIndex(player);
  if (await prefersLoggedPanelsOrDefault(player)) return buildTextIndex(player);
  return buildHomePayload(player);
}

// One gate, used by every door into the shell — `tablet`/`os`, and `tabletnav`,
// which is what the deep-link verbs (`codex`, `map`, `gear`, `bank`…) and the
// client's own nav both come through. Returning the refusal from all of them means
// there is no verb that can put a device in the player's hands early.
function noTablet(player) {
  // (a room with nothing electrical working in it: plugins/blackdamp's copper one)
  if (player.deadAir) return { type: 'system', message: `<span class="hint">You take out your tablet. In here it's a piece of black glass with your face in it.</span>` };
  if (!getZone(player.current_zone)?.flags?.prologue) return null;
  return { type: 'system', message: `<span class="hint">You have no tablet. Whatever you were carrying, you weren't carrying it here.</span>` };
}

// tabletnav <screenSpec...> — screenSpec is "home" or "<appId> [screenId] [params...]"
// Re-invokes the relevant app's buildScreen and pushes the updated payload.
async function cmdTabletNav(args, raw, player) {
  if (!player) return { type: 'noop' };
  const [first, screenId, ...rest] = args || [];
  // Settings are the player's, not the device's: the header cog lands here, and in the
  // prologue (the intro film hides the log) a refusal made the cog look dead.
  const none = first === 'settings' ? null : noTablet(player);
  if (none) return none;
  if (!first || first === 'home') return buildHomePayload(player);

  const app = findTabletApp(first);
  if (!app) return buildHomePayload(player);

  // Deep links are deliberately NOT rerouted at the log rung — see
  // docs/systems-display-mode.md: rendering every app's payload as text is a far
  // bigger job than an index, and swallowing the nav would be worse than a screen
  // that reads badly. But "reads badly" was optimistic: the panel is the ONLY
  // thing that happens, so a screen-reader player who typed `codex` or `health`
  // (both of which land here) gets a fullscreen graphic and not one line in the
  // log — indistinguishable from the command having done nothing.
  //
  // So: still return the screen, and ALSO write a record of what just happened.
  // Additive, so the documented decision and its regress case both stand.
  //
  // ⚠ The wording must NOT claim the screen is unreadable, even though that is the
  // case this was written for. Which renderer the payload lands in is decided
  // client-side by `tabletMode`, a localStorage preference the server cannot see —
  // and at the log rung that preference DERIVES to the accessible tablet, which
  // renders this perfectly well. Asserting "this won't read here" was therefore
  // false for the default log-rung player, on the settings gear, which is the one
  // route that most needed to be trustworthy. Offering the verb is true either way:
  // useful if the screen didn't read, harmless if it did.
  if (await prefersLoggedPanelsOrDefault(player)) {
    const verbs = (app.verbs || []).filter(Boolean);
    sendToPlayer(player.id, {
      type: 'system',
      message: `<span class="hint">${app.name} opened. `
        + (verbs.length
          ? `You can also read this in words: type <b>${verbs.join('</b> or <b>')}</b>.`
          : `This one is a screen with no typed form yet.`)
        + `</span>`,
    });
  }

  const params = rest.join(' ');
  try {
    const screen = await app.buildScreen(player, screenId || null, params);
    return { type: 'tablet_panel', screen: 'app', appId: app.id, appName: app.name, ...(screen || {}) };
  } catch (e) {
    return { type: 'tablet_panel', screen: 'app', appId: app.id, appName: app.name, error: e.message || 'Screen failed to load.' };
  }
}

// tabletaction <appId> <actionId> [params...] — an app-defined action button. Apps
// that need this implement an optional `handleAction(player, actionId, params,
// broadcast)` on their appDef and return the next screen payload themselves;
// otherwise falls back to re-rendering the app's current screen. `broadcast` is
// forwarded so an app can delegate straight into another plugin's command
// dispatcher (e.g. corp-app.js calling plugins/corps' own `corp` commands),
// which is the zone-visible-effects contract those commands expect.
async function cmdTabletAction(args, raw, player, broadcast) {
  if (!player) return { type: 'noop' };
  const [appId, actionId] = args || [];
  const app = findTabletApp(appId);
  if (!app) return buildHomePayload(player);
  // Re-derive params from `raw` (not the pre-lowercased `args`) so free-text
  // input keeps the player's casing — e.g. a corp name founded from the app.
  const params = raw.trim().split(/\s+/).slice(3).join(' ');

  if (typeof app.handleAction === 'function') {
    try {
      const result = await app.handleAction(player, actionId, params, broadcast);
      // An app can hand off to another client UI (e.g. quests-app.js routing
      // "Turn In" into an NPC's dialogue) by returning { type: 'tablet_close' }
      // instead of a screen payload — passed through as-is so the client closes
      // the tablet shell rather than re-rendering it on top of whatever the app
      // just opened.
      if (result?.type === 'tablet_close') return result;
      if (result) return { type: 'tablet_panel', screen: 'app', appId: app.id, appName: app.name, ...result };
    } catch (e) {
      return { type: 'tablet_panel', screen: 'app', appId: app.id, appName: app.name, error: e.message || 'Action failed.' };
    }
  }
  const screen = await app.buildScreen(player, null, '');
  return { type: 'tablet_panel', screen: 'app', appId: app.id, appName: app.name, ...(screen || {}) };
}

export const commands = {
  // ── Tablet operations that had no verb ─────────────────────────────────────
  // Four apps owned an operation outright: adding a reminder, moving credits
  // remotely, following a club and routing to the nearest bench were each bound
  // to a button and to nothing else. Each app keeps its button; these are the
  // same functions with a name you can type. They live on the app modules (the
  // stores and the rules are already there) and are only re-exported here,
  // because this is where the tablet plugin declares its verbs.
  // NOTE the two names that are NOT the obvious ones: `follow` belongs to
  // interactions (following a person around) and `bench` to workspace (the HUD
  // for the bench you're standing at). Both are older and better claims, so the
  // sports one is `support` and the routing one is `findbench` — a verb that
  // shadows an established one is a worse outcome than a slightly longer word.
  remind:    async (args, raw, player) => (await import('./calendar-app.js')).cmdRemind(args, raw, player),
  wire:      async (args, raw, player) => (await import('./bank-app.js')).cmdWire(args, raw, player),
  support:   async (args, raw, player) => (await import('./sports-app.js')).cmdFollow(args, raw, player),
  findbench: async (args, raw, player) => (await import('./crafting-app.js')).cmdBench(args, raw, player),
  // `displaymode visual|textgames|log` — the server side of the Settings "Display Mode"
  // switch, sent silently by the tablet the way `lorealways` is. Typed bare it
  // reports, because a player who ends up in the wrong one needs a way back that
  // doesn't require finding the tablet screen that put them there.
  //
  // One switch for every system that has both a graphical and a text version of
  // the same thing (flight display, poker table) — see
  // server/engine/presentation.js. Poker's own `text`/`visual` verbs are handles
  // on this same preference.
  displaymode: async (args, raw, player) => {
    const pres = await import('../../server/engine/presentation.js');
    const arg = (args || []).join(' ').trim().toLowerCase();

    const LABEL = { visual: 'VISUAL', textgames: 'TEXT', log: 'LOG' };
    const BLURB = {
      visual: 'Graphics wherever a system has them: the cockpit, the cabin window, the poker felt.',
      textgames: 'The GAMES come to you as text: you fly her by command, you play cards in the log. '
        + 'Maps, hangars and scores stay on screen.',
      log: 'Everything is written out where you can scroll back. No panels at all: the room stays '
        + 'in the pane above and the game speaks in one stream.',
    };

    if (!arg) {
      const r = await pres.displayRung(player);
      return {
        type: 'system',
        message: `<span class="msg-system">Display mode is <b>${LABEL[r] || 'VISUAL'}</b>${r === undefined ? ' (default)' : ''}. `
          + 'Use "displaymode visual|textgames|log": "text" on its own is an old '
          + 'spelling of "log".</span>',
      };
    }

    // `text` is accepted and means the BOTTOM rung, because that is what it meant
    // before the ladder existed — a player who types the word they have always
    // typed must not be quietly moved up a rung into panels they turned off.
    const rung = /^(visual|graphical|graphics)$/.test(arg) ? 'visual'
      : /^(textgames|games|text ?games)$/.test(arg) ? 'textgames'
        : /^(log|text|textonly|text ?only)$/.test(arg) ? 'log'
          : null;
    if (!rung) return { type: 'error', message: 'Display mode is "visual", "textgames" (the games drawn in characters), or "log" (everything written out). Plain "text" is an old spelling of "log".' };

    await pres.setDisplayRung(player, rung);
    // Poker keeps a runtime Set of text-mode players for its narration hot path;
    // flip it here too, or a seated player's switch wouldn't land until they
    // stood up and sat down again. Poker is a minigame, so it follows that axis.
    try {
      const { syncDisplayMode } = await import('../gametable/index.js');
      await syncDisplayMode?.(player, rung !== 'visual');
    } catch { /* gametable not loaded — nothing to sync */ }
    // A TV set already open is a panel the player can no longer read once they drop
    // to `log`. Broadcast shuts it and keeps them registered, so the programme
    // continues in the log rather than stopping dead or freezing on screen.
    try {
      const { syncDisplayRung } = await import('../broadcast/index.js');
      syncDisplayRung?.(player);
    } catch { /* broadcast not loaded — nothing to sync */ }
    // Re-look, so the change lands NOW rather than at the player's next move.
    // Verified in a browser against the real accessibility tree: without this the
    // pane keeps its old aria-hidden state until something else repaints it, so a
    // player who switched to `log` was still having the room pane announced to
    // them — and one who switched back off `log` had a pane that stayed silent.
    // A message-less zone_event is the client's existing "re-look quietly" signal.
    sendToPlayer(player.id, { type: 'zone_event', refresh: true });

    return { type: 'system', message: `<span class="msg-system">Display mode set to <b>${LABEL[rung]}</b>. ${BLURB[rung]}</span>` };
  },
  // `alarm` opens the Alarm app directly, and `alarm 0730` sets it in one go —
  // the tablet is a device you carry, so the verb is just a shortcut into the
  // same screen the icon opens. Typing it beats three taps when you're about to
  // lie down.
  alarm: async (args, raw, player) => {
    const arg = (args || []).join(' ').trim();
    if (!arg) return cmdTabletNav(['alarm'], raw, player);
    const { parseTime, setAlarm, clearAlarm, hhmm } = await import('./alarm-app.js');
    if (/^(off|clear|none|cancel)$/i.test(arg)) {
      await clearAlarm(player);
      return { type: 'output', message: "Alarm cleared. You'll sleep until your body is done." };
    }
    const mins = parseTime(arg);
    if (mins == null) return { type: 'error', message: 'That isn\'t a time. Try "alarm 07:30", "alarm 730", or "alarm off".' };
    await setAlarm(player, mins);
    return { type: 'output', message: `Alarm set for ${hhmm(mins)}.` };
  },
  // `codex` opens the reference shelf directly — the lore volumes and the orders
  // reader are the one part of the tablet a player reaches for mid-thought
  // ("what WAS the Exodus?"), so it gets a verb like `alarm` does.
  codex: async (args, raw, player) => cmdTabletNav(['codex', ...(args || []).slice(0, 1)], raw, player),
  // `vitals` (alias `health`) opens the medical suite directly. Same reasoning as
  // `alarm`: when you need it, you need it NOW — bleeding out is a bad time to be
  // tapping through a home screen. An optional tab argument goes straight there,
  // so `vitals apothecary` is one keystroke from a stimpak.
  vitals: async (args, raw, player) => cmdTabletNav(['health', ...(args || []).slice(0, 1)], raw, player),
  health: async (args, raw, player) => cmdTabletNav(['health', ...(args || []).slice(0, 1)], raw, player),
  tablet: cmdTablet,
  os: cmdTablet,
  tabletnav: cmdTabletNav,
  tabletaction: cmdTabletAction,
};

console.log('[tablet] Plugin loaded.');
