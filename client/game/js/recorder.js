// Ctrl+F12 starts and stops a screen recording, sound included. The take is
// recorded as WebM and sent to the dev server, which runs ffmpeg and saves an
// MP4 under recordings/ (server/dev-record.js). Dev only: on any host but this
// machine Ctrl+F12 does nothing.

import { loadSettings } from '../../shared/settings.js';
import { hotkey, registerKeyAction } from '../../shared/keybinds.js';

// Settings -> Graphics -> Recording: the MP4's height (16:9).
const RES = { '720': [1280, 720], '1080': [1920, 1080], '2160': [3840, 2160] };
function recordHeight() { const v = String(loadSettings().recordRes || '1080'); return RES[v] ? v : '1080'; }

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

let rec = null;      // { mr, stream, chunks }
let badge = null;

function showBadge(text, live) {
  if (!badge) {
    badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;padding:4px 10px;'
      + 'font:bold 12px/1.4 monospace;color:#fff;border-radius:3px;pointer-events:none;';
    document.body.appendChild(badge);
  }
  badge.textContent = text;
  badge.style.background = live ? '#c0141c' : '#333';
  badge.style.display = '';
}

function hideBadge(ms) {
  setTimeout(() => { if (badge && !rec) badge.style.display = 'none'; }, ms);
}

function pickType() {
  for (const t of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return '';
}

async function start() {
  const h = recordHeight(), [w] = RES[h];
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      // The picker opens on the whole screen, not this tab: while a tab is
      // captured Chrome keeps the page's fullscreen inside the window.
      video: { frameRate: 60, displaySurface: 'monitor', width: { ideal: w }, height: { ideal: +h } },
      audio: true,
      systemAudio: 'include',
      monitorTypeSurfaces: 'include',
      selfBrowserSurface: 'include',
    });
  } catch {
    return;   // the user cancelled the picker
  }
  const chunks = [];
  const mr = new MediaRecorder(stream, { mimeType: pickType(), videoBitsPerSecond: { '720': 6e6, '1080': 12e6, '2160': 40e6 }[h] });
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = () => upload(chunks, h);
  // Stopping the share from Chrome's own bar ends the take too.
  stream.getVideoTracks()[0].addEventListener('ended', stop);
  mr.start(1000);
  rec = { mr, stream };
  showBadge('● REC ' + (h === '2160' ? '4K' : h + 'p') + '  Ctrl+F12 to stop', true);
}

function stop() {
  if (!rec) return;
  const { mr, stream } = rec;
  rec = null;
  if (mr.state !== 'inactive') mr.stop();
  stream.getTracks().forEach((t) => t.stop());
  showBadge('Saving…', false);
}

async function upload(chunks, h) {
  try {
    const r = await fetch('/dev/record?h=' + h, { method: 'POST', body: new Blob(chunks, { type: 'video/webm' }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    showBadge('Saved ' + j.file.split(/[\\/]/).pop(), false);
    console.info('[record] saved', j.file);
  } catch (e) {
    showBadge('Recording failed', false);
    console.warn('[record]', e.message || e);
  }
  hideBadge(4000);
}

export function installRecorder() {
  if (!LOCAL || !navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') return;
  // its row in Settings → Controls is added here, so it shows only where recording works
  registerKeyAction({ id: 'ui.record', label: 'Record a clip', group: 'Interface', def: 'Ctrl+F12' });
  window.addEventListener('keydown', (e) => {
    if (!hotkey(e, 'ui.record')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    rec ? stop() : start();
  }, true);
}
