// Proximity voice, phase 1: the browser half (plugins/voice is the server half).
// docs/proposals/proximity-voice.md
//
// One RTCPeerConnection per paired player. The server says who (voice_peers) and
// relays the offers and answers (voice_signal); the audio goes between browsers.
// The player whose id sorts lower makes the offer, so two browsers never both do.
// ICE candidates ride inside the offer and answer (we wait for gathering), so a
// pair costs two relayed messages, inside the server's message rate limit.
//
// Every voice plays through SIREN's `voice` bus, so the Voices slider and the
// master volume apply. Phase 1 centres every voice; placing them is phase 2.
import { state } from '../state.js';
import { sendRaw, sendCmd } from '../net.js';
import { appendHtml } from '../render.js';

const PTT_CODE = 'F8';
const GATHER_MS = 2500;        // send what we have by then, if it's anything
const GATHER_MAX_MS = 8000;    // a cold relay can take seconds to give its first route
const CONNECT_MS = 20000;      // a pair still not connected by then starts over
const MUTES_KEY = 'voice.mutes';

const v = {
  on: false, sid: 0, speak: false, ice: [],
  mic: null, micAsked: false,
  open: false, ptt: false,
  full: false,
  peers: new Map(),   // id -> { id, name, sid, speak, pc, audio, src, gain, tries }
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
    p.src = eng.ctx.createMediaStreamSource(stream);
    p.gain = eng.ctx.createGain();
    p.src.connect(p.gain).connect(eng.bus);
  } else {
    audio.muted = false;   // no SIREN on this page: the element plays it, unmixed
  }
  applyGain(p);
}

function applyGain(p) {
  const silent = !p.speak || v.mutes.has(p.id);
  if (p.gain) p.gain.gain.value = silent ? 0 : 1;
  else if (p.audio && !p.src) p.audio.muted = silent;
}

function dropAudio(p) {
  try { p.src?.disconnect(); p.gain?.disconnect(); } catch { /* gone */ }
  if (p.audio) { p.audio.srcObject = null; p.audio = null; }
  p.src = p.gain = null;
}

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
    if (p) { p.name = w.name; p.speak = !!w.speak; applyGain(p); continue; }
    p = { id, name: w.name, sid: w.sid, speak: !!w.speak, pc: null, tries: 0 };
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
    if (e.code !== PTT_CODE || !v.on || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (e.repeat || v.ptt) return;
    if (v.speak && !v.mic) ensureMic();
    v.ptt = true;
    applyTalking();
  }, true);
  const release = () => { if (v.ptt) { v.ptt = false; applyTalking(); } };
  window.addEventListener('keyup', e => { if (e.code === PTT_CODE) release(); }, true);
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
    : `Voice: ${talking() ? 'you are being heard' : 'hold F8 to talk, or click to leave your microphone open'}. ${n} in earshot.`;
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
