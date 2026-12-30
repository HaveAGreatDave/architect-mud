// THE STAGE ON THE TV. Any show that airs as text, played on its set with its people as the lines air
// (sequence-player.js `live`). The TV's 3-D button turns it on, and it stays on for the next show. The
// server answers `tv_stage` with the set and who's on it (plugins/broadcast/sequences.js stageFor), and
// each line the TV shows is a cut. A sports broadcast has its own picture, so this stands aside for one.
//
// The picture loads the first time it's turned on, so a viewer who never presses it downloads nothing.

export const STAGE_KEY = 'tv.stage';
export function stageWanted() { try { return globalThis.localStorage?.getItem(STAGE_KEY) === '1'; } catch { return false; } }
export function rememberStage(on) { try { globalThis.localStorage?.setItem(STAGE_KEY, on ? '1' : '0'); } catch { /* fine without */ } }

// The credits, climbing `into` over `seconds` (or 50 px a second), on the page and over the 3-D picture. `tall` is the
// height they climb through. Reduced motion turns them a screenful at a time.
export function rollCredits(into, text, seconds = null, tall = () => into.clientHeight) {
  const wrap = document.createElement('div'), inner = document.createElement('div');
  wrap.className = 'tv-credits-wrap'; inner.className = 'tv-credits-inner';
  for (const line of String(text).split('\n')) {
    const t = line.trim(), p = document.createElement(t ? 'p' : 'div');
    // all-caps short lines are headings
    p.className = !t ? 'credits-blank' : t === t.toUpperCase() && t.length < 50 && /[A-Z]/.test(t) ? 'credits-header' : 'credits-line';
    p.textContent = t;
    inner.appendChild(p);
  }
  wrap.appendChild(inner); into.appendChild(wrap);
  inner.style.transform = 'translateY(100vh)';
  requestAnimationFrame(() => {
    const H = tall(), h = inner.scrollHeight, still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const secs = seconds ?? (H + h) / 50, pages = Math.max(1, Math.ceil(h / Math.max(1, H * 0.8)));
    inner.animate(still ? Array.from({ length: pages }, (_, i) => ({ transform: `translateY(${-i * H * 0.8}px)`, easing: 'step-end' })) : [{ transform: `translateY(${H}px)` }, { transform: `translateY(${-h}px)` }], { duration: secs * 1000, fill: 'forwards' });
  });
  return wrap;
}

// ⚠ THE FIRST PICTURE FROZE THE PAGE. Turning the stage on imported the player, made a context and linked the room's
// programs one LINK_STATUS at a time. For a viewer who has the stage on, that's done while the page is idle: the code
// fetched, and the room's programs compiled in a throwaway context (programs.js warmScenes) so the real one finds
// them in the browser's shader cache. A viewer who never turned it on still downloads nothing.
function prewarmStage() {
  if (!stageWanted() || typeof window === 'undefined' || typeof window.WebGL2RenderingContext !== 'function') return;
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
  idle(() => import('./sequence-player.js')
    .then(() => import('./gl/programs.js'))
    .then(({ warmScenes }) => idle(() => warmScenes(['room']), { timeout: 4000 }))
    .catch(() => { /* the first open does it, as before */ }), { timeout: 6000 });
}
if (typeof window !== 'undefined') setTimeout(prewarmStage, 5000);

// A ROOM WITH A TV IN IT WARMS EVERY PICTURE THE SET CAN SHOW: the stage's room programs, the ballpark's and the
// rink's, each compiled in a throwaway context (KHR_parallel_shader_compile, polled, so the page doesn't block) for the
// real one to find in the browser's shader cache. Once per page. The veils over a room ask tvWarmHolds().
// ⚠ THE LOADING SCREEN WAITS FOR THE PEOPLE ONLY. It waited for all of it, and logging in to a room with a set held the
// screen from 4.6 to 14.1 s, the room built and the street's own programs queued behind a ballpark nobody had switched
// on (2026-12-17). The set's pictures start once no veil is up, one after another, and are in a few seconds later.
const veilsGone = () => new Promise((done) => {
  const look = () => (document.querySelector('.ws-veil') ? setTimeout(look, 500) : done());
  look();
});
// ⚠ warmScenes ANSWERS AT ONCE, with ready() to ask, so a chain that only returned it started the ballpark's and the
// rink's compiles beside the set's, and a set switched on soon after waited 33 s behind them (2026-12-29). `making` is a
// set's own canvas compiling (createTvStage warmCanvas): a sport not started yet waits for it too.
const settled = (w) => new Promise((done) => { const look = () => (w?.ready?.() === false ? setTimeout(look, 250) : done(true)); look(); });
let making = null;
let _tvWarm = null, _tvWarmed = false, _tvWarmAt = 0;
export function warmTvPictures() {
  if (_tvWarm || typeof window === 'undefined' || typeof window.WebGL2RenderingContext !== 'function') return _tvWarm;
  _tvWarmAt = performance.now();
  // ⚠ THE PEOPLE FIRST, THEN THE TWO SPORTS. The figure's programs are in the rink's list too, so its warm-up compiled
  // them a second time beside warmFigure's, and the ballpark's took the driver's threads with them: the people standing
  // in the room waited behind a game nobody had switched on.
  const people = import('./gl/figure-hd.js').then((m) => m.warmFigure()).catch(() => false);
  _tvWarm = people.then(() => { _tvWarmed = true; });
  const each = [
    () => import('./sequence-player.js').then(() => import('./gl/programs.js')).then(({ warmScenes }) => settled(warmScenes(['room']))),
    () => import('./gameday-grandstand.js').then((m) => m.warmGrandstand()),
    () => import('./gl/arena.js').then((m) => m.warmArena()),
  ];
  let next = people.then(veilsGone).then(() => import('./gl/core/valuenoise.js')).then((m) => m.readyValueNoise3()).catch(() => false);
  for (const f of each) next = next.then(() => making).then(f).catch(() => false);
  // and the people on the last channel's set, so switching on doesn't wait behind the slate while they build
  const ch = lastStageChannel();
  if (ch) import('../net.js').then(({ sendRaw }) => sendRaw({ type: 'tv_stage', channel: ch, ...reelHave() })).catch(() => {});
  return _tvWarm;
}

// THE PEOPLE ON A SET, BUILT BEFORE THE SET'S ON. The last channel a set showed is kept, a room with a set asks for
// that channel's stage as it loads, and the reply (dispatch.js tv_stage) queues each person's close-up figure in the
// worker (figure-ahead.js) by the key the player will draw them with (room-people.js figureLooks, 'hd': the TV's
// stage is never 'lite'). Nothing is drawn; the player finds them built.
const LAST_CH = 'tv.stageChannel';
const lastStageChannel = () => { try { return globalThis.localStorage?.getItem(LAST_CH) || ''; } catch { return ''; } };
export function noteStageChannel(id) { try { if (id) globalThis.localStorage?.setItem(LAST_CH, String(id)); } catch { /* fine without */ } }
export function primeStage(msg) {
  keepReel(msg?.reel);
  if (!msg?.set || !Array.isArray(msg.people) || !msg.people.length || typeof window === 'undefined') return;
  Promise.all([import('./gl/room-people.js'), import('./figure-ahead.js')]).then(([{ figureLooks }, { figureAhead }]) => {
    for (const p of msg.people) if (p?.id) figureAhead(figureLooks({ id: p.id, dress: p.dress || '', sculpt: true, sex: p.sex || '', figure: p.figure || null })[0]);
  }).catch(() => { /* the first open builds them, as before */ });
}
export const tvWarmHolds = (capMs = 12000) => !!_tvWarm && !_tvWarmed && performance.now() - _tvWarmAt < capMs;

// A FILM THAT CARRIES ITS WHOLE PICTURE (client/shared/film-reel.js) is 45 KB sent, so the last one's kept and the
// server's told which it is (`have`): it answers with the film's rev alone when that's the one on.
let reel = null;
const keepReel = (r) => { if (r?.seq && r.sets) reel = r; return r && reel?.rev === r.rev ? reel : null; };
export const reelHave = () => (reel ? { have: reel.rev } : {});

const SAYS = /^(.+?) says, "([\s\S]*)"$/;
const plain = (html) => new DOMParser().parseFromString(String(html), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

// The line along the bottom of the picture: the picture covers the TV's own text, and a viewer still
// has to be able to read what's said. The desk uses it too.
export const captionPx = (w) => Math.max(9.5, Math.min(13, w * 0.021));   // the size it's set in on a picture `w` wide, with `fit`
export function createCaption(host, { fit = false } = {}) {
  const el = document.createElement('div');
  el.className = 'tv-stage-caption';
  el.style.cssText = 'position:absolute;left:4%;right:4%;bottom:3%;z-index:5;padding:0.35em 0.7em;background:rgba(6,9,14,0.78);color:#f2f4f8;font:0.82rem/1.35 var(--font-mono,monospace);border-left:3px solid var(--tv-header-color,#39a0ff);pointer-events:none;opacity:0;transition:opacity 0.2s';
  host.appendChild(el);
  return (who, text) => {
    el.innerHTML = '';
    if (fit) el.style.fontSize = `${captionPx(host.clientWidth || 640).toFixed(1)}px`;
    if (!text) { el.style.opacity = '0'; return; }
    if (who) { const b = document.createElement('b'); b.textContent = `${who}: `; b.style.color = 'var(--tv-header-color,#39a0ff)'; el.appendChild(b); }
    el.appendChild(document.createTextNode(text));
    el.style.opacity = '1';
  };
}

// `inset` is where the picture sits on the screen (the CRT's own header and footer by default), and
// `onFrame(host)` hears each frame drawn, for a set that copies its page (room-tv.js). `onStranger(name)`
// hears a line from somebody the cast it was given doesn't hold: the cast was asked for between shows, or
// before they came on, and the TV asks again rather than drawing them as a stranger.
// `onAir` false is the stage laid over a studio you're standing in (room-studio.js): the room as it is, not
// as the camera takes it, so a set shot in black and white stays in colour.
export function createTvStage(parent, { phone = false, feed = null, inset = null, onFrame = null, onStranger = null, onAir = true, gl = null, crest = null, fps = 0 } = {}) {
  let host = null, player = null, railed = false, loading = null, key = '', setKey = '', caption = null, facts = {};
  // the film on, by its rev, and the last beat the server cued with when: a cue can come while the film's loading
  let filmOn = '', cue = null;
  const cueFilm = () => { if (filmOn && cue && player) player.cueReel(cue.id, (performance.now() - cue.at) / 1000); };
  // A title card (a script's TITLE: a test card, a logo) fills the picture when it airs, and the line
  // straight after it is read over it if nobody on the set says it. The next line takes it down, and
  // from then on it's what the set's own screen shows.
  let cardEl = null, cardRead = false;
  // how much of the picture the caption can take, for a graphic to keep off it: a long line, at any width
  const capFoot = (w, h) => { const px = 0.82 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16); return 0.03 + (railed ? (px * 1.95) / Math.max(1, h) : 0) + (Math.ceil((130 * px * 0.6) / Math.max(1, w * 0.92 - px * 1.8)) * px * 1.35 + px * 0.7) / Math.max(1, h); };
  const dropCard = () => { cardEl?.remove(); cardEl = null; cardRead = false; };
  function showCard(text, style) {
    dropCard();
    cardEl = document.createElement('div');
    cardEl.className = 'tv-stage-card';
    cardEl.style.cssText = 'position:absolute;inset:0;z-index:4;background:#000;display:flex;align-items:center;justify-content:center;overflow:hidden';
    // its picture comes up out of the black
    cardEl.animate?.([{ filter: 'brightness(0)' }, { filter: 'brightness(1)' }], { duration: 1400, easing: 'ease-out' });
    let svg = null;
    if (style === 'svg') {
      cardEl.innerHTML = String(text);
      svg = cardEl.querySelector('svg');
      if (!svg) { dropCard(); return; }
      const box = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number), w = box[2] || parseFloat(svg.getAttribute('width')) || 640, h = box[3] || parseFloat(svg.getAttribute('height')) || 360;
      if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      // the set's screen takes a still of it: an image needs a size of its own, which the card on the page mustn't have
      svg.setAttribute('width', w); svg.setAttribute('height', h);
      const img = new Image(), el = cardEl;
      img.onload = () => { if (cardEl === el || !cardEl) player?.liveCard(img, w, h); };
      const still = new XMLSerializer().serializeToString(svg), take = (s) => { img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`; };
      // (a still loads nothing of its own: a picture in it goes in as data)
      if (/href="\//.test(still)) import('./page-paint.js').then((m) => m.packedSvg(still)).then(take, () => take(still)); else take(still);
      svg.removeAttribute('width'); svg.removeAttribute('height');
      svg.style.cssText = 'width:100%;height:100%;display:block';
    } else {
      const pre = document.createElement('pre'), lines = String(text).split('\n'), cols = Math.max(1, ...lines.map((l) => l.length));
      pre.textContent = text;
      pre.style.cssText = `margin:0;color:#e6ece8;font:${Math.min(90 / cols, 60 / lines.length).toFixed(2)}cqmin/1.25 var(--font-mono,monospace);white-space:pre`;
      cardEl.style.containerType = 'size';
      cardEl.appendChild(pre);
      // the same words on the set's screen
      const c = document.createElement('canvas'), px = 22;
      c.width = Math.ceil(cols * px * 0.62) + 80; c.height = Math.ceil(lines.length * px * 1.25) + 60;
      const g = c.getContext('2d');
      g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#e6ece8'; g.font = `${px}px monospace`; g.textBaseline = 'top';
      lines.forEach((l, i) => g.fillText(l, 40, 30 + i * px * 1.25));
      player?.liveCard(c, c.width, c.height);
    }
    host.appendChild(cardEl);
    caption?.('', '');
  }
  // the credits, over black: the page rolls them too, but this picture covers it
  function showCredits(text, seconds) {
    dropCard();
    cardEl = document.createElement('div');
    cardEl.className = 'tv-stage-card';
    cardEl.style.cssText = 'position:absolute;inset:0;z-index:4;background:#000;overflow:hidden;container-type:size;color:#e6ece8;--tv-text:#e6ece8;--tv-header-color:#fff';
    cardEl.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
    host.appendChild(cardEl);
    rollCredits(cardEl, text, seconds);
    cardRead = true;   // whatever's said next takes them down
    caption?.('', '');
  }

  // ── static while the set's people build ──
  // A new set comes up behind snow, and the picture cuts in once everybody seated is built (liveReady), so nobody
  // pops onto the desk. HOLD_MS caps it: a slow worker gets the old pop-in, never a TV stuck on snow.
  // With the channel's slate (its off-air card, "technical difficulties") the wait can be longer: it reads as
  // the station's, and tv.js holds the sound behind it (`holding`), so the show starts when the picture does.
  // ⚠ THE SLATE ONCE WAITED 12 s, and since the TV preload compiles programs but builds no figures, nearly every
  // turn-on sat through most of it with the sound held too. It gets the snow's cap.
  const HOLD_MS = 4000, SLATE_HOLD_MS = HOLD_MS;
  let snow = null, snowTimer = 0, slateEl = null;
  function coverSnow(gen, slate = null) {
    if (slate) return coverSlate(gen, slate);
    if (!snow) {
      snow = document.createElement('canvas');
      snow.width = 160; snow.height = 90;
      snow.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:3;image-rendering:pixelated;pointer-events:none;transition:opacity 0.25s';
    }
    host.appendChild(snow);
    snow.style.opacity = '1';
    const g = snow.getContext('2d'), img = g.createImageData(snow.width, snow.height), px = new Uint32Array(img.data.buffer);
    const t0 = performance.now();
    clearInterval(snowTimer);
    snowTimer = setInterval(() => {
      if (gen !== showGen) { uncoverSnow(); return; }
      for (let i = 0; i < px.length; i++) { const v = (Math.random() * 200) | 0; px[i] = 0xff000000 | (v << 16) | (v << 8) | v; }
      g.putImageData(img, 0, 0);
      if (player?.liveReady() || performance.now() - t0 > HOLD_MS) uncoverSnow();
    }, 66);
  }
  function coverSlate(gen, svg) {
    slateEl?.remove();
    slateEl = document.createElement('div');
    slateEl.className = 'tv-stage-slate';
    slateEl.style.cssText = 'position:absolute;inset:0;z-index:5;background:#000;display:flex;align-items:center;justify-content:center;overflow:hidden;pointer-events:none;transition:opacity 0.25s';
    slateEl.innerHTML = String(svg);
    const s = slateEl.querySelector('svg');
    if (!s) { slateEl = null; return coverSnow(gen); }
    s.style.cssText = 'width:100%;height:100%;display:block';
    host.appendChild(slateEl);
    const t0 = performance.now();
    clearInterval(snowTimer);
    snowTimer = setInterval(() => {
      if (gen !== showGen) { uncoverSnow(); return; }
      if (player?.liveReady() || performance.now() - t0 > SLATE_HOLD_MS) uncoverSnow();
    }, 100);
  }
  function uncoverSnow() {
    clearInterval(snowTimer); snowTimer = 0;
    if (slateEl) { const el = slateEl; slateEl = null; el.style.opacity = '0'; setTimeout(() => el.remove(), 260); }
    if (!snow) return;
    const el = snow;
    el.style.opacity = '0';
    setTimeout(() => { if (!snowTimer) el.remove(); }, 260);
  }

  // ⚠ THE SET'S OWN CONTEXT COMPILES BEFORE ANYTHING ASKS FOR IT. Made in one go, the renderer waited on its programs one
  // LINK_STATUS at a time, 0.65 s of frozen room as a TV came on (2026-12-29). So its canvas is made first with them
  // compiling on the driver's threads, and the player's built on it once they're in. The TV shows the show's own words meanwhile.
  // ⚠ NO SHORT CAP ON THE WAIT: building before they're in waits for them all the same, with the page stopped. Capped at
  // 6 s, a busy driver froze the room 23 s. WARM_GIVE_UP_MS is only for one that never says.
  const WARM_GIVE_UP_MS = 120000;
  const warmCanvas = () => { const p = compiled(); making = p.catch(() => null); return p; };
  async function compiled() {
    if (gl) return null;   // on GLASS's context: warm() has them compiling there
    const [{ warmRoomCanvas }, { prewarmDone }] = await Promise.all([import('./gl/room-renderer.js'), import('./gl/programs.js')]);
    const c = warmRoomCanvas({ phone }), g = c?.getContext('webgl2'), t0 = performance.now();
    while (g && !g.isContextLost() && !prewarmDone(g, 'room', { late: false }) && performance.now() - t0 < WARM_GIVE_UP_MS) await new Promise((r) => setTimeout(r, 50));
    return c;
  }

  let showGen = 0, madeGen = 0;
  async function ensurePlayer() {
    if (player) return player;
    const made = madeGen;
    loading ??= Promise.all([import('./sequence-player.js'), warmCanvas()]).then(([{ createSequencePlayer }, canvas]) => {
      if (made !== madeGen) { canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); return null; }   // let go meanwhile
      host = document.createElement('div');
      host.className = `tv-stage${railed ? ' tv-stage-railed' : ''}`;
      host.style.cssText = `position:absolute;inset:${inset || 'var(--tv-head-h,45px) 0 var(--tv-foot-h,72px) 0'};z-index:47;background:#000;overflow:hidden;display:none`;   // show() uncovers it
      parent.appendChild(host);
      player = createSequencePlayer(host, { mode: 'cued', phone, feed, onAir, crest, foot: capFoot, onFrame: onFrame && (() => onFrame(host)), gl, fps, canvas });
      if (!player) { host.remove(); host = null; } else caption = createCaption(host);
      return player;
    }).catch((err) => { console.error('[tv] the stage failed to load:', err); loading = null; return null; });
    return loading;
  }

  const api = {
    // the picture on GLASS's context while it's on screen (sequence-player.js texture()), for the wall TV's composite
    // ⚠ NOT WHILE COVERED: the wall TV composites this texture straight off the GPU, past the page, so the snow
    // or slate laid over the host would never reach it and the set would show half built. Null paints the page.
    texture: () => (host && host.style.display !== 'none' && !snowTimer && !host.classList.contains('tv-stage-box') ? player?.texture?.() || null : null),
    get open() { return !!key; },
    // the slate's up while the set loads: tv.js holds the show's sound until it comes down
    get holding() { return !!slateEl; },
    get player() { return player; },
    // the server's answer: the set and who's on it, for the programme on now
    async show(msg) {
      if (!msg?.set) { this.close(); return; }
      // a close (channel change, set off) while the player loads cancels this show
      const gen = ++showGen, film = msg.reel ? keepReel(msg.reel) : null;
      if (film && msg.cue) cue = { id: msg.cue, at: performance.now() - (msg.into || 0) * 1000 };
      const p = await ensurePlayer();
      if (!p || gen !== showGen) return;
      host.style.display = '';
      if (film) {
        // the same film, asked for again: it carries on
        key = `${msg.broadcast || ''}|${msg.programName || ''}`; setKey = film.id;
        if (filmOn !== film.rev) {
          dropCard(); coverSnow(gen, msg.slate || null);
          filmOn = film.rev;
          p.load({ seq: film.seq, set: film.sets[film.seq.set], sets: film.sets, data: { show: msg.programName || '' }, seed: film.rev });
        }
        cueFilm();
        return;
      }
      filmOn = ''; cue = null;
      const was = key, wasSet = setKey;
      key = `${msg.broadcast || ''}|${msg.programName || ''}`;
      setKey = msg.set.id || JSON.stringify(msg.set);
      // the same show on the same set (the cast asked for again when a guest first spoke): the newcomers take
      // their seats on the set as it is, and the picture carries on
      if (was && was === key && wasSet === setKey && p.liveCast(msg.people || [])) return;
      dropCard();
      if (wasSet !== setKey) coverSnow(gen, msg.slate || null);
      p.liveStart({ set: msg.set, people: msg.people || [], supers: !!(msg.news || msg.supers), track: msg.track || null, episode: `${key}|${new Date().toDateString()}`, data: { ...facts, show: msg.programName || '' } });
    },
    // whether a show is on the 3-D set now
    live() { return !!(key && player); },
    // whether it's a film that carries its own picture: its captions, cuts and moves are its own
    get reel() { return !!filmOn; },
    // a line as the TV shows it: somebody saying something, or a direction. Returns true for a direction,
    // which the picture performs and tv.js neither shows nor reads.
    // `dl` is how the line's said (its mood), as the voice has it.
    line(text, style, dl) {
      if (!key || !player) return false;
      if (style && style !== 'raw' && style !== 'narrate' && style !== 'emote') return false;
      const t = plain(text), m = SAYS.exec(t);
      // a film's picture is on its own cues: a line is only captioned, and a direction only performed
      if (filmOn) {
        dropCard();
        if (m || dl?.vo) { caption?.(m ? m[1].trim() : '', m ? m[2].trim() : t); return false; }
        caption?.('', '');
        return true;
      }
      if (m) {
        dropCard();
        if (onStranger && !player.liveKnows(m[1].trim())) onStranger(m[1].trim());
        player.liveLine(m[1].trim(), m[2].trim(), dl); caption?.(m[1].trim(), m[2].trim()); return false;
      }
      if (!t) return true;
      // A voice-over (`vo`, a script's NARRATOR: line): nobody on the set says it, but it's read out and captioned
      // like any line, over whatever the picture's holding on. Returns false, so tv.js shows and reads it.
      if (dl?.vo) { dropCard(); player.liveLine('', t); caption?.('', t); return false; }
      // "Neil slams his fist on the table." is Neil doing it, not the announcer saying it
      if (player.liveAct(t)) { dropCard(); return true; }
      // A line with no speaker is direction for an actor or the camera ("Gil walks on.", "Silence."): it keeps
      // the picture going on the set, but nobody says it and it isn't captioned.
      if (cardEl) { if (cardRead) dropCard(); else cardRead = true; }
      player.liveLine('', t);
      return true;
    },
    // a narrator line that's only the camera ("The camera pulls back."): tv.js shows and reads none of it, and
    // the picture does what it says
    camera(text) { if (key && player && !filmOn) player.liveCamera(plain(text)); },
    // a title card as it airs (the TV's `svg` and `ascii_art` messages): it takes the picture
    card(text, style) { if (key && player && host && text) showCard(text, style); },
    credits(text, seconds) { if (!key || !player || !host || !text) return false; showCredits(text, seconds); return true; },
    // a graphic holding the right of the screen (a weather card): the picture slides left so whoever is
    // presenting stands beside it, not behind it
    split(on) { host?.classList.toggle('tv-stage-split', !!on); },
    // The show's own graphics (panels/tv-showcard.js showPanels) on the set, beside whoever's talking: true when the
    // picture's up to draw them, and tv.js draws no card over it.
    graphic(o) {
      if (!key || !player || !o?.gfx) return false;
      this.box(false);
      player.liveGraphic(o);
      return true;
    },
    // A replay fills the screen, and the set goes on in a box over its corner so the hosts are never off.
    // `tag` is who's in it.
    box(on, tag = '') {
      if (!host) return;
      // whose box it is, along its foot: an element of its own, or the wall set (page-paint.js) wouldn't paint it
      let name = host.querySelector(':scope > .tv-stage-tag');
      if (on && tag) { if (!name) { name = document.createElement('div'); name.className = 'tv-stage-tag'; host.appendChild(name); } name.textContent = tag; } else name?.remove();
      if (host.classList.contains('tv-stage-box') === !!on) return;
      if (on) player?.liveDown();
      host.classList.toggle('tv-stage-box', !!on);
    },
    // a strip along the foot of the picture (tv.js _showRail): the captions and the graphics keep off it
    rail(on) { railed = !!on; host?.classList.toggle('tv-stage-railed', railed); },
    // a CAM line from the script (the server's `direction` overlay): the next shot is that camera's
    direction(label) { if (key) player?.liveDirection(label); },
    // the show moving somebody: the talk show's host to the star for the monologue, and back (the `blocking` overlay)
    block(name, to) { if (key) player?.liveBlock(name, to); },
    // a script's MARK, MOOD or ANIM line (the `staging` overlay)
    staging(o) {
      if (o?.cue) {
        cue = { id: o.cue, at: performance.now() };
        // a beat with nobody speaking on it takes the last line's caption down
        if (key && filmOn && player) { dropCard(); player.cueReel(o.cue, 0); if (!player.state?.seq.beats.find((b) => b.id === o.cue)?.say) caption?.('', ''); }
        return;
      }
      if (key) player?.liveStaging(o);
    },
    // facts the picture shows as they change (the score bug's score, on an arena's wall); kept for a stage
    // turned on mid-show
    data(patch) { Object.assign(facts, patch); if (key) player?.liveData(patch); },
    voice(name, trace, res, effort = 0) { if (key) player?.voice(name, trace, res?.delay || 0, effort); },
    // fetch the player's code before the set arrives, so the first picture doesn't wait on the import
    // On GLASS's context (the wall TV) the room's programs start compiling there too, on the driver's threads.
    warm() {
      if (!player && !loading && gl) {
        import('./gl/programs.js').then(({ prewarmPrograms }) => { const g = typeof gl === 'function' ? gl() : gl; if (g) prewarmPrograms(g, 'room'); }).catch(() => {});
      }
      ensurePlayer();
    },
    close() { showGen++; uncoverSnow(); this.box(false); key = ''; setKey = ''; filmOn = ''; cue = null; facts = {}; dropCard(); if (host) host.style.display = 'none'; player?.stop(); },
    dispose() { madeGen++; this.close(); player?.dispose(); host?.remove(); player = null; host = null; loading = null; },
  };
  globalThis.__tvStage = api;   // for the console
  return api;
}
