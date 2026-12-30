// GL CORE · PROGRAMS: the one compile and link for every renderer (docs/proposals/gl-core.md, phase 1).
//
// The rule it holds: nothing asks a status (COMPILE_STATUS, LINK_STATUS) until both shaders are
// compiled and the program is linked, and where it can, nothing asks until the driver says it's done
// (KHR_parallel_shader_compile's COMPLETION_STATUS_KHR, polled between tasks). A status query waits
// for the compile, and through Direct3D a cold compile of the park's lit shader is 35 s and the
// figure's over a minute, so one early query is a frozen page.
//
//   startProgram(gl, vs, fs, bind)       compile and link, ask nothing; returns the program
//   buildProgram(gl, vs, fs, errors)     the warm program or a started one, then the statuses, throwing
//                                        the renderer's own message (what ballpark.js and arena.js did)
//   programsSettled(gl, progs)           true once the driver has finished every one (true without the extension)
//   warmThrowaway(makeGl, scene, opts)   a scene's programs compiled in a throwaway context, polled; a Promise
//   layerProgram / layerProgramAsync     GLASS's layers: thrown on failure, or polled and never waited on
//
// The prewarm below moved here from gl/programs.js, which now only re-exports this file.
//
// Shader prewarm: every program a scene will need, compiled side by side when its context is made.
//
// Each layer builds its program lazily, the first time it draws, and asks for LINK_STATUS straight
// away. A status query waits for that compile, so twenty-odd programs compiled one after another
// inside the first frame, and that frame took seconds. With KHR_parallel_shader_compile the driver
// compiles on worker threads, and nothing waits until a status is asked for. So:
//
//   1. A layer declares its sources at module load: `declareProgram(VERT, FRAG)`, with the scenes
//      that draw it (`{ scenes: ['park'] }`; GLASS's own, 'glass', when it names none).
//   2. A scene's renderer calls `prewarmPrograms(gl, scene)` on a new context (`createGLView` for
//      'glass', and the park, the rink and the room for theirs), which compiles and links every
//      program declared for that scene and asks nothing.
//   3. The layer's builder calls `takeWarm(gl, VERT, FRAG)` first. It gets the prewarmed program
//      (done by then, or nearly) and asks LINK_STATUS as it always did. No warm program, it builds
//      its own exactly as before.
//
// ⚠ ONLY WITH THE EXTENSION. Without it the compiles run in submission order in the GPU process,
// and prewarming programs this frame doesn't use would queue them AHEAD of the ones it does.
//
// ⚠ ONLY THE SCENE'S OWN. Every module that's loaded declares into the one list, so before scenes
// the park, opened after a room or with the rink loaded beside it, compiled the room's figure (a
// 114k-character shader, over a minute through Direct3D's compiler with a cold cache) in a context
// that never draws it. A program two scenes draw names both.
//
// ⚠ A PROGRAM THAT BINDS ATTRIBUTE LOCATIONS before linking declares them in `bind`, because they
// are part of the link. One whose binding is only known at runtime (the shadow and SSAO depth
// programs take the main program's `aPos`) isn't declared and builds cold.

// ── WHAT THE DRIVER IS SENT ─────────────────────────────────────────────────────────────────────
// Comments and indentation go before a shader is submitted (glass-modern.md item 11): about a third of
// the characters of the big programs are comments, and every one was sent, preprocessed and hashed on each
// cold compile. Every line break stays, so a driver's error log names the same line as the source. A source
// is compacted once and remembered. `globalThis.__glslRaw = true` before the first compile sends them as written.
const COMPACT = new Map();
export function compactGlsl(src) {
  if (globalThis.__glslRaw || typeof src !== 'string') return src;
  let out = COMPACT.get(src);
  if (out != null) return out;
  // block comments keep their line breaks; line comments go to the end of their line
  out = src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ''))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/[ \t]+$/gm, '')
    .replace(/^[ \t]+/gm, '');
  if (COMPACT.size > 512) COMPACT.clear();
  COMPACT.set(src, out);
  return out;
}

const DECLARED = new Map();          // key → { vs, fs, bind, scenes: Set, late }
const WARM = new WeakMap();          // gl → Map(key → WebGLProgram)

const keyOf = (vs, fs, bind) => vs + '\u0000' + fs + '\u0000' + (bind ? JSON.stringify(bind) : '');

// `scenes` are the scenes that draw it. `late` puts it after the scene's other programs, for a huge
// one that's polled rather than waited on (layerProgramAsync), so it never holds up one that is.
// The same sources declared by two modules are prewarmed in both modules' scenes.
export function declareProgram(vs, fs, bind = null, { scenes = ['glass'], late = false } = {}) {
  const key = keyOf(vs, fs, bind), had = DECLARED.get(key);
  const name = globalThis.__glNameDeclares ? nameOfCaller() : null;
  if (had) { for (const s of scenes) had.scenes.add(s); had.late = had.late && late; return; }
  DECLARED.set(key, { vs, fs, bind, scenes: new Set(scenes), late, name });
}

// Only for scripts/gl/shader-size.mjs, which sets globalThis.__glNameDeclares before loading the
// renderers: a program is named by the file that declared it and its place among that file's
// declarations ('ballpark.js#1'), which holds while a shader is edited, as a line number wouldn't.
const DECLARES_PER_FILE = new Map();
function nameOfCaller() {
  const line = (new Error().stack || '').split('\n').slice(1).find((l) => !/core[\\/]program\.js/.test(l)) || '';
  const file = (line.match(/([\w.-]+\.m?js):\d+:\d+/) || [])[1] || 'unknown';
  const n = (DECLARES_PER_FILE.get(file) || 0) + 1;
  DECLARES_PER_FILE.set(file, n);
  return file + '#' + n;
}

// ⚠ PER CONTEXT AND PER SCENE. A context once warmed one scene and no other, so the park built on GLASS's context
// (gl-core.md phase 6) found 'glass' warmed, started nothing, and its build froze the page 23 s compiling; and
// prewarmDone said true, being asked about GLASS's programs. Now each scene is warmed once per context, the pool is
// shared (a program two scenes declare starts once), and prewarmDone(gl, scene) asks about that scene alone.
const WARMED = new WeakMap();          // gl → Set(scene)
const rawOf = (g) => (g && g.__raw) || g;   // core/redirect.js: a redirected view shares its context's pool
export function prewarmPrograms(gl, scene = 'glass') {
  if (!gl || !gl.getExtension('KHR_parallel_shader_compile')) return 0;
  let done = WARMED.get(rawOf(gl));
  if (!done) WARMED.set(rawOf(gl), (done = new Set()));
  if (done.has(scene)) return 0;
  done.add(scene);
  let warm = WARM.get(rawOf(gl));
  if (!warm) WARM.set(rawOf(gl), (warm = new Map()));
  const mine = [...DECLARED].filter(([key, d]) => d.scenes.has(scene) && !warm.has(key));
  // (a `late` one compiling elsewhere is left to whoever asks for it, below: holdCompile)
  for (const [key, { vs, fs, bind }] of [...mine.filter(([, d]) => !d.late), ...mine.filter(([key, d]) => d.late && !heldNow(key))]) warm.set(key, startProgram(gl, vs, fs, bind));
  return mine.length;
}

// True once every program prewarmed on `gl` (of `scene`, when it's given) and not yet taken has finished compiling,
// so a scene can build without its first LINK_STATUS query holding the page; true at once without the extension or
// with nothing prewarmed, where there's nothing to wait for.
// `late: false` leaves out the scene's huge ones, which are polled where they're drawn and never waited on.
export function prewarmDone(gl, scene = null, { late = true } = {}) {
  const warm = WARM.get(rawOf(gl));
  if (!warm) return true;
  const progs = scene ? [...warm].filter(([key]) => { const d = DECLARED.get(key); return d?.scenes.has(scene) && (late || !d.late); }).map(([, p]) => p) : warm.values();
  return programsSettled(gl, progs);
}

// THE SCENES' PROGRAMS COMPILED BEFORE A VIEW IS BUILT, in a throwaway context, so the view's own context finds
// them in the browser's shader cache (as the ballpark's warmBallpark and the arena's warmArena do). For a view
// built where nobody's looking yet: the street pre-built behind a Room Stage (freelook-view.js) froze the page
// 9 s in its first hidden paint in Golden Goose Gardens, most of it GLASS's and the rooms' programs compiling
// through Direct3D one LINK_STATUS at a time. `ready()` is true once every program the scenes declare, bar the
// `late` ones (huge, and already polled, never waited on: layerProgramAsync), has compiled; at once without
// the extension or a document, where there's nothing to poll. Once per set of scenes per page.
const WARMING = new Map();
const WARM_GIVE_UP_MS = 5 * 60 * 1000;
// a canvas to warm on: the page's, or in a worker, which has no document of its own, an OffscreenCanvas
const WARM_DOC = () => (typeof Window === 'undefined' && typeof WorkerGlobalScope !== 'undefined' && typeof OffscreenCanvas === 'function'
  ? { createElement: () => new OffscreenCanvas(1, 1) } : globalThis.document);
export function warmScenes(scenes, doc = WARM_DOC()) {
  const k = scenes.join('+');
  let w = WARMING.get(k);
  if (w) return w;
  let done = false;
  w = { ready: () => done };
  WARMING.set(k, w);
  const canvas = doc?.createElement?.('canvas');
  let gl = null;
  if (canvas) { canvas.width = canvas.height = 1; try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true }); } catch { gl = null; } }
  const ext = gl && gl.getExtension('KHR_parallel_shader_compile');
  if (!ext) { done = true; w.none = true; return w; }
  const progs = [];
  for (const [, d] of DECLARED) {
    if (d.late || !scenes.some((s) => d.scenes.has(s))) continue;
    progs.push(startProgram(gl, d.vs, d.fs, d.bind));
  }
  const t0 = performance.now();
  const finish = () => { done = true; try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone */ } };
  const poll = () => {
    if (gl.isContextLost() || performance.now() - t0 > WARM_GIVE_UP_MS) { finish(); return; }
    if (!programsSettled(gl, progs)) { setTimeout(poll, 250); return; }
    finish();
  };
  poll();
  return w;
}

// The prewarmed program for these sources, once. Null when there isn't one.
export function takeWarm(gl, vs, fs, bind = null) {
  const warm = WARM.get(rawOf(gl));
  if (!warm) return null;
  const key = keyOf(vs, fs, bind);
  const prog = warm.get(key);
  if (!prog) return null;
  warm.delete(key);
  return prog;
}

// ⚠ EVERY CONTEXT TURNS ON WEBGL_multi_draw BEFORE ITS FIRST PROGRAM, whether it draws with it or not. The browser's
// shader cache is keyed on it: the same sources in a context that has it and one that hasn't are two entries, and each
// compiles from nothing (1,623 ms against 150 ms from the cache; no other extension or context attribute we use
// matters, measured in Chrome on Direct3D 11, 2026-12-15). GLASS turned it on partway through its first frame, so
// every program it linked after that, the figure's four included, missed everything the warm-ups had compiled for it.
const KEYED = new WeakSet();
function cacheKey(gl) {
  const raw = rawOf(gl);
  if (KEYED.has(raw)) return;
  KEYED.add(raw);
  try { gl.getExtension('WEBGL_multi_draw'); } catch { /* without it there's one key anyway */ }
}

// One shader, compiled. Throws with the driver's log, prefixed by `label`.
export function compileShader(gl, type, src, label) {
  cacheKey(gl);
  const sh = gl.createShader(type);
  gl.shaderSource(sh, compactGlsl(src));
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(label + ': ' + log);
  }
  return sh;
}

// A layer's program: the prewarmed one when there is one, built here otherwise. Throws on a failed
// compile or link, naming `label`, which is what every layer's fallback to 2-D catches.
export function layerProgram(gl, vs, fs, label, bind = null) {
  return buildProgram(gl, vs, fs, {
    bind,
    shader: (type, log) => label + (type === gl.VERTEX_SHADER ? ' vertex' : ' fragment') + ': ' + log,
    // A lost context fails every link with a null log, so say which it was.
    link: (log) => (gl.isContextLost() ? label + ' link: context lost (GPU reset, not a shader error)' : label + ' link: ' + log),
  });
}

// ⚠ A HUGE PROGRAM COMPILES ONCE, NOT ONCE A CONTEXT. The browser's shader cache only has a program after its first
// compile is over, so a second context that starts the same sources meanwhile compiles them from nothing beside it.
// The close-up figure's four went three times at once (the rink's warm-up, the figure's and GLASS's own): the room was
// up at 53 s with an empty cache and its people at 108 s (2026-12-15). So whoever compiles one first holds it here, and
// layerProgramAsync and prewarmPrograms leave it alone until it's let go, when it's a cache hit. The hold runs out by
// itself after `ms`, so a warm-up that dies can't keep anybody out of the picture. Returns the release.
const HELD = new Map();   // key → when the hold runs out (performance.now())
const heldNow = (key) => {
  const t = HELD.get(key);
  if (t === undefined) return false;
  if (performance.now() < t) return true;
  HELD.delete(key);
  return false;
};
export function holdCompile(vs, fs, ms = 180000, bind = null) {
  const key = keyOf(vs, fs, bind);
  HELD.set(key, performance.now() + ms);
  return () => HELD.delete(key);
}

// A layer's program that never makes the caller wait. `ready()` is false while the driver is still
// compiling (KHR_parallel_shader_compile's COMPLETION_STATUS), then true once linked, after which `p` is
// the program; a failed link logs once and stays not ready. Without the extension it links as
// layerProgram does, at the first `ready()`.
// ⚠ FOR A HUGE SHADER. The close-up figure's fragment shader is ~114k characters: asking LINK_STATUS at
// once froze the page 2.4 s on every Room Stage open, and over a minute the first time after it changed
// (an empty driver cache), which players saw as the room crashing.
export function layerProgramAsync(gl, vs, fs, label, bind = null) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  // (`p` is null while somebody else is compiling it: holdCompile)
  const start = () => takeWarm(gl, vs, fs, bind) || (heldNow(keyOf(vs, fs, bind)) ? null : startProgram(gl, vs, fs, bind));
  let prog = start();
  let state = 0;   // 0 compiling, 1 ready, -1 failed
  return {
    get p() { return prog; },
    ready() {
      if (state) return state > 0;
      if (!prog && !(prog = start())) return false;
      // (a harness that paints its picture in one go sets __glWaitLate and waits for it: tools/modelshop/glbench.js runMountain)
      if (ext && !globalThis.__glWaitLate && !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR)) return false;
      if (gl.getProgramParameter(prog, gl.LINK_STATUS)) { state = 1; return true; }
      if (!gl.isContextLost()) console.warn('[gl] ' + label + ' link:', gl.getProgramInfoLog(prog));
      state = -1;
      return false;
    },
  };
}

// Compile and link, asking nothing. The shaders are flagged for deletion once attached, so they go
// with the program; till then getAttachedShaders still finds them for buildProgram's compile log.
export function startProgram(gl, vs, fs, bind = null) {
  cacheKey(gl);
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, compactGlsl(src));
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
    gl.deleteShader(sh);
  }
  if (bind) for (const [i, name] of bind) gl.bindAttribLocation(prog, i, name);
  gl.linkProgram(prog);
  return prog;
}

// True once the driver has finished compiling every program in `progs`, without waiting on any.
// True at once without the extension (nothing to poll) or with a lost context.
export function programsSettled(gl, progs) {
  const ext = gl.getExtension('KHR_parallel_shader_compile');
  if (!ext || gl.isContextLost()) return true;
  for (const p of progs) if (!gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) return false;
  return true;
}

// A program ready to draw with: the prewarmed one, or one started here, and only then the statuses.
// `shader(type, log)` names a failed compile, vertex first as before; it's only asked of a program
// built here, since a warm one was only ever link-checked. `link(log)` names a failed link. Each
// returns the message thrown; without them the driver's log is thrown as it is.
export function buildProgram(gl, vs, fs, { bind = null, shader = null, link = null } = {}) {
  const warm = takeWarm(gl, vs, fs, bind);
  const prog = warm || startProgram(gl, vs, fs, bind);
  if (!warm && shader) {
    const typeOf = (sh) => gl.getShaderParameter(sh, gl.SHADER_TYPE);
    const shs = Array.from(gl.getAttachedShaders(prog) || []).sort((a, b) => (typeOf(a) === gl.VERTEX_SHADER ? 0 : 1) - (typeOf(b) === gl.VERTEX_SHADER ? 0 : 1));
    for (const sh of shs) if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(shader(typeOf(sh), gl.getShaderInfoLog(sh)));
  }
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    throw new Error(link ? link(log) : log);
  }
  return prog;
}

// A scene's programs compiled in a throwaway context, polled every `pollMs` between tasks and never
// waited on, then the context dropped, so the real context finds them in the browser's shader cache.
// `makeGl()` returns the context, made with the attributes the real one will have. Resolves true once
// they've compiled; false without the extension, with nothing declared for the scene, on a lost
// context or after `giveUpMs`. What ballpark.js's warmBallpark and arena.js's warmArena each did by hand.
export function warmThrowaway(makeGl, scene, { pollMs = 250, giveUpMs = 5 * 60 * 1000 } = {}) {
  return new Promise((done) => {
    let gl = null;
    try { gl = makeGl(); } catch { gl = null; }
    if (!gl || !prewarmPrograms(gl, scene)) { done(false); return; }
    const t0 = performance.now();
    const finish = (ok) => { gl.getExtension('WEBGL_lose_context')?.loseContext(); done(ok); };
    const poll = () => {
      if (gl.isContextLost()) { done(false); return; }
      if (prewarmDone(gl)) { finish(true); return; }
      if (performance.now() - t0 > giveUpMs) { finish(false); return; }
      setTimeout(poll, pollMs);
    };
    setTimeout(poll, pollMs);
  });
}

// Every declared program, for scripts/gl/shader-size.mjs: its sources as the GPU gets them (every
// include already expanded, as the layers build them as strings) and the scenes that draw it.
export const declaredPrograms = () => [...DECLARED.values()].map(({ vs, fs, scenes, late, name }) => ({ name, vs, fs, scenes: [...scenes], late }));
