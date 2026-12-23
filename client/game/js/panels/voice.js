// Proximity voice, phases 1 and 2: the browser half (plugins/voice is the server half).
// docs/proposals/proximity-voice.md
//
// One RTCPeerConnection per paired player. The server says who (voice_peers) and
// relays the offers and answers (voice_signal); the audio goes between browsers.
// The player whose id sorts lower makes the offer, so two browsers never both do.
// ICE candidates ride inside the offer and answer (we wait for gathering), so a
// pair costs two relayed messages, inside the server's message rate limit.
//
// Every voice plays through SIREN's `voice` bus, so the Voices slider and the
// master volume apply. Each goes through a gain, a lowpass and a panner of its own:
//   - `clear` (the same room) is open; `through` (next door, the server's word) is
//     12 dB down and lowpassed to about 900 Hz, as a voice through a doorway is;
//   - walking in GLASS, the view hands us a scene (setVoiceScene: your ear, which way
//     you face, where each person's figure stands and where each doorway is), and a
//     voice comes from its speaker's figure, or a `through` voice from the doorway it's
//     heard by. Anywhere else (text, a seat) every voice is centred. The panner is
//     placed in your own frame (x right, -z ahead), so the context's listener is never
//     moved and SIREN's spatial sound (its own listener) isn't touched.
// Who's talking is read off each voice as it arrives (an AnalyserNode per stream), not
// told by the server: voiceSpeaking() for the ring on a figure in GLASS, and the
// `voice-speaking` class on their name in a room's "Also here" for the text views.
import { state } from '../state.js';
import { sendRaw, sendCmd } from '../net.js';
import { appendHtml } from '../render.js';
import { hotkey, hotkeyUp, keyText } from '/shared/keybinds.js';
import { TILE_M } from '/shared/world-scale.js';
import { voiceSceneNow, setVoiceSpeaking } from './voice-scene.js';

const GATHER_MS = 2500;        // send what we have by then, if it's anything
const GATHER_MAX_MS = 8000;    // a cold relay can take seconds to give its first route
const CONNECT_MS = 20000;      // a pair still not connected by then starts over
const MUTES_KEY = 'voice.mutes';
// `through`, a voice in the next room: how far down, and where the lowpass closes (tune by ear)
const THROUGH = { gain: 0.25, freq: 900, q: 0.7 };
const OPEN_FREQ = 18000;
// a placed voice: full level inside REF_M, then down gently (inverse), never quieter past MAX_M
const REF_M = 1.5, ROLLOFF = 0.6, MAX_M = 40;
// a `through` voice with no doorway to come from: this far off, the way its exit points
const DOOR_M = 3;
const COMPASS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0], northeast: [0.71, -0.71], northwest: [-0.71, -0.71], southeast: [0.71, 0.71], southwest: [-0.71, 0.71] };
// talking: the level read off a voice (RMS), and how long the ring holds after it drops
const TALK_RMS = 0.012, TALK_HOLD_MS = 350;
const TICK_MS = 80;

const v = {
  on: false, sid: 0, speak: false, ice: [],
  mic: null, micAsked: false,
  open: false, ptt: false,
  full: false,
  peers: new Map(),   // id -> { id, name, sid, level, dir, speak, pc, audio, src, gain, filter, panner, tap, buf, talkUntil, tries }
  mutes: loadMutes(),
};

function loadMutes() {
  try { return new Set(JSON.parse(localStorage.getItem(MUTES_KEY) || '[]')); } catch { return new Set(); }
}
function saveMutes() {
  try { localStorage.setItem(MUTES_KEY, JSON.stringify([...v.mutes])); } catch { /* private mode */ }
}
const note = text => appendHtml(`<span class="msg-system">${text}</span>`);
const myId = () => state.player?.id || '';
const AE = () => window.AudioEngine;

// ── The microphone ──────────────────────────────────────────────────────────

async function ensureMic() {
  if (v.mic || v.micAsked || !v.speak) return v.mic;
  v.micAsked = true;
  try {
    v.mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
  } catch (e) {
    note(`No microphone (${e.name === 'NotAllowedError' ? 'permission refused' : 'none found'}). You can still hear people. Allow it in the browser, then click 🎙.`);
    v.mic = null;
    v.micAsked = false;
    paintButton();
    return null;
  }
  applyTalking();
  for (const p of v.peers.values()) sendTrackTo(p);
  return v.mic;
}

const micTrack = () => v.mic?.getAudioTracks()[0] || null;
const talking = () => v.on && v.speak && !!v.mic && (v.ptt || v.open);

// The track stays on every connection; talking is the track being enabled.
function applyTalking() {
  const t = micTrack();
  if (t) t.enabled = talking();
  paintButton();
}

function sendTrackTo(p) {
  const tr = p.pc?.getTransceivers()[0];
  if (tr) tr.sender.replaceTrack(v.speak ? micTrack() : null).catch(() => {});
}

// ── Connections ─────────────────────────────────────────────────────────────

function newPc(p) {
  const pc = new RTCPeerConnection({ iceServers: v.ice });
  p.pc = pc;
  pc.ontrack = e => playRemote(p, e.streams[0] || new MediaStream([e.track]));
  // A description that arrived with no routes leaves a connection at 'new' for
  // good, and 'failed' never fires, so a pair that hasn't connected in time is
  // treated as failed.
  const watchdog = setTimeout(() => {
    if (p.pc === pc && pc.connectionState !== 'connected') retry(p);
  }, CONNECT_MS);
  pc.onconnectionstatechange = () => {
    if (p.pc !== pc) return;
    if (pc.connectionState === 'connected') { clearTimeout(watchdog); p.tries = 0; }
    if (pc.connectionState === 'failed') retry(p);
  };
  return pc;
}

const hasCandidate = pc => /\na=candidate:/.test(pc.localDescription?.sdp || '');

// Wait for the ICE candidates, so the description sent carries them. Gathering
// can take 15 s to finish when a relay address is slow to answer, so we send
// after GATHER_MS, as long as we have at least one route to send.
function gathered(pc) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const t0 = Date.now();
    const done = () => { clearInterval(t); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
    const check = () => {
      const waited = Date.now() - t0;
      if (pc.iceGatheringState === 'complete' || waited >= GATHER_MAX_MS || (waited >= GATHER_MS && hasCandidate(pc))) done();
    };
    const t = setInterval(check, 250);
    pc.addEventListener('icegatheringstatechange', check);
  });
}

async function offer(p) {
  closePc(p);
  const pc = newPc(p);
  const tr = pc.addTransceiver('audio', { direction: 'sendrecv' });
  if (v.speak && micTrack()) await tr.sender.replaceTrack(micTrack());
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  if (p.pc !== pc) return;
  sendRaw({ type: 'voice_signal', to: p.id, data: { sdp: pc.localDescription.toJSON() } });
}

async function answer(p, sdp) {
  closePc(p);
  const pc = newPc(p);
  await pc.setRemoteDescription(sdp);
  const tr = pc.getTransceivers()[0];
  if (tr) {
    tr.direction = 'sendrecv';
    if (v.speak && micTrack()) await tr.sender.replaceTrack(micTrack());
  }
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  if (p.pc !== pc) return;
  sendRaw({ type: 'voice_signal', to: p.id, data: { sdp: pc.localDescription.toJSON() } });
}

// A failed connection: the offerer tries again, a few times, a little later each time.
function retry(p) {
  closePc(p);
  if (myId() >= p.id || (p.tries = (p.tries || 0) + 1) > 3) return;
  setTimeout(() => { if (v.peers.get(p.id) === p && !p.pc) offer(p).catch(e => console.warn('[voice] offer', e)); }, 1500 * p.tries);
}

function playRemote(p, stream) {
  dropAudio(p);
  // Chrome gives Web Audio silence from a remote stream that no media element plays.
  const audio = new Audio();
  audio.srcObject = stream;
  audio.muted = true;
  audio.play().catch(() => {});
  p.audio = audio;
  const ae = AE();
  try { ae?.init?.(); } catch { /* already up */ }
  const eng = ae?.engineNodes?.('voice');
  if (eng?.ctx && eng.bus) {
    const c = eng.ctx;
    p.src = c.createMediaStreamSource(stream);
    p.gain = c.createGain();
    p.filter = c.createBiquadFilter();
    p.filter.type = 'lowpass';
    p.panner = c.createPanner();
    p.panner.panningModel = HRTF ? 'HRTF' : 'equalpower';
    p.panner.distanceModel = 'inverse';
    p.panner.refDistance = REF_M;
    p.panner.rolloffFactor = ROLLOFF;
    p.panner.maxDistance = MAX_M;
    setPos(p, [0, 0, -1], true);
    p.src.connect(p.gain).connect(p.filter).connect(p.panner).connect(eng.bus);
    // the level as it arrives, before mute and the door: whether they're talking
    p.tap = c.createAnalyser();
    p.tap.fftSize = 512;
    p.buf = new Float32Array(p.tap.fftSize);
    p.src.connect(p.tap);
  } else {
    audio.muted = false;   // no SIREN on this page: the element plays it, unmixed
  }
  applyGain(p, true);
  startTick();
}

// HRTF where a few voices cost little; a phone pans them plainly
const HRTF = !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

// Mute, a guest who can't speak, and the wall: the gain and the lowpass for this peer's level.
function applyGain(p, first = false) {
  const silent = !p.speak || v.mutes.has(p.id);
  const through = p.level === 'through';
  if (p.gain) {
    const t = p.gain.context.currentTime, g = silent ? 0 : through ? THROUGH.gain : 1;
    const f = through ? THROUGH.freq : OPEN_FREQ, q = through ? THROUGH.q : 0.5;
    if (first) { p.gain.gain.setValueAtTime(g, t); p.filter.frequency.setValueAtTime(f, t); p.filter.Q.setValueAtTime(q, t); }
    else { p.gain.gain.setTargetAtTime(g, t, 0.08); p.filter.frequency.setTargetAtTime(f, t, 0.08); p.filter.Q.setTargetAtTime(q, t, 0.08); }
  } else if (p.audio && !p.src) p.audio.muted = silent;
}

// Where a voice is, in the listener's own frame: [right, up, -ahead] metres.
function setPos(p, xyz, first = false) {
  const n = p.panner;
  if (!n) return;
  if (n.positionX) {
    const t = n.context.currentTime;
    ['positionX', 'positionY', 'positionZ'].forEach((k, i) => { if (first) n[k].setValueAtTime(xyz[i], t); else n[k].setTargetAtTime(xyz[i], t, 0.06); });
  } else n.setPosition(xyz[0], xyz[1], xyz[2]);
  p.at = xyz;
}

function dropAudio(p) {
  try { p.src?.disconnect(); p.gain?.disconnect(); p.filter?.disconnect(); p.panner?.disconnect(); p.tap?.disconnect(); } catch { /* gone */ }
  if (p.audio) { p.audio.srcObject = null; p.audio = null; }
  p.src = p.gain = p.filter = p.panner = p.tap = p.buf = null;
  if (p.talking) markTalking(p, false);
  p.talkUntil = 0; p.talking = false;
}

// ── Where each voice comes from, and who's talking ──────────────────────────

// The scene is the view's, handed over through voice-scene.js.

// [right, ahead] in metres from the ear to a point in the scene's tiles
function relOf(sc, pt) {
  const dx = (pt[0] - sc.x) * TILE_M, dy = (pt[1] - sc.y) * TILE_M, h = (sc.yaw || 0) * Math.PI / 180;
  return [dx * Math.cos(h) + dy * Math.sin(h), dx * Math.sin(h) - dy * Math.cos(h)];
}

function placeOf(p, sc) {
  if (!sc) return [0, 0, -1];
  if (p.level === 'through') {
    const d = sc.door?.(p.dir);
    let r = d ? relOf(sc, d) : null;
    const c = !r && COMPASS[p.dir];
    if (c) { const h = (sc.yaw || 0) * Math.PI / 180; r = [DOOR_M * (c[0] * Math.cos(h) + c[1] * Math.sin(h)), DOOR_M * (c[0] * Math.sin(h) - c[1] * Math.cos(h))]; }
    if (!r) return [0, 0, -1];
    // a doorway at your elbow still sounds from beyond it, not inside your head
    const n = Math.hypot(r[0], r[1]);
    if (n < 1) r = n > 1e-3 ? [r[0] / n, r[1] / n] : [0, 1];
    return [r[0], 0, -r[1]];
  }
  const w = sc.who?.(p.id);
  if (!w) return [0, 0, -1];
  const r = relOf(sc, w);
  return Math.hypot(r[0], r[1]) < 0.05 ? [0, 0, -1] : [r[0], 0, -r[1]];
}

function rms(p) {
  if (!p.tap) return 0;
  p.tap.getFloatTimeDomainData(p.buf);
  let e = 0;
  for (let i = 0; i < p.buf.length; i++) e += p.buf[i] * p.buf[i];
  return Math.sqrt(e / p.buf.length);
}

// The ring and the name: on while the level's over TALK_RMS, held a moment after.
function markTalking(p, on) {
  if (!p.name || typeof document === 'undefined') return;
  const sel = `.player-link[data-target="${CSS.escape(p.name)}"]`;
  for (const el of document.querySelectorAll(sel)) el.classList.toggle('voice-speaking', on);
}

let tickT = null;
function startTick() {
  if (tickT || typeof setInterval !== 'function') return;
  tickT = setInterval(tick, TICK_MS);
}
function tick() {
  if (!v.on || !v.peers.size) { clearInterval(tickT); tickT = null; return; }
  const sc = voiceSceneNow();
  const now = performance.now();
  for (const p of v.peers.values()) {
    if (p.panner) setPos(p, placeOf(p, sc));
    const k = p.speak && !v.mutes.has(p.id) ? rms(p) : 0;
    p.lvl = k;
    if (k >= TALK_RMS) p.talkUntil = now + TALK_HOLD_MS;
    const on = (p.talkUntil || 0) > now;
    // (every tick while on, so a room description printed mid-sentence gets the mark too)
    if (on || p.talking) markTalking(p, on);
    p.talking = on;
  }
}

// Who's talking now, for the ring in GLASS (voice-scene.js voiceSpeaking).
setVoiceSpeaking(() => {
  const out = new Map(), now = performance.now();
  for (const p of v.peers.values()) if ((p.talkUntil || 0) > now) out.set(p.id, { name: p.name, level: p.level, k: Math.min(1, (p.lvl || 0) * 8) });
  return out;
});

function closePc(p) {
  dropAudio(p);
  if (p.pc) { try { p.pc.close(); } catch { /* closed */ } p.pc = null; }
}

// ── Messages from the server ────────────────────────────────────────────────

export function voiceOn(msg) {
  for (const p of v.peers.values()) closePc(p);
  v.peers.clear();
  v.on = true;
  v.sid = msg.sid;
  v.speak = !!msg.speak;
  v.ice = Array.isArray(msg.iceServers) ? msg.iceServers : [];
  installKeys();
  paintButton();
  if (v.speak) ensureMic();
}

export function voiceOff() {
  for (const p of v.peers.values()) closePc(p);
  v.peers.clear();
  v.on = false;
  v.open = v.ptt = false;
  if (v.mic) { for (const t of v.mic.getTracks()) t.stop(); v.mic = null; }
  paintButton();
}

export function voicePeers(msg) {
  if (!v.on) return;
  if (msg.full && !v.full) note("This room's voice is full. You'll hear people when someone leaves.");
  v.full = !!msg.full;
  const want = new Map((msg.peers || []).map(p => [p.id, p]));
  for (const [id, p] of v.peers) {
    const w = want.get(id);
    if (!w || w.sid !== p.sid) { closePc(p); v.peers.delete(id); }
  }
  for (const [id, w] of want) {
    let p = v.peers.get(id);
    if (p) { p.name = w.name; p.speak = !!w.speak; p.level = w.level; p.dir = w.dir || null; applyGain(p); continue; }
    p = { id, name: w.name, sid: w.sid, level: w.level, dir: w.dir || null, speak: !!w.speak, pc: null, tries: 0 };
    v.peers.set(id, p);
    if (myId() < id) offer(p).catch(e => console.warn('[voice] offer', e));
  }
  paintButton();
}

export async function voiceSignal(msg) {
  if (!v.on) return;
  const p = v.peers.get(msg.from);
  const sdp = msg.data?.sdp;
  if (!p || !sdp?.type) return;
  if (msg.sid !== p.sid) return;   // from a session of theirs we've already dropped
  try {
    if (sdp.type === 'offer') await answer(p, sdp);
    else if (sdp.type === 'answer' && p.pc?.signalingState === 'have-local-offer') await p.pc.setRemoteDescription(sdp);
  } catch (e) {
    console.warn('[voice] signal', e);
    retry(p);
  }
}

export function voiceMute(msg) {
  if (msg.muted) v.mutes.add(msg.id); else v.mutes.delete(msg.id);
  saveMutes();
  const p = v.peers.get(msg.id);
  if (p) applyGain(p);
}

// ── Push-to-talk and the button ─────────────────────────────────────────────

let keysInstalled = false;
function installKeys() {
  if (keysInstalled) return;
  keysInstalled = true;
  window.addEventListener('keydown', e => {
    // the key is the player's (Settings → Controls, client/shared/keybinds.js); F8 by default
    if (!v.on || !hotkey(e, 'voice.ptt')) return;
    e.preventDefault();
    if (e.repeat || v.ptt) return;
    if (v.speak && !v.mic) ensureMic();
    v.ptt = true;
    applyTalking();
  }, true);
  const release = () => { if (v.ptt) { v.ptt = false; applyTalking(); } };
  window.addEventListener('keyup', e => { if (hotkeyUp(e, 'voice.ptt')) release(); }, true);
  window.addEventListener('blur', release);
}

function paintButton() {
  const b = document.getElementById('voice-btn');
  if (!b) return;
  b.classList.toggle('voice-on', v.on);
  b.classList.toggle('voice-live', talking());
  b.setAttribute('aria-pressed', String(v.open));
  const n = v.peers.size;
  b.title = !v.on ? 'Voice is off. Click for how to turn it on.'
    : !v.speak ? `Voice: listening only. ${n} in earshot.`
    : !v.mic ? `Voice: no microphone. Click to ask for it again. ${n} in earshot.`
    : `Voice: ${talking() ? 'you are being heard' : `hold ${keyText('voice.ptt')} to talk, or click to leave your microphone open`}. ${n} in earshot.`;
}

export function initVoiceButton() {
  const b = document.getElementById('voice-btn');
  if (!b) return;
  b.addEventListener('click', () => {
    if (!v.on) { sendCmd('voice'); return; }
    if (!v.speak) { note('You can only listen. Type <b>register</b> to keep this character and talk.'); return; }
    if (!v.mic) { ensureMic(); return; }
    v.open = !v.open;
    applyTalking();
  });
  paintButton();
}

// For the console and tests.
export const _voice = v;
export const _voiceScene = voiceSceneNow;
