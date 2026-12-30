import { state } from './state.js';
import { noteLine } from './heard-lines.js';   // lines a view may act out (a close-up figure's flags.figure.cues)
import { setClubHouse } from './panels/gl/club-show.js';   // a club's house lights, up through the interval (room_view, room_people `club`)
import { selfLookMessage, resetSelfLooks } from '../../shared/self-look.js';   // a room's look for you that a message ends (MORPHEX's)
import { saveRememberToken, forgetRememberToken } from './remember.js';
import { sessionGet, sessionSet, sessionRemove } from './session-store.js';
import { floatCredits } from './credits-float.js';
import { appendMsg, appendHtml, appendPre, updateVitals, parseZoneInfo, showDevPanelButton, setRoomButton, roomButtonAvailable, setAreaPane, setPaneSilent, showSkyBanner, pointAtRoomTarget, setRoomBeacon, clearRoomBeacons, isAreaPaneVisible } from './render.js';
import { sendCmd, sendCmdSilent, sendRaw, closeConnection, attemptAutoReauth, showVerifyScreen, rememberDisplayRung, setRoomOpener } from './net.js';
import { preVeil, dropPreVeil, holdPreVeil, veilReady } from './panels/glass-veil.js';
import { setVerbs } from './complete.js';
import { renderMinimap, setAerialPeers, aerialRewatch, setRoadWindow, setGpsRoute, setRunState, startAutoWalk, resumeAutoWalkIfArmed, setAutoWalkPersist, isAutoWalking, isManualAutoWalkInProgress, cancelAutoWalk, autoWalkBlocked, resolveAutoWalkPicker, armAutoWalkPrompt, notifyElevatorDoors, notifyElevatorWait, notifyElevatorRide } from './panels/minimap.js';
import { updateEnvironmentHUD, updateZoneTempHUD, refreshZoneVisibility, signalPowerOut, isFxIndoors, setEnvUnreal } from './panels/environment.js';
import { setWeatherEventFx, setFireworksGlow, launchFirework, isWeatherFxSuppressed } from './panels/weather-fx.js';
import { noteStrike, thunderClaimed } from '../../shared/strike-feed.js';
import { thunderFor } from './thunder.js';
import { bedStart, bedLevel, bedStop } from './outside-beds.js';
import { receiveClubs } from './panels/club-crest.js';
import { receiveVenue } from './panels/venue.js';
import { setDreamFx } from './panels/environment.js';
import { openDialogue, closeDialogue, openShop, notifyZoneChanged, showParleyLine } from './panels/dialogue.js';
import { updateInventoryCache, consumeSilentInventory, refreshWeaponChip, seedWeaponChip } from './panels/inventory-state.js';
import { renderRecipesPanel } from './panels/recipes.js';
import { renderStatsPanel } from './panels/stats.js';
import { renderSkillsPanel } from './panels/skills.js';
import { receiveWhisper, sentWhisper, receiveChannelMsg, initChannels, initChannelHistory, receiveMOTD, refreshOnlinePlayers, rollbackSelfEcho, removeCorpChannels, setWhisperOwner } from './panels/whisper.js';
import { setOnlinePlayers } from './panels/players.js';
import { openContainerPanel, getActiveContainerId, showContainerNotify } from './panels/container.js';
// Activity panels: minigames, machines, consoles. Loaded when one opens (lazy-views.js).
import {
  openWardrobePanel, refreshWardrobePanel, getActiveWardrobeId, showWardrobeNotify, openLightViewDialog,
  openMorphexPanel, closeMorphexPanel, openAtmPanel, closeAtmPanel, updateAtmPanel, playAtmDrainSfx,
  openPianoPanel, closePianoPanel, onRoomNote, onVoiceConfig, openCardMachinePanel, cardMachineVend, openPackReveal, openCardCatalogue,
  openSlotsPanel, openCardMintPanel, cardMintStruck, openCorpConsole, updateCorpConsole, openCorpMap,
  openMediaDeckPanel, updateMediaDeckBroadcast, applyMediaDeckOverlay, openDeviceInspectPanel, consumeExamineLogSuppression,
  openCircuitHack, openTextBreach, isTextBreachActive, openNullBoard, openTextNullBoard, isTextNullActive,
  openCalibration, openTextCalibration, isTextCalibrationActive, openTextHololock, isTextHololockActive, openLogHololock,
  openTextVault, isTextVaultActive, openBombRig, openBombDefuse, openTextBombRig, openTextBombDefuse, isTextDemolitionActive,
  openTextSignal, isTextSignalActive, openTextFishing, isTextFishingActive, openHololock, openSignalHijack,
  openPirateConsole, closePirateConsole, openFishing, armFishFight, receiveCbMsg, applyCbContext, clearCbContext,
  setYachtAmbience, yachtUnderway, yachtSettled, yachtHorn, freelookHelmWheel, freelookHelmPlot, freelookShipPlant, freelookEngineBoard, worksState, cloakState, yachtPlant, telegraphBell, openVaultCrack, openSynthMinigame, openCookMenu,
  openTvPanel, isTvOpen, shutdownTvPanel, renderTvDeck, tvViewsForChannel, tvOpenViews, applyAmpUnlocks, addAmpUnlock,
} from './panels/lazy-views.js';
import { openLootPanel, closeLootPanel } from './panels/loot.js';
import { openWorkspacePanel, refreshWorkspacePanel, isWorkspaceOpen, workspaceClaimsContainerView, closeWorkspacePanel } from './panels/workspace.js';
import { updateForecast } from './panels/forecast.js';
import { openInsurancePanel, updateInsurancePanel } from './panels/insurance.js';
import { openWantedPoster } from './panels/wantedposter.js';
import { isA11yTablet, renderA11yTablet, close as closeA11yTablet, initA11yTablet } from './panels/tablet-a11y.js';
import { openListDialog, closeListDialog, initListDialog } from './panels/listdialog.js';
import { openTabletPanel, closeTabletPanel, tabletQuestUpdate, noteQuestLog, openTabletToSpecter, openTabletToReel, openTabletSpecterInstall, refreshTabletGearIfOpen, openTabletToMap, refreshTabletMapIfOpen, openTabletTvPanel } from './panels/lazy-views.js';
import { openVoidwalkStaging, appendVoidwalkChat } from './panels/voidwalk-staging.js';
import { mountChess3D, mountPoker3D } from './panels/lazy-views.js';
import { openTripSpace, endTripSpace, dropTripSpace, freelookGone, freelookRise } from './panels/lazy-views.js';
import {
  openAlarmPanel, openTextAlarm, isTextAlarmActive, openTextSynth, isTextSynthActive, openConcealKeypad,
  openEmergencyConsole, closeEmergencyConsole, openTextCockpit, updateTextCockpit, closeTextCockpit, isTextCockpitActive,
} from './panels/lazy-views.js';
import { openTextRead, isTextReadActive } from './panels/textread.js';
import { openReadWindow } from './panels/readwindow.js';
import { openPsychometry } from './panels/psychometry.js';
import { abortMacros, receiveMacros } from './panels/smartbar-macros.js';
import { pullConfig, receiveConfig } from './configsync.js';
import { setTabletAccess, showTabletOffer } from './panels/smartbar.js';
import { offerInterfaceTour, startInterfaceTour, startTabletTour, consumeTourHandoff } from './panels/tour.js';
import { playIntroCinematic, abortIntroCinematic } from './panels/lazy-views.js';
import { updateCockpit, closeCockpit, seatLeft, holdForDoors, leaveSeat, cabinAudio, openTargeting, openFlightSim, flightSimContext, flightSimGps, drakeSubmerged, drakeChampagne, flightBurst, flightSimContacts, flightSimHopper, flightSimAirHit, flightSimKill, flightSimAaTracer, flightSimAirThreat, flightSimFireworks, isFlightSimActive, isCockpitHudActive, resumeFlightAfterLogin } from './panels/lazy-views.js';
import { openHelm, closeHelm, isHelmActive, helmSetSky, helmSetWorld, helmSetContacts, helmSetFar, helmSetWay, helmHold } from './panels/lazy-views.js';
import { openCab, closeCab, cabContext, cabGalley, isCabActive } from './panels/lazy-views.js';
import { columnAlert } from './panels/lazy-views.js';
import { openBoat, closeBoat, boatSetWorld, isBoatActive } from './panels/lazy-views.js';
import { openSkydive, skydiveMsg, isSkydiveActive, skydiveHandOver, closeSkydive, leaveSeatFalling } from './panels/lazy-views.js';
import { openPodracer, closePodracer, podracerSetWorld, isPodracerActive, isPodracerDepotActive, openPodracerDepot, closePodracerDepot, closePodracerBay } from './panels/lazy-views.js';
import { openMarina, closeMarina, marinaSetData, isMarinaActive, openMarinaService, closeMarinaService } from './panels/lazy-views.js';
import { freelookJumped, freelookNear, freelookLift, freelookLiftWait, freelookRejoin, freelookHop, freelookRideOff, freelookPlumbing, freelookHere, freelookTickets, freelookRink, openFreelook, closeFreelook, parkFreelook, warmFreelookReady, openUnderLook, closeUnderLook, isFreelookActive, freelookSetSky, freelookGlass, freelookSetActors, freelookSetWalkers, freelookSeen, freelookPeek, freelookSetFoes, freelookCombatBeat, freelookTape, freelookSetHere, freelookSetContacts, freelookStep, freelookDoors, freelookTakeRoom, freelookOutlook, freelookVeiled, freelookRoomsReady, freelookInside, freelookLocks, freelookRide, freelookLockHack, freelookPeople, freelookPower, freelookWalls, freelookVehicles, freelookHangarBay, freelookSaid, freelookVat, freelookVatPending, freelookPiece, freelookInteriors, freelookBoard, freelookSlotSpin, freelookPokerPane, freelookCanTake, freelookComing, freelookMorphex, freelookArrange, freelookSet, freelookScene, freelookPack, freelookPackDirty, freelookWardrobe, freelookGreeted, freelookAttFx, freelookHeldLook } from './panels/lazy-views.js';
import { noteFirework, noteAAState, noteAAFire, noteVenueLit, noteVenueRoof, noteVenuePlay, notePadLift, notePoundRun, takeFarColumn } from './panels/world-feed.js';
import { airHorn, loadTv } from './panels/lazy-views.js';
import { openTruckDepot, closeTruckDepot, closeBayService, isTruckDepotActive } from './panels/lazy-views.js';
import { setDrugFx, clearDrugFx } from './panels/flight-drugfx.js';
import { applyDrugFx } from './panels/drug-screen-fx.js';
import { PALETTES as TRIP_PALETTES } from '../../shared/drug-fx.js';   // palette -> base hue, the one list
import { openSprayCan, updateSprayShelf } from './panels/lazy-views.js';
import { openSpliceSelect, openSpliceStages, applySplicePreview } from './panels/lazy-views.js';
import { showSpliceReport } from './panels/spliceReport.js';
import { updateWantedHud, setWantedHeat } from './panels/wanted.js';
import { showAccoladeUnlock } from './panels/accolades-banner.js';
import { applyEspState, handleEspWarning } from './esp.js';
import { handleAlarmChirp, applyAlarmState, clearAlarmState } from './alarm.js';
import { playPokerSfx } from './poker-sfx.js';
import { showConfirmDialog, showAmountDialog, showClaimDialog } from './panels/confirm.js';
import { openSiftPanel, closeSiftPanel } from './panels/sift-select.js';
import { showArrestNotice } from './panels/arrest.js';
import { openApprehendPrompt } from './panels/apprehend.js';
import { wardenAlarm } from './panels/warden-alarms.js';
import { openConcealSearch } from './panels/conceal.js';
import { updateTrade, closeTrade } from './panels/trade.js';
import { openHangarBay, openCharterScreen, closeHangarBay, isHangarBayActive } from './panels/lazy-views.js';
import { openKitchenStage, closeKitchenStage, isKitchenStageActive, kitchenBeat, kitchenKnife, kitchenDress, kitchenStock, kitchenSays, kitchenTaste } from './panels/lazy-views.js';
import { openChemStageOr, openChemBenchOr, chemOutcome } from './panels/lazy-views.js';
import { chainFor, SPLICE_RIG } from '../../shared/chem-chain.js';
import { openAdminPanel } from './panels/admin.js';
import { renderMarkup } from './markup.js';
import { onPanelData, onPanelFeed, onPanelCatalog, syncPanels, refreshCustomPanels } from './panels/custom/manager.js';
import { loadSettings, sfxDetail } from '/shared/settings.js';
import { noteBirdStrikes } from './panels/bird-strikes.js';
import { onFeedbackOk, onFeedbackErr, rememberClientError } from './feedback-telemetry.js';
import { voiceOn, voiceOff, voicePeers, voiceSignal, voiceMute } from './panels/voice.js';
import { primeStage } from './panels/tv-stage.js';
import { setFestive } from '../../shared/festive.js';
import { setPhotoCard } from './photo-mode.js';

// The fight HUD on foot (panels/foot-combat.js), loaded the first time an enemy in the street has seen you.
let _footCombat = null;
function footCombatFoes(foes) {
  const live = (foes || []).some((f) => f && f.b && (f.b.tg || f.b.st === 'spotted' || f.b.st === 'engaged' || (f.b.body && f.b.near)));
  if (!_footCombat && !live) return;
  (_footCombat ||= import('./panels/foot-combat.js')).then((m) => m.footCombatUpdate(foes, state.player)).catch(() => {});
}


const DEV_ROLES = ['admin', 'dev', 'builder', 'designer'];

// The station's spoken login greeting. The formant voice (the warm woman's
// voice NAMED_VOICES.architect in audio-engine.js) welcomes the player by name. Mostly the plain
// line; ~1 in 4 logins something quieter and more ominous — but always their name.
// It's a TV-narrator voice, so it obeys TV Audio and, on top of that, its own
// dedicated switch (Sound → Welcome Voice) so it can be silenced independently.
const WELCOME_PLAIN = n => `Welcome to Architect, ${n}.`;
const WELCOME_OMINOUS = [
  n => `Welcome back, ${n}. We kept your seat warm.`,
  n => `${n}. You returned. They said you wouldn't.`,
  n => `The city remembers you, ${n}. It always does.`,
  n => `Welcome to Architect, ${n}. Do try to last longer this time.`,
  n => `We have been waiting for you, ${n}.`,
  n => `${n}. Reconnection confirmed. Compliance appreciated.`,
  n => `You were logged as absent, ${n}. The absence has been amended.`,
  n => `Good. You're breathing. That simplifies the paperwork, ${n}.`,
  n => `${n}. Your file was open the whole time. Nobody closed it.`,
  n => `The Basin didn't miss you, ${n}. It doesn't do that. But it noticed.`,
  n => `Resume, ${n}. Everything continued without you.`,
  n => `${n}. Somebody asked about you while you were away. We told them nothing.`,
  n => `Session restored, ${n}. Your prior session ended in a manner we found instructive.`,
  n => `Welcome to Architect, ${n}. Statistically, most of you comes back.`,
  n => `${n}. We had almost finished reassigning your name.`,
  n => `Step in, ${n}. The city has been rearranged slightly. You'll adapt or you won't.`,
  n => `We kept watching after you left, ${n}. There wasn't much to watch.`,
  n => `${n}. Identity accepted. Provisionally.`,
  n => `You're late, ${n}. Nothing was scheduled. You're still late.`,
  n => `Welcome home, ${n}. That word is used loosely here.`,
];
// State-aware ominous lines. Each reads a field already present on the auth
// payload (server/index.js livePlayer) — no extra query — and only qualifies
// when its `when` predicate matches, so the Architect sounds like it watched
// your last session. Mutations draw disapproval (bionics-approval is a later
// hook). Fires ~60% of the time an ominous roll lands AND ≥1 line qualifies —
// so the Architect reacts to what you did roughly one login in seven.
const WELCOME_STATE = [
  { when: p => p.died_offline,        line: (n) => `You died in your sleep, ${n}. We watched.` },
  { when: p => p.covered_in_blood,    line: (n) => `You came back still wearing someone else's blood, ${n}.` },
  { when: p => /^zone_mq_precinct_(block|holding)$/.test(p.current_zone || ''), line: (n) => `Precinct 9 kept your cell warm, ${n}.` },
  { when: p => p.radiation >= 60,     line: (n) => `You still glow, ${n}. We can see you in the dark.` },
  { when: p => p.visibly_mutated,     line: (n) => `You're less human than last time, ${n}. Correct that.` },
  { when: p => (p.player_kills || 0) > 0, line: (n) => `We still count the ones you left behind, ${n}.` },
  { when: p => p.credits === 0 && (p.bank_credits || 0) === 0, line: (n) => `Broke again, ${n}. The city keeps its ledger.` },
  { when: p => (p.bank_credits || 0) >= 100000, line: (n) => `The vault noticed your balance, ${n}. So did we.` },
  { when: p => !p.home_zone,          line: (n) => `No fixed address, ${n}. The city notes it.` },

  // Wounds & wear
  { when: p => p.hp_max && p.hp / p.hp_max <= 0.25, line: (n) => `You logged off bleeding, ${n}, and you have come back bleeding. Nothing heals while you're gone.` },
  { when: p => p.hp_max && p.hp >= p.hp_max, line: (n) => `Unmarked, ${n}. Either you were careful or you did nothing at all.` },
  { when: p => (p.deaths || 0) >= 10, line: (n) => `Death number ${'' + (p.deaths || 0)} is behind you, ${n}. We have stopped filing them individually.` },
  { when: p => (p.deaths || 0) === 0 && (p.total_xp || 0) > 500, line: (n) => `Still no deaths on your record, ${n}. Records like that are a kind of debt.` },
  { when: p => p.body_temp_c != null && p.body_temp_c <= 35, line: (n) => `You're colder than you should be, ${n}. The Basin will finish that job if you let it.` },
  { when: p => p.body_temp_c != null && p.body_temp_c >= 39, line: (n) => `You're running hot, ${n}. Something in you is burning fuel it doesn't have.` },
  { when: p => (p.wetness || 0) > 40, line: (n) => `You came back wet, ${n}. We would rather not know from what.` },

  // Mind
  { when: p => p.sanity_max && p.sanity / p.sanity_max <= 0.3, line: (n) => `Your readings are wrong, ${n}. Not low. Wrong. Whatever you saw down there, it saw the paperwork too.` },
  { when: p => p.sanity_max && p.sanity / p.sanity_max <= 0.55, line: (n) => `You're thinking a little sideways today, ${n}. We have noted it. We note everything.` },
  { when: p => p.sanity_max && p.sanity >= p.sanity_max, line: (n) => `Perfectly lucid, ${n}. That's the least interesting way to be in Coldwater.` },

  // Appetite
  { when: p => (p.hunger ?? 100) <= 15, line: (n) => `You haven't eaten, ${n}. The Basin is patient about that. It waits.` },
  { when: p => (p.thirst ?? 100) <= 15, line: (n) => `Dry, ${n}. Thirst kills faster than anything you're afraid of.` },
  { when: p => (p.digestive_load || 0) > 60, line: (n) => `You logged off full, ${n}. Somebody's rations are unaccounted for.` },

  // Body & chemistry
  { when: p => (p.radiation || 0) >= 30 && (p.radiation || 0) < 60, line: (n) => `The count on you is climbing, ${n}. Slowly. Slow is still climbing.` },
  { when: p => (p.radiation || 0) === 0 && (p.total_xp || 0) > 1000, line: (n) => `Clean as scrubbed pipe, ${n}. Somebody has been paying for filters.` },
  { when: p => p.visibly_mutated && (p.player_kills || 0) > 0, line: (n) => `Less human and less careful, ${n}. Those two figures usually move together.` },

  // Violence & the ledger
  { when: p => (p.mob_kills || 0) >= 100, line: (n) => `${'' + (p.mob_kills || 0)} confirmed on your ledger, ${n}. The Basin thanks you for the sanitation work.` },
  { when: p => (p.mob_kills || 0) === 0 && (p.total_xp || 0) > 200, line: (n) => `You have killed nothing, ${n}. Admirable. Temporary.` },
  { when: p => (p.player_kills || 0) >= 5, line: (n) => `Other people's names end where you begin, ${n}. Five of them now.` },
  { when: p => p.combat_stance === 'aggressive', line: (n) => `You went offline with your guard down and your fists up, ${n}. Bold, for a body that only has one of itself.` },

  // Money & standing
  { when: p => (p.credits || 0) > 20000, line: (n) => `You're carrying too much of it on your person, ${n}. So is everyone who has ever been robbed.` },
  { when: p => (p.bank_credits || 0) === 0 && (p.credits || 0) > 5000, line: (n) => `Nothing banked, ${n}. You don't trust the vault. The vault has noticed.` },
  { when: p => p.home_zone && !p.died_offline, line: (n) => `Your door was undisturbed while you slept, ${n}. This time.` },

  // Where you left yourself
  { when: p => p.current_zone === p.anchor_zone, line: (n) => `You never left your anchor, ${n}. Some people call that caution.` },
  { when: p => p.home_zone && p.current_zone === p.home_zone, line: (n) => `You logged off at home, ${n}. It's still standing. Try not to read anything into that.` },
  // Transient void rooms are `xing_<leader>_<seq>` (plugins/voidwalking), not real zone ids.
  { when: p => p.current_zone && /^xing_/.test(p.current_zone), line: (n) => `You went out past the map, ${n}, and the map didn't follow you back.` },

  // Career
  { when: p => (p.total_xp || 0) < 100, line: (n) => `You're new, ${n}. The Basin has a word for new. It isn't a kind one.` },
  { when: p => (p.total_xp || 0) > 50000, line: (n) => `You have outlasted your cohort, ${n}. All of it.` },
  { when: p => !p.archetype, line: (n) => `You still haven't decided what you are, ${n}. The city will decide for you eventually.` },

  // Sleep debt — last_slept_at is real time, so this reads a genuinely long gap
  { when: p => p.last_slept_at && (Date.now() - p.last_slept_at) > 36e5 * 12, line: (n) => `You haven't slept in a long time, ${n}. We can hear it in the way you move.` },
];
// Choose the greeting. Split out from playWelcomeVoice so the MOTD banner can
// carry the same line even when the voice itself is muted.
// The sign on a shut shop door: shown only when you try the door from outside.
// A painted card on the glass: name, CLOSED, the hours, and the lock if there is one.
function showDoorSign(D) {
  document.getElementById('door-sign')?.remove();
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const el = document.createElement('div');
  el.id = 'door-sign';
  el.className = 'door-sign-veil';
  const hours = (D.hours || []).map((h) => `<li><span>${esc(h.label)}</span><span>${esc(h.hours)}</span></li>`).join('');
  el.innerHTML = `<div class="door-sign" role="dialog" aria-label="${esc(D.place)} is closed">
      <div class="door-sign-string"></div>
      <div class="door-sign-place">${esc(D.place || 'The shop')}</div>
      <div class="door-sign-closed">Closed</div>
      ${hours ? `<ul class="door-sign-hours">${hours}</ul>` : ''}
      <div class="door-sign-actions">
        ${D.lock && D.dir ? `<button class="door-sign-hack" data-cmd="${esc('hack ' + D.dir)}">Look at the lock</button>` : ''}
        <button class="door-sign-close">Walk away</button>
      </div>
    </div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  el.addEventListener('click', (e) => {
    const cmd = e.target.closest('[data-cmd]')?.dataset.cmd;
    if (cmd) { close(); sendCmd(cmd); return; }
    if (e.target === el || e.target.closest('.door-sign-close')) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(el);
}

function pickWelcomeLine(handle, player) {
    const name = (handle || 'operator').trim();
    let line = WELCOME_PLAIN;
    if (Math.random() < 0.25) {
      // Ominous roll landed. If any state line qualifies, ~60% chance to speak
      // a personalized one; otherwise fall back to the generic pool. Never
      // repeat the immediately-previous ominous line (localStorage-tracked).
      const last = (() => { try { return localStorage.getItem('welcome-voice-last'); } catch { return null; } })();
      const qualifying = player ? WELCOME_STATE.filter(s => s.when(player)) : [];
      let pool;
      if (qualifying.length && Math.random() < 0.6) pool = qualifying.map(s => s.line);
      else pool = WELCOME_OMINOUS;
      const fresh = pool.length > 1 ? pool.filter(l => l(name) !== last) : pool;
      line = (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length ? fresh : pool).length)];
      try { localStorage.setItem('welcome-voice-last', line(name)); } catch { /* ignore */ }
    }
    return line(name);
}

function playWelcomeVoice(handle, player) {
  let text = null;
  try { text = pickWelcomeLine(handle, player); } catch { /* fall through */ }
  // The game log's welcome line is the same words the voice speaks — and it's
  // written whether or not the voice is audible (muted, or gesture-blocked).
  appendMsg(text || 'Welcome to ARCHITECT.', 'system');
  try {
    if (!text) return;
    const audio = loadSettings().audio || {};
    if (audio.welcome === false) return;   // dedicated opt-out (TV Audio still gates it in speak())
    // An auto-login connects with no click behind it, so the context is still
    // gesture-blocked here. Waiting means the greeting plays on first input
    // instead of being dropped (and no autoplay warning on the way out).
    // It waits for the realistic voice too, longer than a TV would: it's the first thing said, so on a first visit
    // the voice is still coming down, and nobody minds a greeting that's a few seconds late. Queued, since by then
    // something else may be talking.
    const greet = () => window.AudioEngine.speak(text, { seed: 'architect', queue: true });
    window.AudioEngine?.onUnlock?.(() => {
      const loading = window.AudioEngine.whenVoiceReady?.('welcome', 20000);
      if (loading) loading.then(greet); else greet();
    });
  } catch { /* audio unavailable — no greeting */ }
}

// Keep the synthesized game SFX mellow — they sit under speech, music and
// ambience and shouldn't jump out. Scales every server-pushed SFX on top of
// whatever per-event gain the server already set. (Poker SFX have their own
// softening in poker-sfx.js.)
const GAME_SFX_GAIN = 0.6;
// The fight's recordings (client/shared/combat-sfx.js), loaded with the first fight: the module, then its samples.
let _combatSfx = null, _combatSfxAsked = false;
function loadCombatSfx() {
  if (_combatSfxAsked) return;
  _combatSfxAsked = true;
  import('../../shared/combat-sfx.js').then((m) => {
    _combatSfx = m;
    window.AudioEngine?.preloadSamples?.(m.combatSampleIds())?.catch?.(() => {});
    // your own voice, the one you'll hear most (biological_sex, as appearance.js reads it)
    preloadVoice(state.player?.biological_sex === 'female' ? 'woman' : 'man');
  }).catch(() => { _combatSfxAsked = false; });
}
// A voice's recordings (man, woman, mutant...) are fetched the first time that voice is heard in a fight, all its
// moods together, so its next grunt and its last cry play: about 30 to 130 KB each, and a fight only meets a few.
const _voiceAsked = new Set();
function preloadVoice(kind) {
  if (!_combatSfx || !kind || _voiceAsked.has(kind)) return;
  _voiceAsked.add(kind);
  window.AudioEngine?.preloadSamples?.(_combatSfx.voiceSampleIds(kind))?.catch?.(() => {});
}

// The public-address chime: a falling major third (E5 to C5) on struck metal,
// band-limited like the horn it comes out of.
const PA_CHIME = { id: 'pa-chime', category: 'sfx', priority: 8, config: { duration: 0.05, layers: [
  { waveform: 'sine',     freq: 659,  filter: { type: 'bandpass', freq: 1200, q: 0.7 }, adsr: { a: 0.004, d: 0.7, s: 0, r: 0.2 }, gain: 0.16 },
  { waveform: 'triangle', freq: 1318, filter: { type: 'bandpass', freq: 1600, q: 0.8 }, adsr: { a: 0.004, d: 0.4, s: 0, r: 0.1 }, gain: 0.05 },
  { waveform: 'sine',     freq: 523,  delay: 0.42, filter: { type: 'bandpass', freq: 1100, q: 0.7 }, adsr: { a: 0.004, d: 0.9, s: 0, r: 0.25 }, gain: 0.16 },
  { waveform: 'triangle', freq: 1046, delay: 0.42, filter: { type: 'bandpass', freq: 1500, q: 0.8 }, adsr: { a: 0.004, d: 0.5, s: 0, r: 0.12 }, gain: 0.05 },
] } };

// A compass direction as a stereo position. North and south are DEAD CENTRE and
// that is not a shortcoming: this is a headphone pan, which carries left/right
// and cannot carry front/back at all, so a sound from ahead and a sound from
// behind are honestly the same thing here. Diagonals get a partial pan, up and
// down get none. Anything unknown pans nowhere rather than guessing.
const DIR_PAN = {
  east: 0.75, west: -0.75,
  northeast: 0.5, southeast: 0.5, northwest: -0.5, southwest: -0.5,
  north: 0, south: 0, up: 0, down: 0,
};
const panForDir = (dir) => DIR_PAN[dir] ?? 0;

// ── A cadence, scheduled here rather than sent as N messages ─────────────────
//
// The server describes a series (`{count, interval, key}`) and the client lays it
// out in time. Two things make this worth its own function:
//
//   THE FEET ALTERNATE. `foot` flips per footfall, which is the difference between
//   a walk and a repeated sample — the generator's own comment is explicit that
//   random jitter reads as noise while an alternating pair reads as WALKING, so an
//   unvaried repeat would undo the thing the parameter exists for.
//
//   A NEW SERIES REPLACES THE OLD, keyed by `key`. This is the load-bearing half.
//   Steps are sent per room transition and a series deliberately outlasts one
//   crossing, so without cancellation a walking player accumulates overlapping
//   cadences and ends up sounding like a crowd. With it, walking is one unbroken
//   cadence, and the leftover footfalls only ever play when you actually stopped —
//   which is what makes them read as arriving somewhere rather than as an echo.
const _series = new Map();   // key -> pending timer id
function playSeries({ count = 1, interval = 300, key }, params, play) {
  if (key && _series.has(key)) { clearTimeout(_series.get(key)); _series.delete(key); }
  let n = 0;
  const step = () => {
    // A distinct seed per footfall, DERIVED rather than random, so the copy the
    // room hears is the same performance the walker hears — both sides were sent
    // the same base seed and run the same derivation.
    play({ ...params, foot: ((params.foot ?? 0) + n) & 1,
           seed: Number.isFinite(params.seed) ? (params.seed + n * 0x9e3779b1) >>> 0 : undefined });
    if (++n >= count) { if (key) _series.delete(key); return; }
    const t = setTimeout(step, interval);
    if (key) _series.set(key, t);
  };
  step();
}

// The sleep bar: a label plus the wake button, shown only while asleep. Driven
// solely by the server's sleep_state (see handlers below) so it can never get
// stuck on after a wake path the client didn't recognise.
let _dreamClearTimer = null;

function setSleepBar(sleeping, dreaming) {
  const bar = document.getElementById('sleep-bar');
  if (!bar) return;
  bar.hidden = !sleeping;
  // Dreamless sleep blacks the room out. The server already refuses to deliver
  // the room to a sleeper (receivesZoneMessage), so this is the visual half of
  // the same rule — the transcript you were reading before you dozed off
  // shouldn't stay legible behind your eyelids. A DREAMER is exempt: the dream
  // is the only room they're in, and it's meant to be read.
  document.body.classList.toggle('asleep', !!sleeping && !dreaming);
  if (!sleeping) {
    clearTimeout(_dreamClearTimer);
    document.body.classList.remove('dreaming-line');
    return;
  }
  const label = document.getElementById('sleep-bar-label');
  if (label) {
    label.textContent = dreaming
      ? "You're dreaming. You can walk, look and speak here."
      : "You're asleep. Any command will wake you.";
  }
}

// Display Mode `log` — the server already resolved this minigame with a skill
// check and told us the outcome, because a character board repaints at frame rate
// and is unreadable by a screen reader. Print its line and fire the SAME resolve
// verb the board would have fired, so the authoritative path is identical.
// Returns true when it handled the message, so each handler reads as one guard.
// Is the top pane free to hold the room description right now?
//
// Twelve things can be mounted in it — the flight sim, the passenger HUD, the
// hangar bay, the helm, THE TRUCK CAB, THE DEPOT, and the six character panels —
// and each replaces the room with its own app. This was written out twice, once
// per room-painting handler, which is how the fishing board nearly got clobbered
// by a look before it was added to both copies.
//
// It answers TWO questions, and that is why it's worth a name: whether to paint
// the room here, and whether the `log` rung may hide the pane. Hiding it while a
// text cockpit is mounted would black out a pilot's instruments.
//
// THE CAB WAS NEVER ON THIS LIST, and that is the whole reason nobody has ever
// driven a truck from the cockpit. `openCab` writes straight into #area-content —
// the same element setAreaPane overwrites — so the cab was destroyed by the very
// next room description. And `drive` CAUSES one: it pulls you out of the shed onto
// the apron, which is a move, which paints the room. So the windshield existed for
// a fraction of a second, every single time, and what you were left looking at was
// the yard you had just left. It was never a rendering bug; it was an omission
// from this line.
//
// The depot belongs here for the same reason now that it mounts in the pane rather
// than floating over it — a `look` while you are standing at the dealer's line
// would otherwise wipe the whole application mid-purchase.
function paneFreeForRoom() {
  return !isFlightSimActive() && !isCockpitHudActive() && !isHangarBayActive() && !isHelmActive()
    && !isSkydiveActive() && !isCabActive() && !isBoatActive() && !isPodracerActive() && !isPodracerDepotActive() && !isTruckDepotActive() && !isMarinaActive() && !isFreelookActive()
    && !isTextCockpitActive() && !isTextBreachActive() && !isTextHololockActive()
    && !isTextVaultActive() && !isTextSignalActive() && !isTextFishingActive()
    && !isTextCalibrationActive() && !isTextNullActive() && !isTextReadActive()
    && !isTextDemolitionActive() && !isTextAlarmActive() && !isTextSynthActive() && !isKitchenStageActive();
}

// The Stage's List button sets this for the session (kitchen-stage.js LIST_KEY); the HUD's Stage
// button clears it.
function wantsKitchenStage(msg) {
  if (msg.provider !== 'kitchen' || !msg.stage?.offered || typeof WebGL2RenderingContext === 'undefined') return false;
  try { return sessionStorage.getItem('architect_kitchen_list') !== '1'; } catch { return true; }
}

function autoResolved(msg, onResult) {
  if (msg.render !== 'resolve') return false;
  if (msg.message) appendHtml(msg.message, 'system');
  // Both shapes, so a family whose callback reads {score} and one that reads
  // {won} are each satisfied without the helper knowing which is which.
  onResult({ won: !!msg.autoWon, score: msg.autoScore ?? (msg.autoWon ? 100 : 0) });
  return true;
}
// Reopens the claim form with the server's refusal (see claim_form).
let claimRetry = null;

// Whether a seat that draws the world in 3D owns the pane: the cockpit, the cab, a boat, the helm or
// the free camera. Each draws a fireworks shell as a real burst, so the flat on-foot flash is not for them.
const inGlassView = () => isFlightSimActive() || isSkydiveActive() || isCabActive() || isBoatActive() || isPodracerActive() || isHelmActive() || isFreelookActive();

// The boat reel (panels/boatfish.js), fetched on its first message. Every message chains on the one
// promise, so they arrive in the order they were sent. boat-view.js imports the same module, so the
// seat and this route share one reel.
let boatFishMod = null;
const loadBoatFish = () => (boatFishMod ??= import('./panels/boatfish.js').catch((e) => { boatFishMod = null; throw e; }));

// The stands (panels/stands.js): the seat chart and the view from a seat, fetched on first use.
let standsMod = null;
// The seat is a TV view, so the TV wrapper has to be in too, or no broadcast is routed to it and
// the game in the park stops until somebody opens a set.
// What an NPC says comes up in a bubble in their own voice as well as in the log. With the Room Stage
// up the log is covered, so the room's other lines (`scene`) come up there too.
let bubbleMod = null;
function heard(html, scene = false) {
  if (!html) return;
  const said = html.includes('speech-line');
  if (!said && !(scene && freelookInside())) return;
  (bubbleMod ??= import('./panels/npc-bubbles.js').catch((e) => { bubbleMod = null; throw e; })).then((m) => m.heard(html, state.player?.displayRung)).catch(() => {});
}

// a card table's felt that came in while GLASS was taking its room (poker_update)
let lastRoomView = null;
// rooms asked for again as `room world` after the street view couldn't take them (room_view): one try each
// The loading screen between the login and the first 3-D view: the server's freelook_open, the street view's module
// and its own veil take a few seconds, and the panes sat empty under the chrome all that time. This veil covers the
// window from auth_success and goes the moment any view's own veil is up (it carries on from there), the street view
// is live, or after BOOT_VEIL_MS whatever happened (a room that stays as text).
const BOOT_VEIL_MS = 15000;
function bootVeil() {
  const pre = preVeil('world-boot', { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }, { ttl: BOOT_VEIL_MS });
  if (!pre) return;
  const t0 = performance.now();
  const watch = () => {
    if (!pre.isConnected) return;
    const other = [...document.querySelectorAll('[id$="-veil"]')].some((v) => v.id !== 'world-boot-veil');
    if (other || freelookVeiled() || isFreelookActive() || performance.now() - t0 > BOOT_VEIL_MS) { dropPreVeil('world-boot'); return; }
    setTimeout(watch, 120);
  };
  setTimeout(watch, 120);
}
let bayWaits = null;   // { d, t }: a hangar_bay_open waiting for its room to be up in 3-D
const worldAsked = new Set();   // { zone, car } of the last room_view (room_view, freelook-view.js freelookTakeRoom)
let pokerPending = null, pokerOpening = false;
// how long after logging in the room's people start compiling, clear of the login's own loading
// (at once on a PC with threads to spare, where it compiles beside the city's and not instead of it)
const FIGURE_WARM_MS = (globalThis.navigator?.hardwareConcurrency || 2) >= 8 ? 500 : 15000;
// The Room Stage (panels/room-stage.js) is no longer loaded in the game (2026-12-08): rooms are walked in GLASS or
// read as text. Only the Room Lab on the Modelshop opens it.
// ⚠ THE VEIL AT THE PRESS. 'room' (typed, or the d-pad's Room button) showed nothing until the server's room_view had
// come back, the Stage's module had loaded and the room was built: a second or more, longer on a cold cache. Now the
// loading veil goes up over the pane as the command goes (glass-veil.js preVeil, which the Stage takes over), and the
// module starts loading beside the round trip. Only where the server has said there's a room (the button lit).
// ⚠ IT COVERS BOTH PANES, THE ROOM TEXT AND THE LOG, until the room is drawn: the Stage claiming the top pane moves
// the split between them, and the log filled with the room's lines beside a veil over the top pane alone. The input
// row stays clear. `cover` keeps it fitted to the two as they move, the Stage's own time under it too.
const paneSpan = () => {
  const rs = ['area-pane', 'output'].map((id) => document.getElementById(id)?.getBoundingClientRect()).filter((r) => r && r.width > 0 && r.height > 0);
  if (!rs.length) return null;
  const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
  const right = Math.max(...rs.map((r) => r.right)), bottom = Math.max(...rs.map((r) => r.bottom));
  return { left, top, width: right - left, height: bottom - top };
};
function roomOpening() {
  if (!roomButtonAvailable() || !isAreaPaneVisible()) return;
  const r = paneSpan();
  const name = document.getElementById('zone-name-display')?.textContent?.trim();
  // 20 s: a cold module load and a big building take a while, and a refusal drops it at once (error, below)
  preVeil('room-stage', r, { cover: paneSpan, ttl: 20000, place: name ? { kicker: 'ENTERING', title: name, room: true } : { room: true } });
}
setRoomOpener(roomOpening);
// The room button's room taken into the street view (`world`): its veil goes once the view's own first builds are done
// and the room has had a few frames to draw, so you arrive in the room, never on the street first. 30 s at most.
// ⚠ IT HOLDS THE VEIL FOR THAT LONG. The press's veil had its own 20 s ttl, counted from the press: on a slow street
// build it lapsed first and showed the street view's own veil under it, the second loading screen. holdPreVeil
// restarts it, and the cap is 30 s, past the street view's own build on a weak PC.
// And past those, until every room of the building is built whole (freelookRoomsReady), and at least ROOM_VEIL_MIN_MS
// in all, so the people the room came with are stood in it and drawn before it shows.
const ROOM_VEIL_MIN_MS = 1200;
// The veil stays until the room is built (freelookRoomsReady). This cap is only for a view that will never get there
// (a lost GL context, a server that stopped answering); at 30 s a cold Solenne lifted on a bare field.
const ROOM_VEIL_CAP_MS = 90000;
function roomVeilOff(t0 = performance.now(), frames = 0) {
  if (!frames && performance.now() - t0 < 50) holdPreVeil('room-stage', ROOM_VEIL_CAP_MS + 1000);
  const late = performance.now() - t0 >= ROOM_VEIL_CAP_MS;
  if (!late && (freelookVeiled() || !freelookRoomsReady() || performance.now() - t0 < ROOM_VEIL_MIN_MS)) { requestAnimationFrame(() => roomVeilOff(t0, 0)); return; }
  if (frames < 6 || (!late && loginRoomPending && !loginSteady())) { requestAnimationFrame(() => roomVeilOff(t0, frames + 1)); return; }
  if (loginRoomPending) { loginRoomPending = false; loginSteadyOn = false; veilReady('room-stage', null); }
  dropPreVeil('room-stage');
}
const loadStands = () => (standsMod ??= Promise.all([import('./panels/stands.js'), loadTv()]).then(([m]) => m).catch((e) => { standsMod = null; throw e; }));

// The background re-look, shared by every reason to repaint the room (a hit, somebody
// walking in, a door). Each is a full describeZone on the server, and in a group fight
// every swing used to cost every client in the room its own look. One timer, and never
// more than one re-look per RELOOK_MIN_MS: a later event joins the pending look rather
// than pushing it back, so steady combat can't starve it either.
const RELOOK_MIN_MS = 1000;
let relookTimer = null;
let lastLookAt = 0;
function requestRelook(delayMs) {
  if (relookTimer) return;
  const wait = Math.max(delayMs, lastLookAt + RELOOK_MIN_MS - Date.now());
  relookTimer = setTimeout(() => { relookTimer = null; sendCmdSilent('look'); }, wait);
}
function relookNow() {
  clearTimeout(relookTimer); relookTimer = null;
  sendCmdSilent('look');
}

// whether the control-panel screen has been loaded (see `envctl` below)
let envctlLoaded = false;
// the first room_avail of this page load opens GLASS on the visual rung (handlers.room_avail)
let glassOnLoadPending = true;
// ⚠ ONE LOADING SCREEN FROM LOGIN TO THE ROOM. Logging in inside a building took three: the street view's own veil
// lifted with you stood at the building's door (worldReady only asks about the street round the camera), and then
// the room was taken and its building built in plain sight. Now the room's pre-veil goes up as `room world` goes and
// stays over all of it: GLASS taking the room drops it (roomVeilOff), the Stage taking it adopts it, and on the street,
// where no room_view comes, it goes a moment after the street view's own veil has.
let loginRoomVeil = false;
// ⚠ THE FIRST LOADING SCREEN WAITS FOR THE CITY TO SETTLE, not for its first fast frame. Lifted on that, the city and
// the room went on building in view (the far tiles, the people, the rooms past the doors) as a run of hitches. So the
// login veil, whichever view takes it, also wants STEADY_FRAMES frames in a row under STEADY_MS (loginSteady), up to
// the veils' own caps. Only the login: a door's veil lifts as before.
const STEADY_MS = 34, STEADY_FRAMES = 40;
let loginSteadyRun = 0, loginSteadyOn = false;
function loginSteadyWatch() {
  if (loginSteadyOn) return;
  loginSteadyOn = true;
  let last = performance.now();
  const tick = (now) => {
    loginSteadyRun = now - last < STEADY_MS ? loginSteadyRun + 1 : 0;
    last = now;
    if (loginSteadyOn) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setTimeout(() => { loginSteadyOn = false; }, 40000);   // the longest any veil waits
}
const loginSteady = () => !loginSteadyOn || loginSteadyRun >= STEADY_FRAMES;
let loginRoomPending = false;   // the room the login veil went up for hasn't shown yet
function loginVeil() {
  const name = document.getElementById('zone-name-display')?.textContent?.trim();
  if (!preVeil('room-stage', { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }, { ttl: 25000, place: name ? { kicker: 'ENTERING', title: name, room: true } : { room: true } })) return;
  loginRoomVeil = true;
  loginRoomPending = true;
  loginSteadyWatch();
  // the Room Stage adopting this veil lifts it through glass-veil.js veilPainted, which asks this too
  veilReady('room-stage', loginSteady);
  const t0 = performance.now();
  let clearSince = 0;
  const watch = () => {
    if (!loginRoomVeil) return;   // a room_view came: it owns the veil now
    const now = performance.now();
    const clear = isFreelookActive() && !freelookVeiled();
    clearSince = clear ? clearSince || now : 0;
    if ((clearSince && now - clearSince > 2500 && loginSteady()) || now - t0 > 30000) {
      loginRoomVeil = false; loginRoomPending = false; loginSteadyOn = false; veilReady('room-stage', null); dropPreVeil('room-stage'); return;
    }
    setTimeout(watch, 100);
  };
  setTimeout(watch, 100);
}
// A seat's close, with a 3-D view of where you're put down coming after it (`view`: 'street' or 'room') or not
const seatShut = (msg, close) => (msg?.view ? leaveSeat(close, { room: msg.view === 'room' }) : close());
const handlers = {
  // The build this page was loaded against is the first one a socket reports. A later
  // `connected` from a different build means a deploy landed while the tab stayed open:
  // the page's eager modules are old, and the next lazily loaded view would be new.
  connected: (msg) => {
    if (!msg.build) return;
    if (!state.build) { state.build = msg.build; return; }
    if (msg.build === state.build || state.buildNotified) return;
    state.buildNotified = true;
    appendMsg('The game was updated while this page was open. Reload the page to get the new version.', 'system');
  },
  pong: () => {},

  auth_success: (msg) => {
    sessionRemove('signed-out');
    setWhisperOwner(msg.player?.id);   // this player's saved whispers, and only theirs
    const wasReconnect = !!state.player;
    // any login on this page forgets the last session's rooms: another character hasn't been let into them, and the same
    // character back in the intro gets fresh copies under the same ids (engine/instances.js) with every door shut
    // again (prologue resetIntroDoors), so the arrival, the attendant's waking and the sealed doors must all start over
    if (state.player) resetSelfLooks();
    dropTripSpace();   // the server ended a trip it lost the player from: they're back in the body, wherever it is
    clearTimeout(state.authTimeout);
    state.authPending = false;
    state.player = msg.player;
    aerialRewatch();   // a new socket: the server forgot this minimap was the aerial one
    document.getElementById('auth-screen').style.display = 'none';
    // Every pre-game overlay goes down here, not just the login form. The verify
    // and reset windows are separate fixed elements at z-index 300, so one left
    // standing sits UNDER the tour veil (9750) once play starts: drawn over the
    // room and impossible to click. Logging in is the one moment that means none
    // of them apply any more, so it is the one place to close them all.
    for (const id of ['verify-screen', 'reset-screen']) {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    }
    const bmcBtn = document.getElementById('bmc-btn');
    if (bmcBtn) bmcBtn.style.display = 'none';
    document.getElementById('handle-display').textContent = state.player.handle;
    updateVitals(state.player);
    seedWeaponChip(msg.weapon);   // from the login payload; no inventory fetch on connect
    if (msg.env) updateEnvironmentHUD(msg.env);
    else fetch('/api/environment/state').then(r => r.json()).then(updateEnvironmentHUD).catch(() => {});
    // The dev token encodes playerId:role:timestamp and no name, so the handle
    // rides alongside it — otherwise the auto-authed panel knows WHAT you are
    // and never WHO (its auth badge said just "[admin]" for that reason).
    if (msg.apiToken) {
      sessionSet('devpanel-token', msg.apiToken);
      sessionSet('devpanel-handle', state.player.handle || '');
    }
    if (msg.reconnectToken) sessionSet('reconnect-token', msg.reconnectToken);
    state.myRole = state.player.role;
    // Mirror the rung the SERVER settled on back into the auth screen's local
    // memory. Note the direction: the server is the authority here, so a player
    // who set `log` from their phone sees the auth screen agree with it on this
    // machine next visit. Undefined (never chosen) clears the local pref, which
    // is what keeps an untouched account untouched.
    rememberDisplayRung(state.player.displayRung);
    // The accessible tablet needs a way to send nav/actions back. Injected rather
    // than imported so that module pulls in nothing from the socket layer and can
    // be exercised headlessly (scripts/a11y/tablet-smoke.mjs).
    initA11yTablet(sendCmdSilent, state.player.displayRung);
    // The generic list dialog sends real verbs (`buy X`), not silent ones — the
    // player should see what their click did, exactly as if they had typed it.
    initListDialog(sendCmd);
    initChannels(msg.channels || []);
    if (DEV_ROLES.includes(state.player.role)) showDevPanelButton();
    if (wasReconnect) appendMsg('Reconnected.', 'system');
    window.AudioEngine?.warmVoice?.();   // the realistic voice, fetched now so nobody's first line is in the old one
    // walking a room in GLASS: a reconnect lost the server's note that you're watching it, so ask for it again
    if (wasReconnect) freelookRejoin();   // and out in the street, the same
    if (wasReconnect && freelookInside()) sendCmdSilent('room');
    else playWelcomeVoice(state.player.handle, state.player);   // spoken login greeting (fresh logins only)    // The people in a room are drawn by a shader that takes over a minute to compile the first time
    // (gl/figure-hd.js warmFigure). Start it in the background now, so the first room or TV has it.
    // Not on a text rung, which never draws one.
    if (!wasReconnect && state.player.displayRung !== 'textgames' && state.player.displayRung !== 'log') {
      // ROOM's own module is no longer warmed here (gl-core.md phase 6): rooms are walked in GLASS, and the Stage loads
      // only if one falls through to it (room_view), so a login doesn't make a spare room context nobody uses
      // (the desktop login screen has usually started it already, login-city.js pageLoads, and warmFigure is shared;
      // this is the start for a phone, a skipped login screen or no WebGL there)
      setTimeout(() => { import('./panels/gl/figure-hd.js').then((m) => m.warmFigure()).catch(() => {}); }, FIGURE_WARM_MS);
      bootVeil();
    }
    // Push this device's Extra Lore preference — the server keeps the per-player
    // flag, but the Settings toggle is local, so re-assert it each login.
    sendCmdSilent(`lorealways ${(loadSettings().extraLore || 'off') === 'on' ? 'on' : 'off'}`);
    syncPanels(); // request data + cam catalog for any custom panels
    // Tab completion's verb half. Asked for once per session because it describes
    // the BUILD, not the player — nothing in it changes while they play.
    sendRaw({ type: 'verbs' });
    // …and the macro bar, which follows the account rather than the browser.
    sendRaw({ type: 'macros_pull' });
    // …and the rest of the client setup: triggers, aliases, timers, state rules,
    // highlights, variables. One round trip for the lot.
    pullConfig();
    // A cockpit still flying from before this login (a server restart drops the seat while the
    // sim flies on) asks for it back. No open sim, nothing sent. See cockpit.js.
    resumeFlightAfterLogin();
  },

  // The account's macros. See receiveMacros() for the three arrival states and
  // why adopting is not unconditional.
  macros: (msg) => receiveMacros(msg),
  // The server acknowledging a push. Nothing to do with it — the local copy is
  // already the truth this client is rendering — but a handler has to exist or
  // the unknown-message path logs a warning on every macro edit.
  macros_saved: () => {},
  // The account's client setup. receiveConfig owns the arrival rule for every
  // key — see configsync.js for why that lives in one place.
  config: (msg) => receiveConfig(msg.config),
  config_saved: () => {},

  // The verb vocabulary for Tab completion (see complete.js). Deliberately does
  // nothing else: an unknown verb here is not an error, it is a verb this client
  // will not complete, and every one of them still works when typed in full.
  verbs: (msg) => setVerbs(msg.verbs),

  // "Remember me": the server signs this browser a token after a remembered login.
  remember_token: (msg) => { saveRememberToken(msg.token); },
  auth_fail: (msg) => {
    if (msg.rememberExpired) forgetRememberToken();
    clearTimeout(state.authTimeout);
    state.authPending = false;
    state.player = null;
    sessionRemove('reconnect-token');
    if (msg.needsVerification) {
      showVerifyScreen(msg.email || '', msg.message);
      return;
    }
    if (msg.googleFailed) state.googleCredential = null;
    // A Google account with no character yet: open the register form for its handle.
    if (msg.googleNeedsHandle && !state.isRegister) {
      document.getElementById('auth-toggle-link')?.click();
      document.getElementById('auth-handle')?.focus();
    }
    const submitBtn = document.getElementById('auth-submit');
    submitBtn.disabled = false;
    submitBtn.textContent = state.isGuest ? 'Play' : state.isRegister ? 'Register' : 'Enter';
    document.getElementById('auth-screen').style.display = 'flex';
    const errEl = document.getElementById('auth-error');
    errEl.textContent = msg.message;
    errEl.style.color = 'var(--red)';
  },

  look: (msg) => {
    if (msg.notify) appendMsg(msg.notify, 'system');
    // Don't clobber the live cockpit (either the continuous sim or the discrete
    // passenger HUD) or an open hangar bay panel — all replace the plain-text room
    // description with their own app in the same area-pane.
    const free = paneFreeForRoom();
    if (free) setAreaPane(msg.message, undefined, !!msg.zone && msg.zone !== state.currentZone);
    // Display Mode `log` — the room goes to the scrolling log as well. The pane is
    // aria-hidden at that rung, so this duplication is inaudible to a screen
    // reader and is the ONLY way the room reaches them; a sighted player on this
    // rung gets the room in their scrollback, which is what they chose it for.
    if (msg.toLog) appendHtml(msg.logMessage || msg.message, 'look');
    setPaneSilent(!!msg.toLog && free);
    if (state.echoNextLook) { appendMsg('You look around.', 'system'); state.echoNextLook = false; }
    // The alarm red belongs to a ROOM, so changing rooms drops it and the server
    // re-asserts it on zone.entered if the place you walked into is still going
    // off. Clearing optimistically and letting the authority put it back is what
    // stops a missed clear becoming a red screen for the rest of the session —
    // there is no timeout behind that class.
    if (msg.zone && msg.zone !== state.currentZone) clearAlarmState();
    if (msg.zone) { notifyZoneChanged(msg.zone); state.currentZone = msg.zone; }
    setYachtAmbience(msg.ambience);   // naval on deck / engine below / null elsewhere
    parseZoneInfo(msg.message);
    if (msg.minimap) renderMinimap(msg.minimap);
    refreshZoneVisibility(msg.visibility);   // absent on an old server ⇒ falls back to fetching
    lastLookAt = Date.now();
  },

  // THE ROOM CHANGED UNDER YOU AND YOU DIDN'T ASK. Waking from a dream, an
  // eviction, a trip ending — the server moves you and then says "look again".
  //
  // It carries no payload deliberately: what a `look` means depends on who you
  // are by the time it lands (flight overrides the verb mid-air), so re-asking
  // gets the right one rather than a room description composed for whoever the
  // server thought you were. The reply comes back through `look` above.
  //
  // This existed on the server from the start and had NO handler here — six send
  // sites firing into `if (!handler) return;`. The wake-from-dream path printed
  // "the room reassembles itself around you" and then sent the one message that
  // would have made that true.
  force_look: () => sendCmdSilent('look'),

  // THE HIGHWAY WINDOW for the sidebar map. Its own packet rather than a field on `minimap`,
  // because that payload is built by 24 different senders and a field on it would have to be
  // added to all of them (see plugins/trucking/mmroad.js). `road: null` is a real message — it is
  // how the server takes the highway back when you step off the corridor — so this must not be
  // guarded on truthiness.
  mmroad(msg) { setRoadWindow(msg.road || null); },
  move: (msg) => {
    // A teleport plays the jump out over the 3D view first, then the move, then the jump in.
    if (msg.teleport && !msg._tpDone) {
      import('./panels/teleport-fx.js')
        .then((m) => m.teleportTransition(msg.zone, () => handlers.move({ ...msg, _tpDone: true })))
        .catch(() => handlers.move({ ...msg, _tpDone: true }));
      return;
    }
    // The Stage is the kitchen you were standing in. Walking out of it hands the pane back.
    if (msg.zone && msg.zone !== state.currentZone && isKitchenStageActive()) closeKitchenStage({ quiet: true });
    // Walking into a walk-in hangar races the server's `hangar_bay_open` push
    // against this plain-text room description — whichever lands second wins.
    // If the bay panel already won that race, don't stomp it; it owns the pane
    // until the player actually leaves (hangar_close triggers a fresh look).
    const free = paneFreeForRoom();
    if (free) setAreaPane(msg.message, msg.direction, true);
    if (msg.narration) appendHtml(msg.narration, 'move');
    if (msg.toLog) appendHtml(msg.logMessage || msg.message, 'look');   // see the `look` handler
    setPaneSilent(!!msg.toLog && free);
    notifyZoneChanged(msg.zone);
    state.currentZone = msg.zone;
    setYachtAmbience(msg.ambience);   // naval on deck / engine below / null elsewhere
    parseZoneInfo(msg.message);
    if (msg.minimap) renderMinimap(msg.minimap, msg.direction);
    if (msg.tempC !== undefined) updateZoneTempHUD(msg.tempC);
    refreshZoneVisibility(msg.visibility);   // absent on an old server ⇒ falls back to fetching
    lastLookAt = Date.now();
    refreshTabletMapIfOpen();
  },

  combat: (() => {
    return (msg) => {
      const el = appendHtml(msg.message, msg.killed ? 'loot' : 'combat');
      _footCombat?.then((m) => m.footCombatMsg(msg, state.player)).catch(() => {});
      // your swing, for your body on foot: not a stance change, a dodge or a flee wait (those carry noRefresh/progressMs)
      if (!msg.noRefresh && !msg.progressMs && isFreelookActive()) freelookCombatBeat('swing', { crit: !!msg.crit, killed: !!msg.killed, text: msg.message, dmg: 'dmg' in msg ? msg.dmg : undefined, part: msg.part || null, pow: !!msg.power, counter: !!msg.counter });
      if (msg.killed && msg.corpseLink) appendHtml(`${msg.corpseLink}`, 'loot');
      // Timed combat lines (a dodge window, the wait for the next flee attempt)
      // carry their own countdown bar, the same way a butchering emote does.
      if (msg.progressMs && el) attachInlineProgress(el, msg.progressMs);
      // Stance rides the canonical vitals path so the HUD chip tracks it.
      if (state.player && msg.player_update) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
      // Kill refreshes the area pane immediately; a non-kill hit refreshes it
      // (debounced) so the top pane shows the enemy's updated HP totals. Lines
      // that changed nobody's HP (stance, dodge, a failed break-away) set
      // noRefresh — repainting the area pane for them is pure churn.
      if (msg.noRefresh) return;
      if (msg.killed) relookNow();
      else requestRelook(300);
    };
  })(),

  combat_incoming: (msg) => {
    appendHtml(msg.message, 'combat-incoming');
    if (isFreelookActive()) freelookCombatBeat('hit', { crit: !!msg.crit, dmg: msg.dmg ?? null, heavy: !!msg.heavy, staggered: !!msg.staggered, part: msg.part || null, by: msg.by ?? null });
    _footCombat?.then((m) => m.footCombatHurt(msg)).catch(() => {});
    if (state.player && msg.player_update) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
  },

  // the street fight's part picker: the odds of each called shot (plugins/injury aimodds, panels/fight-feel.js)
  aim_odds: (msg) => { import('./panels/fight-feel.js').then((m) => m.fightFeelOdds(msg)).catch(() => {}); },

  // the fight's tape (combat.js beatTape): who acts next and what they mean to do; a choice of yours comes back as one
  // (`chose`). In the view it's the panel's tape (foot-combat.js); with no view, a line over the input (fight-tape.js).
  fight_beat: (msg) => {
    loadCombatSfx();   // the fight's recorded bodies, fetched as it starts rather than on its first blow
    const inView = isFreelookActive();
    import('./fight-tape.js').then((m) => m.fightTape(msg, { inView })).catch(() => {});
    if (inView) (_footCombat ||= import('./panels/foot-combat.js')).then((m) => m.footCombatBeat(msg, state.player)).catch(() => {});
    if (inView) freelookTape(msg);   // a room's fight has no street record: the tape says you're in one (freelook-view.js)
  },

  combat_miss: (msg) => { appendHtml(msg.message, 'system'); if (isFreelookActive()) freelookCombatBeat('dodge', { heavy: !!msg.heavy, opening: !!msg.opening }); _footCombat?.then((m) => m.footCombatSlip()).catch(() => {}); },

  player_death: (msg) => {
    import('./fight-tape.js').then((m) => m.fightTapeHide()).catch(() => {});
    if (isFreelookActive()) freelookCombatBeat('die', { text: msg.message });
    _footCombat?.then((m) => m.footCombatHide()).catch(() => {});
    appendHtml(msg.message, 'death');
    if (state.player && msg.player_update) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    // Death can land while any sticky area-pane app is open (flight cockpit, truck cab,
    // hangar bay) or a modal overlay is up (dialogue/shop, trade, ATM, loot) — none of these
    // tear themselves down on their own for a death from an unrelated cause (combat,
    // radiation, seppuku, ...), and the flight/hangar panes explicitly block the
    // room `look` below from repainting over them. Force them all closed so death
    // always hands the screen back to the room.
    closeCockpit();
    closeCab();
    closeHangarBay();
    closeKitchenStage({ quiet: true });
    closeDialogue();
    closeTrade();
    closeAtmPanel();
    closeLootPanel();
    // Whatever the room you died in was doing, you are not in it any more.
    clearAlarmState();
    setTimeout(() => { sendCmd('look'); }, 1500);
  },

  // A player can have the wall set open on one channel AND the Tablet TV app open
  // on another, so every broadcast/overlay is fanned out to whichever surface(s)
  // are actually tuned to that channel rather than to a single global panel.
  broadcast: (msg) => {
    // Display Mode `log` — the broadcast IS the log line. Before this, a viewer on
    // that rung got nothing: the early return below drops every line when no TV
    // view is open, and at that rung no panel opens. Television was the one system
    // with no written form at all.
    if (msg.toLog) {
      // A broadcast line is text plus [b]-style markup, the same as the set reads
      // it (tv.js renders it through renderMarkup). Player text reaches air: a
      // pirate crawl, the emergency ticker, a room caught on a live camera. So the
      // log escapes it too. Only an SVG title card goes in as markup, as on the
      // set, and those are authored in the dev panel.
      appendHtml(msg.style === 'svg' ? msg.message : renderMarkup(msg.message), 'broadcast');
      return;
    }
    const views = tvViewsForChannel(msg.channel);
    if (!views.length) return;
    if (msg.style === 'off_air') {
      for (const v of views) v.showOffAir(msg.offlineGraphicContent || null, msg.offlineGraphicType || 'ascii');
      return;
    }
    for (const v of views) {
      v.showOnAir();
      if (msg.style === 'ticker') v.updateTicker(msg.message);
      else {
        // catchUp = the beat that was ALREADY on air when you tuned in, replayed so
        // the screen isn't blank until the next one. Show it, don't narrate it —
        // its read-aloud is part-way through airing to everyone else. It's passed
        // through so the panel knows never to hold it back for the voice either.
        // How the line is to be said, when the broadcast says: excite, lex, voice.
        // `crowd`: a studio-audience beat, which the set plays as a laugh or applause.
        // Not on catch-up: that reaction already happened.
        const crowd = msg.crowd && !msg.catchUp;
        // `cue`: stage direction (a crowd beat, a fade), never read out
        const cue = msg.cue || msg.crowd;
        // `sex`: a man or a woman, so the voice is theirs and not a coin flip on the name
        // `vo`: a voice-over, which the 3-D picture reads out and captions though nobody on the set says it
        const dl = (msg.excite || msg.mood || msg.lex || msg.voice || msg.speaker || msg.sex || msg.vo || crowd || cue)
          ? { ...(crowd ? { crowd: true } : {}), ...(cue ? { cue: true } : {}), ...(msg.vo ? { vo: true } : {}), ...(msg.excite ? { excite: msg.excite } : {}), ...(msg.mood ? { mood: msg.mood, ...(msg.moodI != null ? { moodI: msg.moodI } : {}) } : {}), ...(msg.lex ? { lex: msg.lex } : {}), ...(msg.voice ? { voice: msg.voice } : {}), ...(msg.speaker ? { speaker: msg.speaker } : {}), ...(msg.sex ? { sex: msg.sex } : {}) }
          : undefined;
        v.appendMessage(msg.message, msg.style, msg.duration, msg.hasGameday, msg.catchUp, dl);
        if (!msg.catchUp) v.speak(msg.message, msg.style, msg.duration, dl);
      }
      if (msg.programName !== undefined) v.setProgramName(msg.programName);
    }
  },
  broadcast_ambient: (msg) => {
    // ⚠ PLAIN TEXT: a line can carry the show's markup (a verb-teach action-link round a word), and appendMsg writes
    // text, so the tags showed in the log. Parsed with DOMParser, which runs no script and loads nothing.
    if (msg.speechText) {
      const said = /</.test(msg.speechText) ? (new DOMParser().parseFromString(String(msg.speechText), 'text/html').body.textContent || '') : msg.speechText;
      appendMsg(`[TV] "${said}"`, 'broadcast-ambient');
    }
  },
  // `dest: 'tablet'` is the portable tuner answering — it feeds the Tablet TV app's
  // viewport instead of popping the standalone CRT set open over the game.
  tv_panel: (msg) => {
    if (msg.dest === 'tablet') { openTabletTvPanel(msg); return; }
    openTvPanel(msg);
  },
  tv_off:   ()    => { if (isTvOpen()) shutdownTvPanel(); },
  // the city's holiday dressing on or off (plugins/admin/festive.js); GLASS reads it each frame
  festive:  (msg) => setFestive(msg.on),
  // photo mode's greeting card words, from the region's photo_card content (plugins/admin/festive.js)
  photo_card: (msg) => setPhotoCard(msg.card),
  tv_overlay: (msg) => {
    for (const v of tvViewsForChannel(msg.channelId)) v.applyOverlay(msg.overlay);
  },
  // The tape deck absorbed into the wall set. Panel-only: the tablet TV app has no
  // furniture under it, so the server never sends this for the tablet surface.
  tv_deck: (msg) => { renderTvDeck(msg); },
  tv_schedule: (msg) => { for (const v of tvOpenViews()) v.renderSchedule(msg); },
  tv_standings: (msg) => { for (const v of tvOpenViews()) v.renderStandings(msg); },
  // A league's club identities (crests, kits), asked for once when a payload names a
  // revision this client hasn't got.
  tv_clubs: (msg) => { receiveClubs(msg); },
  tv_venue: (msg) => { receiveVenue(msg); },
  // The set and the people for a text show on the TV's 3-D button (tv-stage.js).
  tv_stage: (msg) => { primeStage(msg); for (const v of tvViewsForChannel(msg.channel)) v.applyStage?.(msg); },
  system: (msg) => { appendHtml(msg.message, 'system'); },
  ambient: (msg) => { appendHtml(msg.message, 'ambient'); heard(msg.message, true); },
  // Cosmetic nudge: ripple a room-pane link so the player sees where to click.
  point_at: (msg) => { pointAtRoomTarget(msg.action, msg.target); },
  // Sticky version of the above: the object the tutorial is steering you toward
  // shimmers until the server says it's done with it (messaging.js beaconOn/Off).
  beacon: (msg) => { if (msg.clear) clearRoomBeacons(); else setRoomBeacon(msg.action, msg.target, !!msg.on); },
  // Onboarding (prologue plugin): ask a first-time player whether they've played
  // a text game before, and — if not — walk them round the interface.
  // The cold open, before anything else the prologue has to say. The server is
  // deliberately holding the arrival prose and the tour offer until we echo back
  // `introdone` — on the last beat OR on a skip, whichever comes first.
  // `msg.skyline` is Coldwater's real building tiles (see coldwaterSkyline in
  // plugins/prologue/index.js) — the closing flythrough is the actual city. An
  // old server that doesn't send it falls back to a procedural block grid.
  // `msg.mode === 'log'` is the bottom rung of Display Mode: same beats, same
  // music, no picture — the server decides, because it owns the rung.
  intro_cinematic: (msg) => { playIntroCinematic(() => sendCmdSilent('introdone'), msg?.skyline, msg?.shore, { mode: msg?.mode }); },
  // `skipintro` (local servers only): the cold open goes at once, if it's up
  intro_abort: () => { abortIntroCinematic(); },
  // Whether the player owns a tablet at all. Only the prologue ever says no — its
  // corridor has no device in it, and the clone vat on the far side issues one.
  tablet_access: (msg) => { setTabletAccess(msg?.has !== false); },
  // …and the moment it's issued: a chip in the smart bar that animates for attention,
  // opens the tablet and its walkthrough when tapped, and gives up after 25s.
  tablet_offer: () => { showTabletOffer(); },
  tour_offer: () => { offerInterfaceTour(); },
  tour_start: () => { startInterfaceTour(); },
  // `tutorial tablet`. The tour needs the device actually on screen, so if it
  // isn't we open it first and let the shell finish booting — startTabletTour
  // returns false rather than spotlighting nothing, and we try again once the
  // CRT ceremony is over. Gives up after that instead of polling forever.
  tour_tablet: () => {
    if (startTabletTour()) return;
    sendCmdSilent('tablet');
    setTimeout(() => startTabletTour(), 2200);
  },
  // The prologue's arrival monologue has finished landing in the log — safe now to
  // run whatever the interface tour's last step handed off (opening the tablet).
  // See tour.js armTourHandoff/consumeTourHandoff for why this is a server signal
  // and not a client-guessed delay: the monologue's length is scripted server-side
  // and can change without this file knowing.
  tutorial_prose_done: () => { consumeTourHandoff(); },
  sleep: (msg) => { appendHtml(msg.message, 'system'); setSleepBar(true, false); },

  // Authoritative sleep state, stamped on every command reply by the server (and
  // pushed when a dreamscape opens). The bar is driven from here ONLY — no client
  // guessing about whether a given message means you woke up.
  sleep_state: (msg) => setSleepBar(!!msg.sleeping, !!msg.dreaming),

  // A dream, mid-sleep. The blur exists so the room you dozed off in isn't
  // readable behind your eyelids — but the dream IS the thing you're meant to
  // read, so it surfaces the log while it lands and lets it sink back after.
  sleep_dream: (msg) => {
    appendHtml(`<span class="dream-line">${msg.message}</span>`, 'system');
    document.body.classList.add('dreaming-line');
    clearTimeout(_dreamClearTimer);
    _dreamClearTimer = setTimeout(() => document.body.classList.remove('dreaming-line'), 14000);
  },
  rent:         (msg) => { appendHtml(msg.message, 'help'); },
  unrent:       (msg) => { appendHtml(msg.message, 'help'); },
  lock:         (msg) => { appendMsg(msg.message, 'system'); },
  unlock:       (msg) => { appendMsg(msg.message, 'system'); },
  upgrade:      (msg) => { appendMsg(msg.message, 'system'); },
  pick_success: (msg) => { appendMsg(msg.message, 'system'); },
  pick_fail:    (msg) => { appendMsg(msg.message, 'system'); },

  sleep_tick: (msg) => {
    appendMsg(msg.message, 'system');
    if (state.player && msg.player_update) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
  },

  sleep_end: (msg) => {
    appendMsg(msg.message, 'system');
    setSleepBar(false, false);
    if (state.player && msg.player_update) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
  },

  zone_event: (() => {
    return (msg) => {
      // A refresh-only event (no message) just re-looks the room — don't print a blank line.
      if (msg.message) appendHtml(msg.message, 'zone-event');
      heard(msg.message, true);
      // Grid power cut: the server tags the cutout line with class="power-out".
      // Arm the flicker + pop and refresh brightness now, don't wait for the look debounce.
      if (msg.message && msg.message.includes('power-out')) { signalPowerOut(); refreshZoneVisibility(); }
      if (msg.refresh) requestRelook(800);
    };
  })(),
  // Aircraft overhead: a transient banner pinned to the top of the room pane (auto-fades),
  // not a scrollback line. Server rate-limits these per zone, so they don't accumulate.
  // A `cue` is a sound the line comes with: the Drake's quack reaches the people under it as a noise,
  // not only as a sentence. Loaded on demand so the engine-audio module stays out of the boot path.
  sky: (msg) => { showSkyBanner(msg.message); if (msg.cue) import('./panels/engine-audio.js').then((m) => m.gearFx(msg.cue)).catch(() => {}); },
  // A new accolade logged against you. Corner stack, never scrollback — the
  // banner is the whole payoff of a system that is otherwise entirely private.
  accolade_unlocked: (msg) => { showAccoladeUnlock(msg); },
  emote: (msg) => {
    const el = appendHtml(msg.message, 'emote');
    freelookSaid(msg.message);
    // `butcherMs` also closes the loot panel (you're carving the corpse it was
    // showing); `progressMs` is the generic countdown any timed activity can
    // ask for — crafting uses it, and combat already sends it on its own type.
    if (msg.butcherMs) { closeLootPanel(); attachInlineProgress(el, msg.butcherMs); }
    else if (msg.progressMs && el) attachInlineProgress(el, msg.progressMs);
  },
  say: (msg) => {
    appendMsg(msg.message, 'say');
    // another player's line gets a voice and a bubble (or a subtitle), as an NPC's does; your own echo is skipped
    const t = String(msg.message || '');
    if (!/^You /.test(t)) heard(`<span class="speech-line"${/^[a-z]+$/.test(msg.sex || '') ? ` data-sex="${msg.sex}"` : ''}>${t.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</span>`);
    // your own: over your head in third person, a subtitle in first (npc-bubbles.js selfSaid)
    else {
      const mine = /^You (\w+)(?: to [^,"]+)?, "([\s\S]*)"$/.exec(t.trim());
      if (mine) (bubbleMod ??= import('./panels/npc-bubbles.js').catch((e) => { bubbleMod = null; throw e; })).then((m) => m.selfSaid(mine[2], state.player?.displayRung, state.player?.name, mine[1], state.player?.biological_sex)).catch(() => {});
    }
  },
  // A player-authored /me. Its own type (not `emote`) purely so it can be tinted
  // apart — the server sends nothing else different about it. Rendered as TEXT,
  // never HTML: this is the one emote line whose words come from a player.
  emote_custom: (msg) => { appendMsg(msg.message, 'emote-me'); },

  inventory: (msg) => {
    updateInventoryCache(msg.items || [], msg.weight, msg.capacity);
    // A silent macro-driven refresh updates the cache only; a real `inventory`
    // (typed, or the quick-cmd) opens the tablet Gear app on its Inventory tab.
    if (!consumeSilentInventory()) import('./panels/tablet-os.js').then(m => m.openTabletToInventory());
  },

  gear: () => {
    // The gear payload carries only the equippable subset, not the full carried list,
    // so it must NOT feed the shared inventory cache (that's the `inventory` payload's
    // job — it backs smartbar has/lacks). Just open the tablet Gear loadout.
    import('./panels/tablet-os.js').then(m => m.openTabletToLoadout());
  },

  container_view: (msg) => {
    if (msg.mainMsg) appendHtml(msg.mainMsg, 'help');
    // A `pullid` fired from the workspace's own "out" or "take" button answers
    // with a container view, which is right when you typed it at a cupboard and
    // wrong when the panel that sent it is already showing you that cupboard.
    // The claim is counted and consumed, so an `open fridge` the player actually
    // typed still opens the fridge.
    if (workspaceClaimsContainerView()) return;
    openContainerPanel(msg);
  },

  // A wardrobe is a container that answers with its own view. Refresh rather
  // than re-open when the panel is already up, so a hang/take/save doesn't wipe
  // the look the player is composing on the doll.
  wardrobe_view: (msg) => {
    if (msg.mainMsg) appendHtml(msg.mainMsg, 'help');
    // Refresh only a panel that's actually up: an id left behind by a panel shut some other way
    // used to swallow every later open, so the wardrobe never came up again.
    const up = document.getElementById('wardrobe-panel')?.classList.contains('active');
    // On foot in GLASS a wardrobe opens the Pack on what you can wear (freelook-view.js freelookWardrobe)
    if (!up && freelookWardrobe(msg)) return;
    if (up && getActiveWardrobeId()) refreshWardrobePanel(msg);
    else openWardrobePanel(msg);
  },

  // The Preparation Workspace. Refresh rather than re-open when it's already
  // up, so the panel doesn't flicker on every self-issued `workspace`.
  workspace_view: (msg) => {
    if (msg.mainMsg) appendHtml(msg.mainMsg, 'help');
    // A chem lab's bench, in the Room Stage or a room walked in GLASS on the visual rung: the bench comes up in 3D at
    // the room's own lab (chem-stage.js openChemBench, which either answers as its host), or the HUD when there's no lab
    // out in this room
    if (msg.provider === 'chembench' && freelookInside() && state.player?.displayRung !== 'textgames' && state.player?.displayRung !== 'log' && typeof WebGL2RenderingContext !== 'undefined') {
      if (isWorkspaceOpen()) closeWorkspacePanel();
      openChemBenchOr(msg, () => { if (isWorkspaceOpen()) refreshWorkspacePanel(msg); else openWorkspacePanel(msg); });
      return;
    }
    // The kitchen's 3-D rung, when the server offers it ('visual' only) and the player hasn't
    // asked for the list this session. It falls back to the HUD itself if WebGL2 won't start.
    if (wantsKitchenStage(msg)) {
      if (isWorkspaceOpen()) closeWorkspacePanel();
      openKitchenStage(msg);
      return;
    }
    if (isKitchenStageActive()) closeKitchenStage({ quiet: true });
    if (isWorkspaceOpen()) refreshWorkspacePanel(msg);
    else openWorkspacePanel(msg);
  },
  // The city net (plugins/citynet): a computer's screen over the room pane. Fetched the first time
  // somebody sits at one. The log rung reads the screen as text instead.
  net_screen: (msg) => {
    if (msg.mainMsg) appendMsg(msg.mainMsg, 'help');
    if (state.player?.displayRung === 'log') {
      if (!msg.closed) appendPre((msg.lines || []).join('\n'));
      return;
    }
    import('./panels/citynet.js').then(m => m.openNet(msg)).catch(e => console.error('[citynet]', e));
  },
  // A cook reached a new beat (plugins/cooking/stage.js): the open Stage re-asks for its view.
  kitchen_beat: () => kitchenBeat(),
  kitchen_taste: (msg) => kitchenTaste(msg),
  // `chop` with the Stage open: the cut is played on its board, and the board reports with chopresolve.
  knife_game: (msg) => kitchenKnife(msg),
  // The pan at the pass: lay it out, then the Stage sends dressresolve and the plate command.
  plating_game: (msg) => kitchenDress(msg),
  // What the kitchen can have delivered: the Stage's stock-up screen.
  kitchen_stock: (msg) => kitchenStock(msg),

  loot_view: (msg) => {
    if (msg.mainMsg) appendHtml(msg.mainMsg, 'help');
    openLootPanel(msg);
    // Looting a body puts its gear in your pack — the loot panel redraws itself, but
    // the Kit app behind it was left a corpse out of date.
    refreshTabletGearIfOpen();
  },

  container_error: (msg) => {
    if (getActiveWardrobeId()) showWardrobeNotify(msg.message);
    else showContainerNotify(msg.message);
  },

  stow: (msg) => {
    appendHtml(msg.message, 'help');
    const cid = getActiveContainerId() || getActiveWardrobeId();
    if (cid) sendCmdSilent(`opencontainer ${cid}`);
    else refreshTabletGearIfOpen();
  },

  pull: (msg) => {
    appendHtml(msg.message, 'help');
    const cid = getActiveContainerId() || getActiveWardrobeId();
    if (cid) sendCmdSilent(`opencontainer ${cid}`);
    else refreshTabletGearIfOpen();
  },

  stats: (msg) => {
    // At the bottom Display Mode rung the sheet is WRITTEN rather than opened.
    // `stats` used to have no log presence whatsoever, so the command silently
    // did nothing there — see the note in cmdStats.
    if (msg.render === 'log') { appendHtml(msg.message, 'help'); if (msg.player) updateVitals(msg.player); return; }
    renderStatsPanel(msg.stats);
    document.getElementById('stats-panel').classList.add('active');
    if (msg.player) updateVitals(msg.player);
  },

  skills: (msg) => {
    renderSkillsPanel(msg);
    document.getElementById('skills-panel').classList.add('active');
  },

  // a flat's control panel (plugins/envcontrol): the answer to every one of its verbs carries its
  // state, and the screen (panels/envctl.js) loads the first time one asks it to open
  envctl: (msg) => {
    if (msg.message) appendMsg(msg.message, 'system');
    if (msg.open || msg.close || envctlLoaded) { envctlLoaded = true; import('./panels/envctl.js').then((m) => m.onEnvctl(msg)).catch((e) => console.error('[envctl]', e)); }
  },
  panel_data: (msg) => onPanelData(msg),
  panel_feed: (msg) => onPanelFeed(msg),
  panel_catalog: (msg) => onPanelCatalog(msg),
  who: (msg) => { appendHtml(msg.message, 'help'); },
  help: (msg) => { appendHtml(msg.message, 'help'); },
  examine: (msg) => { if (consumeExamineLogSuppression()) return; appendHtml(msg.message, 'help'); },
  // `take` adds the row and `drop` below already refreshes — the pair have to agree, or
  // the Kit app grows items it can never be seen losing.
  take: (msg) => { appendHtml(msg.message, 'help'); sendCmdSilent('look'); refreshTabletGearIfOpen(); },
  drop: (msg) => {
    appendHtml(msg.message, 'help');
    sendCmdSilent('look');
    refreshTabletGearIfOpen();
  },
  action: (msg) => {
    appendHtml(msg.message, 'help');
    if (msg.triggerLook) sendCmdSilent('look');
  },
  balance: (msg) => { appendHtml(msg.message, 'help'); },
  recipes: (msg) => {
    renderRecipesPanel(msg.recipes || []);
    document.getElementById('recipes-panel').classList.add('active');
  },
  mutations: (msg) => { appendHtml(msg.message, 'help'); },
  ideologies: (msg) => { appendHtml(msg.message, 'help'); },
  shop: (msg) => { appendHtml(msg.message, 'help'); },

  // Architect Tablet OS — one shared shell for Quests/Skills/Bank/Weather/
  // Vehicles/Properties/Settings (+ a pass-through tile to Corporation below).
  // One inbound message, two possible surfaces. The accessible tablet is a real
  // dialog rendered from the SAME payload rather than a parallel feature — so
  // every app that works in one works in the other, and a new app needs nothing
  // written here. See client/game/js/panels/tablet-a11y.js.
  tablet_panel: (msg) => { isA11yTablet() ? renderA11yTablet(msg) : openTabletPanel(msg); },
  // An app handed off to another UI (e.g. quests-app.js "Turn In" opening the
  // turn-in NPC's dialogue) — close the shell instead of re-rendering it.
  tablet_close: () => { closeTabletPanel(); closeA11yTablet(); },
  // The generic pick-one-of-N dialog (docs/audits/log-vs-dialog-audit.md).
  list_dialog: (msg) => { openListDialog(msg); },
  list_dialog_close: () => { closeListDialog(); },
  // Voidwalk staging (voidwalking) — the pre-crossing muster overlay.
  voidwalk_staging: (msg) => { openVoidwalkStaging(msg); },
  // A live line in the muster's private party comms — append without rebuilding
  // the overlay (keeps a half-typed message + scroll intact).
  voidwalk_staging_chat: (msg) => { appendVoidwalkChat(msg.line); },
  // A quest changed state server-side (objective ticked / completed / turned in) —
  // live-refresh the Tablet OS Quests app if it's open on that app (no-op otherwise).
  quest_update: () => { tabletQuestUpdate(); },
  // Every spend and refused spend, from adjustCredits: a chip floats off the
  // credits counter, so a purchase always shows what it cost or why it didn't go.
  credits_delta: (msg) => {
    if (msg.credits != null && state.player) { state.player.credits = msg.credits; updateVitals(state.player); }
    floatCredits(msg);
  },
  // A structured beat for a quest's per-quest action log in the Tablet (start /
  // arrive / emote / objective / complete, tagged with quest_id). Bucketed by
  // quest and rendered on that quest's detail screen.
  quest_log: (msg) => { noteQuestLog(msg); },
  // Timed tile-task state (begin / finished / interrupted) — rendered with a
  // standout style so the 15s work window's start/end is obvious in the log.
  quest_task: (msg) => { appendHtml(msg.message, 'quest-task'); },

  // Corps (org) command results. Most just render text; the ones that move the
  // player's own credits also refresh the vitals HUD.
  corp_console:       (msg) => { openCorpConsole(msg); },
  corp_console_patch: (msg) => { updateCorpConsole(msg); },
  corp_map:           (msg) => { openCorpMap(msg); },
  corp_territory:     (msg) => { appendHtml(msg.message, 'help'); },
  corp_invest:        (msg) => { appendHtml(msg.message, 'help'); },
  corp_info:        (msg) => { appendHtml(msg.message, 'help'); },
  corp_roster:      (msg) => { appendHtml(msg.message, 'help'); },
  corp_invite:      (msg) => { appendHtml(msg.message, 'help'); },
  corp_joined:      (msg) => { appendHtml(msg.message, 'help'); },
  corp_left:        (msg) => { appendHtml(msg.message, 'help'); },
  corp_kick:        (msg) => { appendHtml(msg.message, 'help'); },
  corp_edit:        (msg) => { appendHtml(msg.message, 'help'); },
  corp_rank_update: (msg) => { appendHtml(msg.message, 'help'); },
  corp_hq_claim:    (msg) => { appendHtml(msg.message, 'help'); },
  corp_founded:     (msg) => { appendHtml(msg.message, 'help'); if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); } },
  corp_contribute:  (msg) => { appendHtml(msg.message, 'help'); if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); } },
  corp_withdraw:    (msg) => { appendHtml(msg.message, 'help'); if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); } },
  corp_disband:     (msg) => { appendHtml(msg.message, 'help'); removeCorpChannels(); if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); } },

  // The city map is the tablet Map app now — the standalone popup is retired. The
  // typed `map` command (server still returns a type:'map' payload) just opens the
  // tablet there; the minimap double-click routes through the same opener.
  map: () => { openTabletToMap(); },

  equip: (msg) => {
    // Desktop inventory/gear popups are retired. If the tablet Gear app is open,
    // refresh it so the change shows on the paperdoll; otherwise print the feedback.
    if (!refreshTabletGearIfOpen()) appendHtml(msg.message, 'help');
    refreshWeaponChip();
    freelookPackDirty();   // your own body in 3D wears it now (the starter bag's Equip comes this way)
  },

  // The server's canonical "your inventory changed" ping (emitted on
  // `inventory.changed`). No payload — the Kit app refetches itself, and only if it's
  // open, so this is free when the tablet is closed.
  inventory_dirty: () => { refreshTabletGearIfOpen(); refreshWeaponChip(); freelookPackDirty(); },

  use: (msg) => {
    appendHtml(msg.message, 'loot');
    freelookSaid(msg.message);   // (a hopper poured at a hangar's display answers with one of these)
    if (msg.player_update) updateVitals(msg.player_update);
    // Eating, drinking, mixing, filling, reloading, unpacking — every one of these
    // comes back as `use` and every one of them consumes or transforms a row. The
    // Kit app was left showing the ration you just ate. Not covered by the
    // `inventory_dirty` ping above because the consumption paths mutate directly and
    // don't emit; refreshing here is the belt to that braces.
    refreshTabletGearIfOpen();
  },

  dialogue: (msg) => { openDialogue(msg); },
  // An answer to a line typed in the dialogue panel's box (plugins/parley).
  parley_line: (msg) => { showParleyLine(msg); },
  dialogue_shop: (msg) => { openShop(msg); },

  dialogue_end: (msg) => {
    closeDialogue();
    // END_CONVERSATION carries no message of its own (engine/graph.js), and an
    // empty one is a blank line in the log — which on the bottom Display Mode
    // rung, where the log is the whole game, a screen reader reads as nothing at
    // all happening.
    // Server-authored HTML (a parting `.speech-line`), so render it rather than escape it.
    if (msg.message) appendHtml(msg.message, 'system');
  },

  status_tick: (msg) => {
    // Status messages (drug phases, withdrawal, effects) are server-authored and
    // carry HTML spans (msg-system, withdrawal-warning, …) — render, don't escape.
    for (const m of msg.messages) appendHtml(m, 'combat-incoming');
  },

  run_state: (msg) => {
    if (msg.message) appendMsg(msg.message, 'system');
    setRunState(msg.running);
  },

  resource_tick: (msg) => {
    for (const m of msg.messages) appendHtml(m, 'system');
    if (msg.player_update && state.player) {
      Object.assign(state.player, msg.player_update);
      updateVitals(state.player);
    }
  },

  player_update: (msg) => {
    if (state.player) { Object.assign(state.player, msg); updateVitals(state.player); }
    if (msg.mis_enabled !== undefined) {
      document.dispatchEvent(new CustomEvent('mis_state_update', { detail: { enabled: msg.mis_enabled, server_disabled: !!msg.mis_server_disabled } }));
    }
  },

  error: (msg) => {
    // a 'room' the server turned down: its veil comes down with the reason
    dropPreVeil('room-stage');
    if (msg.message === 'Session lost. Refresh and reconnect.') {
      appendMsg('Session lost: reconnecting...', 'system');
      attemptAutoReauth();
      return;
    }
    // The server dropped a command for exceeding its rate limit — a macro loop
    // outran the throttle. Abort running macros so the loop stops rather than
    // keep firing commands the server will only keep rejecting.
    if (msg.code === 'rate_limit') abortMacros();
    // A `leave` issued from the poker bar when the server has no table for us:
    // the pane is stale, so drop it and re-show the room instead of the error.
    if (msg.closePoker) { sendCmdSilent('look'); return; }
    // a closed shop's lock that turned you away (commerce's doorRefusedHook): its hours card, and its lock to look at
    if (msg.door_refused) {
      showDoorSign(msg.door_refused);
    }
    // A whisper we already echoed optimistically was rejected — pull it back out.
    if (msg.whisperFailed) rollbackSelfEcho(msg.whisperFailed);
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    // Many server errors carry a dim hint span or an escaped &lt;placeholder&gt;
    // without setting html, and showed the raw markup. Real tags or entities
    // mean HTML; a bare "<item>" in a usage line doesn't match and stays text.
    const markup = typeof msg.message === 'string'
      && /<\/?(?:span|b|i|em|strong|br|div|code)\b[^>]*>|&(?:lt|gt|amp|quot|#\d+);/.test(msg.message);
    if (msg.html || markup) appendHtml(msg.message, 'error'); else appendMsg(msg.message, 'error');
    freelookSaid(msg.message);   // a job turned down at a hangar's display says why on it
    // A blocked auto-walk step (locked door, encumbrance, water — anything the
    // move gates veto) comes back as an error. Route AROUND the blocked tile and
    // resume rather than hammer the wall; only dead-stop when there's no way past.
    if (isAutoWalking()) autoWalkBlocked('Auto-walk stopped: the way ahead is blocked.');
    if (document.getElementById('recipes-panel').classList.contains('active')) sendCmdSilent('recipes');
  },

  craft: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    if (document.getElementById('recipes-panel').classList.contains('active')) sendCmdSilent('recipes');
  },

  // Server-directed request to open a client UI (dialogue "Open Bank/Storage/
  // Crafting" Actions). Known panels run their own command; otherwise note it.
  open_ui: (msg) => {
    closeDialogue();
    const cmd = { bank: 'balance', crafting: 'recipes' }[msg.ui];
    if (cmd) sendCmd(cmd);
    else appendMsg(`(${msg.ui} interface requested)`, 'system');
  },

  // Both sides of a counter move an item between you and the vendor, so the Kit app has
  // to follow. Same reason as `use` above: commerce writes player_inventory directly
  // rather than through the emitting helpers.
  buy: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    refreshTabletGearIfOpen();
  },

  sell: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    refreshTabletGearIfOpen();
  },

  deposit: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    if (msg.atm_cash_stock != null) updateAtmPanel({ cashStock: msg.atm_cash_stock, allowance: msg.atm_allowance, ...msg.player_update });
  },

  withdraw: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    if (msg.atm_cash_stock != null) updateAtmPanel({ cashStock: msg.atm_cash_stock, allowance: msg.atm_allowance, ...msg.player_update });
  },

  jack: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.atm_maintenance != null) updateAtmPanel({ maintenanceUnlocked: msg.atm_maintenance });
  },

  drain: (msg) => {
    appendHtml(msg.message, 'loot');
    playAtmDrainSfx();
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    if (msg.atm_maintenance != null) updateAtmPanel({ maintenanceUnlocked: msg.atm_maintenance });
    if (msg.atm_cash_stock != null) updateAtmPanel({ cashStock: msg.atm_cash_stock, ...msg.player_update });
  },

  steal: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
  },

  raise: (msg) => {
    appendHtml(msg.message, 'help');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
  },

  loot: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.closeLoot) { closeLootPanel(); sendCmdSilent('look'); }
  },
  mutation_gained: (msg) => { appendHtml(msg.message, 'combat-incoming'); },

  kicked: (msg) => {
    appendMsg(msg.message, 'error');
    closeConnection();
  },

  'environment.clockTick': (msg) => { updateEnvironmentHUD(msg); },
  'environment.zoneTempTick': (msg) => { updateZoneTempHUD(msg.tempC, msg); },
  'environment.sync': (msg) => { updateEnvironmentHUD(msg); updateForecast(msg.forecast); },
  'environment.daily': (msg) => { updateEnvironmentHUD(msg); updateForecast(msg.forecast); },
  'environment.weatherOverride': (msg) => { updateEnvironmentHUD(msg); },
  'weather_event': (msg) => { setWeatherEventFx(msg.eventType, msg.phase); setRainbowSky(msg.eventType, msg.phase); },
  // The page-wide flash is for the text and room views. A 3D view draws the strike itself, where it fell.
  'lightning': () => { if (!isWeatherFxSuppressed()) triggerLightningFlash(); },
  'lightning_strike': (msg) => { noteStrike(msg); if (!thunderClaimed()) thunderFor(msg); },

  output: (msg) => {
    // A GPS auto-walk that hit a numbered exit picker answers it itself (matching
    // its known target zone) — swallow the picker text rather than spam the log.
    if (msg.movePicker && resolveAutoWalkPicker(msg.movePicker)) return;
    // A reply may name a cue from the SFX catalog to sound with it (plugins/graffiti's tag
    // signature), at full gain as the minigames play the catalog, so it's the same sound either way.
    if (msg.cue) { try { const def = window.SFXCatalog?.get(msg.cue); if (def) window.AudioEngine?.playSfx(def); } catch { /* no audio */ } }
    // paneFallback: a log copy of something the room pane already shows. Only
    // worth printing when the pane isn't on screen (collapsed mobile).
    if (msg.paneFallback && isAreaPaneVisible()) return;
    // The Kitchen Stage shows what the server says in its own caption, not the log.
    if (isKitchenStageActive() && kitchenSays(msg.message)) return;
    appendHtml(msg.message, 'help');
    heard(msg.message); freelookSaid(msg.message);
    // your own yell comes back as output, not `say`: voiced and bubbled as your say is
    const yelled = /^<span class="speech-line">You (yell), "([\s\S]*)"<\/span>$/.exec(String(msg.message || '').trim());
    if (yelled) (bubbleMod ??= import('./panels/npc-bubbles.js').catch((e) => { bubbleMod = null; throw e; })).then((m) => m.selfSaid(new DOMParser().parseFromString(yelled[2], 'text/html').body.textContent, state.player?.displayRung, state.player?.name, yelled[1], state.player?.biological_sex)).catch(() => {});
    // a tip taken: its notes thrown at her, in the Room Stage or a room walked in GLASS (gl/room-tips.js)
    if (msg.tip_bills) { window.dispatchEvent(new CustomEvent('room:tip', { detail: msg.tip_bills })); }
  },
  // The lift has come to rest with its doors open on a floor. Nothing to show — the
  // rider already got the chime, the panel and the prose. This is purely so an
  // auto-walk riding the car knows the moment to step out.
  elevator_doors: (msg) => { notifyElevatorDoors(msg); },
  // a lift you're in has started to move: the car you're walking in GLASS seals its doors for it (freelook-view.js freelookRide)
  elevator_ride: (msg) => { freelookRide(msg); notifyElevatorRide(msg); },
  // where a lift of this building is and whether its doors stand open (plugins/elevator car.js): the doors, the figure
  // over them and the car itself are drawn from it
  lift_state: (msg) => { freelookLift(msg); },
  // the lift you stepped at isn't there: its button's pressed, and you're stepped in when it comes
  elevator_wait: (msg) => { freelookLiftWait(msg); notifyElevatorWait(msg); },

  gps_route: (msg) => {
    // A background quest re-plot (routeToObjective/routeToTurnIn: continueOnArrival,
    // no prompt, no autostart) must not hijack a manual `gps` walk already in progress.
    // Replacing the route mid-walk would sail the player past their chosen one-shot
    // destination toward the quest objective — and, being a "continuing" leg, never
    // stop. Let the manual walk reach its target; the quest route re-plots on the next
    // quest event, by which point the player is standing still.
    const questReplot = msg.continueOnArrival === true && !msg.promptAutoWalk && !msg.autostart;
    if (questReplot && isManualAutoWalkInProgress()) return;
    if (msg.path) setGpsRoute(msg.path, msg.dirs);
    // Whether arriving should keep auto-walk armed for a following leg. Only routes
    // that declare it change the setting — an in-progress reroute omits it, so a quest
    // walk stays "continuing" across an off-course re-plot.
    if ('continueOnArrival' in msg) setAutoWalkPersist(msg.continueOnArrival);
    // A manual `gps` plot asks whether to auto-walk now (unless one's already in
    // flight, where resumeAuto quietly re-routes the walk in progress). In-progress
    // reroutes carry an empty message and promptAutoWalk:false — they just re-arm.
    if (msg.promptAutoWalk && !isAutoWalking()) {
      // Clickable, not just typeable. These are data-client-cmd links, answered
      // inside handleClientCommand and never sent to the server — see the note
      // in main.js's handleActionLinkClick. The typed y/n route still works and
      // is still advertised, because the whole point of a MUD is that you can
      // type it.
      const group = `autowalk-${Date.now()}`;
      appendHtml(`${msg.message} Auto-walk there now? `
        + `<span class="action-link prompt-link" data-client-cmd="y" data-client-group="${group}">Yes</span> `
        + `<span class="action-link prompt-link prompt-link-ghost" data-client-cmd="n" data-client-group="${group}">No</span> `
        + `<span class="hint">(or type y / n)</span>`, 'help');
      armAutoWalkPrompt();
      return;
    }
    if (msg.message) appendHtml(msg.message, 'help');
    if (msg.autostart) startAutoWalk(); else if (msg.resumeAuto) resumeAutoWalkIfArmed();
  },

  // `.debug` reveal — state lives only in localStorage. debug_toggle flips it;
  // debug_roll lines are always sent by the server but rendered only when on.
  debug_toggle: () => {
    const next = localStorage.getItem('mud_debug') !== '1';
    localStorage.setItem('mud_debug', next ? '1' : '0');
    appendHtml(`<span class="debug-roll">[debug] Roll reveal ${next ? 'ENABLED' : 'disabled'}.</span>`, 'system');
  },
  debug_roll: (msg) => {
    if (localStorage.getItem('mud_debug') === '1') appendHtml(msg.message, 'system');
  },
  // AMP cassette unlocks: full set at login, single new track on insert. These
  // only update the (possibly open) music panel's library — the insert command's
  // own system message carries the player-facing feedback.
  amp_unlocks: (msg) => applyAmpUnlocks(msg.songIds),
  amp_unlock:  (msg) => addAmpUnlock(msg.songId),
  progress: (msg) => { if (msg.done) clearInlineProgress(); },
  confirm: (msg) => { showConfirmDialog(msg); },

  // The SIFT disambiguation picker. `close` is its own message rather than an
  // absence, because a picker that has been answered has to take its dialog with
  // it — see panels/sift-select.js.
  sift_select: (msg) => { if (msg.close) closeSiftPanel(); else openSiftPanel(msg); },
  // Server asks the player to pick a quantity (e.g. dropping part of a stack).
  // Confirming appends the chosen number to the supplied command.
  qty_prompt: (msg) => {
    showAmountDialog(
      { title: msg.confirmLabel || 'Quantity', prompt: msg.prompt, confirmLabel: msg.confirmLabel || 'Confirm', min: 1, value: msg.max },
      (n) => sendCmd(`${msg.command} ${n}`, `${msg.command} ${n}`),
    );
  },
  arrest_notice: (msg) => { showArrestNotice(msg); },
  apprehend_prompt: (msg) => { openApprehendPrompt(msg); },
  // a WARDEN plate camera's alarm (plugins/patrol): the pole near you locks on and strobes (panels/warden-alarms.js, drawn by warden-view.js)
  // the street on foot paints in a worker with its own copy of the poles, so it's told too (foot-host.js)
  warden_alarm: (msg) => { wardenAlarm(msg); import('./panels/glass/foot-host.js').then((m) => m.footWardenAlarm(msg)).catch(() => {}); },
  conceal_search: (msg) => { openConcealSearch(msg); },

  // The rattle-can (plugins/graffiti `spray`) — per-letter paint over the shared
  // colour wheel, plus the player's shelf of saved designs. Everything it sends is
  // re-validated server-side; the panel decides nothing.
  spray_editor: (msg) => {
    if (msg.message) appendHtml(msg.message, 'system');
    openSprayCan(msg);
  },
  // The answer to a save or a bin: the whole shelf, never a delta, so the open panel
  // can't drift from the table. Ignored if the can is already shut.
  spray_shelf: (msg) => { updateSprayShelf(msg); },
  // a felt that carries data-p3d is then drawn in 3D over itself; any other felt unmounts it
  poker_update: (msg) => {
    // walking the table's room in GLASS, GLASS is the table (freelook-view.js owPokerTick): it takes only your cards
    if (freelookPokerPane(msg.html)) return;
    // ⚠ AND WHILE GLASS IS COMING UP, OR IS UP AND ABOUT TO TAKE THE ROOM, NOTHING OPENS THE STAGE: the cards wait for
    // whichever takes the room (room_view below). Logging in sat at a table sent this before GLASS had the room, and the
    // `room` below opened the Stage over it.
    if (glassOnLoadPending || isFreelookActive()) { pokerPending = msg.html; return; }
    // where the room can be opened, the felt pane is never hung: GLASS takes the room and the felt's cards once up
    if (document.querySelector('.dpad-room-btn[data-room="available"]')) {
      pokerPending = msg.html;
      if (!pokerOpening) { pokerOpening = true; sendCmdSilent('room'); setTimeout(() => { pokerOpening = false; }, 4000); }
      return;
    }
    setAreaPane(msg.html); mountPoker3D();
  },
  poker_sfx: (msg) => { playPokerSfx(msg.cue); },
  // The generic seated-table pane (chess today). Same treatment as the felt —
  // the server renders it whole and the client just hangs it up. Buttons and
  // squares inside carry .poker-cmd, so main.js's delegated listener drives it
  // with no code of its own.
  // …and chess then upgrades that flat pane in place: mountChess3D reads the
  // board back out of the markup the server just sent and redraws it as a real
  // 3D scene. If it can't (no canvas, a pane that isn't chess), the server's
  // own board is what stays on screen — which is why this runs AFTER, never
  // instead of, setAreaPane.
  // ⚠ IN A ROOM (the Stage, or walked in GLASS), THE ROOM'S OWN BOARD IS THE TABLE: the pane isn't hung, and the men are
  // moved on the table itself (gl/room-chess-play.js); the position comes as room_board
  table_update: (msg) => { if (freelookInside()) return; setAreaPane(msg.html); mountChess3D(); },
  trade_update: (msg) => { updateTrade(msg.html); },
  trade_close: () => { closeTrade(); },
  // The unified 3D hangar-bay app (flight/hangars.js pushHangarBay) — floor +
  // charter/buy-rent/maintenance sub-screens, replacing the old paint modal +
  // fleet carousel.
  // in a hangar's Room Stage the tug's panel is the counter (room-hoist.js); close the Stage for the screen
  // Opened by walking in (`arrived`), it stays out of the way of somebody walking the hangar in GLASS: it mounts in the
  // pane the street view is in, so the view closed and you landed in the text room. `hangar` typed still opens it.
  // ⚠ The view is closed first: torn out by the counter mounting, it said `freelook close`, and the `look` that answers
  // put the room's text over the counter, so it took typing `hangar` twice.
  // ⚠ Where the field has its own screen (`display`: a hangar's, a terminal's, a showroom's) that screen is where all of
  // it is done, and the pane never opens: in its room you're leant in at it (freelook-view.js freelookHangarBay), and
  // from outside you're told where it is. The pane is for a field with none, a browser with no 3-D, and the bench docked
  // on a cockpit.
  hangar_bay_open: (msg) => {
    // (`service` is the bench docked on a cockpit. With the seat already shut, as after a landing the server hadn't got you
    // out of yet, there's nothing to dock it on, and it opened the old pane over the Echelon's deck: 2026-12-29)
    const d = msg.data?.service && !isFlightSimActive() && !isCockpitHudActive() ? { ...msg.data, service: false, select: msg.data.serviceId } : msg.data;
    if (freelookHangarBay(d)) return;
    if (d?.display && !d.service && typeof WebGL2RenderingContext !== 'undefined' && !isHangarBayActive()) {
      if (d.refreshOnly || d.arrived) return;
      // its room, with the 3-D view shut: the view goes up, and you're at the screen once it's there (room_view)
      if (d.display.here) { bayWaits = { d, t: performance.now() }; sendCmdSilent('room world'); }
      else if (d.asked) appendMsg(`Service, sales and hire are at the screen in the ${d.display.name}.`, 'system');
      return;
    }
    if (d?.arrived && isFreelookActive()) return;
    if (!d?.refreshOnly && !d?.service && freelookInside()) closeFreelook();
    openHangarBay(d);
  },
  charter_open: (msg) => { if (msg.message) appendHtml(msg.message, 'system'); openCharterScreen(msg.data); },
  // Fires when the player walks out of a walk-in hangar (server-side zone.entered
  // listener). closeHangarBay() only tears down JS state — it doesn't repaint the
  // pane — so follow up with a silent look now that isHangarBayActive() is false.
  hangar_close: () => { closeHangarBay(); sendCmdSilent('look'); },
  admin_panel: (msg) => { openAdminPanel(msg.commands, msg.role); },

  online_change: (msg) => { refreshOnlinePlayers(msg.players); setOnlinePlayers(msg.players); },
  whisper: (msg) => { receiveWhisper(msg.from || 'Admin', msg.message); },
  whisper_sent: (msg) => { sentWhisper(msg.to, msg.message); },
  channel_msg: (msg) => { receiveChannelMsg(msg.channel, msg.from, msg.message); },

  channel_history: (msg) => { initChannelHistory(msg.history || {}); },
  motd: (msg) => { receiveMOTD(msg); },
  lightview: (msg) => { openLightViewDialog(msg); refreshZoneVisibility(); },
  // On the visual rung a room with a MORPHEX pod walked in GLASS uses the pod's animated menu; the 2D panel is for
  // the text rungs
  morphex_panel: (msg) => {
    const visual = state.player?.displayRung !== 'textgames' && state.player?.displayRung !== 'log';
    // the same pod in a room walked in GLASS (freelook-view.js freelookMorphex)
    if (visual && freelookMorphex()) { closeMorphexPanel(); return; }
    openMorphexPanel(msg.data);
  },
  // Server-side dismissal — the prologue's chargen terminal releases you the
  // moment the attendant accepts your shape, so its reaction isn't delivered to
  // the back of a modal the player is still standing in front of.
  morphex_close: () => { closeMorphexPanel(); selfLookMessage('morphex_close'); },
  // the prologue lets you on to the next void room (plugins/prologue onward): its door opens and the room beyond it is
  // drawn at last (spec.door_until / spec.hidden_until)
  void_onward: (msg) => { if (msg?.key) selfLookMessage(String(msg.key)); },
  atm_panel: (msg) => { openAtmPanel(msg); },
  // The piano. `instrument_note` is somebody ELSE playing — the server excludes
  // the player from their own broadcast, because their client already sounded
  // that note the instant the key went down rather than waiting for a round trip.
  instrument_panel: (msg) => { openPianoPanel(msg); },
  instrument_note: (msg) => { onRoomNote(msg); },
  instrument_close: () => { closePianoPanel(); },
  // A guest making the character permanent (plugins/guest `register`). The
  // password goes straight to the server over the socket and is kept nowhere.
  claim_form: (msg) => {
    if (msg.message) appendMsg(msg.message, 'system');
    let last = {};
    const send = (fields) => { last = fields; sendRaw({ type: 'claim_account', ...fields }); };
    claimRetry = (error) => showClaimDialog({ handle: msg.handle, error, username: last.username, email: last.email }, send);
    showClaimDialog({ handle: msg.handle }, send);
  },
  claim_result: (msg) => {
    if (!msg.ok) { claimRetry?.(msg.error); return; }
    claimRetry = null;
    if (state.player) state.player.role = 'player';
    appendMsg(msg.needsVerification
      ? 'Done. This character is yours to keep. Check your email for a link to verify the address before you next log in.'
      : 'Done. This character is yours to keep. Log in with that username and password from now on.', 'system');
  },

  // The answer to the header's ⚑ report (plugins/feedback).
  feedback_ok: (msg) => { onFeedbackOk(msg); },
  feedback_err: (msg) => { onFeedbackErr(msg); },
  // Proximity voice (plugins/voice, panels/voice.js): who you hear, and the connection messages.
  voice_on: (msg) => { voiceOn(msg); },
  voice_off: () => { voiceOff(); },
  voice_peers: (msg) => { voicePeers(msg); },
  voice_signal: (msg) => { voiceSignal(msg); },
  voice_mute: (msg) => { voiceMute(msg); },
  // An AUTHORED instrument's synth config, sent once per sit and per room entry
  // rather than per note — which is what keeps the note relay at ~40 bytes.
  instrument_voice: (msg) => { onVoiceConfig(msg); },
  // The card machine's face, its vend, and the pack-opening cinematic. All three
  // still echo `message` into the log — the overlay is the show, never the record,
  // so closing it (or an audio-off client) loses nothing but the presentation.
  cardmach_panel: (msg) => { openCardMachinePanel(msg); if (msg.message) appendHtml(msg.message, 'system'); },
  cardmach_vend: (msg) => {
    cardMachineVend(msg);
    if (msg.message) appendHtml(msg.message, 'loot');
    if (msg.credits != null && state.player) { state.player.credits = msg.credits; updateVitals(state.player); }
  },
  // The reveal is the show; `message` is the record and always prints. At the
  // bottom Display Mode rung the cinematic is suppressed and the record is all
  // you get — which this file's own note says loses nothing.
  stands_chart: (msg) => { loadStands().then((m) => m.openStandsChart(msg)).catch((e) => console.error('[stands]', e)); },
  stands_open: (msg) => { loadStands().then((m) => m.openStands(msg)).catch((e) => console.error('[stands]', e)); },
  // a box's or a seat's hands, or the Room Stage's when it came out of a machine in a flat
  stands_hand: (msg) => { standsMod?.then((m) => m.standsHand(msg)).catch(() => {}); },
  stands_sky: (msg) => { standsMod?.then((m) => m.setStandsSky(msg.field)).catch(() => {}); freelookRink({ field: msg.field }); },
  stands_close: () => { standsMod?.then((m) => m.closeStands()).catch(() => {}); },
  // a box's menu, or a machine's in a flat (plugins/vending), which opens the same card over the Room Stage
  stands_menu: (msg) => { standsMod?.then((m) => m.openStandsMenu(msg)).catch(() => {}); },
  room_avail: (msg) => {
    setRoomButton({ avail: !!msg.on });
    // On the visual rung a fresh login opens the 3-D world where it can (the room button's own
    // 'room world'), and stays in the text view where it can't. Once per login, a phone too:
    // a phone runs the PC version (2026-12-06), its tier only a low detail setting.
    if (!glassOnLoadPending) return;
    glassOnLoadPending = false;
    const rung = state.player?.displayRung;
    if (msg.on && rung !== 'textgames' && rung !== 'log' && typeof WebGL2RenderingContext !== 'undefined' && !freelookInside()) { loginVeil(); sendCmdSilent('room world'); }
  },
  // one world: a room the street view on foot has drawn is walked into in GLASS (freelook-view.js freelookTakeRoom)
  // a depot room's Stage (one with a stand, room-hoist.js) takes the pane from its counter: Call it up opens it
  // (a landing stepped out onto from the Stage's lift ride: GLASS takes the pane and the Stage goes, as at the street door)
  // ⚠ ASKED BEFORE: taking the room clears the pane, and the Stage's page with it, so it can't be looked for after
  // the room the last room_view showed goes with this one, so GLASS can stand you at the way back to it: kept here because
  // the street view loads lazily and wasn't there to see the Stage's earlier rooms
  // the room button's `world` (plugins/roomstage): the street view was sent first, and this waits, a tenth of a second at a
  // time for up to eight (a minute once the street view exists and is only still loading, as on a slow first load
  // into the In Between, where the Stage has no wireframe and no arrival shot), for it to be up with the room's
  // building in it, then goes on as walking in does
  room_view: (msg) => { setClubHouse(!!msg.club?.house); if (msg.world && !freelookCanTake(msg.zone) && (msg._wait = (msg._wait || 0) + 1) <= (freelookComing() ? 600 : 80)) { setTimeout(() => handlers.room_view(msg), 100); return; } loginRoomVeil = false; const prev = lastRoomView; lastRoomView = { zone: msg.zone, car: !!msg.lift }; if (freelookTakeRoom(msg, prev)) { setRoomButton({ open: true }); if (msg.world) roomVeilOff(); else if (freelookJumped()) { roomOpening(); roomVeilOff(); } else dropPreVeil('room-stage', true); worldAsked.delete(msg.zone); if (pokerPending) { freelookPokerPane(pokerPending); pokerPending = null; } if (bayWaits) { if (performance.now() - bayWaits.t < 60000) freelookHangarBay(bayWaits.d, true); bayWaits = null; } return; } // ⚠ NOT THE STAGE FIRST (gl-core.md phase 6). A room the street view couldn't take (not on foot yet, the room outside
    // its window: a teleport, a login indoors, a long move) is asked for again as `room world`, which stands the view up
    // at the building's door and sends the room again to be taken. Once per zone: a room that still isn't taken, or one
    // the server can't put in the world (no street, no building), stays as text: the Room Stage is no longer opened
    // in the game (2026-12-08; the Room Lab on the Modelshop still uses it).
    if (!msg.world && !worldAsked.has(msg.zone) && typeof WebGL2RenderingContext !== 'undefined' && state.player?.displayRung !== 'textgames' && state.player?.displayRung !== 'log') { worldAsked.add(msg.zone); sendCmdSilent('room world'); return; }
    worldAsked.delete(msg.zone);
    dropPreVeil('room-stage', true); roomVeilOff(); setRoomButton({ open: false }); sendCmdSilent('room close');
    console.warn('[room] GLASS could not take', msg.zone, '- staying in the text view');
    if (bayWaits) { const { d } = bayWaits; bayWaits = null; openHangarBay(d); } },
  room_ahead: () => {},   // the Room Stage's alone; it's no longer opened in the game
  // a tall building's next floors, for a lift ride in GLASS (freelook-view.js freelookInteriors)
  freelook_interiors: (msg) => { freelookInteriors(msg); },
  room_piece: (msg) => { if (freelookPiece(msg)) return; },
  // how the arrange mode's Save went (plugins/roomstage arrangeLayout)
  room_arranged: (msg) => { if (freelookArrange('arranged', msg)) return; },
  // the admin arrange mode's Furniture menu (plugins/roomstage arrangeCatalog)
  room_catalog: (msg) => { if (freelookArrange('catalog', msg)) return; },
  // the arrange mode's Posters menu (plugins/roomstage arrangeSheetStock)
  room_sheet_stock: (msg) => { if (freelookArrange('stock', msg)) return; },
  room_people: (msg) => { const own = freelookPeople(msg); if (!own && freelookPeek(msg)) return; if (msg.club) setClubHouse(!!msg.club.house); },   // (a club you see into from outside doesn't put your lights up)
  room_seen: (msg) => { freelookSeen(msg.zones); },   // the rooms you can see into (plugins/roomstage sightSweep)
  // a move on a chess table in the room (plugins/gametable `room.boards`)
  room_board: (msg) => { if (freelookBoard(msg)) return; },
  // the Pack (room-pack.js), in a room or on the street on foot: what you carry and wear, as plugins/roomstage pack.js sends it
  room_pack: (msg) => { freelookPack(msg); },
  // how the locks on the room's doorways stand now (panels/room-lock.js)
  // a lock changed: the Stage's room, or the room you're walking in GLASS (freelook-view.js freelookLocks)
  room_locks: (msg) => { if (freelookLocks(msg)) return; },
  // and the doors of the rooms round it, which you see through its doorways
  room_near: (msg) => { freelookNear(msg); },
  // a body coming down a tube to a release vat (plugins/roomstage, on a respawn): the Vat Hall plays it
  room_vat: (msg) => { if (freelookVat(msg)) return; },
  // the shutters over a room's glass and the scene on them, changed from its control panel (plugins/envcontrol)
  room_glass: (msg) => { if (freelookGlass(msg)) return; },
  room_power: (msg) => { freelookPower(msg); },
  room_plumbing: (msg) => { freelookPlumbing(msg); },
  // a tag sprayed on a room's wall or cleaned off it (plugins/roomstage, plugins/graffiti)
  room_tags: (msg) => { if (freelookWalls(msg, 'tags')) return; },
  room_sheets: (msg) => { if (freelookWalls(msg, 'sheets')) return; },
  room_mess: (msg) => { if (freelookWalls(msg, 'mess')) return; },
  // the In Between's attendant has said his first words: the arrival's shot lets go (plugins/prologue attendantGreet)
  inbetween_greeted: () => { freelookGreeted(); },
  // the attendant's eyes as he makes a remark (plugins/prologue REMARKS): look, pop, droop, roll, snub
  attendant_fx: (msg) => { freelookAttFx(msg); },
  // something put in your hands, held up and looked at in GLASS (plugins/prologue: the holosign's X-90)
  held_look: (msg) => { freelookHeldLook(msg); },
  // a holosign changed for you (plugins/prologue: the Lattice's sign pressed, then telling you to go on), after `delay` ms
  holo_set: (msg) => { const go = () => import('./panels/room-holosign.js').then((m) => m.setHoloState(msg.id, { ...(msg.rows ? { rows: msg.rows } : {}), press: !!msg.press, done: !!msg.done })).catch(() => {}); msg.delay > 0 ? setTimeout(go, msg.delay) : go(); },
  room_vehicles: (msg) => { if (freelookVehicles(msg)) return; },
  room_tickets: (msg) => { freelookTickets(msg); },
  // a game started, or is over, at the rink or the field your room looks onto (plugins/stands)
  room_rink: (msg) => { freelookRink(msg); },
  room_set: (msg) => { if (freelookSet(msg)) return; },
  // a cutscene in the room you've just walked into (plugins/scenes, panels/room-scene.js): GLASS plays it if you're
  // walking that room on foot, else the Stage; with neither, the server tells it as prose
  room_scene: (msg) => { if (freelookScene(msg)) return; sendCmdSilent(`scenedone ${msg.scene?.id || ''} text`); },
  room_here: (msg) => { freelookHere(msg); },
  // the Stage's view out, and the street view's inside one world (freelook-view.js freelookOutlook: the same worker's faces)
  room_outlook: (msg) => { freelookOutlook(msg); },
  room_sky: () => {},   // the Room Stage's alone; it's no longer opened in the game
  // `street`: out of a building's street door, with the street view on its way (plugins/freelook); the
  // room holds still until it takes the pane, and closes anyway if it never comes
  room_close: (msg) => {
    setRoomButton({ open: false });
    dropPreVeil('room-stage', true);
  },
  // the prologue's Starter Gear bag (plugins/prologue gearbag): the same pack-style reveal, one piece of kit at a time
  gearbag_open: (msg) => { import('./panels/foot-dock.js').then((m) => (msg.render === 'log' ? m.announcePack() : m.setIntroPack(true))).catch(() => {}); if (msg.render !== 'log') import('./panels/gearbag.js').then((m) => m.openGearBag(msg)).catch((e) => console.error('[gearbag]', e?.message)); if (msg.message) appendHtml(msg.message, 'loot'); },
  gearbag_step: (msg) => { import('./panels/gearbag.js').then((m) => m.stepGearBag(msg)).catch(() => {}); if (msg.message) appendHtml(msg.message, 'loot'); },
  // the Broadcast's cabinet has opened on the bag: the prose says so; the room draws it as a locker
  gear_cabinet: (msg) => { import('./panels/gear-pod.js').then((m) => m.gearCabinet(msg)).catch((e) => console.error('[gear-pod]', e?.message)); },
  cardpack_open: (msg) => { if (msg.render !== 'log') openPackReveal(msg); if (msg.message) appendHtml(msg.message, 'loot'); },
  // a card catalogue thumbed through: the binder is the show, the list in the log is the record
  card_catalogue: (msg) => { if (msg.render !== 'log') openCardCatalogue(msg); if (msg.message) appendHtml(msg.message, 'loot'); },
  // Same contract again: the cabinet is the show, the character box is the
  // record and always prints, so the bottom rung losing the panel loses nothing.
  // The cabinet and the character box are the same information; print the box
  // only when there is no cabinet. At the visual rung the log gets the one-line
  // record instead, so a burst of pulls doesn't bury everything else.
  slots_spin: (msg) => {
    const visual = msg.render !== 'log';
    // at a machine in a room walked in GLASS, the machine itself is the show (gl/room-slots.js)
    if (visual && !freelookSlotSpin(msg)) openSlotsPanel(msg);
    const line = visual ? (msg.logLine || msg.message) : msg.message;
    if (line) appendHtml(line, 'loot');
  },
  // The press is the show; `message` is the record and always prints, so the
  // bottom Display Mode rung keeps the whole two-step (mint / mintquote / mint
  // confirm) as text with nothing lost.
  card_mint_open: (msg) => { if (msg.render !== 'log') openCardMintPanel(msg); if (msg.message) appendHtml(msg.message, 'loot'); },
  card_mint_struck: (msg) => { cardMintStruck(msg); if (msg.message) appendHtml(msg.message, 'loot'); if (msg.credits != null && state.player) { state.player.credits = msg.credits; updateVitals(state.player); } },
  // Same shape as cardpack_open, and for the same reason: `message` carries the
  // whole sheet as characters and always prints, so the paper overlay is pure
  // theatre. The server stamps render:'log' at the bottom Display Mode rung.
  wanted_poster: (msg) => { if (msg.message) appendHtml(msg.message, 'loot'); if (msg.render !== 'log') openWantedPoster(msg); },
  insurance_panel: (msg) => { openInsurancePanel(msg); },
  insurance_action: (msg) => {
    appendHtml(msg.message, 'loot');
    if (msg.player_update && state.player) { Object.assign(state.player, msg.player_update); updateVitals(state.player); }
    if (msg.panel) updateInsurancePanel(msg.panel);
  },
  mediadeck_panel: (msg) => { openMediaDeckPanel(msg); },
  device_inspect_panel: (msg) => { openDeviceInspectPanel(msg); },
  deck_broadcast:  (msg) => { updateMediaDeckBroadcast(msg); },
  deck_overlay:    (msg) => { applyMediaDeckOverlay(msg.overlay); },
  // SPECTER's live hub, datachip replay, and firmware-install now open the tablet
  // Surveillance app (the standalone popups were retired). The server plugin is
  // unchanged, so `hub` / `use spy_deck` / `use datachip` still push these — we just
  // redirect them into the tablet. `hubclose` stops the server's 5s update stream
  // (the tablet self-polls), so the follow-up hub_update pushes are ignored.
  surveillance_hub: () => { openTabletToSpecter(); import('./net.js').then(m => m.sendCmdSilent('hubclose')); },
  surveillance_hub_update: () => { /* tablet self-polls; server push ignored */ },
  datachip_replay: (msg) => { openTabletToReel(msg.clip); },
  specter_install: (msg) => { openTabletSpecterInstall(msg); },
  wanted_level: (msg) => { updateWantedHud(msg.stars || 0); if (msg.heat != null) setWantedHeat(msg.heat); refreshCustomPanels(); },
  heat_level: (msg) => setWantedHeat(msg.heat || 0),
  camera_flash: () => {
    // A camera in the room caught a crime — flash the screen red. The room also
    // receives a zone_event line naming the suspect ("locking focus on …").
    let el = document.getElementById('camera-flash-overlay');
    if (!el) { el = document.createElement('div'); el.id = 'camera-flash-overlay'; document.body.appendChild(el); }
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  },
  crime_alert: () => {
    // A crime was charged nearby — a soft, low red pulse (not the hard camera
    // flash, not the full ESP lockdown). Paired with a short server-sent siren
    // one-shot (audio_sfx) that pitches faster than the ESP/tornado siren.
    let el = document.getElementById('crime-alert-overlay');
    if (!el) { el = document.createElement('div'); el.id = 'crime-alert-overlay'; document.body.appendChild(el); }
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  },
  circuit_hack: (msg) => {
    const resolveCmd = msg.resolveCmd || 'hijackresolve';
    const onResult = ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.deviceId} ${won ? 1 : 0}`);
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      onResult,
    };
    // Display Mode `textgames`/`log` — the same board drawn in characters. It is
    // the SAME game: same generator, same difficulty scaling, same guaranteed-
    // solvable route (see textbreach.js). If it can't open (generation failed),
    // fall back UP to the graphical one rather than leaving the player unable to
    // act — a rung with no implementation is never a dead end.
    if (autoResolved(msg, onResult)) return;
    const visual = () => openCircuitHack({ ...args, atmName: msg.deviceName || 'DEVICE' });
    if (msg.render === 'text') { openTextBreach({ ...args, deviceName: msg.deviceName || 'DEVICE' }, visual); return; }
    visual();
  },

  // Tuning an implant. Reports a 0-100 SCORE rather than a win, like the synth
  // family — calibration is a graded quantity and a boolean would collapse it
  // into a coin flip. The score is worth at most ±15 against the server's own
  // electronics check, so this is advisory and the server decides.
  aug_calibration: (msg) => {
    const resolveCmd = msg.resolveCmd || 'calibrateresolve';
    const onResult = ({ score }) =>
      sendCmdSilent(`${resolveCmd} ${msg.augmentId} ${Math.round(score ?? 0)} ${msg.nonce}`);
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'IMPLANT',
      onResult,
    };
    if (autoResolved(msg, onResult)) return;
    if (msg.render === 'text') { openTextCalibration(args, () => openCalibration(args)); return; }
    openCalibration(args);
  },

  signal_hijack: (msg) => {
    const resolveCmd = msg.resolveCmd || 'pirateresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      stationName: msg.stationName || msg.deckName || 'STATION',
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.deckId} ${won ? 1 : 0}`),
    };
    // Same capture — same carrier drift and hops, same decoys, same lock window.
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextSignal(args, () => openSignalHijack(args)); return; }
    openSignalHijack(args);
  },

  // Nullcraft's intrusion board. Unlike every other family here it is TURN-BASED
  // — nothing moves unless the player moves it — so the middle rung is a true
  // equivalent rather than a reflex game rendered in characters.
  null_intrusion: (msg) => {
    const resolveCmd = msg.resolveCmd || 'nullresolve';
    const onResult = ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.opId} ${won ? 1 : 0}`);
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      targetName: msg.deviceName || 'DEVICE',
      subsystem: msg.subsystem || '',
      operation: msg.operation || '',
      onResult,
    };
    if (autoResolved(msg, onResult)) return;
    if (msg.render === 'text') { openTextNullBoard(args, () => openNullBoard(args)); return; }
    openNullBoard(args);
  },

  // The Long Watch's reaction beat (plugins/mastery). Unlike every other family
  // here it is armed by the game rather than requested by the player, and
  // LETTING IT LAPSE COSTS NOTHING — so there is no failure path to report when
  // the window simply closes.
  //
  // Note the client sends the CHOSEN WORD, not a verdict: the server holds which
  // answer was right. The `0|1` shape only appears at the log rung, where the
  // server produced the bit itself and `autoResolved` echoes it straight back.
  read_window: (msg) => {
    const resolveCmd = msg.resolveCmd || 'readresolve';
    const onResult = ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.token} ${won ? 1 : 0}`);
    const args = {
      targetName: msg.deviceName || 'IT',
      tells: msg.tells || [],
      options: msg.options || [],
      ttlMs: msg.ttlMs ?? 2500,
      token: msg.token,
      resolveCmd,
      onChoice: (cmd) => sendCmdSilent(cmd),
    };
    if (autoResolved(msg, onResult)) return;
    if (msg.render === 'text' && openTextRead(args)) return;
    openReadWindow(args);
  },

  pirate_console: (msg) => openPirateConsole(msg),
  pirate_console_close: () => closePirateConsole(),

  emergency_console: (msg) => openEmergencyConsole(msg),
  emergency_console_close: () => closeEmergencyConsole(),

  hololock_game: (msg) => {
    closeListDialog();   // a shut door's hours card gives way to its lock
    const resolveCmd = msg.resolveCmd || 'hackresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'HOLOLOCK',
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.doorId} ${won ? 1 : 0}`),
    };
    // Same lock, drawn in characters — same sweep speed, same sweet-zone width,
    // same miss penalty, because it is the same loop with the drawing swapped.
    if (autoResolved(msg, args.onResult)) return;
    // The log rung: the same lock played a move at a time in the log, with odds
    // calibrated to the dice roll it replaced (client/shared/hololock-turns.js).
    // It speaks the device's name in a sentence, so not the shouted default.
    if (msg.render === 'turns') {
      openLogHololock({ ...args, deviceName: msg.deviceName || 'hololock' }, () => openHololock(args));
      return;
    }
    if (msg.render === 'text') { openTextHololock(args, () => openHololock(args)); return; }
    // a door of the room you're walking round: the same lock, played on the hologram at the door (panels/room-lock.js),
    // on the Stage or in the room you're walking in GLASS (freelook-view.js freelookLockHack)
    if (freelookLockHack(msg, args)) return;
    openHololock(args);
  },

  // ── Psionics ─────────────────────────────────────────────────────────────
  // Four fragment meters, pick one, done in about four seconds. The strengths
  // were computed server-side before this arrived, so the board only chooses
  // WHICH authorised fragment to reveal. `autoResolved` covers the log rung, and
  // the text and graphical rungs are deliberately the same board — this surface
  // is four bars and a keypress, and a second skin would differ only in font.
  psychometry: (msg) => {
    const args = {
      itemId: msg.itemId,
      itemName: msg.itemName,
      fragments: msg.fragments || {},
      resolveCmd: msg.resolveCmd || 'psiresolve',
    };
    // The log rung has no bars to choose between, so it reads the strongest
    // impression, the one the board's tallest bar would have offered first.
    const strongest = () => Object.entries(args.fragments).sort((a, b) => b[1] - a[1])[0]?.[0] || 'image';
    if (autoResolved(msg, () => sendCmdSilent(`${args.resolveCmd} ${args.itemId} ${strongest()}`))) return;
    openPsychometry(args);
  },

  // A bite arms the CAST overlay (charge a power meter for depth, aim an angle).
  // The cast is reported via `fishcast`, which chooses the catch server-side and
  // replies with `fishing_fight`. The win/lose result still flows through the
  // same token via `fishresolve`.
  fishing_game: (msg) => {
    const castCmd = msg.castCmd || 'fishcast';
    const resolveCmd = msg.resolveCmd || 'fishresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.castDifficulty ?? 5,   // nominal — just tunes the cast-stage feel
      deviceName: msg.deviceName || 'THE LINE',
      onCast: ({ power, angle }) => sendCmdSilent(`${castCmd} ${msg.zoneId} ${power.toFixed(3)} ${angle.toFixed(3)} ${msg.token}`),
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.zoneId} ${won ? 1 : 0} ${msg.token}`),
    };
    // Same water, drawn in characters — same sweep, same gaff physics, same
    // creel-vs-tension race. Note this family is TWO-STAGE: the server picks the
    // catch from the cast and arms the fight through `fishing_fight` below, which
    // is why the skin has to stay mounted between the two.
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextFishing(args, () => openFishing(args)); return; }
    openFishing(args);
  },
  // The server picked the catch from the cast and armed the fight — continue the
  // open overlay into the reel stage tuned to the real catch difficulty.
  fishing_fight: (msg) => {
    armFishFight({ skill: msg.skill ?? 4, difficulty: msg.difficulty ?? 5 });
  },
  // Fishing from an anchored boat: one message type with a phase (docs/proposals/boat-fishing.md §5b).
  boatfish: (msg) => { loadBoatFish().then((m) => m.onBoatFishMessage(msg)).catch((e) => console.error('[boatfish]', e?.message)); },
  // Scavenging: the overlay's picture, and the dug ground for the 3-D views (plugins/scavenging).
  scavenge_state: (msg) => {
    import('./panels/scavenge-panel.js').then((m) => m.onScavengeState(msg)).catch((e) => console.error('[scavenge]', e?.message));
    window.dispatchEvent(new CustomEvent('scavenge:state', { detail: msg }));
  },
  scavenge_here: (msg) => { window.dispatchEvent(new CustomEvent('scavenge:here', { detail: { zoneId: msg.zoneId, can: !!msg.can } })); },
  scavenge_ground: (msg) => { window.dispatchEvent(new CustomEvent('scavenge:ground', { detail: { zoneId: msg.zoneId, dug: msg.dug } })); },
  architect_head: (msg) => { import('./panels/architect-head.js').then((m) => m.architectHead(msg)).catch((e) => console.error('[architect-head]', e?.message)); },
  pipe_shutter: (msg) => { import('./panels/architect-head.js').then((m) => m.pipeShutter(msg)).catch((e) => console.error('[architect-head]', e?.message)); },
  tv_words: (msg) => { import('./panels/tv-words.js').then((m) => m.tvWords(msg)).catch((e) => console.error('[tv-words]', e?.message)); },
  // the ride holds at its end till your arrival's on screen in the vat hall under it (`until`), then dissolves into it
  pipe_slide: (msg) => { const until = freelookVatPending(msg); import('./panels/pipe-slide.js').then((m) => m.playPipeSlide(until ? { ...msg, until } : msg)).catch((e) => console.error('[pipe-slide]', e?.message)); },
  carousel_ride: (msg) => { import('./panels/carousel-ride.js').then((m) => m.playCarouselRide(msg)).catch((e) => console.error('[carousel]', e?.message)); },

  // ── Flight (cockpit HUD + takeoff/landing minigames) ─────────────────────
  cockpit_update: (msg) => { updateCockpit(msg.state); },
  drake_champagne: (msg) => { drakeChampagne(msg.n); },
  // The birds our aircraft hit, so the canopy stops drawing them until their flock lands (bird-strikes.js).
  bird_strike: (msg) => { noteBirdStrikes(msg.flocks); },
  // (`view`: a 3-D view of where you're put down is coming, a 'street' or a 'room', so there's no text between the two and no
  // loading screen: lazy-views.js leaveSeat. Every seat's close carries it. Off a hover craft on to a street the doors
  // are seen from outside, by the shot freelook_open plays of you getting off, so the seat doesn't wait to swing its own)
  cockpit_close: (msg) => {
    seatLeft(msg?.view || null);   // (a pad landing waits for this: cockpit.js handToDeck)
    const out = () => seatShut(msg, () => { closeCockpit(); closeTextCockpit(); sendCmdSilent('look'); });
    if (msg?.view === 'street' || !holdForDoors(out)) out();
  },   // hand the area pane back to the room view; a landed Merlin opens its doors first
  // Text cockpit — the same top pane, drawn in characters for a text-mode pilot.
  // No canvas in this path at all; `cockpit_close` above hands the pane back.
  text_cockpit_open: (msg) => { openTextCockpit(msg); },
  text_cockpit: (msg) => { updateTextCockpit(msg); },
  cabin_audio: (msg) => { cabinAudio(msg.audio); },   // walkable-cabin occupants HEAR the engines without the HUD taking over the room
  // Continuous cockpit (client-sim + server-reconcile) — the Mayfly slice.
  flight_sim: (msg) => { openFlightSim(msg); },
  // Out of the door (plugins/flight/skydive.js): the fall takes the pane off whatever you left, and the street takes it
  // back when you're down (freelook_open).
  skydive_open: (msg) => {
    leaveSeatFalling(() => {
      closeCockpit(); closeTextCockpit(); closeTruckDepot(); closeCab(); clearCbContext();
      closeMarinaService(); closeBoat(); closePodracerBay(); closePodracer(); closeFreelook();
    });
    openSkydive(msg, { send: sendCmdSilent });
  },
  skydive_ctx: (msg) => { skydiveMsg(msg); },
  skydive_set: (msg) => { skydiveMsg(msg); },
  skydive_pull: (msg) => { skydiveMsg(msg); },
  skydive_land: (msg) => { skydiveMsg(msg); },
  skydive_close: () => { closeSkydive(); sendCmdSilent('look'); },
  // Echelon helm console — takes over the client like the flight sim. Engaging the telegraph fires
  // the real `sail`; the ✕/Esc exit closes it and re-looks so the room description comes back cleanly.
  // `sky` seeds the real sim weather field; `way` is what she's been told, if she's already under way.
  // ✕/Esc exit → `helm` toggles the server-side console closed (drops us from the viewer set), so a
  // later `helm` re-opens cleanly; the server's helm_close hands the pane back with a `look`.
  helm_open: (msg) => { openHelm({ gx: msg.gx, gy: msg.gy, heading: msg.heading, sky: msg.sky, map: msg.map, skyline: msg.skyline, roads: msg.roads, regions: msg.regions, actors: msg.actors, way: msg.way, onSail: (dir, bell) => sendCmdSilent('sail ' + dir + (bell != null ? ' ' + bell : '')), onSailTo: (gx, gy, bell) => sendCmdSilent('sailto ' + gx + ' ' + gy + (bell != null ? ' ' + bell : '')), onStop: () => sendCmdSilent('stop'), onWheel: () => sendCmdSilent('helm wheel'), onExit: () => sendCmdSilent('helm close') }); },
  helm_close: () => { closeHelm(); sendCmdSilent('look'); },

  // The staff camera with no vehicle under it (plugins/freelook). Same three-message shape the helm
  // uses — open with a world window, stream the sky, close and hand the pane back with a `look` —
  // because it IS the helm's chase view with the boat taken out.
  // ⚠ `freelook_open` ALSO RE-CENTRES. `freelook 918 903` from an open view sends the identical
  // message with a new window, and openFreelook swaps the ground under the camera rather than
  // rebuilding the view — which is what keeps the shot you had while the world moves to meet it.
  freelook_open: (msg) => {
    // the next window for a ship under way, and you're at her helm or in some other seat, which has its own
    if (msg.aboard && (isFlightSimActive() || isCabActive() || isHelmActive() || isBoatActive() || isPodracerActive())) return;
    // 'room' on a street opens the street on foot, under GLASS's own veil
    // ⚠ NOT FOR THE ROOM BUTTON'S STREET (`worldin`): that street is only the room's backdrop, and dropping the veil
    // here showed it loading, then the room loading into it, two loads for one place. The room's veil stays over
    // both until the room is taken (room_view, roomVeilOff).
    if (!msg.prewarm && !msg.worldin) dropPreVeil('room-stage', true);
    // the street outside a lobby sent ahead (`prewarm`, plugins/freelook) was built behind the Room Stage; GLASS
    // has the street already, so it's dropped
    if (msg.prewarm) return;
    // where this device stands, for the next login's preload (login-city.js lastTile)
    if (Number.isFinite(msg.gx) && Number.isFinite(msg.gy)) { try { localStorage.setItem('architect_last_tile', JSON.stringify({ x: msg.gx, y: msg.gy })); } catch { /* private mode */ } }
    // ⚠ A SEAT KEEPS THE PANE, AND THE REFUSAL IS THE USEFUL ANSWER. All three vehicle views write
    // straight into #area-content and keep a rAF loop, a camera and a pile of listeners against it;
    // mounting over one would leave a cab painting into a canvas that is no longer in the document
    // and a truck being driven by nobody. Tearing one down instead is worse — it would strand a rig
    // mid-haul over a camera.
    //
    // ⚠ AND THE BOAT SEAT WAS MISSING FROM THIS LIST, WHICH IS WHY FREE LOOK HAD A V8 IN IT. The
    // pilothouse keeps a rAF loop and a WINDOW-CAPTURE key handler, so a camera opened over it did
    // not merely leave the engine idling — W and S were still reaching the throttle, so the boat
    // revved and fell away as the free camera moved and it read as audio belonging to the camera.
    // A seat is a seat: the list is every predicate in paneFreeForRoom that owns #area-content.
    //
    // The server cannot ask this question (it would have to know about trucking, flight and the
    // yacht to answer it) and the client already has every one of those predicates for `paneFreeForRoom`. So
    // the refusal is here, and it points at the camera that IS reachable: every one of those seats
    // has this same camera on O. `freelook close` drops the viewer row the server just added, so a
    // refused open leaves nothing behind being pushed sky.
    if (isFlightSimActive() || isCabActive() || isHelmActive() || isBoatActive() || isPodracerActive()) {
      // ⚠ THE BOAT HAS NO O CAMERA, so it does not get the other three seats' hint. Pointing a
      // player at a key that does nothing is worse than the bare refusal.
      appendHtml(isBoatActive() || isPodracerActive()
        ? 'You are at the helm, and a seat keeps the view. Get out first.'
        : 'You are in a seat, and a seat keeps the view. Press <b>O</b> for the free camera from here, or get out first.', 'msg-system');
      sendCmdSilent('freelook close');
      return;
    }
    // down from a jump: the fall's last frame stays over the street till the street's painted
    if (isSkydiveActive()) skydiveHandOver(() => isFreelookActive() && !freelookVeiled());
    closeTruckDepot();
    const open = () => openFreelook({ gx: msg.gx, gy: msg.gy, map: msg.map, skyline: msg.skyline, sky: msg.sky, actors: msg.actors, here: msg.here, stand: msg.stand || null, recentre: !!msg.recentre, roomNext: !!msg.worldin,
      onMove: (dir) => sendCmdSilent(dir),
      roads: msg.roads, regions: msg.regions, contacts: msg.contacts, doors: msg.doors, drains: msg.drains, interiors: msg.interiors,
      onRecenter: (x, y) => sendCmdSilent('freelook ' + x + ' ' + y + ' follow'),
      onExit: () => sendCmdSilent('freelook close') });
    // on foot out of a street door: the room's last frame fades over the street as it takes the pane (and the street
    // was warmed while you were in the lobby, so it's already drawn). The room goes first, in the same task as the
    // open, so no frame shows neither.
    // ⚠ AND WITH NO STREET WARMED, THE ROOM STAYS UP WHILE ONE IS BUILT. A GLASS view's first paints are its loading
    // screen, and a loading screen between a lobby and its pavement is what this is here to be rid of. So the view
    // is built behind the room, as a warm one is, and the room (held still since `room_close`) goes when the street
    // has painted, or after 8 s whatever it has. A phone keeps one renderer at a time and loads as it did.
    // ⚠ AND THE SAME MESSAGE CARRIES A VANTAGE. `msg.stand` is a telescope (or whatever else gets
    // bolted down later) saying "put the camera HERE, on its feet, and leash it" — the same window,
    // the same sky and the same way out, which is exactly why it is not a second message type. The
    // close it fires is still `freelook close`, because the viewer row it has to drop is the same
    // row the staff camera registers.
    // ⚠ AND THE CAMERA CAN ASK FOR GROUND. The window is 36 tiles around where it opened and the
    // camera flies anywhere, so past that edge the buildings, lights, signs and the Curtain simply
    // stop being in the payload — see RECENTER_R in freelook-view.js. It fires the same verb a
    // person types, which is what keeps the re-centre one path on both sides of the wire.
    open();
    if (msg.ride) freelookRideOff(msg.ride);   // off a hover car or bike: you getting off it, once the street's drawn
  },
  // The Under: its own small renderer (panels/under-view.js), since GLASS draws nothing below the street.
  freelook_under: (msg) => {
    if (isFlightSimActive() || isCabActive() || isHelmActive() || isBoatActive() || isPodracerActive()) {
      appendHtml('You are in a seat, and a seat keeps the view. Get out first.', 'msg-system');
      sendCmdSilent('freelook close');
      return;
    }
    closeTruckDepot();
    closeFreelook();
    openUnderLook({ gx: msg.gx, gy: msg.gy, tiles: msg.tiles, annexes: msg.annexes, start: msg.start, onExit: () => sendCmdSilent('freelook close') });
  },
  // in off the street on foot the Room Stage takes the pane next, and the `look` puts the room's text under it
  // (`indoors`: that Stage is coming, so the street view is kept asleep for the walk back out, its last frame over
  // the pane until the room has drawn; freelook-view.js parkFreelook)
  freelook_close: (msg) => { _footCombat?.then((m) => m.footCombatHide()).catch(() => {}); if (msg?.indoors && freelookInside()) return; if (msg?.indoors) parkFreelook(); else closeFreelook({ byPlayer: true }); closeUnderLook(); sendCmdSilent('look'); },
  freelook_step: (msg) => { freelookStep(msg); },
  freelook_doors: (msg) => { freelookDoors(msg); },
  foot_jump: (msg) => { if (isFreelookActive()) freelookHop(msg); },   // another player's jump (panels/jump-seen.js)
  street_foes: (msg) => { if (isFreelookActive()) freelookSetFoes(msg.foes, msg.fighters, msg.now, msg.you, msg.hold ?? null); footCombatFoes(msg.foes); },
  freelook_sky: (msg) => { if (isFreelookActive()) { freelookSetSky(msg.sky); if (msg.actors !== undefined) freelookSetActors(msg.actors); freelookSetHere(msg.here); } },
  freelook_contacts: (msg) => { if (isFreelookActive()) { freelookSetContacts(msg.contacts); freelookSetWalkers(msg.walkers); } },   // what is moving in front of the camera
  map_peers: (msg) => setAerialPeers(msg.peers),   // you and your party to the metre, for the aerial minimap (plugins/aerialmap)
  helm_sky: (msg) => { if (!isHelmActive()) return; helmSetSky(msg.sky); if (msg.actors !== undefined) helmSetFar({ actors: msg.actors }); },   // live sim weather field, streamed like the flight sim's
  helm_contacts: (msg) => { if (isHelmActive()) helmSetContacts(msg.contacts); },   // planes over the Basin, drawn in the chase view
  // where a ship is and what she's doing, for every view of her (panels/glass/ships.js). ⚠ Kept with no 3-D up too: the one opened next needs it
  ship_knot: (msg) => { const at = Date.now(); import('./panels/glass/ships.js').then((m) => m.takeKnot(msg.kn, at)).catch(() => {}); import('./panels/glass/foot-host.js').then((m) => m.footShipKnot(msg.kn, at)).catch(() => {}); },
  helm_underway: (msg) => { if (isHelmActive()) helmSetWay(msg.way); },   // what she's been told
  helm_hold: (msg) => { if (isHelmActive()) helmHold(msg.way); },         // …and an order she was refused
  helm_world: (msg) => { if (!isHelmActive()) return; if (msg.map) helmSetWorld(msg.map, msg.gx, msg.gy); helmSetFar(msg); },   // a new window round her on a passage
  helm_arrived: (msg) => { if (!isHelmActive()) return; if (msg.map) helmSetWorld(msg.map, msg.gx, msg.gy); helmSetFar(msg); helmSetWay(null); },
  // your hands on her wheel in the room, or off it; with no room up to stand in, the chase view does instead. (`soon`: from
  // the chase console, whose closing is what puts the room back up, so the wish waits for it)
  helm_wheel: (msg) => { if (!freelookHelmWheel(msg) && msg.on) sendCmdSilent('helm chase'); },
  helm_plot: (msg) => { freelookHelmPlot(msg); },   // what her bridge's displays are told, to everybody standing on it
  // how her engines and generators are (plugins/yacht/index.js plantMsg), the bell rung below, and a hand on the board there
  yacht_plant: (msg) => { freelookShipPlant(msg); yachtPlant(msg); },
  // Blackdamp (plugins/blackdamp, plugins/cloak): whether its engine is running, what its pens read, its cloak switched off or
  // on, and a copper room with its door shut, where a tablet is a piece of glass
  works_state: (msg) => { worksState(msg); },
  works_pens: (msg) => { worksState(msg); },
  cloak_state: (msg) => { cloakState(msg); },
  dead_air: (msg) => { if (msg.on) closeTabletPanel(); setTabletAccess(!msg.on); worksState(msg); },
  yacht_bell: () => { telegraphBell(); },
  engine_board: () => { freelookEngineBoard(); },
  yacht_horn: (msg) => { yachtHorn(msg.m, !!msg.in); },
  yacht_underway: (msg) => { yachtUnderway(msg.level, msg.durationMs); },   // roar to life for the passage, at this zone's loudness
  yacht_settled: () => { yachtSettled(); },   // she's arrived — let the engine roar fall away
  // THE LONG HAUL. `truck_sim` opens the cab over the area pane (the same slot the cockpit and the
  // helm take); `truck_ctx` is the authoritative per-tick push (world window, odometer, surface).
  // The cab and the depot are both PANE OWNERS, so climbing into one has to hand the pane over
  // explicitly. `openCab` writes #area-content directly, which would tear the depot's DOM out from
  // under it while `isTruckDepotActive()` still answered true — and that flag is now what tells a
  // room description to keep its hands off the pane, so the room would never have painted again.
  // ⚠ 'NOTHING HAPPENED' IS A REAL REPLY, AND IT HAS TO BE HANDLED RATHER THAN DROPPED. Several
  // verbs answer `{ type: 'noop' }` — a bench commit where nothing changed, a sync from a player who
  // has already climbed out — and every one of them logged `no handler for 'noop' — message dropped`
  // in the console. It was harmless and it was also the loudest thing in there, which is worse than
  // it sounds: a warning that fires constantly is a warning nobody reads when it matters.
  noop: () => {},
  truck_sim: (msg) => { closeTruckDepot(); openCab(msg); },
  // The water seat. Same shape as the cab's route above and for the same reason: `openBoat` writes
  // #area-content directly, so whatever owned the pane has to be told first.
  // ⚠ THE COUNTER GOES WHEN THE SEAT OPENS: both mount in #area-content, and a counter left 'open'
  // under a helm would redraw itself into the seat's own host on the next push.
  boat_sim: (msg) => { closeTruckDepot(); closeMarina(); closeMarinaService(); openBoat({ ...msg, onSend: (c) => sendCmdSilent(c), onExit: () => sendCmdSilent('disembark') }); },
  boat_ctx: (msg) => boatSetWorld(msg),
  // A fill, on the same beat the credits move. ⚠ THE SAME ADOPTER AS THE WHOLE CONTEXT rather
  // than a second one: `boatSetWorld` already takes `fuel` off the server and only touches the
  // keys a message carries, which is exactly what a one-number push wants. A private setter here
  // would be a second place the gauge can be written and a second place it can be forgotten.
  boat_fuel: (msg) => boatSetWorld(msg),
  boat_sim_close: (msg) => seatShut(msg, () => { closeMarinaService(); closeBoat(); }),
  // The podracer seat (plugins/podracer, podracer-view.js): the boat's three routes.
  podracer_sim: (msg) => { closeTruckDepot(); closePodracerDepot(); openPodracer({ ...msg, onSend: (c) => sendCmdSilent(c) }); },
  podracer_ctx: (msg) => podracerSetWorld(msg),
  podracer_sim_close: (msg) => seatShut(msg, () => { closePodracerBay(); closePodracer(); }),
  // The racer bay's counter (podracer-depot.js). A payload with `service` is the bay overlay and only
  // ever goes onto the seat; the counter is never drawn over a seat.
  podracer_depot: (msg) => {
    if (msg.service) { if (isPodracerActive()) openPodracerDepot({ ...msg, onSend: (c) => sendCmdSilent(c) }); return; }
    if (isPodracerActive() || isFreelookActive()) return;   // (the street view keeps the pane, as at the marina)
    openPodracerDepot({ ...msg, onSend: (c) => sendCmdSilent(c) });
  },
  podracer_close: () => closePodracerDepot(),
  podracer_service_close: () => closePodracerBay(),
  // The yard screen. ⚠ NEVER OVER A SEAT — you can be standing in the marina with the helm open,
  // and a shop window blowing across the windscreen is the trap `truck_depot` already guards.
  // …EXCEPT THE SEAT'S OWN OVERLAY (`service`), which only ever goes ON a seat.
  marina: (msg) => {
    if (msg.service) { if (isBoatActive()) openMarinaService({ ...msg, onSend: (c) => sendCmdSilent(c) }); return; }
    if (isBoatActive()) return;
    // ⚠ NOR OVER THE STREET VIEW: the counter writes #area-content and took the view's canvas with it, which kept
    // painting detached until the tab ran out of memory. The room text keeps off it the same way (paneFreeForRoom).
    if (isFreelookActive()) return;
    if (isMarinaActive()) marinaSetData(msg); else openMarina({ ...msg, onSend: (c) => sendCmdSilent(c) });
  },
  marina_close: () => { if (isMarinaActive()) closeMarina(); },
  // She left the slot, or pulled away from the float.
  marina_service_close: () => { closeMarinaService(); },
  truck_ctx: (msg) => { cabContext(msg); applyCbContext(msg.cb); },
  // THE CB. Handled here rather than inside the cab panel because the radio has to work at every
  // rung of Display Mode: a driver reading the text run has the same set, on the same channel, and
  // hears the same people. The panel is one of three sinks (see cb-radio.js), never the owner.
  cb_msg: (msg) => { receiveCbMsg(msg); },
  // The air horn. Pushed to everyone in the zone (plugins/trucking cmdHorn), so you hear somebody
  // else's rig go off in the yard as well as your own — which is the only reason a horn is a verb.
  truck_horn: (msg) => { airHorn(msg.typeId, msg.secs ?? null, msg.horn ?? null); },
  // The galley flap's answer. Dropped on the floor when no cab is up, which is the right
  // handling rather than a missing case: 'galley' is an ordinary verb and can be typed from a
  // depot forecourt, where the LOG is the surface and this panel does not exist.
  truck_galley: (msg) => { cabGalley(msg); },
  // Dismounting takes the set with it — the Deadhead window closes because the radio is gone,
  // not because anybody pressed anything on it.
  // …and the service bay with it, which lives inside the cab's own wrapper and would otherwise
  // hold its state for a cab that no longer exists.
  truck_sim_close: (msg) => seatShut(msg, () => { closeTruckDepot(); closeCab(); clearCbContext(); }),
  // The truck rolled out of the shed: the bay folds away and the camera goes back to the driver.
  truck_service_close: () => { closeBayService(); },
  // The depot: fleet, dealer, freight board and exchange on one screen. Opens when you walk into
  // a yard and closes when you leave, exactly as the hangar bay does.
  // ⚠ NEVER OVER THE CAB. `drive` mounts the cab and, a beat later, the yard's own auto-open (or a
  // repush that was already in flight when you turned the key) lands and mounts the depot straight
  // back over the top of it. The player is behind the wheel — rig mounted, `drive` answering "you
  // are already behind the wheel" — and looking at a shop window. The cab is the pane owner from
  // the moment it opens, so a late depot push is dropped rather than raced against.
  // ⚠ EXCEPT THE BAY, WHICH ONLY EVER GOES OVER THE CAB. `service` is the same payload pushed while
  // you sit in the shed (plugins/trucking pushBayService), and it mounts inside the cab rather than
  // in the pane — so it is the one depot push that is dropped when there is NO cab to put it on.
  truck_depot: (msg) => {
    if (msg.service) { if (isCabActive()) openTruckDepot(msg); return; }
    if (isCabActive() || isFreelookActive()) return;   // (the street view keeps the pane, as at the marina)
    openTruckDepot(msg);
  },
  // …and it re-looks on the way out, the same as `hangar_close` does. Walking out of a yard fires
  // the move FIRST (which this panel, being a pane owner, correctly told to keep off the pane) and
  // the close SECOND — so without a fresh look the player is left staring at an empty pane. Skipped
  // when the cab has taken the pane over, because then you did not walk out, you drove.
  truck_depot_close: () => { closeTruckDepot(); if (!isCabActive()) sendCmdSilent('look'); },
  flight_ctx: (msg) => { flightSimContext(msg); },
  flight_gps: (msg) => { flightSimGps(msg); },
  drake_sub: (msg) => { drakeSubmerged(msg); },   // plugins/submersible: the Drake's depth, air and hull rating
  flight_burst: (msg) => { flightBurst(msg); },        // a bomb going off — world-anchored fireball in the windshield
  flight_contacts: (msg) => { flightSimContacts(msg); },   // air-to-air traffic (Phase A: see other craft)
  flight_hopper: (msg) => { flightSimHopper(msg); },       // ag-plane hopper: the pour dialog behind the cockpit's HOPPER button
  air_hit: (msg) => { flightSimAirHit(msg); },             // air-to-air gun hit feedback (Phase B)
  flight_kill: (msg) => { flightSimKill(msg); },           // confirmed kill → big top-of-glass banner
  air_threat: (msg) => { flightSimAirThreat(msg); },       // RWR: missile lock/launch warnings + flare confirm (Phase C)
  aa_tracer: (msg) => { flightSimAaTracer(msg); },         // incoming ground-AA tracer streak
  // Admin fireworks show. Every 3D view gets the real burst (world-feed.js keeps it by tile and the
  // windshield draws it from whatever seat is open); the cockpit plays the boom for an airborne
  // occupant. On-foot players get a coloured sky-flash (skipped while a 3D view owns the pane: it
  // gets the burst instead) plus the weather-FX sky glow for the show's duration.
  fireworks_sim:   (msg) => { noteFirework(msg); flightSimFireworks(msg); },
  // An AA battery changed state, or opened up: every view draws the battery (the `aa` mark), so
  // every view is told. Kept by tile in world-feed.js.
  aa_state: (msg) => { noteAAState(msg); },
  venue_lit: (msg) => { noteVenueLit(msg); },
  // Who's batting, the outs and the runners at a venue, for the park drawn from the air.
  venue_play: (msg) => { noteVenuePlay(msg); },
  // A venue's roof has started to open or close (the Hughson Coliseum's, on the weather).
  venue_roof: (msg) => { noteVenueRoof(msg); standsMod?.then((m) => m.setStandsRoof(msg)).catch(() => {}); freelookRink({ move: msg }); },
  pad_lift: (msg) => { notePadLift(msg); },
  // A vehicle pound's carousel is bringing somebody's up (plugins/towing)
  pound_run: (msg) => { notePoundRun(msg); },
  aa_fire: (msg) => { noteAAFire(msg); },
  // A shell climbing before it bursts: one tile away (or on the launch tile) on-foot players see
  // a streaking trail rise and detonate at its apex — the whistle is tuned to peak there. Farther
  // out there's no trail, just the sky-flash at detonation (fireworks_flash below).
  fireworks_launch: (msg) => {
    if (inGlassView() || isFxIndoors()) return;   // a 3D view → the real burst; indoors → heard only
    if ((msg.dist ?? 99) <= 1) launchFirework(msg.rgb, msg.lead);
  },
  fireworks_flash: (msg) => {
    if (inGlassView()) return;         // a 3D view gets the real burst instead
    if (isFxIndoors()) return;         // indoors you only hear it — no sky-flash or bloom through the walls
    flashFirework(msg.rgb, msg.intensity);   // the concussion bloom at detonation (the particle burst rides the climbing shell)
  },
  fireworks_sky:   (msg) => { setFireworksGlow(!!msg.on); },
  flight_target: (msg) => {
    openTargeting({
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 6,
      deviceName: msg.deviceName || 'TARGET',
      onResult: ({ won }) => sendCmdSilent(`strafresolve ${msg.token} ${won ? 1 : 0}`),
    });
  },

  // A concealment cabinet's passcode pad (plugins/concealment). The digits are
  // submitted with sendCmdSilent from inside the overlay, never echoed — that
  // privacy is the feature, not a nicety.
  conceal_keypad: (msg) => {
    if (msg.message) appendHtml(msg.message, 'system');
    openConcealKeypad(msg);
  },

  vault_crack: (msg) => {
    const resolveCmd = msg.resolveCmd || 'safecrackresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'VENDOR SAFE',
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.safeId} ${won ? 1 : 0}`),
    };
    // Same safe — same contact points, same tolerance, same noisy gauge. The dial
    // just becomes a number you step rather than a wheel you drag, which also
    // makes it playable without a pointing device at all.
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextVault(args, () => openVaultCrack(args)); return; }
    openVaultCrack(args);
  },

  // Wiring a breaching charge to something, and cutting somebody else's off it.
  // Two boards, one family: the same payload shape as every other minigame, so
  // all three Display Mode rungs are served without a protocol of its own.
  bomb_rig: (msg) => {
    const resolveCmd = msg.resolveCmd || 'rigresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'TARGET',
      fuseMin: msg.fuseMin ?? 10,
      fuseMax: msg.fuseMax ?? 120,
      fuseDefault: msg.fuseDefault ?? 45,
      // The fuse the player CHOSE rides back with the result — it is the one
      // number the board decides and the server clamps it on arrival.
      onResult: ({ won, fuse }) =>
        sendCmdSilent(`${resolveCmd} ${msg.chargeId} ${won ? 1 : 0} ${fuse ?? (msg.fuseDefault ?? 45)}`),
    };
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextBombRig(args, () => openBombRig(args)); return; }
    openBombRig(args);
  },

  bomb_defuse: (msg) => {
    const resolveCmd = msg.resolveCmd || 'defuseresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'CHARGE',
      seconds: msg.seconds ?? 30,
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.chargeId} ${won ? 1 : 0}`),
    };
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextBombDefuse(args, () => openBombDefuse(args)); return; }
    openBombDefuse(args);
  },

  // The shop alarm behind a breached shutter. `seconds` is what is LEFT of the
  // server's own window, never a per-game constant — see plugins/shopalarm's
  // header. A board that runs out reports nothing: the server trips it.
  // The shop alarm behind a breached shutter. 'seconds' is what is LEFT of the
  // server's own window, never a per-game constant — see plugins/shopalarm's
  // header. A board that runs the clock out reports NOTHING: the server's sweep
  // is the only authority on whether the alarm tripped, and a client claiming a
  // loss there would also cost the player their deck for a race it never lost.
  alarm_disarm: (msg) => {
    const resolveCmd = msg.resolveCmd || 'alarmresolve';
    const args = {
      skill: msg.skill ?? 4,
      difficulty: msg.difficulty ?? 5,
      deviceName: msg.deviceName || 'ALARM',
      seconds: msg.seconds ?? 30,
      onResult: ({ won }) => sendCmdSilent(`${resolveCmd} ${msg.alarmId} ${won ? 1 : 0}`),
    };
    if (autoResolved(msg, args.onResult)) return;
    if (msg.render === 'text') { openTextAlarm(args, () => openAlarmPanel(args)); return; }
    openAlarmPanel(args);
  },

  synth_minigame: (msg) => {
    // The cook game has a character board at `textgames` (textsynth.js, a skin over
    // synthlab.js); the splice stages don't yet, so they fall back UP to the
    // graphical one. At `log` the server resolved it with a skill check, because opening a canvas for a screen-reader
    // player is a dead end. It reports a SCORE, not a boolean, which is why the
    // helper hands both shapes to the callback.
    if (autoResolved(msg, ({ score }) => sendCmdSilent(msg.kind === 'splice'
      ? `spliceresolve ${msg.token} ${score}`
      : `synthresolve ${msg.recipeId} ${score} ${msg.nonce || ''}`.trim()))) return;
    if (msg.kind === 'splice') {
      // the master-tier orchestra (mix→pour→stir→stabilize→set)
      const spliceArgs = {
        difficulty: msg.difficulty ?? 8,
        instability: msg.instability ?? 0,
        recipeName: msg.recipeName || 'COMPOUND',
        automated: msg.automated || [],
        autoScore: msg.autoScore ?? 70,
        onResult: ({ score }) => sendCmdSilent(`spliceresolve ${msg.token} ${score}`),
      };
      // the visual rung plays it at the Chem Stage (docs/proposals/chem-stage.md): instability makes it
      // harder, and a stage an automation rig carries is done for you at the rig's score
      if (msg.render !== 'text') {
        const auto = {};
        for (const k of spliceArgs.automated) if (SPLICE_RIG[k]) auto[SPLICE_RIG[k]] = spliceArgs.autoScore;
        openChemStageOr({ family: 'splice', form: null, difficulty: spliceArgs.difficulty + spliceArgs.instability * 4, recipeName: spliceArgs.recipeName, workspace: msg.workspace, grade: msg.grade, color: msg.color, auto, onResult: spliceArgs.onResult }, () => openSpliceStages(spliceArgs));
        return;
      }
      openSpliceStages(spliceArgs);
    } else {
      // the cook game — family (from the drug's form) picks the single-stage minigame
      const args = {
        family: msg.family || 'wet',
        form: msg.form || null,
        difficulty: msg.difficulty ?? 5,
        recipeName: msg.recipeName || 'COMPOUND',
        workspace: msg.workspace || '',
        test: msg.kind === 'test',   // dev cooktest → show the form-changer toolbar + loop
        onResult: ({ score }) => {
          if (msg.kind === 'test') return; // dev feel-test — verdict on-screen, no server resolve
          sendCmdSilent(`synthresolve ${msg.recipeId} ${score} ${msg.nonce || ''}`); // nonce: server rejects a resolve that wasn't armed
        },
      };
      // the visual rung plays a form with a chain at the Chem Stage (docs/proposals/chem-stage.md); the
      // rest, the dev feel-test and a client with no WebGL2 get the 2-D bench
      const visual = () => {
        if (msg.kind !== 'test' && chainFor(args.family, args.form)) { openChemStageOr({ ...args, grade: msg.grade, color: msg.color }, () => openSynthMinigame(args)); return; }
        openSynthMinigame(args);
      };
      if (msg.render === 'text') { openTextSynth(args, visual); return; }
      visual();
    }
  },

  // what the server said a cook or splice came to, for the Chem Stage to play (plugins/synthesis tellOutcome)
  chem_outcome: (msg) => { chemOutcome(msg); },

  // the Wildblood column wants something: the toll, the chase, the raiders, the Cages (panels/column-card.js)
  column_alert: (msg) => { columnAlert(msg); },

  cook_menu: (msg) => { openCookMenu(msg); },

  splice_designer: (msg) => { openSpliceSelect(msg); },

  splice_preview: (msg) => { applySplicePreview(msg); },
  splice_report: (msg) => { showSpliceReport(msg); },

  esp_state:   (msg) => { applyEspState(msg); },
  esp_warning: (msg) => { handleEspWarning(msg); },

  alarm_chirp: (msg) => { handleAlarmChirp(msg); },
  alarm_state: (msg) => { applyAlarmState(msg); },

  // `owner` (set by the broadcast plugin on TV playback) says which surface asked
  // for this song, so closing that surface can stop it without silencing a zone
  // theme or the player's own AMP tape — they all share one music player.
  // `once`: a title card's theme, played through a single time (a song otherwise loops)
  audio_music: (msg) => {
    const play = () => window.AudioEngine?.playMusic(msg.def, { restartIfSame: false, owner: msg.owner, once: !!msg.once });
    if (!msg.only3d) return play();
    // Scored for the 3D room (the first wake in the clone vat): play only where the room is
    // drawn in GLASS. The room's view can land a beat after the move, so wait a few seconds for it.
    if (state.player?.displayRung === 'textgames' || state.player?.displayRung === 'log') return;
    const on3d = () => freelookInside();
    if (on3d()) return play();
    const watch = new MutationObserver(() => { if (on3d()) { watch.disconnect(); clearTimeout(give); play(); } });
    const give = setTimeout(() => watch.disconnect(), 6000);
    watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  },
  // `from`/`hops` are only present when the cue reached you from ANOTHER room
  // (propagateAudio in server/engine/sounds.js) — the doorway it came through and
  // the rooms crossed; `shut` is how many of those crossings were a closed door
  // and `room` the source room's reverb. The mapping from a compass direction to a pan
  // lives here rather than on the server, which sends the fact and not the sound.
  // A public-address announcement: two-tone chime, the line in the log, then
  // the words through the street horn (ORACLE's `pa` chain). The log line is
  // written whether or not the voice is audible.
  pa_announce: (msg) => {
    appendMsg(`📢 ${msg.message}`, 'pa');
    window.AudioEngine?.playSfx(PA_CHIME, GAME_SFX_GAIN);
    setTimeout(() => window.AudioEngine?.speak(msg.speech || msg.message, { seed: msg.seed || 'public_address', pa: true }), 1150);
  },
  // (from another room into a Room Stage room with no glass, at the Stage's hush: room-stage.js `hush`)
  audio_sfx: (msg) => {
    const hush = msg.hops ? Number(document.body.dataset.roomHush) || 1 : 1;
    window.AudioEngine?.playSfx(msg.def, (msg.gain ?? 1) * GAME_SFX_GAIN * hush, { pan: panForDir(msg.from), distance: msg.hops || 0, shut: msg.shut || 0, room: msg.room });
  },
  // Procedural cue: the server sent PARAMETERS and a seed, not layers. We build
  // the sound here from the shared generator — same seed, same field, ~100 bytes
  // on the wire instead of the several KB a serialised burst field costs.
  audio_sfx_proc: (msg) => {
    // ── The Sound Detail ladder, enforced in one place ──────────────────────
    //
    // `off` silences this whole layer. `full` is the dense tier — footsteps,
    // doors, locks — and a cue marked for it is DROPPED at any lower rung.
    //
    // The load-bearing half is what is NOT here: an unmarked cue is untouched,
    // so `limited` (what everybody who has never chosen gets, unless they play
    // at the log rung) is a provable no-op against every cue that shipped
    // before this existed. That is why the gate is a stamp on the new sounds
    // rather than a category on all of them.
    //
    // Client-side because the setting is localStorage and the server holds no
    // copy — a footstep is ~70 bytes, so sending one that gets dropped is far
    // cheaper than a new settings message and a server-side latch. If this tier
    // ever grows dense enough for that to stop being true, the growth path is
    // the one Display Mode already uses: latch it on the live player at login.
    const detail = sfxDetail(loadSettings(), state.player?.displayRung);
    if (detail === 'off') return;
    if (msg.tier === 'full' && detail !== 'full') return;
    // The rung also says how much of a struck surface to build: its modes, where
    // the table has them (MODE_LIMIT in procedural-sfx.js).
    const play = p => {
      const def = window.ProceduralSFX?.buildCookingCue({ ...p, detail });
      // a blow's recorded body under the synth's crack (combat-sfx.js), once that module is in; until then the synth alone
      if (def && p.body) { if (_combatSfx) _combatSfx.withCombatBody(def, p); else loadCombatSfx(); }
      if (def) window.AudioEngine?.playSfx(def, (msg.gain ?? 1) * GAME_SFX_GAIN);
      // whoever was hit grunting or crying out: a cue of its own, so a voice not yet fetched can't hold back the body
      if (p.voice && _combatSfx) {
        preloadVoice(String(p.voice).split(':')[0]);
        const v = _combatSfx.combatVoiceCue(p);
        if (v) window.AudioEngine?.playSfx(v, (msg.gain ?? 1) * GAME_SFX_GAIN);
      }
    };
    if (msg.series) { playSeries(msg.series, msg.params || {}, play); return; }
    play(msg.params || {});
  },
  // Which room the listener is in — the reverb send. Sent on every zone change;
  // the engine crossfades and ignores a repeat of the space it is already in.
  // and `outside`, how much of the street gets in to it (0 to 1): a 3-D view's own word wins over it while it's up
  audio_space: (msg) => { window.AudioEngine?.setSpace?.(msg.space); if (msg.outside != null) window.AudioEngine?.setOutside?.(msg.outside, { tau: 0.25 }); },
  audio_sample: (msg) => { console.log('[audio] sample received', msg.def?.id, msg.def?.name); window.AudioEngine?.playSample(msg.def); },
  // a loop with a sample layer waits for the sample, and its level waits for the loop (outside-beds.js)
  audio_ambience: (msg) => { bedStart(msg.def); },
  audio_preload: (msg) => { window.AudioEngine?.preloadSamples?.(msg.ids || []); },
  audio_loop_gain: (msg) => { bedLevel(msg.id, msg.gain, msg.full, msg.ramp ?? 0.4); },
  audio_duck: (msg) => { window.AudioEngine?.duckLoop?.(msg.id, msg.fraction, msg.hold); },
  audio_stop: (msg) => { if (msg.ids) for (const id of msg.ids) bedStop('ambience', id); else bedStop(msg.scope, msg.id); },
  audio_echo: (msg) => { window.AudioEngine?.setEcho?.(!!msg.on, msg); },

  sound_picker: (msg) => { openSoundPicker(msg.sfx || []); },

  device_power_flash: (msg) => { flashPowerChange(msg.mode, msg.deviceType); },

  // ⚠ `profile` IS ABSENT when the phase engine owns this drug's FX (the usual
  // case — anything with a `phases` block). Defaulting it here would pin the
  // windscreen at trip strength for the whole duration and flatten the come-up →
  // peak → comedown arc into one slide, which is exactly the bug the trip plugin
  // stopped sending it to avoid. No profile, no window claim.
  trip_start: (msg) => { startTripFx(msg); if (msg.profile) setDrugFx('trip', msg.profile, msg.intensity ?? 0.6); },
  trip_event: (msg) => { appendHtml(renderMarkup(msg.text || ''), 'trip'); if (msg.palette || msg.intensity != null) { updateTripFx(msg); if (msg.profile && msg.intensity != null) setDrugFx('trip', msg.profile, msg.intensity); } },
  trip_fx:    (msg) => { updateTripFx(msg); if (msg.intensity != null) setDrugFx('trip', msg.profile || 'psychedelic', msg.intensity); },
  trip_end:   () => { endTripFx(); clearDrugFx('trip'); },

  // Sanity dread stream (sanity plugin). Its own FX channel so it composes with
  // a drug trip rather than fighting #trip-overlay: a dark creeping vignette
  // whose depth scales with intensity, plus body classes at the hallucination
  // and insane bands. band 'clear' / intensity 0 tears it all down.
  sanity_fx:  (msg) => { setSanityFx(msg); },

  // Dream / hallucination particle field. Drives the weather FX canvas directly,
  // ignoring the real weather and the indoor gate — ash falling in a windowless
  // corridor is the point. Weather: rain|snow|ash|fog|wind|none. Drug symptoms:
  // static|tunnel|tracers|bloom|crawl|swim — see weather-fx.js for what each one is.
  dream_fx:   (msg) => { setDreamFx(msg); },
  // The 3-D place a dissociative puts you, over whatever view you were in (panels/trip-space.js). Yours alone, and only at
  // the `visual` rung: anywhere else the same rooms are the words they always were.
  trip_space: (msg) => {
    if (!msg.on) { endTripSpace(msg); return; }
    if (state.player?.displayRung === 'textgames' || state.player?.displayRung === 'log') return;
    openTripSpace(msg, { send: (cmd) => (cmd === 'wake' ? sendCmd : sendCmdSilent)(cmd), say: (text) => appendMsg(text), gone: (then) => freelookGone(then), rise: (seen) => freelookRise(seen) });
  },

  // "This room has no weather and no clock" (plugins/prologue, off flags.prologue).
  // Strips the weather readout from the HUD and scrambles the time — Coldwater's
  // forecast has no business showing over a corridor with no floor.
  env_unreal: (msg) => { setEnvUnreal(!!msg.unreal); import('./panels/foot-dock.js').then((m) => m.setIntroPack(!!msg.pack)).catch(() => {}); },

  // ── What a substance is doing to your sight ────────────────────────────────
  //
  // ONE message, THREE surfaces, composed client-side by drug-screen-fx.js: the
  // CSS screen layer (the only one that can warp text and UI), the room pane's
  // particle field, and the flight windscreen. Every live source contributes —
  // being drunk while tripping is two sources and you get both.
  //
  // `source` is the drug's own ledger key, so a second drug is a second entry
  // rather than a replacement, and a phase change is a re-send on the same key.
  // `clear` retires one source; nothing else may expire an effect, because the
  // server is the only thing that knows when a phase ended.
  drug_fx:    (msg) => { applyDrugFx(msg.source || 'drug', msg.clear ? null : msg); },

  // Drunkenness level stream (intoxication plugin). A LEVEL, not a phase — it
  // decays on its own clock — so it keeps its own source key and its own message.
  intox_fx:   (msg) => {
    const lvl = Math.max(0, Math.min(100, Number(msg.level) || 0));
    if (lvl <= 0) { clearDrugFx('intox'); applyDrugFx('intox', null); return; }
    setDrugFx('intox', 'drunk', lvl / 100);
    applyDrugFx('intox', msg.fx ? { ...msg.fx, intensity: msg.fx.intensity ?? lvl / 100 } : null);
  },

  blackout_start: () => { startBlackoutFx(); },
  blackout_end:   () => { endBlackoutFx(); },

  // A live show is going out (broadcast plugin). Lights the ON AIR box on the KSAB plot; `news` sends
  // the lot's two vans out.
  studio_live:    (msg) => { state.studioLive = !!msg.live; state.newsOut = !!msg.news; },
  // Today's headlines, for the ticker on the Sentinel (broadcast plugin).
  headlines:      (msg) => { state.headlines = msg.list || []; },
};

// ── Blackout FX ──────────────────────────────────────────────────────────────
// Heavy intoxication drops a full-screen opaque black curtain: you can't see the
// room and the server refuses every command until it lifts (10–30s). Inline-styled
// like flashPowerChange so it needs no CSS. Fades in fast, out slow.
function startBlackoutFx() {
  let el = document.getElementById('blackout-overlay');
  if (!el) {
    el = document.createElement('div');
    el.id = 'blackout-overlay';
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none;background:#000;opacity:0;transition:opacity .6s ease-in';
    document.body.appendChild(el);
  }
  requestAnimationFrame(() => { el.style.opacity = '1'; });
}

function endBlackoutFx() {
  const el = document.getElementById('blackout-overlay');
  if (!el) return;
  el.style.transition = 'opacity 1.4s ease-out';
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 1500);
}

// ── Drug "trip" visual FX ────────────────────────────────────────────────────
// A persistent full-screen overlay (hue drift + pulse) plus a `tripping` body
// class that drives CSS blur/shake/glitch. Intensity + palette are live-tunable
// so the server can push peak/comedown changes.

function updateTripFx(msg) {
  const hue = TRIP_PALETTES[msg.palette] ?? TRIP_PALETTES.green;
  const intensity = Math.max(0, Math.min(1, msg.intensity ?? 0.6));
  document.documentElement.style.setProperty('--trip-hue', String(hue));
  document.documentElement.style.setProperty('--trip-intensity', String(intensity));
}

function startTripFx(msg) {
  updateTripFx(msg);
  if (!document.getElementById('trip-overlay')) {
    const el = document.createElement('div');
    el.id = 'trip-overlay';
    document.body.appendChild(el);
  }
  document.body.classList.add('tripping');
}

// ── Rainbow light, in the room ───────────────────────────────────────────────
//
// The rainbow events are the only hero weather whose payload is the ROOM PROSE
// rather than an overlay: for the couple of minutes the arc stands, the text
// itself carries the colour. Three body classes and nothing else, because the
// shimmer belongs in CSS — that is where prefers-reduced-motion is honoured, in
// one place, for everybody, without this file knowing about it.
//
// Cleared on any other event type and on null, so a storm can never roll in over
// a still-shimmering room. Like every other weather-FX signal this is global
// rather than vantage-keyed: only the PROSE knows whether you can see the sky
// (server side, skyVantage), exactly as the ion storm's overlay already works.
function setRainbowSky(type, phase) {
  const bow = type === 'rainbow' || type === 'double_rainbow' || type === 'triple_rainbow';
  document.body.classList.toggle('rainbow-sky', bow);
  document.body.classList.toggle('rainbow-triple', type === 'triple_rainbow');
  document.body.classList.toggle('rainbow-peak', bow && phase === 'peak');
}

function endTripFx() {
  document.body.classList.remove('tripping');
  document.getElementById('trip-overlay')?.remove();
  window.AudioEngine?.stop('ambience', 'amb_trip_bed');
}

// ── Sanity "dread" visual FX ─────────────────────────────────────────────────
// A dark, desaturating creep — the scary cousin of the psychedelic trip FX. A
// #sanity-overlay vignette (edges close in, cold at the creep band, sick-red as
// it deepens) plus `unhinged` (hallucination band: slow uneasy sway + drain of
// colour) and `insane` (full breakdown) body classes. Intensity is live-tunable.
function setSanityFx(msg) {
  const intensity = Math.max(0, Math.min(1, msg?.intensity ?? 0));
  const band = msg?.band || 'clear';
  if (band === 'clear' || intensity <= 0) {
    document.body.classList.remove('unhinged', 'insane');
    document.getElementById('sanity-overlay')?.remove();
    window.AudioEngine?.stop('ambience', 'amb_dread_bed');
    return;
  }
  document.documentElement.style.setProperty('--sanity-intensity', String(intensity));
  if (!document.getElementById('sanity-overlay')) {
    const el = document.createElement('div');
    el.id = 'sanity-overlay';
    document.body.appendChild(el);
  }
  document.body.classList.toggle('unhinged', band === 'halluc' || band === 'insane');
  document.body.classList.toggle('insane', band === 'insane');
}

// Room-wide flash when a generator / junction box loses or regains power.
// Red stutter on power-down, a clean teal pulse on power-up; generators hit
// harder than junction boxes.
function flashPowerChange(mode, deviceType) {
  const down = mode === 'down';
  const tint = down ? 'rgba(255,42,52,' : 'rgba(42,236,212,';
  const peak = (deviceType === 'generator' ? 0.42 : 0.26).toFixed(2);
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;inset:0;z-index:9998;pointer-events:none;mix-blend-mode:screen;background:${tint}${peak});opacity:0;transition:opacity .08s ease-out`;
  document.body.appendChild(el);
  const blink = (on, after, dur) => setTimeout(() => { el.style.transition = `opacity ${dur}s ease-out`; el.style.opacity = on ? '1' : '0'; }, after);
  if (down) {
    // struggling stutter, then die to black
    blink(true, 0, 0.06); blink(false, 90, 0.05); blink(true, 150, 0.06); blink(false, 260, 0.5);
    setTimeout(() => el.remove(), 820);
  } else {
    blink(true, 0, 0.08); blink(false, 110, 0.55);
    setTimeout(() => el.remove(), 720);
  }
}

// A single fireworks burst as seen from the ground: a brief coloured flash blooming from
// the upper-middle of the view (where the sky is), using the same inline-styled screen-blend
// overlay trick as flashPowerChange so it needs no CSS. `intensity` (0..1, server-scaled by
// distance) drives the peak brightness — near the launch it's a full flash, rooms away it's a
// dim glow on the horizon.
function flashFirework(rgb, intensity) {
  const [r, g, b] = Array.isArray(rgb) ? rgb : [255, 220, 120];
  const peak = Math.max(0.05, Math.min(0.5, intensity ?? 0.4));
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;inset:0;z-index:9997;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(circle at 50% 34%, rgba(${r},${g},${b},${peak}) 0%, rgba(${r},${g},${b},0) 62%);opacity:0;transition:opacity .09s ease-out`;
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; });
  setTimeout(() => { el.style.transition = 'opacity .55s ease-out'; el.style.opacity = '0'; }, 110);
  setTimeout(() => el.remove(), 720);
}

export function handleServerMsg(msg) {
  const handler = handlers[msg.type];
  takeFarColumn(msg);   // the war party's smoke over the horizon isn't a contact: out of every feed before a seat reads one
  // the text of every line, remembered a moment so a view can act out one it knows (heard-lines.js)
  if (typeof msg.message === 'string') noteLine(msg.message); else if (typeof msg.text === 'string') noteLine(msg.text);
  // A message with no handler is DROPPED SILENTLY, and that silence is why
  // `force_look` went six call sites and an entire project history without
  // anyone noticing it did nothing. Still a drop — an unknown type must never
  // break the stream — but it says so now, to the console, once per message.
  if (!handler) { console.debug(`[dispatch] no handler for '${msg.type}' — message dropped`); return; }
  // Never let one bad message (e.g. a malformed broadcast graphic) throw and break
  // the message stream — log it and carry on with the next server message.
  try {
    handler(msg);
  } catch (err) {
    console.error(`[dispatch] handler error for '${msg.type}':`, err);
    rememberClientError('handler', err, msg.type);
  }
}

// Inline countdown bar appended to a timed-action line (e.g. butchering),
// styled like the combat HP indicators: " [████░░░░░░] 3s". It fills 0→full over
// durationMs and shows the remaining whole seconds, then removes itself — or a
// `progress done` message (interruption/early completion) tears it down first.
// Only one runs at a time; a new one clears any leftover.
const INLINE_PROGRESS_SEGMENTS = 10;
let inlineProgress = null;

function attachInlineProgress(lineEl, durationMs) {
  clearInlineProgress();
  const bar = document.createElement('span');
  bar.className = 'hpbar hp-high';
  const time = document.createElement('span');
  time.className = 'hp-count';
  lineEl.append(document.createTextNode(' '), bar, document.createTextNode(' '), time);

  const start = Date.now();
  const render = () => {
    const elapsed = Date.now() - start;
    const ratio = Math.min(1, elapsed / durationMs);
    const filled = Math.round(INLINE_PROGRESS_SEGMENTS * ratio);
    bar.textContent = `[${'█'.repeat(filled)}${'░'.repeat(INLINE_PROGRESS_SEGMENTS - filled)}]`;
    time.textContent = `${Math.max(0, Math.ceil((durationMs - elapsed) / 1000))}s`;
    if (ratio >= 1) clearInlineProgress();
  };
  const timer = setInterval(render, 200);
  inlineProgress = { bar, time, timer };
  render();
}

function clearInlineProgress() {
  if (!inlineProgress) return;
  clearInterval(inlineProgress.timer);
  inlineProgress.bar.remove();
  inlineProgress.time.remove();
  inlineProgress = null;
}

function openSoundPicker(sfxList) {
  const existing = document.getElementById('sound-picker-overlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'sound-picker-overlay';
  overlay.classList.add('modal-overlay'); overlay.style.cssText = 'background:rgba(0,0,0,0.7);display:flex;z-index:9999';

  const modal = document.createElement('div');
  modal.style.cssText = 'background:var(--bg-panel,#1a1a1a);border:1px solid var(--border,#444);padding:20px;min-width:320px;display:flex;flex-direction:column;gap:12px;font-family:monospace';

  const title = document.createElement('div');
  title.textContent = 'Create Sound';
  title.style.cssText = 'color:var(--text-bright,#fff);font-size:0.875rem;font-weight:bold;letter-spacing:1px';

  const selectLabel = document.createElement('label');
  selectLabel.textContent = 'Sound FX:';
  selectLabel.style.cssText = 'color:var(--text-dim,#aaa);font-size:0.75rem';

  const select = document.createElement('select');
  select.style.cssText = 'background:var(--bg,#111);color:var(--text,#ccc);border:1px solid var(--border,#444);padding:4px 8px;font-family:monospace;font-size:0.75rem;width:100%';
  for (const s of sfxList) {
    const opt = document.createElement('option');
    opt.value = s.id;
    opt.textContent = s.name;
    select.appendChild(opt);
  }

  const loudnessLabel = document.createElement('label');
  loudnessLabel.style.cssText = 'color:var(--text-dim,#aaa);font-size:0.75rem;display:flex;justify-content:space-between';
  const loudnessText = document.createElement('span');
  loudnessText.textContent = 'Loudness:';
  const loudnessVal = document.createElement('span');
  loudnessVal.textContent = '1.0';
  loudnessLabel.appendChild(loudnessText);
  loudnessLabel.appendChild(loudnessVal);

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0.1';
  slider.max = '5';
  slider.step = '0.1';
  slider.value = '1.0';
  slider.style.cssText = 'width:100%;accent-color:var(--accent,#0af)';
  slider.addEventListener('input', () => { loudnessVal.textContent = parseFloat(slider.value).toFixed(1); });

  const buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';

  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.style.cssText = 'background:transparent;color:var(--text-dim,#aaa);border:1px solid var(--border,#444);padding:4px 12px;font-family:monospace;cursor:pointer';
  cancelBtn.addEventListener('click', () => overlay.remove());

  const playBtn = document.createElement('button');
  playBtn.textContent = 'Play';
  playBtn.style.cssText = 'background:var(--accent,#0af);color:#000;border:none;padding:4px 12px;font-family:monospace;cursor:pointer;font-weight:bold';
  playBtn.addEventListener('click', () => {
    const id = select.value;
    const loudness = slider.value;
    if (id) sendCmd(`.playsound ${id} ${loudness}`);
    overlay.remove();
  });

  buttons.appendChild(cancelBtn);
  buttons.appendChild(playBtn);
  modal.appendChild(title);
  modal.appendChild(selectLabel);
  modal.appendChild(select);
  modal.appendChild(loudnessLabel);
  modal.appendChild(slider);
  modal.appendChild(buttons);
  overlay.appendChild(modal);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}
