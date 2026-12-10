// THE FREEZE FRAME IN A STREET FIGHT: the blow that ends the fight (the last enemy down) or your own death (2026-12-09:
// a critical no longer freezes; it bursts on fight-feel.js's overlay instead, so a fight makes one page, not a slideshow), holds the GLASS picture for a beat as
// a printed comic panel, with focus lines, a burst and a sound word (comic-print.js paintFreeze, the painter the park's
// and the rink's replays use). Only the picture stops: the tick goes on, and so do your keys.
//
// freelook-view.js asks for one with streetComicWant(kind), then hands the canvas over straight after the frame is
// drawn (streetComicGrab), because a WebGL canvas can only be read in the task that drew it. On with the comic look
// (Settings, celShade 'comic') and with motion on: a reduced-motion player gets no flash and no shake.
import { loadSettings, prefersReducedMotion } from '../../../shared/settings.js';
import { fightLastImpact } from './fight-feel.js';
import { COMIC, COMIC_INKS, paintFreeze, paintPage, loadComicFaces } from './comic-print.js';

// What each moment says, and in what inks. Any one of a kind's words, by the moment's seed.
const KINDS = {
  crit: { words: ['CRACK!', 'WHAM!', 'KRAK!', 'THWACK!', 'SMASH!'], inks: COMIC_INKS.hot },
  hurt: { words: ['OOF!', 'UNGH!', 'WHUMP!', 'KRUNCH!'], inks: COMIC_INKS.cold },
  kill: { words: ['K.O.!', 'DOWN!', 'LIGHTS OUT!', 'FINISHED!'], inks: COMIC_INKS.hot },
  death: { words: ['BLACKOUT!', 'LIGHTS OUT!', 'THE END?'], inks: COMIC_INKS.dust },
  // a heat action (street-panache.js): its word is the move's name, passed as the text
  heat: { words: ['HEAT!'], inks: COMIC_INKS.hot, named: true },
};
// the order a freeze outranks another asked for in the same frame
const RANK = { hurt: 1, crit: 2, heat: 2.5, kill: 3, death: 4 };
const GAP_MS = 2500;   // never two freezes closer than this: a crit every swing would be a slideshow

let want = null, live = null, lastAt = -1e9, seedN = 1;
// A kill or your death is held a beat before it's taken (DELAY_MS), so the print catches the X-ray's break
// (gl/street-xray.js), then followed by a page of three panels: the run-up off the fight's reel, the moment, and what
// followed (taken AFTER_MS later). The reel is a small frame every REEL_MS while a fight is on, the last REEL_N kept.
const DELAY_MS = { kill: 600, death: 300 }, AFTER_MS = 900, REEL_MS = 250, REEL_N = 12, RUNUP_MS = 1400;
const PAGE_KINDS = new Set(['kill', 'death']);
const reel = [];          // [{ at, c }]
let lastReel = -1e9, due = 0, wantText = '', pagePending = null, kills = 0;
// The kill's line from the fight, plain: the text game's own words, tags off and cut to a sentence or two
const plain = (html) => String(html || '').replace(/<[^>]*>/g, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
const HEADLINES = { kill: ['STREET JUSTICE', 'LAST ROUND', 'DOWN AND OUT'], death: ['THE END?', 'LIGHTS OUT', 'FLATLINED'] };
const CAPTIONS = { kill: ['A SECOND EARLIER', 'AND THEN IT WAS QUIET'], death: ['A SECOND EARLIER', 'AND THEN NOTHING'] };

export function streetComicOn() {
  try { const s = loadSettings(); return s.celShade === 'comic' && s.motion !== 'off' && !prefersReducedMotion(); } catch { return false; }
}

// A moment worth a freeze: 'crit' (a critical you landed), 'hurt' (a critical landed on you), 'kill', 'death'. `text`
// is the fight's own line for it (the page's narration).
export function streetComicWant(kind, text = '') {
  if (!KINDS[kind] || !streetComicOn()) return;
  const now = performance.now();
  if (live && kind !== 'death' && kind !== 'kill') return;   // a kill or a death takes over a crit's freeze
  if (now - lastAt < GAP_MS && kind !== 'death' && kind !== 'kill' && kind !== 'heat') return;
  if (!want || RANK[kind] > RANK[want]) { want = kind; due = now + (DELAY_MS[kind] || 0); wantText = plain(text); }
}

// Every frame while a fight is on (`on`): a small copy of the picture now and then, for a page's run-up.
export function streetComicReel(canvas, on) {
  const now = performance.now();
  if ((!on && !pagePending) || !canvas || !streetComicOn() || now - lastReel < REEL_MS) return;
  lastReel = now;
  const c = copy(canvas, 1280);
  if (!c) return;
  reel.push({ at: now, c });
  while (reel.length > REEL_N) reel.shift();
}
// The fight overlay (fight-feel.js: your fist, the burst, the lock) printed over the picture, so the panel shows the
// blow landing and on whom, not just the street.
function overlay(canvas, c) {
  const ff = (canvas.closest?.('.ws-wrap') || canvas.parentNode)?.querySelector?.('canvas.fight-feel');
  if (ff && ff.width) c.getContext('2d').drawImage(ff, 0, 0, c.width, c.height);
}
function copy(canvas, wmax) {
  try {
    const doc = canvas.ownerDocument || document, c = doc.createElement('canvas'), k = Math.min(1, wmax / (canvas.width || 1));
    c.width = Math.max(1, Math.round(canvas.width * k)); c.height = Math.max(1, Math.round(canvas.height * k));
    const cg = c.getContext('2d'); cg.imageSmoothingQuality = 'high';
    cg.drawImage(canvas, 0, 0, c.width, c.height);
    overlay(canvas, c);
    return c;
  } catch { return null; }
}

// Straight after the frame is drawn: grab it and start the freeze over `host` (the view's root).
export function streetComicGrab(canvas, host) {
  const now = performance.now();
  // the page's last panel, taken AFTER_MS after the moment
  if (pagePending && !pagePending.after && now >= pagePending.afterAt && canvas) {
    const c = copy(canvas, 4096);
    pagePending.after = c;
  }
  if (!want || !canvas || !host || now < due) return;
  const kind = want, text = wantText;
  want = null;
  const doc = host.ownerDocument || document;
  let src = null;
  try {
    src = doc.createElement('canvas');
    const s = Math.min(1, 4096 / (canvas.width || 1));
    src.width = Math.max(1, Math.round(canvas.width * s)); src.height = Math.max(1, Math.round(canvas.height * s));
    src.getContext('2d').drawImage(canvas, 0, 0, src.width, src.height);
    overlay(canvas, src);
  } catch { return; }
  lastAt = now;
  // the frame as GLASS drew it, at full size: it's comic already, so it isn't printed again (comic-print.js printPanel
  // blurred, flattened and screened it, and the picture went soft)
  const print = src;
  // a kill's or a death's page: the run-up from the reel (the frame nearest RUNUP_MS before), this, and what followed
  if (PAGE_KINDS.has(kind)) {
    let run = null;
    for (const f of reel) if (!run || Math.abs(now - RUNUP_MS - f.at) < Math.abs(now - RUNUP_MS - run.at)) run = f;
    if (kind === 'kill') kills++;
    pagePending = { kind, run: run ? run.c : null, moment: print, after: null, afterAt: now + AFTER_MS, text, issue: kills };
  } else pagePending = null;
  start(doc, host, print, kind, text);
}

// The overlay canvas at the screen's own pixels (devicePixelRatio), drawn in CSS pixels: at 1:1 a HiDPI screen
// stretched every panel and the picture went soft.
function sharp(cv) {
  const w = cv.clientWidth | 0, h = cv.clientHeight | 0, r = Math.min(3, (cv.ownerDocument?.defaultView || window).devicePixelRatio || 1);
  const W = Math.round(w * r), H = Math.round(h * r);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  g.setTransform(r, 0, 0, r, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  return { w, h, g };
}

function start(doc, host, print, kind, text = '') {
  stop();
  const K = KINDS[kind], seed = seedN++ * 7919;
  const word = K.named && text ? text : K.words[seed % K.words.length];
  const cv = doc.createElement('canvas');
  cv.className = 'street-comic';
  Object.assign(cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '40' });
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(cv);
  loadComicFaces(doc, { word: true });
  const t0 = performance.now(), hold = kind === 'death' ? COMIC.freeze * 1.6 : COMIC.freeze;
  const page = pagePending && pagePending.kind === kind ? pagePending : null;
  const total = hold + (page ? COMIC.page : 0);
  const L = live = { cv, raf: 0 };
  const frame = () => {
    if (live !== L) return;
    const t = (performance.now() - t0) / 1000;
    if (t > total) { stop(); pagePending = null; return; }
    if (page && t > hold) {
      const { w, h, g } = sharp(cv);
      if (w && h) {
        const tp = t - hold;
        g.clearRect(0, 0, w, h);
        g.globalAlpha = Math.min(1, (COMIC.page - tp) / (COMIC.page * 0.15));
        const H = HEADLINES[kind];
        paintPage(g, w, h, [page.run, page.moment, page.after || page.moment], word, H[seed % H.length], tp,
          { desc: page.text, captions: CAPTIONS[kind], seed, inks: K.inks, flip: seed % 2 === 1, issue: kind === 'kill' ? page.issue : null, masthead: 'STREET COMICS' });
        g.globalAlpha = 1;
      }
      L.raf = requestAnimationFrame(frame);
      return;
    }
    const { w, h, g } = sharp(cv);
    if (w && h) {
      g.clearRect(0, 0, w, h);
      // the last fifth fades back to the live picture under it (or straight into the page)
      g.globalAlpha = page ? 1 : Math.min(1, (hold - t) / (hold * 0.2));
      const at = fightLastImpact(), fresh = at && performance.now() - at.at < 1500, sx = fresh ? at.x * w : w / 2, sy = fresh ? at.y * h : h * 0.55;
      paintFreeze(g, w, h, sx, sy, word, t, { print, seed, inks: K.inks, subject: { x: sx, y: sy, r: Math.min(w, h) * 0.2 }, clean: true });
      g.globalAlpha = 1;
    }
    L.raf = requestAnimationFrame(frame);
  };
  frame();
}

export function stop() {
  if (!live) return;
  cancelAnimationFrame(live.raf);
  live.cv.remove();
  live = null;
}
