// Unrest — the wiring. Every seam this plugin touches in the engine is in this
// file, and the work is in the four beside it: the cell (blocks.js), the scalars
// (ledger.js), what a player can perceive (signals.js + voice.js) and what they
// can walk into (incidents.js + stage.js).
//
// See docs/proposals/unrest.md and docs/systems-unrest.md. Phases 1a–1d are
// built (ledger, perceivability, incidents, danger), phase 2's favour seam is
// built, and phase 3 adds the other two orders as DRIVERS into the same ledger:
// the Null's vendetta and the Wildblood's incursion, both in roles.js, neither
// of which adds a scalar, a table or a verb.
//
// ⚠ Rule 2, in code as well as at the client boundary: every scalar in this plugin
// is visible at /dev and in the staff-only Admin app (plugins/admin/unrest.js),
// and none of it reaches a player. The moment there is a player-facing readout
// the sim becomes a dashboard to optimise and the flavour dies. The player's instrument is an NPC saying "don't go up past the water
// tonight", a wall somebody has been at, and a street that has a checkpoint on it.
import { schedule } from '../../server/engine/scheduler.js';
import { hash } from '../../client/shared/npc-day.js';
import { on } from '../../server/engine/events.js';
import * as ledger from './ledger.js';
import * as signals from './signals.js';
import * as incidents from './incidents.js';
import './stage.js';   // registers the dangerous stage steps (1d)
 import './favours.js'; // registers the unrest_incident condition shape (phase 2)
// Roles are authored on orgs.flags.role and read there — never a switch
// statement. roles.js also owns what an order's role lets it STAGE, which is
// phase 3's whole content.
import { roles, driverNames, driverNameFor, readClock, nightTarget, nightOpen } from './roles.js';
import { reindex, allBlocks, blockOf } from './blocks.js';

import { registerAction } from '../../server/engine/actions.js';
import { quarterOf } from './voice.js';

let ready = false;
export async function ensureLoaded() {
  if (ready) return;
  ready = true;
  await ledger.load();
  await incidents.loadCatalogue();
}

// Idle-gated by default (scheduler.js wraps on hasActivePlayers), which is what we
// want: an empty server should not be simulating a city nobody is standing in.
schedule('30m', async () => {
  await ensureLoaded();
  ledger.step(roles());
  // The sweep runs AFTER the step and outside any emit: the bus is synchronous
  // and swallows subscriber throws, so anything that stages work off a band
  // crossing has to be driven from here rather than from inside a handler.
  await signals.sweep();
  // Staging comes AFTER the sweep in the same pass, which is what makes rule 1
  // reachable on the first tick a cell goes loud: the signal lands, then the
  // selector asks whether one landed.
  await incidents.tick();
  await ledger.flush(true);
});

// Write-behind on its own slower cadence so a burst of bumps coalesces into one
// statement rather than one per change.
schedule('5m', async () => {
  if (!ready) return;
  // Teardown on the fast cadence, staging on the slow one. An incident's duration
  // is authored in minutes and a 30-minute reap would round every one of them up
  // to the next half hour.
  await incidents.reap();
  await ledger.flush();
});

// ⚠ HOT PATH. zone.entered fires on every move; the handler is synchronous and
// does two Map lookups. Registered here rather than in signals.js so every wire
// into the engine is visible in one file.
on('zone.entered', signals.onEntered);

// ⚠ fireHook keeps the LAST non-undefined result and load order is
// filesystem-alphabetical, so 'unrest' sorts after 'district-ambience' and wins
// any beat it answers. That is why describeAmbient abstains hard at baseline and
// why the manifest declares "after": ["district-ambience"] — the ordering is a
// decision, not an accident of the alphabet.
// What a news desk may know: the live incidents and the cells at tense or worse, each
// as a part of town (quarterOf), what kind of trouble (who writes it) and how bad, as a
// band name the show turns into tone. ⚠ Rule 2 still holds: no number leaves here, and
// no district or building name either. A station reads it as it reads the wire.
registerAction({
  type: 'unrest.newsDesk',
  handler: async () => {
    await ensureLoaded();
    const live = incidents.liveIncidents().map((i) => ({
      name: i.name, incident: i.defId, driver: i.driver, writes: i.writes, band: i.band, place: quarterOf(i.key),
    }));
    const busy = new Set(incidents.liveIncidents().map((i) => i.key));
    const hot = [];
    for (const key of allBlocks()) {
      if (busy.has(key)) continue;
      const band = ledger.bandOf(key);
      if (band === 'tense' || band === 'flashpoint') hot.push({ band, writes: signals.dominantWrites(key), place: quarterOf(key) });
    }
    return { type: 'ok', live, hot };
  },
});

export const hooks = {
  'zone.describeAmbient': signals.describeAmbient,
  'npc.homeward': homewardFromUnrest,
};

function devOk(auth) {
  return auth && ['dev', 'admin', 'builder', 'designer'].includes(auth.role);
}

export const routeHandler = async (path, method, body, auth) => {
  if (!path.startsWith('/unrest')) return null;
  if (!devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };
  await ensureLoaded();

  if (path === '/unrest/state' && method === 'GET') {
    // Rule 2's line is the CLIENT BOUNDARY, not the data: the operator gets the
    // complete numeric picture because somebody who cannot see the ledger cannot
    // tune it. None of this is reachable from client/game.
    const cells = ledger.snapshot().map(c => ({
      ...c,
      writes: signals.dominantWrites(c.key),
      signalHeat: signals.lastSignalAt(c.key, 'heat'),
      signalGrip: signals.lastSignalAt(c.key, 'grip'),
    }));
    // The Wildblood's clock is the one thing in the sim an operator cannot infer
    // from the cells, because it is not in them: it is what time it is.
    const clock = readClock();
    return {
      status: 200,
      body: {
        cells, roles: roles(), blocks: allBlocks().length, drivers: driverNames(),
        night: { open: nightOpen(clock), target: nightTarget(clock), clock },
      },
    };
  }

  if (path === '/unrest/force' && method === 'POST') {
    const key = String(body?.key || '');
    if (!allBlocks().includes(key)) return { status: 404, body: { error: `no such cell: ${key}` } };
    const row = ledger.force(key, body || {});
    await ledger.flush();
    return { status: 200, body: { key, ...row, band: ledger.bandOf(key) } };
  }

  if (path === '/unrest/step' && method === 'POST') {
    ledger.step(roles());
    const crossings = await signals.sweep();
    await ledger.flush(true);
    return { status: 200, body: { cells: ledger.snapshot(), crossings } };
  }

  // Say a cell's two voices now, without waiting for it to cross a band. The
  // operator's equivalent of standing in the street on a bad night.
  if (path === '/unrest/speak' && method === 'POST') {
    const key = String(body?.key || '');
    if (!allBlocks().includes(key)) return { status: 404, body: { error: `no such cell: ${key}` } };
    const writes = body?.writes || signals.dominantWrites(key);
    await signals.speak(key, ledger.bandOf(key), writes);
    return { status: 200, body: { key, writes, band: ledger.bandOf(key) } };
  }

  // ── Incidents ──────────────────────────────────────────────────────────────
  // Live state, so all of this is directAPI. The incident DEFINITIONS are
  // authored content and go through the ordinary staged content API instead —
  // picking the wrong one either silently stages an operator action or bypasses
  // review on authored content.
  if (path === '/unrest/incidents' && method === 'GET') {
    const clock = readClock();
    return {
      status: 200,
      body: {
        live: incidents.liveIncidents().map(i => ({
          instanceId: i.instanceId, incident: i.defId, name: i.name, cell: i.key,
          zone: i.zone, writes: i.writes, driver: i.driver, band: i.band,
          startedAt: i.startedAt, endsAt: i.endsAt,
        })),
        cap: incidents.MAX_LIVE,
        steps: incidents.stepNames(),
        // Why nothing is staging, per definition per cell. An operator who cannot
        // see the refusal reason concludes the sim is broken.
        catalogue: incidents.getCatalogue().map(d => ({
          id: d.id, name: d.name, writes: d.writes, minBand: d.minBand, weight: d.weight,
          driver: driverNameFor(d),
          blocked: allBlocks().map(k => ({ cell: k, why: incidents.eligible(d, k, Date.now(), clock) })),
        })),
      },
    };
  }

  if (path === '/unrest/incidents/stage' && method === 'POST') {
    const def = incidents.getCatalogue().find(d => d.id === body?.incident);
    if (!def) return { status: 404, body: { error: `no such incident: ${body?.incident}` } };
    const key = String(body?.key || '');
    if (!allBlocks().includes(key)) return { status: 404, body: { error: `no such cell: ${key}` } };
    // The operator may overrule rule 1 — that is what a staging button is for —
    // but never silently: the refusal reason comes back with the instance.
    const why = incidents.eligible(def, key);
    if (why && !body?.force) return { status: 409, body: { error: `not eligible: ${why}` } };
    const inc = await incidents.stage(def, key);
    return { status: 200, body: { instanceId: inc.instanceId, cell: key, forced: !!why } };
  }

  if (path === '/unrest/incidents/teardown' && method === 'POST') {
    const ok = await incidents.teardown(String(body?.instanceId || ''));
    return ok ? { status: 200, body: { ok: true } } : { status: 404, body: { error: 'no such live incident' } };
  }

  if (path === '/unrest/reload' && method === 'POST') {
    const n = await incidents.loadCatalogue();
    return { status: 200, body: { incidents: n } };
  }

  if (path === '/unrest/reindex' && method === 'POST') {
    reindex();
    return { status: 200, body: { blocks: allBlocks().length } };
  }

  return null;
};

// Exported for the later phases, which read the band and never the numbers.
// A riot sends people home (the engine's sync `npc.homeward`). Who goes is off the id, so nothing is
// stored: at flashpoint all but a few rubberneckers, when tense the more careful half. Either the block
// they're in or the one they live in counts, so somebody home in a flashpoint block stays in. The
// order's own cast (`flags.driver`) is the riot, so it's never sent home by one.
export const HOMEWARD_NERVE = { flashpoint: 0.1, tense: 0.6 };
export function homewardFromUnrest({ npc, zoneId }) {
  if (!npc || npc.flags?.driver || npc.flags?.animal || npc.flags?.no_shelter) return null;
  const worst = [bandFor(zoneId), bandFor(npc.home_zone)].reduce((a, b) => ((HOMEWARD_NERVE[b] ?? 2) < (HOMEWARD_NERVE[a] ?? 2) ? b : a), null);
  const cut = HOMEWARD_NERVE[worst];
  return cut != null && hash(String(npc.id) + ':riot') >= cut ? { why: 'unrest' } : null;
}

export const bandFor = (zoneId) => {
  const key = blockOf(zoneId);
  return key ? ledger.bandOf(key) : null;
};

export const _test = { roles, ledger, signals, incidents, ensureLoaded };
