import { initGoogleSignIn } from './google-signin.js';
import { initHumanCheck } from './human-check.js';
import { initAdultGate } from './adult-gate.js';
import { textRungCommand } from './panels/lazy-views.js';
import { cityTuneFor } from './panels/gl/house-style.js';
import { setFrameCap } from '/shared/frame-pace.js';
import { keyFor, keyText, setKeyOverrides } from '/shared/keybinds.js';
import {
	loadSettings,
	saveSettings,
	applySettings,
	initSettingsUI,
	initThemeEditorOverlay,
	listenForSettingsChanges,
	SETTINGS_KEY,
	GFX_PRESETS,
	gfxPresetSet,
} from "/shared/settings.js";
import {
	appendMsg,
	appendHtml,
	initVitalsReorder,
	initScrollLock,
	keepTail,
	setRoomButton,
} from "./render.js";
import { initLogTools } from "./logtools.js";
import { initAutomation } from "./automation.js";
import { registerConfig, setConfigTransport } from "./configsync.js";
import { loadHighlights, replaceHighlights } from "./highlights.js";
import { allVars, replaceVars } from "./variables.js";
import {
	initNet,
	setWhoModalHandler,
	setMinigameCommandHandler,
	sendCmd,
	doAuth,
	doForgotPassword,
	doResetPassword,
	doResendVerification,
	showVerifyScreen,
	closeConnection,
	sendRaw,
	restoreDisplayRungPref,
	watchDisplayRungChoice,
	signInSaved,
} from "./net.js";
import { handleServerMsg } from "./dispatch.js";
import { state } from "./state.js";
import { initLoginTerminal } from "./login-terminal.js";
import { initInput, handleClientCommand } from "./input.js";
import { initA11yFocus } from "./a11y-focus.js";
import { initDictation, setDictationMode } from "./dictation.js";
import { initUiSound, setUiSoundMode } from "./ui-sound.js";
import { initNativeControls } from "./native-controls.js";
import { initLogReader, setLogReaderMode, setLogReaderRate } from "./logreader.js";
import { initTradePanel } from "./panels/trade.js";
import { initRecipesPanel } from "./panels/recipes.js";
import { initStatsPanel } from "./panels/stats.js";
import { initSkillsPanel } from "./panels/skills.js";
import { initContainerPanel } from "./panels/container.js";
import { initWorkspacePanel } from "./panels/workspace.js";
import { initLootPanel } from "./panels/loot.js";
import { initDialogue } from "./panels/dialogue.js";
import { initForecast } from "./panels/forecast.js";
import { initWhisperPanel, debugFakeWhisper, forgetWhisperHistory } from "./panels/whisper.js";
import { initWho, openWhoModal } from "./panels/who.js";
import { initPlayersPanel } from "./panels/players.js";
import { showAmountDialog, showDangerDialog, showConfirmDialog, makeDraggable } from "./panels/confirm.js";
import { openFeedback, installErrorRing } from "./feedback-telemetry.js";
import { initVoiceButton } from "./panels/voice.js";
import { initSidebarOrder } from "./panels/sidebar-order.js";
import { mountCustomPanels } from "./panels/custom/manager.js";
import { initCustomPanelButton } from "./panels/custom/builder.js";
import { refreshTempDisplay } from "./panels/environment.js";
import { initWeatherFx, setWeatherFxEnabled } from "./panels/weather-fx.js";
import { setMapOverlay, setMapColor, setMinimapRender } from "./panels/minimap.js";
import { initInsurancePanel } from "./panels/insurance.js";
import { initWantedHud } from "./panels/wanted.js";
import { setDistrictLegend } from "./panels/minimap.js";
import { initAudio } from "./panels/audio.js";
import { stopMusicPlayer, closeFreelook, freelookInside } from "./panels/lazy-views.js";
import { stopEngineAudio } from "./panels/lazy-views.js";
import { isFlightSimActive } from "./panels/lazy-views.js";
import { isHangarBayWalkActive } from "./panels/lazy-views.js";
import { seatHoldsKeyboard } from "./panels/seat-keys.js";
import { runBootScreen } from "./panels/bootscreen.js";
import { watchLoadGrid } from "./panels/load-grid.js";
import { installFpsMeter } from "./fps-meter.js";
import { installThemedCursor } from "./themed-cursor.js";
import { rememberedUser, hasAutoLogin, forgetRememberToken } from "./remember.js";
import { sessionSet, sessionRemove, localGet, localSet } from "./session-store.js";
installFpsMeter();   // F3: debug FPS counter + frame-time graph (fps-meter.js)
installThemedCursor(); // the mouse cursor drawn in the theme (themed-cursor.js)
import { installRecorder } from "./recorder.js";
installRecorder();   // Ctrl+F12: record the tab to recordings/*.mp4 via ffmpeg, dev only (recorder.js)
import { installPhotoMode } from "./photo-mode.js";
installPhotoMode();  // F12: cinematic screenshot mode, effects and borders (photo-mode.js)
// F1: a note and a screenshot to the Claude session working on the game (tools/claude-chat). Only on this machine, and the
// code is served by the dev server from outside client/, so a deployed build has neither the window nor the route.
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) import('/dev/claude/client.js').catch(() => {});

// Started before anything else is wired, and deliberately NOT awaited: the POST
// screen is an overlay over a client that is booting underneath it, so holding
// the rest of main.js behind it would turn a cosmetic sequence into real load
// time. It tears itself down when the socket is up (see net.js `game-connected`).
runBootScreen();

// The build cache (sw.js): the static files kept on the device, so the next visit loads them from disk rather than
// asking the server about each one, and a deploy downloads only what it changed. Only where the server names its build
// (Render's commit); a local server names none, and any worker left from a deployed build on this origin is taken off,
// so local edits always show. After the page has loaded, so it never competes with the boot for the network.
// What this page fetched before the worker was running is sent to it afterwards, or a second visit would ask about all of
// it (sw.js keep): once the 3-D files are likely in, and again for a slow line. A browser lists 250 files unless told.
const KEEP_AT = [20000, 60000];
try { performance.setResourceTimingBufferSize(3000); } catch { /* the first 250, then */ }
if ('serviceWorker' in navigator) {
	const start = () => {
		fetch('/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
			if (j?.build) return navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then((r) => {
				for (const ms of KEEP_AT) setTimeout(() => r.active?.postMessage({ type: 'keep', urls: performance.getEntriesByType('resource').map((e) => e.name) }), ms);
			});
			return navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.unregister())));
		}).catch(() => {});
	};
	// ⚠ THE PAGE CAN HAVE LOADED BEFORE THIS LINE RUNS, and a listener added then never hears it: on a quick line the
	// worker was never registered and nothing was kept (2026-12-27).
	if (document.readyState === 'complete') start(); else window.addEventListener('load', start, { once: true });
}

// Between login and the first room the workspace is empty; cover it with the
// grid loader the moment the login screen goes away.
{
	const auth = document.getElementById("auth-screen");
	if (auth) new MutationObserver(() => {
		if (auth.style.display === "none") watchLoadGrid();
	}).observe(auth, { attributes: true, attributeFilter: ["style"] });
}

// Settings
const settings = loadSettings();
// Touch device, at ANY width — a phone, a tablet, a handset held sideways. This
// half of the test never changes after load.
const _isTouch =
	/Android|iPhone|iPad|iPod|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
	(globalThis.matchMedia?.("(pointer: coarse)")?.matches ?? false);
const _isMobile = () => _isTouch || window.innerWidth < 720;
// Guarded: this runs at module top level, and where storage is blocked the
// getter throws, which would stop main.js and the client would never boot.
let _hasSavedSettings = false;
try { _hasSavedSettings = !!localStorage.getItem(SETTINGS_KEY); } catch { /* storage blocked */ }
if (!_hasSavedSettings && _isMobile()) {
	settings.fontSize = "19";
}
// A PHONE'S FIRST VISIT STARTS ON LOW (Settings → Graphics → Quality): GLASS Lite, half resolution, no
// reflections, shadows, occlusion, bloom, clouds or room blur. A phone is the device the 3-D view struggles
// on, and the first thing a new player sees shouldn't be a stalled city. Same test as windshield.js
// GL_TIER: a coarse pointer and a screen whose short side is under 600 CSS px. Saved at once, so the
// Settings page lights Low and a later change starts from it; anything the player picks after wins.
const _isPhone = (() => {
	try {
		const shortSide = Math.min(screen.width || 0, screen.height || 0);
		return !!globalThis.matchMedia?.("(pointer: coarse)")?.matches && shortSide > 0 && shortSide < 600;
	} catch { return false; }
})();
if (!_hasSavedSettings && _isPhone) {
	Object.assign(settings, gfxPresetSet(GFX_PRESETS.find((p) => p.v === "low"), true));
	saveSettings(settings);
}
// Display density (desktop/mobile layout) is not a player setting — it's fixed
// to the device, full stop. It is also THE authority for the phone chrome: the
// stylesheet's chrome rules key off html[data-density="compact"] rather than a
// viewport query, precisely so a touch device wider than 720px gets all of it
// instead of half. Recomputed on resize/orientationchange because a window
// dragged past 720px, or a phone rotated, has genuinely changed device class —
// computing it once at load left the flag lying for the rest of the session.
settings.density = _isMobile() ? "compact" : "comfortable";
// Smart UI (the contextual per-room action bar, panels/smartbar.js) is always on
// now, every device — applySettings pins data-smart-ui="on" — so there's no
// per-player default to seed here anymore.

// In compact mode, override --font-size-base to fit the actual viewport rather than
// using the stored fontSize value (which was picked for a different screen size).
function applyMobileScale() {
	if (settings.density !== "compact") return;
	// An explicit Font Size pick wins over the auto-fit. The fit exists because a
	// size chosen on a desktop is meaningless on a handset; it is not a reason to
	// refuse a size chosen ON the handset.
	if (settings.fontSizeChosen) {
		document.documentElement.style.setProperty(
			"--font-size-base",
			(settings.fontSize || "16") + "px",
		);
		return;
	}
	// ~28px of content per character column fits comfortably; clamp between 12–18px.
	// The floor used to be 10. It was safe when --font-size-base only drove the log
	// and the chrome stayed at its hardcoded px sizes; now it is the ROOT font size,
	// so a 10px root would take a 9px label down to 5.6px. 12 is the narrowest root
	// the rest of the scale still reads at, and it only binds below ~340px wide.
	//
	// ⚠ ON A TOUCH DEVICE, THE SHORT SIDE OF THE SCREEN, NOT innerWidth. Turning a
	// phone sideways took the root from 13px to the 18px ceiling at the moment the
	// viewport lost half its height, so every band of chrome grew as the room for it
	// shrank. The screen's short side does not change with rotation, and unlike
	// innerHeight it does not change when a soft keyboard resizes the layout
	// viewport either (older Android does), so the type holds still in both cases.
	const span = _isTouch && screen?.width && screen?.height
		? Math.min(screen.width, screen.height, window.innerWidth)
		: window.innerWidth;
	const byWidth = Math.floor(span / 28);
	const sz = Math.max(12, Math.min(18, byWidth));
	document.documentElement.style.setProperty("--font-size-base", sz + "px");
}

// Weather FX overlay — register the Settings apply hook before the first
// applySettings() so its initial enable/disable is honoured, then start it.
initWeatherFx();
window._applyWeatherFx = setWeatherFxEnabled;
// Minimap tile-overlay mode (Settings → Layout → Map Labels). Same deal: hook
// registered before the first applySettings() so the saved mode is honoured.
window._applyMapOverlay = setMapOverlay;
window._applyMapColor = setMapColor;
// Which renderer draws the minimap (Settings → Layout → Minimap). Same deal again.
window._applyMinimapRender = setMinimapRender;
// Voice input (Settings → Accessibility → Voice Input). Same deal once more —
// registered before the first applySettings() so a player who turned it on last
// session has the mic button on this one.
window._applyDictation = setDictationMode;
// Read Aloud (Settings → Accessibility → Read Aloud). Off by default; see the
// screen-reader note at the top of logreader.js.
window._applyLogVoice = setLogReaderMode;
window._applyLogVoiceRate = setLogReaderRate;
// Cel shading (Settings → Cel Shading): 'off', 'on' (GLASS 2's banded light and ink lines on the
// city, both halves at once) or 'comic' (the house style, gl/house-style.js: the city's ink at its
// numbers, two-tone light on people only, and heavier ink round every figure in every view). windshield.js loads lazily, so the
// answer is left on window for it to pick up when it does, and handed to its `__setCelTune` when it
// already has (the next frame shows it), which keeps the city's ink off on a phone. The figures'
// views read `__houseComic` every frame.
// `shadows` 'real' (Settings -> Shadows -> Traditional) keeps the ink but gives back smooth light
// and soft shadows everywhere (house-style.js comicLightOn).
window._applyCelShade = (mode, shadows) => {
	const real = shadows === 'real';
	const t = cityTuneFor(mode, real);
	window.__celShadePending = t;
	window.__houseComic = mode === 'comic' ? 1 : 0;
	window.__houseRealShadow = real ? 1 : 0;
	window.__setCelTune?.(t);
};
// Renderer (Settings → Renderer): 'auto', 'full' (GLASS 2) or 'lite' (GLASS Lite), handed to
// windshield.js `setGlassMode` the same way. Only a CHANGE is passed on, because applySettings runs
// on every pill press.
let glassPicked = null;
window._applyGlass = (mode) => {
	mode = mode === '2' ? 'auto' : mode === '1' ? 'lite' : (mode === 'full' || mode === 'lite' ? mode : 'auto');
	if (mode === glassPicked) return;
	glassPicked = mode;
	window.__glassModePending = mode;
	window.__setGlassMode?.(mode);
};
// Settings → Graphics. The frame cap wraps requestAnimationFrame for every view (shared/frame-pace.js);
// GLASS's options go to windshield.js `setGfx` the same way as the renderer, and only on a change.
window._applyFrameCap = setFrameCap;
let gfxPicked = null;
window._applyGfx = (g) => {
	const key = JSON.stringify(g);
	if (key === gfxPicked) return;
	gfxPicked = key;
	window.__gfxPending = g;
	// the same choice for ROOM (gl/room-renderer.js render), which doesn't load windshield.js
	window.__gfxResScale = { '75': 0.75, '50': 0.5 }[g?.res] || 1;
	window.__setGfx?.(g);
};
// GLASS Lite taking over from a struggling GLASS 2 (windshield.js watchStruggle), said once.
window.addEventListener("glass:lite", () => {
	appendHtml(`<div class="system">This device was struggling with the 3-D view, so it has switched to GLASS Lite: the same city, drawn from a baked copy. Tablet → Settings → Renderer changes it.</div>`);
});
// Interface Sounds (Settings → Accessibility): the click a button makes. On by default.
window._applyUiSound = setUiSoundMode;
// Interface → Cockpit: the skin over this client (osiris.js). Loaded the first time it's asked
// for, so a player on the classic client never fetches it. `settings` is kept in step because
// the skin's own CLASSIC switch saves through a fresh copy, and a later save from this one
// would otherwise put the skin back.
let _skinMod = null;
// The player's keys (Settings → Controls, /shared/keybinds.js): kept in this copy of the settings too,
// since a save from here writes the whole object.
window._applyKeys = (k) => {
	settings.keys = { ...(k || {}) };
	if (!Object.keys(settings.keys).length) delete settings.keys;
	setKeyOverrides(k || {});
};
window._applySkin = (v) => {
	settings.skin = v;
	if (v !== "osiris" && !_skinMod) return;
	(_skinMod ||= import("./osiris.js")).then((m) => m.setSkin(v)).catch((e) => console.warn("cockpit skin failed to load", e));
};
initUiSound();
initNativeControls();

applySettings(settings);
// Mobile vs. desktop layout is auto-detected per device at launch — there is no
// user toggle for that (data-density above). The Smart bar (#smart-bar,
// data-smart-ui) is always on, every device — applySettings pins it.
applyMobileScale();

// Keep the density flag honest as the window changes shape. Only re-applies when
// the class actually flips, so an ordinary resize doesn't churn the whole
// stylesheet — and applySettings is what writes data-density, so this is the one
// call that has to happen.
function syncDensity() {
	const want = _isMobile() ? "compact" : "comfortable";
	if (settings.density !== want) {
		settings.density = want;
		applySettings(settings);
		if (want === "compact") setupMobilePane();
	}
	applyMobileScale();
}
window.addEventListener("resize", syncDensity);
window.addEventListener("orientationchange", syncDensity);

// Load any dev-panel overrides for the interface/game SFX catalog (the poker
// table + the hacking/lock minigames) so tuned cues take effect. Fire-and-forget;
// if it fails the built-in defaults from /shared/sfx-catalog.js stand.
fetch("/api/audio/interface-sfx")
	.then((r) => (r.ok ? r.json() : []))
	.then((rows) => {
		const list = Array.isArray(rows) ? rows : [];
		window.SFXCatalog?.applyOverrides(list);
		// The procedural tables ride the same override rows under reserved ids,
		// so tuning a material in the dev panel reaches the live generators.
		window.ProceduralSFX?.applyOverrides(list);
	})
	.catch(() => {});

// The district legend (regional-map tint, legend swatches, tile tooltip) comes off
// the server's own district rows. It used to be a hardcoded table in minimap.js
// that someone had to remember to extend, and four districts were missed — the
// Wilds among them, 3,471 tiles with no colour on the map. Same fire-and-forget
// shape as the SFX catalog above: the map renders without it (tiles fall back to
// terrain, which is what colours most of them anyway) and re-renders once it lands.
fetch("/api/districts")
	.then((r) => (r.ok ? r.json() : null))
	.then((d) => d?.districts && setDistrictLegend(d.districts))
	.catch(() => {});

// Mobile area-pane. The resize-handle bar is always visible and hosts the toggle
// (▼/▲); tapping it is the player's choice, and that choice is remembered.
//
// ⚠ IT STARTS OPEN. It used to start collapsed on every load, and on a phone the
// pane IS the room: the name, the prose, the exits and every tappable NPC and
// object. A player who had not found the orange bar saw an empty log under a
// room name and nothing to press but the d-pad. A player who collapses it gets it
// collapsed again next time (MOB_PANE_KEY).
//
// Wired once, the first time the layout is compact — at load for a phone, or on
// the resize that flips a desktop window into the compact class (syncDensity
// calls this). Without that second entry point the handle would appear with the
// chrome but do nothing until a refresh.
const MOB_PANE_KEY = "architect_mob_pane_open";
let _mobilePaneWired = false;
function setupMobilePane() {
	if (_mobilePaneWired) return;
	_mobilePaneWired = true;
	const _areaPane = document.getElementById("area-pane");
	const _toggleBar = document.getElementById("area-toggle-bar");
	const _toggleBtn = document.getElementById("area-pane-toggle");

	const _resizeHandle = document.getElementById("look-resize-handle");

	const _preferOpen = () => {
		try { return localStorage.getItem(MOB_PANE_KEY) !== "0"; } catch { return true; }
	};

	function _setAreaPane(open) {
		_areaPane.classList.toggle("mob-pane-hidden", !open);
		if (open) {
			// Reset to auto-fit so a stale saved height doesn't keep pane at 0
			_areaPane.style.height = "";
			_areaPane.style.maxHeight = "";
			_resizeHandle?.classList.remove("manual");
			localStorage.removeItem("lookPaneHeight");
		}
		if (_toggleBtn) _toggleBtn.textContent = open ? "▲" : "▼";
		_resizeHandle?.setAttribute("aria-expanded", open ? "true" : "false");
	}

	// Hide the old toggle bar — the handle button replaces it
	if (_toggleBar) _toggleBar.style.display = "none";

	// The handle is the pane's only control on a phone, so it is a button to a
	// screen reader and a keyboard as well as to a thumb.
	if (_resizeHandle) {
		_resizeHandle.setAttribute("role", "button");
		_resizeHandle.setAttribute("tabindex", "0");
		_resizeHandle.setAttribute("aria-controls", "area-pane");
		_resizeHandle.setAttribute("aria-label", "Show or hide the room");
	}

	_setAreaPane(_preferOpen());

	// An app that MOUNTS INTO THE PANE opens it, whatever the player keeps it at — so a player
	// who arrived already inside one of these (logging in aboard an aircraft is how this was
	// found) is not handed an app rendered into a pane they cannot see: no cockpit, no controls,
	// just the log pane and a d-pad offering directions. The apps announce themselves rather than
	// being listed here, so a new one is covered by dispatching the same event.
	//
	// `_claimed` is the last word either event said. Several closers release unconditionally (the
	// depot, the cockpit), which is why it is a flag and not a count: a count would go negative on
	// the first close of something that was never open, and read "free" while a cab was mounted.
	//
	// data-pane-claimed tells the stylesheet as well: while an app owns the pane, the map and d-pad
	// band folds away (styles.css). Nobody walks from the d-pad mid-seat or mid-minigame, and on a
	// 664px screen that band is 121px the app would otherwise be clipped or scrolled for.
	let _claimed = false;
	const _markClaimed = (on) => {
		if (on) document.documentElement.dataset.paneClaimed = "1";
		else delete document.documentElement.dataset.paneClaimed;
	};
	window.addEventListener("pane:claimed", () => { _claimed = true; _markClaimed(true); _setAreaPane(true); });
	window.addEventListener("pane:released", () => { _claimed = false; _markClaimed(false); _setAreaPane(_preferOpen()); });

	// Clicking anywhere on the handle bar toggles the pane.
	// Guard: ignore if the touch/click was part of a drag (moved more than 4px).
	let _handleDragged = false;
	const _toggle = () => {
		const open = _areaPane.classList.contains("mob-pane-hidden");
		_setAreaPane(open);
		// Only a player's own tap becomes the preference; an app claiming the pane does not.
		try { localStorage.setItem(MOB_PANE_KEY, open ? "1" : "0"); } catch { /* private mode */ }
	};
	_resizeHandle?.addEventListener("touchstart", () => { _handleDragged = false; }, { passive: true });
	_resizeHandle?.addEventListener("touchmove",  () => { _handleDragged = true;  }, { passive: true });
	_resizeHandle?.addEventListener("click", () => {
		if (_handleDragged) return;
		_toggle();
	});
	_resizeHandle?.addEventListener("keydown", (e) => {
		if (e.key !== "Enter" && e.key !== " ") return;
		e.preventDefault();
		_toggle();
	});

	// When the soft keyboard appears, shrink the body to the visual viewport
	// height so the bottom bar (dpad/cmds/input) stays pinned just above the
	// keyboard and #output (flex:1) fills whatever space remains.
	if (window.visualViewport) {
		const _output = document.getElementById("output");
		let _fullVH = window.visualViewport.height;
		let _paneWasOpen = false;
		let _kbUp = false;

		window.visualViewport.addEventListener("resize", () => {
			const vh = window.visualViewport.height;
			// ⚠ A SHRINKING VIEWPORT IS ONLY A KEYBOARD ON A DEVICE THAT HAS ONE. Docking devtools to
			// the bottom of a desktop window shrinks the visual viewport by exactly the same shape as a
			// soft keyboard opening, so this closed the area pane on a machine with no keyboard to open
			// — and it only reopens if the pane happened to be open at that moment. The pane holds the
			// flight sim, whose canvas is then 0×0, and paintWindshield returns on its first line, so
			// the whole renderer silently stops. That reads as "the 3-D view will not load".
			const keyboardUp = _isTouch && vh < _fullVH * 0.75;
			if (keyboardUp) {
				document.body.style.height = vh + "px";
				window.scrollTo(0, window.visualViewport.offsetTop);
				// data-kb folds the map and d-pad band away while typing (styles.css); nobody
				// thumbs a direction with the keyboard up, and it is room the log needs.
				document.documentElement.dataset.kb = "up";
				// Recorded on the way UP only: a keyboard that resizes twice while open (the
				// suggestion strip appearing) must not overwrite "was open" with "is collapsed".
				if (!_kbUp) _paneWasOpen = !_areaPane.classList.contains("mob-pane-hidden");
				_kbUp = true;
				// ⚠ NOT WHEN AN APP OWNS THE PANE. A room description can fold away while you
				// type; a text cockpit or a seat cannot, because it is the thing being typed to.
				// Collapsing it was how a text-rung pilot on a phone lost the instruments the
				// moment they opened the keyboard to fly.
				if (!_claimed) _setAreaPane(false);
			} else {
				_fullVH = vh;
				document.body.style.height = "";
				delete document.documentElement.dataset.kb;
				if (_kbUp && _paneWasOpen) _setAreaPane(true);
				_kbUp = false;
				_output.scrollTop = _output.scrollHeight;
			}
		});
	}
}
if (_isMobile()) setupMobilePane();
// ⚠ `_isMobile()` IS READ ONCE, AT LOAD, and `mob-pane-hidden` is `display:none !important`
// with no media query behind it — so a window that STARTS under 720px collapses the area pane
// and keeps it collapsed at every width afterwards, because only a tap on the handle clears it.
// Opening devtools side-docked is how a desktop hits that: the page reloads narrow, boots into
// the mobile layout, and the pane never comes back however wide the window gets. Restore it when
// the viewport crosses back over the breakpoint. Non-touch only, and it only ever UN-hides — a
// real handset keeps every bit of its behaviour, and a deliberate tap-to-close still closes.
if (!_isTouch) {
	window.addEventListener("resize", () => {
		if (window.innerWidth >= 720) document.getElementById("area-pane")?.classList.remove("mob-pane-hidden");
	});
}

listenForSettingsChanges((s) => {
	applySettings(s);
	applyMobileScale();
});
initAudio();

async function saveOrigin(text) {
	const token = sessionStorage.getItem("devpanel-token");
	const res = await fetch("/api/players/me/profile", {
		method: "PUT",
		headers: {
			"Content-Type": "application/json",
			...(token ? { Authorization: `Bearer ${token}` } : {}),
		},
		body: JSON.stringify({ origin_fragment: text }),
	})
		.then((r) => r.json())
		.catch(() => ({ error: "Request failed" }));
	if (res.error) {
		appendMsg(res.error, "error");
		return false;
	}
	if (state.player)
		state.player.origin_fragment = text;
	return true;
}

// saveAndApply is called after settings.js mutates the settings object in-place
initSettingsUI(
	settings,
	() => {
		saveSettings(settings);
		applySettings(settings);
		applyMobileScale();
		refreshTempDisplay();
	},
	{
		sendCmd,
		notify: (msg) => appendMsg(msg, "system"),
		confirm: (msg, onYes) => showConfirmDialog(msg, onYes),
	},
);

// The login screen's own settings panel (the header cog needs a session).
{
	const btn = document.getElementById("auth-settings-btn");
	const panel = document.getElementById("auth-settings");
	if (btn && panel) {
		const show = (open) => {
			panel.hidden = !open;
			btn.setAttribute("aria-expanded", String(open));
		};
		btn.addEventListener("click", () => show(panel.hidden));
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && !panel.hidden) { show(false); btn.focus(); }
		});
		document.addEventListener("click", (e) => {
			if (!panel.hidden && !panel.contains(e.target) && e.target !== btn) show(false);
		});
		for (const [id, key] of [["opt-fontsize", "fontSize"], ["opt-motion", "motion"]]) {
			document.getElementById(id)?.addEventListener("click", (e) => {
				const opt = e.target.closest(".settings-opt");
				if (!opt) return;
				settings[key] = opt.dataset.value;
				saveSettings(settings);
				applySettings(settings);
				applyMobileScale();
			});
		}
		// Interface: the classic form or the Cockpit skin with its login terminal. A phone keeps
		// the classic layout whatever this says. A reload brings up the right login screen.
		const skinRow = document.getElementById("opt-skin");
		if (skinRow) {
			const mark = () => {
				const cur = settings.skin === "osiris" ? "osiris" : "classic";
				for (const b of skinRow.querySelectorAll(".settings-opt")) b.classList.toggle("selected",b.dataset.value === cur);
			};
			mark();
			skinRow.addEventListener("click", (e) => {
				const opt = e.target.closest(".settings-opt");
				if (!opt) return;
				const v = opt.dataset.value === "osiris" ? "osiris" : "classic";
				if ((settings.skin === "osiris" ? "osiris" : "classic") === v) return;
				settings.skin = v;
				saveSettings(settings);
				mark();
				const u = new URL(location.href);
				u.searchParams.delete("classic");
				location.replace(u.href);
			});
		}
	}
}

// Bridge for the hidden sound toggle in index.html (lives in the same
// secret-reveal panel as the MIS toggle) — it's plain inline markup, not a
// module, so it can't import settings.js directly.
window._setAudioEnabled = (enabled) => {
	if (!settings.audio) settings.audio = {};
	settings.audio.enabled = enabled;
	saveSettings(settings);
	applySettings(settings);
};

initThemeEditorOverlay();
mountCustomPanels(); // inject custom sections before the layout engine lays out
initSidebarOrder();
initVitalsReorder();
initScrollLock();
initLogTools();   // Ctrl+F over the log
initAutomation(); // triggers/timers/aliases — also registers the line observer
// The two stores that live outside automation.js, registered here so every
// config key is claimed before the first `config` reply can arrive.
setConfigTransport(sendRaw);
registerConfig('highlights', { load: loadHighlights, replace: replaceHighlights });
registerConfig('vars', { load: allVars, replace: replaceVars });
initCustomPanelButton();

// Net / WebSocket
initNet(handleServerMsg);
setWhoModalHandler(openWhoModal);
// The character breach board claims ping/scan/breach/abort while it is open — a
// text minigame runs entirely client-side, so there is nothing server-side to
// receive those words. Returns false when the board is shut, so the verbs stay
// available to whatever else owns them.
// The eight lazy rungs answer false until one is loaded (lazy-views.js).
setMinigameCommandHandler((cmd) => textRungCommand(cmd));

// Auth form: fill in the remembered name. The password is never stored
// (remember.js); a remembered browser signs in with a token instead.
const _savedUser = rememberedUser();
if (_savedUser) {
	document.getElementById("auth-username").value = _savedUser;
	document.getElementById("auth-remember").checked = true;
}
if (hasAutoLogin()) {
	// Auto-login is in flight (see net.js onOpen): hide the form to avoid a flash
	document.getElementById("auth-screen").style.display = "none";
}

// The 18+ warning, over whichever login screen this is. A saved login waits behind it.
initAdultGate(signInSaved);

// Re-check the Display Mode radio this machine last used, and open the
// disclosure if there was one. Runs before any auto-login hides the screen,
// which is fine — nothing here sends anything.
restoreDisplayRungPref();
// With the Cockpit skin on a desktop, the login is a terminal over the live city (login-terminal.js).
initLoginTerminal();
// ...and watch for the player actually pressing one, which is a different thing
// from the radio being checked: a restored choice only seeds an account that has
// none, a pressed one overrides whatever the account already had.
watchDisplayRungChoice();

// The login sigil's glow: a clone laid over the logo that fades in and out, so the
// blur is painted once instead of every frame. See #auth-ascii-glow in styles.css.
{
	const sigil = document.getElementById("auth-ascii");
	if (sigil && !document.getElementById("auth-ascii-glow")) {
		const glow = sigil.cloneNode(true);
		glow.id = "auth-ascii-glow";
		sigil.appendChild(glow);
	}
}

document.getElementById("auth-submit").addEventListener("click", doAuth);
document.getElementById("auth-password").addEventListener("keydown", (e) => {
	if (e.key === "Enter") doAuth();
});
document.getElementById("auth-username").addEventListener("keydown", (e) => {
	if (e.key === "Enter") doAuth();
});
document.getElementById("auth-handle").addEventListener("keydown", (e) => {
	if (e.key === "Enter") doAuth();
});

initGoogleSignIn();
initHumanCheck();

// A locked door is said on the page, not discovered after typing a whole form
// in. Login is untouched — this only removes the way IN to registration.
fetch("/api/registrations/status")
	.then((r) => r.json())
	.then((data) => {
		if (!data || data.open !== false) return;
		const notice = document.getElementById("auth-registrations-closed");
		const wrap = document.getElementById("auth-toggle-wrap");
		if (!notice || !wrap) return;
		notice.textContent = data.message || "";
		notice.style.display = "";
		wrap.style.display = "none";
		const guestWrap = document.getElementById("auth-guest-wrap");
		if (guestWrap) guestWrap.style.display = "none";
		if (state.isRegister) document.getElementById("auth-toggle-link").click();
		if (state.isGuest) document.getElementById("auth-guest-link").click();
	})
	.catch(() => {});

// Guest mode: the name is the only field. Everything else on the form belongs
// to an account, so it hides rather than sitting there unused. The server side
// is the auth_guest message (server/index.js).
document.getElementById("auth-guest-link").addEventListener("click", (e) => {
	if (state.isRegister) document.getElementById("auth-toggle-link").click();
	state.isGuest = !state.isGuest;
	const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? "" : "none"; };
	document.getElementById("handle-field").classList.toggle("visible", state.isGuest);
	for (const id of ["username-field", "password-field", "remember-field", "forgot-link-wrap", "auth-toggle-wrap"]) show(id, !state.isGuest);
	document.getElementById("auth-guest-text").textContent = state.isGuest ? "Have an account?" : "Just looking?";
	document.getElementById("auth-guest-link").textContent = state.isGuest ? "Log in" : "Play as a guest";
	document.getElementById("auth-submit").textContent = state.isGuest ? "Play" : "Enter";
	document.getElementById("auth-error").textContent = "";
	if (!e.isTrusted) return;
	const status = document.getElementById("auth-mode-status");
	if (status)
		status.textContent = state.isGuest
			? "Guest mode. Only a name is needed. Name field added above."
			: "Login mode.";
	document.getElementById(state.isGuest ? "auth-handle" : "auth-username").focus();
});

document.getElementById("auth-toggle-link").addEventListener("click", (e) => {
	state.isRegister = !state.isRegister;
	document
		.getElementById("handle-field")
		.classList.toggle("visible", state.isRegister);
	// biological sex & sexuality now live in the chargen section, not registration
	document.getElementById("email-field").style.display = state.isRegister
		? ""
		: "none";
	document.getElementById("forgot-link-wrap").style.display = state.isRegister
		? "none"
		: "";
	document.getElementById("auth-toggle-text").textContent = state.isRegister
		? "Have an account?"
		: "No account?";
	document.getElementById("auth-toggle-link").textContent = state.isRegister
		? "Login"
		: "Register";
	document.getElementById("auth-submit").textContent = state.isRegister
		? "Register"
		: "Enter";
	// A password manager should OFFER TO GENERATE on the register form and offer
	// to fill on the login form, and it decides which off this attribute alone.
	// It was hardcoded to current-password, so registering prompted for an
	// existing password that by definition does not exist yet — worst for exactly
	// the players who lean hardest on a manager, since a generated password is
	// the least dictatable string on the screen.
	document.getElementById("auth-password").autocomplete = state.isRegister
		? "new-password"
		: "current-password";
	// Same story for the username box. Tagged `username`, a phone fills it with
	// the saved email address on the register form, and the server refuses an @
	// in a username, so a new player was turned away whatever name they typed in
	// Handle. Register mode asks for a fresh name; login still offers the saved one.
	document.getElementById("auth-username").autocomplete = state.isRegister
		? "off"
		: "username";
	// Say what just changed, then land focus on the first field that appeared.
	// The reveal is silent otherwise: two required fields materialise ABOVE the
	// toggle, and the first anyone hears of the handle is the form rejecting them
	// for leaving it blank.
	//
	// GATED ON isTrusted. The registrations-closed check above flips this toggle
	// with a synthetic .click() when a fetch resolves — seconds after load, with
	// no gesture behind it. Announcing and grabbing focus there would yank the
	// caret out of whatever the player had already started typing. A synthetic
	// click reports isTrusted false, so only a real press moves anything.
	if (!e.isTrusted) return;
	const status = document.getElementById("auth-mode-status");
	if (status)
		status.textContent = state.isRegister
			? "Register mode. Handle and email fields added above."
			: "Login mode. Handle and email fields removed.";
	if (state.isRegister) document.getElementById("auth-handle").focus();
	else document.getElementById("auth-username").focus();
});

// ⚠ THE COPY THAT USED TO LIVE HERE CLEARED THE TRANSFORM WITHOUT PINNING THE
// BOX FIRST, SO A PLAIN CLICK MOVED THE WINDOW. Both of these open centred on
// `left: 50%` + `translateX(-50%)`; drop the transform on pointerdown and
// `left: 50%` now means "left EDGE at the middle", so the box jumped half its
// own width right the instant you pressed the title bar — before any
// pointermove, which is why a click that dragged nothing still displaced it and
// only a real drag put it back. On a narrow window that took the ✕ off screen.
// arrest.js, tablet-os.js and workspace.js all write the measured rect into
// left/top before clearing; this was the one that didn't.
//
// Imported rather than repaired, because confirm.js exports it to stop exactly
// this ("a third copy would be a third copy") and the two were otherwise
// identical line for line.
//
// Forgot password window
const _forgotWindow = document.getElementById("forgot-window");
makeDraggable(_forgotWindow, document.getElementById("forgot-drag-handle"));

// The Send button only ever asks "has an address been typed". It used to ask the
// SERVER whether a username existed — which is what made this window an
// account-enumeration tool — and the answer decided both the button state and a
// masked address shown below it. Now the window can't tell you whether an
// account is real, and neither can the reply when you submit.
function syncForgotSubmit() {
	const email = document.getElementById("forgot-email").value.trim();
	document.getElementById("forgot-submit").disabled = !email;
}

function openForgotWindow() {
	document.getElementById("forgot-message").textContent = "";
	_forgotWindow.style.display = "";
	_forgotWindow.style.transform = "translateX(-50%)";
	_forgotWindow.style.left = "50%";
	_forgotWindow.style.top = "20%";
	// #auth-email is the register form's field, so this is empty in the ordinary
	// case and carries the address in the one that matters: registered a minute
	// ago, never got the mail, already typed it once.
	document.getElementById("forgot-email").value =
		document.getElementById("auth-email").value.trim();
	syncForgotSubmit();
}

document
	.getElementById("auth-forgot-link")
	.addEventListener("click", openForgotWindow);
document.getElementById("forgot-close-btn").addEventListener("click", () => {
	_forgotWindow.style.display = "none";
});
document
	.getElementById("forgot-submit")
	.addEventListener("click", doForgotPassword);
document.getElementById("forgot-email").addEventListener("input", syncForgotSubmit);
document.getElementById("forgot-email").addEventListener("keydown", (e) => {
	if (e.key === "Enter" && e.target.value.trim()) doForgotPassword();
});

// Reset password window
const _resetWindow = document.getElementById("reset-screen");
makeDraggable(_resetWindow, document.getElementById("reset-drag-handle"));
document.getElementById("reset-close-btn").addEventListener("click", () => {
	_resetWindow.style.display = "none";
	// ⚠ PUT THE LOGIN BACK. Arriving on a reset link hides #auth-screen, so
	// hiding this window without restoring it left a blank page that only a
	// reload recovered from. The success path below and the verify screen's back
	// link both already did this; the ✕ was the one way out that didn't.
	document.getElementById("auth-screen").style.display = "flex";
});

// Detect reset token in URL
const _resetToken = new URLSearchParams(location.search).get("reset_token");
if (_resetToken) {
	// Stripped immediately rather than on the way out: until this runs the token
	// sits in the address bar, in history, and in the Referer of anything the
	// page fetches. doResetPassword uses the captured value, not the URL, so
	// taking it out of the URL now costs nothing.
	history.replaceState({}, "", location.pathname);
	document.getElementById("auth-screen").style.display = "none";
	_resetWindow.style.display = "";
}
document
	.getElementById("reset-submit")
	.addEventListener("click", () => doResetPassword(_resetToken));

// Detect verify token in URL
const _verifyToken = new URLSearchParams(location.search).get("verify_token");
if (_verifyToken) {
	document.getElementById("auth-screen").style.display = "none";
	fetch("/api/auth/verify-email", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ token: _verifyToken }),
	}).then(r => r.json()).then(data => {
		history.replaceState({}, "", location.pathname);
		if (data.error) {
			showVerifyScreen("", data.error + " You can request a new link below.");
		} else {
			const errEl = document.getElementById("auth-error");
			errEl.textContent = "Email verified. You can now log in.";
			errEl.style.color = "var(--accent)";
			document.getElementById("auth-screen").style.display = "flex";
		}
	}).catch(() => {
		showVerifyScreen("", "Verification failed. Please try again or request a new link.");
	});
}

// Verify screen wiring
document.getElementById("verify-resend-btn").addEventListener("click", doResendVerification);
document.getElementById("verify-back-link").addEventListener("click", () => {
	document.getElementById("verify-screen").style.display = "none";
	document.getElementById("auth-screen").style.display = "flex";
	history.replaceState({}, "", location.pathname);
});

// Command input
initInput({ saveOrigin, notify: (msg) => appendMsg(msg, "system") });
// The mic button beside it. Mounts hidden; the Voice Input setting is what
// reveals it, and it is off by default.
initDictation();
// …and the reader that speaks the log back. Observes #output, so it reads
// whatever reaches the log rather than hooking the three append helpers.
initLogReader();
// Focus trapping / Escape / focus-return for every floating panel, wired once
// rather than forty times. Observes the DOM, so a panel added later gets it free.
initA11yFocus();

// Panels
initTradePanel();
initRecipesPanel();
initStatsPanel();
initSkillsPanel();
initContainerPanel();
initWorkspacePanel();
initLootPanel();
initDialogue();
initForecast();
initWhisperPanel();
initWho();
initPlayersPanel();
initInsurancePanel();
initWantedHud();
// The wardrobe, ATM, wall TV, media deck and music player init when they first load
// (lazy-views.js), not here.

// No world sound behind the login: SIREN's sfx and ambient buses stay shut while it shows.
{
	const auth = document.getElementById('auth-screen');
	const sync = () => window.AudioEngine?.holdWorld?.(!!auth && auth.style.display !== 'none' && getComputedStyle(auth).display !== 'none');
	if (auth) new MutationObserver(sync).observe(auth, { attributes: true, attributeFilter: ['style', 'class'] });
	sync();
	window.addEventListener('load', sync);
}

window.addEventListener('game-disconnect', () => {
	stopMusicPlayer();
	stopEngineAudio();
	window.AudioEngine?.stop('music');
	window.AudioEngine?.stop('ambience');
	// Close the full-screen map popup (and its tooltip) — a disconnected map is stale
	// and can't be interacted with anyway.
	document.getElementById('map-panel')?.classList.remove('active');
	const mapTip = document.getElementById('map-tooltip');
	if (mapTip) mapTip.style.display = 'none';
});

// A device that can't keep up with a 3-D seat is told, once, that the text version exists.
// windshield.js raises `glass:struggling` when a view has held under ~12fps for six seconds on a
// touch device. Offered once per device (not per session: a phone that struggles is a phone that
// will struggle again, and the player has heard it), never to a player already on a text rung,
// and it changes nothing unless tapped. The rung is read when a seat is taken, so it says so.
const TEXT_OFFER_KEY = "architect_text_views_offered";
window.addEventListener("glass:struggling", () => {
	const rung = state.player?.displayRung;
	if (rung === "textgames" || rung === "log") return;
	try {
		if (localStorage.getItem(TEXT_OFFER_KEY)) return;
		localStorage.setItem(TEXT_OFFER_KEY, "1");
	} catch { /* private mode: offer anyway, just this once */ }
	appendHtml(
		`<div class="system">This device is struggling with the 3-D view. Every seat and minigame also comes in text, and it plays the same game: `
		+ `<span class="action-link" data-action="cmd" data-cmd="displaymode textgames">switch to text views</span>. `
		+ `It takes over from the next seat you take. Tablet → Settings → Accessibility → Display Mode puts it back.</div>`,
	);
});

// Wire signout
function doSignout() {
	// Flag to prevent auto-login on next page load
	// Guarded: with storage blocked this used to throw first, and none of the
	// sign-out below ran, so the saved login survived.
	sessionSet("signed-out", "1");
	// Signing out forgets the saved login here, and tells the server to end every
	// saved login of this player, so a copied token stops working too. The name
	// stays in the form.
	sendRaw({ type: "auth_forget" });
	forgetRememberToken();
	forgetWhisperHistory();   // private messages don't outlive the session on a shared machine
	sessionRemove("reconnect-token");
	sessionRemove("game-switch-token");
	closeConnection();
	// ⚠ LET GO OF THE GPU BEFORE THE RELOAD. Reloading a page with GLASS's context live
	// sometimes hung: the old page stopped responding and the new one wasn't even
	// requested for up to a minute. Losing the contexts first made the reload instant in
	// the one test where it was tried (David, 2026-12-01).
	for (const c of document.querySelectorAll("canvas")) {
		try {
			const gl = c.getContext("webgl2") || c.getContext("webgl");
			gl?.getExtension("WEBGL_lose_context")?.loseContext();
		} catch { /* a 2-D canvas, or already gone */ }
	}
	// The engine has no `ctx` property; this used to read one and silence nothing.
	try { window.AudioEngine?.silence?.(); } catch { /* no audio yet */ }
	try { speechSynthesis?.cancel(); } catch { /* no Web Speech */ }
	location.reload();
}
// The intro's start gate offers Log off before the header exists (intro-cinematic.js).
window.__doSignout = doSignout;
installErrorRing();
// No browser right-click menu over any 3D view (GLASS, ROOM, the stages,
// the broadcasts): right button belongs to the camera and the scene. Text,
// inputs and links keep their menu, so copy/paste still works.
document.addEventListener("contextmenu", (e) => {
	if (e.target instanceof HTMLCanvasElement) e.preventDefault();
});
document.getElementById("feedback-btn").addEventListener("click", () => openFeedback());
initVoiceButton();
document.getElementById("signout-btn").addEventListener("click", () => {
	// A guest has no password: signing out forgets the only key back to the
	// character, so this outranks the safe-at-home shortcut.
	if (state.player?.role === "guest") {
		showDangerDialog({
			title: "Sign Out",
			prompt: "You're playing as a guest. Signing out forgets this character for good, and nobody can bring it back. Type register first to give it a login.",
			confirmLabel: "Lose This Character",
		}, doSignout);
		return;
	}
	// Safe at home (your own locked apartment) — no warning, just log out.
	if (state.currentZone && state.currentZone === state.player?.home_zone) {
		doSignout();
		return;
	}
	showDangerDialog({
		title: "Sign Out",
		prompt: "Your body stays asleep exactly where you log out. It'll remain in the world, vulnerable to anyone who finds it, until you return. Get somewhere safe (your apartment, locked) before signing out here.",
		confirmLabel: "Sign Out Anyway",
	}, doSignout);
});

// Mobile command fan-out: toggle the quick-cmds popup above the bar.
{
	const fanBtn = document.getElementById("cmd-fan-btn");
	const quickCmds = document.getElementById("quick-cmds");
	if (fanBtn && quickCmds) {
		fanBtn.addEventListener("click", (e) => {
			e.stopPropagation();
			quickCmds.classList.toggle("open");
		});
		// Close after picking a command, or when tapping outside the popup.
		quickCmds.addEventListener("click", () =>
			quickCmds.classList.remove("open"),
		);
		document.addEventListener("click", (e) => {
			if (!quickCmds.contains(e.target) && e.target !== fanBtn) {
				quickCmds.classList.remove("open");
			}
		});
	}
}

// Quick-cmd buttons
document.querySelectorAll(".qcmd[data-cmd]").forEach((btn) => {
	btn.addEventListener("click", () => sendCmd(btn.dataset.cmd));
});

// Wake button — the sleep bar's only control. Sends the verb like any other
// button; the server's sleep_state reply is what hides the bar again, so the
// button never has to guess whether it worked.
document
	.getElementById("sleep-wake-btn")
	?.addEventListener("click", () => sendCmd("wake"));
document
	.querySelector(".qcmd[data-open-equip]")
	?.addEventListener("click", () => {
		import("./panels/tablet-os.js").then((m) => m.openTabletToInventory());
	});
document
	.querySelector(".qcmd[data-open-gear]")
	?.addEventListener("click", () => {
		import("./panels/tablet-os.js").then((m) => m.openTabletToLoadout());
	});
document
	.getElementById("debug-whisper-btn")
	?.addEventListener("click", debugFakeWhisper);
window._sendRaw = sendRaw;

// HUD minimap tap → the tablet Map app, nothing else. It used to send the typed
// `map` verb, which printed the text map and dropped GLASS. Only the first click
// of a double-click acts; the delegated dblclick in minimap.js would open it again.
document.getElementById("minimap-grid-hud")?.addEventListener("click", (e) => {
	if (e.detail > 1) return;
	import("./panels/tablet-os.js").then((m) => m.openTabletToMap());
});

// Mobile chat button → tablet Chat app (replaces the floating whisper window)
document
	.getElementById("mobile-chat-btn")
	?.addEventListener("click", () => {
		import("./panels/tablet-os.js").then((m) => m.openTabletToChat());
	});

// Fire a d-pad button's command on RELEASE, not press — and only if the finger
// is still over the button it started on. Holding does nothing until you let
// go; sliding off before releasing cancels, so a fat-finger misplacement can be
// corrected by dragging away instead of committing to the wrong direction. A
// quick tap still works (press + release on the same button). Pointer events
// cover both touch and mouse; loc-dpad can show on desktop too.
function wireDpadPressRelease(container) {
	if (!container) return;
	let active = null; // the button currently pressed
	const isOver = (btn, x, y) => {
		const el = document.elementFromPoint(x, y);
		return !!el && (btn === el || btn.contains(el));
	};
	container.addEventListener("pointerdown", (e) => {
		const btn = e.target.closest(".dpad-btn[data-cmd]");
		if (!btn) return;
		e.preventDefault();
		active = btn;
		btn.classList.add("dpad-pressing");
		btn.setPointerCapture?.(e.pointerId);
	});
	container.addEventListener("pointermove", (e) => {
		if (!active) return;
		const on = isOver(active, e.clientX, e.clientY);
		active.classList.toggle("dpad-pressing", on);
		active.classList.toggle("dpad-cancel", !on);
	});
	const end = (e, commit) => {
		if (!active) return;
		const btn = active;
		active = null;
		btn.classList.remove("dpad-pressing", "dpad-cancel");
		if (commit && isOver(btn, e.clientX, e.clientY)) sendCmd(btn.dataset.cmd);
	};
	container.addEventListener("pointerup", (e) => end(e, true));
	container.addEventListener("pointercancel", (e) => end(e, false));
}

// The corner buttons on both pads: go home, and (staff only) free look. A plain
// click, not press-release: they aren't directions and have no exit to light up.
for (const b of document.querySelectorAll("[data-home-cmd]"))
	b.addEventListener("click", () => sendCmd(b.dataset.homeCmd));

// THE ROOM BUTTON IS THE WAY INTO THE 3-D WORLD. On a desktop it opens the world itself where you are: in a building, the
// room drawn inside the city (`room world`, docs/proposals/one-world-interiors.md); on a street tile, the street on foot.
// A phone opens the Room Stage, as before. Pressed again it shuts whichever is up. Its state comes from setRoomButton
// (render.js). Free look stays the staff's camera for flying about anywhere (.dpad-freelook-btn).
const roomBtnPhone = () => { try { return matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600; } catch { return false; } };
for (const b of document.querySelectorAll(".dpad-room-btn"))
	b.addEventListener("click", () => {
		// walking a building in GLASS: the view goes, and the server lets the room go
		if (freelookInside()) { closeFreelook({ byPlayer: true }); setRoomButton({ open: false }); sendCmd("room close"); return; }
		sendCmd(b.dataset.room === "open" ? "room close" : roomBtnPhone() ? "room" : "room world");
	});

// Mobile dpad — send movement commands without opening the keyboard
wireDpadPressRelease(document.getElementById("mob-dpad"));

// The d-pad's centre cell cycles the button size small → medium → large,
// resizing every button via [data-dpad-size] on <html>. Persisted per browser.
const mobDpadSize = document.getElementById("mob-dpad-size");
if (mobDpadSize) {
	const SIZES = ["small", "medium", "large"];
	const applyDpadSize = (size) => {
		if (size === "small") delete document.documentElement.dataset.dpadSize;
		else document.documentElement.dataset.dpadSize = size;
		mobDpadSize.title = `D-Pad size: ${size} (tap to change)`;
	};
	const savedSize = localGet("architect_dpad_size");
	applyDpadSize(SIZES.includes(savedSize) ? savedSize : "small");
	mobDpadSize.addEventListener("click", () => {
		const cur = document.documentElement.dataset.dpadSize || "small";
		const next = SIZES[(SIZES.indexOf(cur) + 1) % SIZES.length];
		localSet("architect_dpad_size", next);
		applyDpadSize(next);
	});
}
// Location d-pad — movement + size toggle (auto fills available space up to the
// max; the resize button overrides with fixed 100% / 50% sizes)
const locDpad = document.getElementById("loc-dpad");
if (locDpad) {
	const MODES = ["auto", "full", "half"];
	const GLYPH = { auto: "⤢", full: "▣", half: "▪" };
	const resizeBtn = locDpad.querySelector(".dpad-resize-btn");
	const applyMode = (mode) => {
		locDpad.dataset.dpadMode = mode;
		if (resizeBtn) {
			resizeBtn.textContent = GLYPH[mode];
			resizeBtn.title = `D-Pad size: ${mode} (click to change)`;
		}
	};
	const saved = localGet("architect_dpad_mode");
	applyMode(MODES.includes(saved) ? saved : "auto");
	resizeBtn?.addEventListener("click", () => {
		const next = MODES[(MODES.indexOf(locDpad.dataset.dpadMode) + 1) % MODES.length];
		localSet("architect_dpad_mode", next);
		applyMode(next);
	});
	wireDpadPressRelease(locDpad);
}

// WASD keyboard movement — the location d-pad's centre button arms a mode where
// W/A/S/D drive N/W/S/E without opening the command box. Desktop only (the
// button lives in the desktop sidebar's loc-dpad). While armed the mode "takes
// focus": we blur the command input and a window-capture keydown intercepts the
// movement keys before the auto-focus handler in input.js can grab them. Click
// the command box to type — that unarms nothing, but an editable target lets the
// keys through so you can still write commands.
const wasdBtn = document.getElementById("loc-dpad-wasd");
if (wasdBtn) {
	const WASD = { w: "n", a: "w", s: "s", d: "e", q: "in", z: "out", e: "u", c: "d" };
	const cmdInput = document.getElementById("cmd-input");
	const setArmed = (on) => {
		state.wasdMove = on;
		wasdBtn.setAttribute("aria-pressed", on ? "true" : "false");
		if (on) cmdInput?.blur();
	};
	wasdBtn.addEventListener("click", () => setArmed(!state.wasdMove));
	// Embarking an aircraft: W/A/S/D become flight controls, so drop walk-mode if it was armed
	// (otherwise the capture handler below eats the keys before the flight sim ever sees them).
	window.addEventListener("flightsim:open", () => { if (state.wasdMove) setArmed(false); });
	// …and any other 3-D seat, which says so through one event rather than through a list of panels
	// this file would have to be told about. The button is disabled while a seat is up as well as
	// disarmed: the guard above already makes the mode a no-op there, and a control that silently
	// does nothing when pressed is worse than one that says it is not available.
	window.addEventListener("seat:keyboard", (e) => {
		const seated = !!e.detail?.seated;
		if (seated && state.wasdMove) setArmed(false);
		wasdBtn.disabled = seated;
		wasdBtn.title = seated
			? "Keyboard movement: unavailable while a 3-D view has the keys"
			: `Keyboard movement: ${["north", "west", "south", "east", "in", "out", "up", "down"].map((d) => keyText("text." + d) + " " + d).join(" · ")}`;
	});
	window.addEventListener(
		"keydown",
		(e) => {
			// ⚠ A 3-D SEAT OWNS THESE LETTERS. seatHoldsKeyboard() is the derived answer — any seat is
			// mounted and the caret is not in a text field — so the cab, the wheelhouse, the helm, the
			// charter cabin and free look are all covered without being named; the two walk views below
			// claim no seat keyboard of their own and so are still asked for by hand.
			if (!state.wasdMove || seatHoldsKeyboard()) return;
			if (isFlightSimActive() || isHangarBayWalkActive()) return;
			if (e.ctrlKey || e.metaKey || e.altKey) return;
			// Let real text fields (command box, chat, tablet, dialogs) type normally.
			const tag = e.target.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || e.target.isContentEditable) return;
			const dir = WASD[keyFor(e, "text")];   // the letters are the player's (Settings → Controls)
			if (!dir) return;
			e.preventDefault();
			e.stopImmediatePropagation();
			sendCmd(dir);
		},
		true,
	);
}

// Poker command bar — buttons live in the area pane (re-rendered on every poker
// update, so this is delegated). data-cmd relays the real verb (labels may be
// aliases, e.g. "sit"→seat, "watch"→spectate); data-fill is an amount verb
// (bet/raise) — collect the amount via the themed confirm-window dialog and
// fire the full command.
document.getElementById("area-content")?.addEventListener("click", (e) => {
	const btn = e.target.closest(".poker-cmd");
	if (!btn) return;
	if (btn.dataset.fill != null) {
		const cmd = btn.dataset.fill.trim();
		const label = `${cmd[0].toUpperCase()}${cmd.slice(1)}`;
		// data-min carries the minimum legal wager — prefill it and floor the
		// input so the bet can't be submitted below the table minimum.
		const min = btn.dataset.min != null ? parseInt(btn.dataset.min, 10) : 1;
		showAmountDialog(
			{ title: label, prompt: `${label} how much?`, confirmLabel: label, min, value: min },
			(n) => sendCmd(`${cmd} ${n}`),
		);
	} else if (btn.dataset.cmd) {
		sendCmd(btn.dataset.cmd);
	}
});

// #output scrolls natively on touch (overflow-y: auto). A hand-rolled touchmove
// scroller used to sit here; it referenced two map elements that no longer exist,
// so it threw a ReferenceError on every touch of the log and never scrolled
// anything. Had it run, it would have scrolled on top of the native scroll.

// Raw directions the server's `go` understands as a leading disambiguator.
const RAW_DIRS = ["north", "south", "east", "west", "up", "down", "in", "out", "exit"];

// Output / area pane: click .action-link nodes to auto-run command
// Open or close a counted furniture entry ("Seven Dispensers" → the seven, by name).
//
// ⚠ IT WALKS TO ITS OWN LIST rather than asking the parent for `.furn-members`. A furniture line
// routinely holds several counted entries, and a `querySelector` on the shared parent returns the
// FIRST list on the line — so clicking the third group would open the first one's. The walk stops
// if it reaches the next group, which cannot happen while every toggle ships with a list, but is
// the difference between a bug and a no-op if that ever stops being true.
function toggleFurnGroup(el) {
	let n = el.nextElementSibling;
	while (n && !n.classList?.contains("furn-members")) {
		if (n.classList?.contains("furn-group")) return;
		n = n.nextElementSibling;
	}
	if (!n) return;
	const open = n.hasAttribute("hidden");
	n.toggleAttribute("hidden", !open);
	el.setAttribute("aria-expanded", open ? "true" : "false");
	el.classList.toggle("furn-open", open);
}
function handleActionLinkClick(e) {
	const el = e.target.closest(".action-link");
	if (!el) return;
	// An action link that is a real anchor (the accessibility listing uses them, so a screen
	// reader announces links) must not also navigate to "#".
	if (el.tagName === "A" && el.getAttribute("href") === "#") e.preventDefault();
	// Client-side links: answered HERE, never sent to the server. This is the
	// difference between a clickable "Yes" and a broken one — a y/n prompt like
	// auto-walk's is consumed by handleClientCommand BEFORE the socket, so a link
	// that used sendCmd would sail straight past the pending prompt and hand the
	// server a bare "y" to be confused by.
	if (el.dataset.clientCmd) {
		handleClientCommand(el.dataset.clientCmd, {});
		// The prompt is one-shot: once answered, retire every button in the pair so
		// a second click can't re-answer a question that is no longer being asked.
		const group = el.dataset.clientGroup;
		if (group) {
			for (const n of document.querySelectorAll(`[data-client-group="${CSS.escape(group)}"]`)) {
				n.classList.add("prompt-link-spent");
				delete n.dataset.clientCmd;
			}
		}
		return;
	}
	// Verbatim-command links (SIFT picks, RENT prompt, …) bypass the
	// action+target verb construction below and send the raw text as-is.
	if (el.dataset.rawCmd) {
		sendCmd(el.dataset.rawCmd, el.dataset.label);
		return;
	}
	// A COUNTED FURNITURE ENTRY OPENS RATHER THAN ACTING. "Seven Dispensers" is not a thing you can
	// examine — it is seven things — so the click reveals the list the server already shipped beside
	// it (hidden) and clicking again puts it away. No round trip: the members were in the pane all
	// along, which is also why this survives on a pane that is replaced wholesale on every look.
	if (el.dataset.expand) {
		toggleFurnGroup(el);
		return;
	}
	const action = el.dataset.action;
	const target = el.dataset.target;
	// Command links (data-action="cmd" data-cmd="…") send the verb verbatim —
	// used by the flight hangar/ramp service links (hangar/refuel/buy/embark/…).
	if (action === "cmd" && el.dataset.cmd) {
		sendCmd(el.dataset.cmd, el.dataset.label);
		return;
	}
	if (!action) return;
	// A VERB WITH NO OBJECT IS STILL A VERB. `teachVerb('yard')` — the no-target form, which 27
	// call sites across the game use — renders a link carrying `data-action` and nothing else, and
	// this used to return here and swallow the click. Every bare-verb teach link in the game was
	// dead: `drive`, `yard`, `haul`, `market`, `park`, `bounty`, `redeem`, `accessibility`, all of
	// them. They LOOKED like links, shimmered like links, and did nothing, which is worse than not
	// being links at all — the shimmer is the game promising a player that clicking is how this
	// works. Send the bare verb, which is exactly what the label says it is.
	if (!target) { sendCmd(action, el.dataset.label || action); return; }
	// Exit/building/room links carry data-dest (the destination name) — click by
	// name so SIFT reaches the specific location even when several exits share a
	// direction. data-target stays the raw direction for the dpad highlight.
	const dest = el.dataset.dest;
	// Enemy links carry a unique instance id so clicking a specific enemy targets
	// exactly that one — the only way to reach the second of two same-named enemies
	// (the typed "attack <name>" path can only ever hit the FATE default).
	const instanceId = el.dataset.instanceId;
	// Send the drawn direction alongside the name: the server resolves the name
	// within that direction, and falls back to plain movement if it can't.
	const destDir = dest && action === "go" && RAW_DIRS.includes((target || "").toLowerCase())
		? `${target.toLowerCase()} `
		: "";
	const cmd = dest
		? `go ${destDir}${dest.toLowerCase()}`
		: instanceId
			? `${action} ${instanceId}`
			: `${action} ${target.toLowerCase()}`;
	const label = el.dataset.label;
	sendCmd(cmd, label ? `${action} ${label}` : (dest ? `go ${dest}` : `${action} ${target.toLowerCase()}`));
}
document
	.getElementById("output")
	.addEventListener("click", handleActionLinkClick);
document
	.getElementById("area-pane")
	.addEventListener("click", handleActionLinkClick);
// The expander is a real control, so it takes the keys a control takes. It carries role="button"
// and tabindex="0" from the server, and without this it would be a thing a keyboard can focus and
// then not operate — which is worse than not being focusable at all.
document.getElementById("area-pane").addEventListener("keydown", (e) => {
	if (e.key !== "Enter" && e.key !== " ") return;
	const el = e.target?.closest?.("[data-expand]");
	if (!el) return;
	toggleFurnGroup(el);
	e.preventDefault();
});
// Minimap mounts: enterable-building tiles render as action-links (go <name>).
// Delegated on the containers so the constant innerHTML re-renders keep working.
for (const id of ["minimap-grid", "minimap-grid-mob", "minimap-grid-hud"]) {
	document.getElementById(id)?.addEventListener("click", handleActionLinkClick);
}

// Look pane / output pane resize handle
(function () {
	const handle = document.getElementById("look-resize-handle");
	const resetBtn = document.getElementById("look-resize-reset");
	const pane = document.getElementById("area-pane");
	const container = document.getElementById("output-container");
	const STORAGE_KEY = "lookPaneHeight";

	function setManual(heightPx) {
		pane.style.height = heightPx + "px";
		pane.style.maxHeight = "";
		handle.classList.add("manual");
		localStorage.setItem(STORAGE_KEY, heightPx + "px");
	}

	// Auto-fit ends the pane at the last thing you can click. describe.js prints
	// every list and link row above the prose, and the prose starts at .room-desc,
	// so the cut is the bottom of the last visible node before that span, plus the
	// pane's own bottom padding: the description sits below the bar, and dragging
	// the bar down (or scrolling the pane) is how you read it. Not the top of
	// .room-desc: it's a block with a top margin after a pre-wrap newline, which
	// would leave a blank line and a half above the bar. A pane with no .room-desc
	// (a cockpit, a minigame board, a depot counter) fits its whole content as
	// before. Compact skips this: the bar can't be dragged there, and the prose has
	// its own "+ more" clamp (render.js applyDescCollapse).
	function fitAuto() {
		pane.style.height = "";
		if (document.documentElement.getAttribute("data-density") === "compact") return;
		const desc = pane.querySelector("#area-content > .room-desc");
		if (!desc) return;
		let bottom = null;
		for (let n = desc.previousSibling; n && bottom == null; n = n.previousSibling) {
			let r = null;
			if (n.nodeType === Node.ELEMENT_NODE) r = n.getBoundingClientRect();
			else if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) {
				const range = document.createRange();
				range.selectNodeContents(n);
				r = range.getBoundingClientRect();
			}
			if (r && r.height > 0) bottom = r.bottom;
		}
		if (bottom == null) return;
		const top = pane.getBoundingClientRect().top - pane.scrollTop;
		const padBottom = parseFloat(getComputedStyle(pane).paddingBottom) || 0;
		const cut = Math.ceil(Math.min(bottom + padBottom, desc.getBoundingClientRect().top) - top);
		if (cut > 0) pane.style.height = cut + "px";
	}

	function setAuto() {
		pane.style.maxHeight = "";
		handle.classList.remove("manual");
		localStorage.removeItem(STORAGE_KEY);
		fitAuto();
	}

	// Restore saved manual height, or start in auto mode
	const saved = localStorage.getItem(STORAGE_KEY);
	if (saved) {
		pane.style.height = saved;
		handle.classList.add("manual");
	}

	// In auto mode, reset to auto on each content update so the pane re-fits.
	//
	// ⚠ NEVER WHILE THE HANDLE IS BEING HELD. A pane only becomes "manual" on mouseup, so a drag
	// that started from auto was still auto all the way through — and any content update landing
	// mid-drag (a panel re-push, a room repaint, a combat refresh) wiped the height out from under
	// the cursor. The pane snapped back to its auto size halfway through the drag and the rest of
	// the gesture did nothing. Dragging IS the manual intent; the mouse merely hasn't come up yet.
	pane.addEventListener("contentupdate", () => {
		if (
			!handle.classList.contains("manual") &&
			!handle.classList.contains("dragging")
		) {
			fitAuto();
		}
		// Re-measure the ceiling too. The ResizeObserver below is the general
		// answer, but the bottom stack grows and shrinks for reasons no window
		// resize accompanies — the smartbar arriving with a player's macros, the
		// sleep bar appearing — and a ceiling that is stale HIGH is the direction
		// that lets the command line be pushed out again.
		syncCap();
	});

	// Full-pane apps (the hangar bay) snap the pane back to its default auto size on
	// open so the whole interface fits, overriding any manual drag height the player
	// left on an ordinary room look.
	pane.addEventListener("lookpaneauto", () => setAuto());

	resetBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		setAuto();
	});

	handle.addEventListener("dblclick", () => setAuto());

	// ⚠ THE PANE'S CEILING HAS TO BE MEASURED, NOT A PERCENTAGE. #area-pane is
	// 'flex: 0 0 auto' — it never shrinks — and the bottom stack (quick commands,
	// the command line, the smartbar) cannot shrink below its own content, so
	// #output is the only thing in the column that gives. Once it has given
	// everything, a proportional cap goes on growing the pane and the command line
	// is pushed past the container's 'overflow: hidden' edge and out of view. At a
	// 420px-tall window that was 26px of input row simply gone, with nothing on
	// screen to say the game was still listening.
	//
	// So the ceiling is whatever is left after the handle, the bottom stack and a
	// floor of log — published as a custom property the stylesheet mins() against
	// its own 65%. A property rather than an inline style because the immersive
	// modes beat an inline height with !important on purpose (see the note beside
	// #area-pane in styles.css) and must go on doing so.
	const MIN_LOG = 72;
	const bottomWrap = document.getElementById("bottom-input-wrap");

	function paneCap() {
		const containerH = container.getBoundingClientRect().height;
		const handleH = handle.getBoundingClientRect().height;
		const bottomH = bottomWrap ? bottomWrap.getBoundingClientRect().height : 0;
		return Math.max(40, Math.round(containerH - handleH - bottomH - MIN_LOG));
	}

	// ⚠ Idempotent by design. This runs from a ResizeObserver watching the very
	// elements it writes the property onto, so an unconditional write is a feedback
	// loop — the browser reports that as "ResizeObserver loop completed with
	// undelivered notifications" and then drops the notifications it warned about.
	let lastCap = null;
	function syncCap() {
		const cap = paneCap();
		if (cap !== lastCap) {
			lastCap = cap;
			container.style.setProperty("--pane-cap", cap + "px");
		}
		// ⚠ OUTSIDE the guard. The log box changes height whenever the pane does,
		// which is every frame of a drag and most of a window resize — the ceiling
		// only moves at the end of it. Re-pinning solely when the ceiling changed
		// leaves the newest lines scrolled out of sight for the whole gesture,
		// which is the other half of the same complaint. Writing scrollTop resizes
		// nothing, so this is safe to run from the observer; the property write is
		// the only part that needs the loop guard.
		keepTail();
	}

	syncCap();
	window.addEventListener("resize", syncCap);
	// A width change rewraps the lists, so the auto cut moves with it.
	window.addEventListener("resize", () => {
		if (!handle.classList.contains("manual")) fitAuto();
	});
	if (window.ResizeObserver) {
		const ro = new ResizeObserver(syncCap);
		ro.observe(container);
		if (bottomWrap) ro.observe(bottomWrap);
	}

	let startY, startH;

	handle.addEventListener("mousedown", (e) => {
		if (e.target === resetBtn) return;
		startY = e.clientY;
		startH = pane.getBoundingClientRect().height;
		handle.classList.add("dragging");
		document.body.style.userSelect = "none";
		document.body.style.cursor = "ns-resize";

		function onMove(e) {
			const delta = e.clientY - startY;
			const newH = Math.min(paneCap(), Math.max(40, startH + delta));
			pane.style.height = newH + "px";
			pane.style.maxHeight = "";
			keepTail();
		}

		function onUp() {
			handle.classList.remove("dragging");
			document.body.style.userSelect = "";
			document.body.style.cursor = "";
			handle.classList.add("manual");
			localStorage.setItem(STORAGE_KEY, pane.style.height);
			document.removeEventListener("mousemove", onMove);
			document.removeEventListener("mouseup", onUp);
		}

		document.addEventListener("mousemove", onMove);
		document.addEventListener("mouseup", onUp);
	});

	// Touch support
	handle.addEventListener(
		"touchstart",
		(e) => {
			const t = e.touches[0];
			startY = t.clientY;
			startH = pane.getBoundingClientRect().height;
			handle.classList.add("dragging");

			function onMove(e) {
				const t = e.touches[0];
				const delta = t.clientY - startY;
				const newH = Math.min(paneCap(), Math.max(40, startH + delta));
				pane.style.height = newH + "px";
				pane.style.maxHeight = "";
				keepTail();
			}

			function onEnd() {
				handle.classList.remove("dragging");
				handle.classList.add("manual");
				localStorage.setItem(STORAGE_KEY, pane.style.height);
				handle.removeEventListener("touchmove", onMove);
				handle.removeEventListener("touchend", onEnd);
			}

			handle.addEventListener("touchmove", onMove, { passive: true });
			handle.addEventListener("touchend", onEnd);
		},
		{ passive: true },
	);
})();

// Architect trading cards (panels/archicard.js): one observer shoots every card's photo and lights its foil,
// wherever a card reaches the page (the log, the pack reveal, the Binder, a catalogue).
import('./panels/archicard.js').then((m) => m.ensureArchiCards()).catch((err) => console.warn('[cards] archicard:', err?.message || err));
// ` in any 3-D view opens a "say " line on the glass (panels/quick-say.js).
import('./panels/quick-say.js').then((m) => m.installQuickSay()).catch((err) => console.warn('[quick-say]', err?.message || err));
