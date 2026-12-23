// kernel.js: the one hot loop of SIBYL, ORACLE's neural voice, as a WebAssembly SIMD module written out by hand.
//
// Nearly all the network's work is y = x · W for every frame. mul() does that eight outputs and
// four frames at a time, which is what fits a CPU's sixteen vector registers. The module is
// assembled here, at load, so there's no binary to keep and no toolchain to install.
//
//   mul(y, x, w, nIn, panels, quads)      byte offsets into the module's memory
//     x   quads * 4 rows of nIn floats
//     w   panels of nIn * 8 floats: input i's weight to outputs p*8 .. p*8+7
//     y   quads * 4 rows of panels * 8 floats, overwritten

const uleb = (n) => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
const sleb = (n) => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { o.push(b); return o; } o.push(b | 128); } };
const I32 = 0x7f, V128 = 0x7b;
const get = (i) => [0x20, ...uleb(i)], set = (i) => [0x21, ...uleb(i)];
const i32 = (n) => [0x41, ...sleb(n)];
const ADD = 0x6a, SUB = 0x6b, MUL = 0x6c;
const simd = (op) => [0xfd, ...uleb(op)];
const mem = (op, off) => [...simd(op), 2, ...uleb(off)];          // align 4, offset
const load = (off) => mem(0x00, off), splat = (off) => mem(0x09, off), store = (off) => mem(0x0b, off);
const FADD = simd(0xe4), FMUL = simd(0xe6);
const section = (id, body) => [id, ...uleb(body.length), ...body];
const vec = (items) => [...uleb(items.length), ...items.flat()];
const name = (s) => [...uleb(s.length), ...[...s].map(c => c.charCodeAt(0))];
// do { body; n -= 1 } while (n)
const loop = (n, body) => [0x03, 0x40, ...body, ...get(n), ...i32(1), SUB, 0x22, ...uleb(n), 0x0d, 0, 0x0b];
const bump = (v, by) => [...get(v), ...by, ADD, ...set(v)];

function bytes() {
  const [Y, X, W, NIN, PANELS, QUADS] = [0, 1, 2, 3, 4, 5];
  // locals: 6..16 i32, 17..27 v128
  const [xb, sx, sy, p, wp, i, yq, x1, x2, x3, y1] = [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  const V = 17, acc = (r, c) => V + r * 2 + c, w0 = V + 8, w1 = V + 9, t = V + 10;
  const rows = [xb, x1, x2, x3];
  const inner = [
    ...get(wp), ...load(0), ...set(w0), ...get(wp), ...load(16), ...set(w1),
    ...rows.flatMap((x, r) => [
      ...get(x), ...splat(0), ...set(t),
      ...get(acc(r, 0)), ...get(t), ...get(w0), ...FMUL, ...FADD, ...set(acc(r, 0)),
      ...get(acc(r, 1)), ...get(t), ...get(w1), ...FMUL, ...FADD, ...set(acc(r, 1)),
      ...bump(x, i32(4)),
    ]),
    ...bump(wp, i32(32)),
  ];
  const zero = [...simd(0x0c), ...Array(16).fill(0)];
  const panel = [
    ...get(X), ...set(xb), ...[x1, x2, x3].flatMap((x, k) => [...get(X), ...get(sx), ...i32(k + 1), MUL, ADD, ...set(x)]),
    ...Array.from({ length: 8 }, (_, k) => [...zero, ...set(V + k)]).flat(),
    ...get(NIN), ...set(i), ...loop(i, inner),
    ...get(yq), ...set(y1),
    ...[0, 1, 2, 3].flatMap(r => [...get(y1), ...get(acc(r, 0)), ...store(0), ...get(y1), ...get(acc(r, 1)), ...store(16), ...bump(y1, get(sy))]),
    ...bump(yq, i32(32)),
  ];
  const quad = [
    ...get(W), ...set(wp), ...get(Y), ...set(yq), ...get(PANELS), ...set(p),
    ...loop(p, panel),
    ...bump(X, [...get(sx), ...i32(4), MUL]), ...bump(Y, [...get(sy), ...i32(4), MUL]),
  ];
  const code = [
    ...vec([[11, I32], [11, V128]]),
    ...get(NIN), ...i32(4), MUL, ...set(sx), ...get(PANELS), ...i32(32), MUL, ...set(sy),
    ...loop(QUADS, quad), 0x0b,
  ];
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vec([[0x60, ...vec(Array(6).fill([I32])), 0]])),
    ...section(2, vec([[...name('e'), ...name('m'), 2, 0, 1]])),
    ...section(3, vec([[0]])),
    ...section(7, vec([[...name('mul'), 0, 0]])),
    ...section(10, vec([[...uleb(code.length), ...code]]))]);
}

export async function makeKernel(byteCount) {
  const memory = new WebAssembly.Memory({ initial: Math.ceil(byteCount / 65536) });
  const { instance } = await WebAssembly.instantiate(bytes(), { e: { m: memory } });
  return { memory, mul: instance.exports.mul };
}
