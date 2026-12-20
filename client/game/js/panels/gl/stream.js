// stream: the one way a GLASS 2 layer gets its per-frame vertices onto the GPU. Eight layers (mass
// solids, ground, strokes, sprites, decals, billboards, clouds, the Curtain) used to each do:
//
//   gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * STRIDE), gl.DYNAMIC_DRAW);
//
// ⚠ 'subarray' MINTS A VIEW OBJECT every frame, garbage at the worst point for a GC pause.
// 'bufferSubData' takes an offset and length directly.
// ⚠ 'bufferData' WITH A SIZE IS A REALLOCATION, and the count moves every frame. Capacity is
// tracked here and grown by DOUBLING, so a layer settles on one allocation.
// ⚠ ATTRIBUTE POINTERS ARE SET ONCE, recorded into the VAO; stride and buffer never change.
// ⚠ THE BUFFER OBJECT MUST OUTLIVE ITS STORAGE: bufferData/bufferSubData replace contents, not the
// name, so the VAO survives a grow. Recreate the buffer and every VAO on it silently draws nothing.
// ⚠ NO ORPHANING, DELIBERATELY: it's the per-frame reallocation this removes, the buffers see a
// full flush per frame, and WebGL2 renames storage itself. Tried and measured on 2026-12-14
// (glass-120.md "Spreading the uploads"): fresh storage for every full rewrite over 64 KB made no
// difference to the render worker's GPU time at 1080p, so it isn't here. Nor are STATIC_DRAW
// streams: on ANGLE's D3D11 a static buffer draws faster but costs far more to rewrite. And a buffer written since
// its last draw is sent again whole when next drawn, so a large one written in pieces is paged (makePagedStream below).

/**
 * @param {WebGL2RenderingContext} gl
 * @param {WebGLVertexArrayObject} vao   the layer's VAO; the pointers are recorded into it here
 * @param {number} stride                vertex stride in FLOATS (not bytes)
 * @param {Array<Array>} attrs           [location, components, byteOffset, type?, normalized?] per
 *                                       attribute (type defaults to FLOAT); a location of -1 (the
 *                                       linker dropped it) is skipped
 * @param {number} [floor]               initial capacity in floats, to skip the first few grows
 */
import { playTape } from './stream-tape.js';

export function makeVertexStream(gl, vao, stride, attrs, floor = 4096) {
  // A layer made on a packing GL (`makePackGL`, gl/stream-tape.js: the build's half of a layer on another thread)
  // gets a stream that records its writes instead of sending them; `drain()` hands them over and the drawing half's
  // own stream plays them (`play`).
  if (gl && gl.__packer === true) return gl.__packStream(floor);   // records nothing for a layer the hand leaves out (__packQuiet)
  const buf = gl.createBuffer();
  const S = stride * 4;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  for (const [l, n, off, type, norm] of attrs) {
    if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, type || gl.FLOAT, !!norm, S, off); }
  }
  gl.bindVertexArray(null);

  let cap = 0;   // floats currently allocated on the GPU
  let grows = 0;
  let tmp = null;   // compact's scratch buffer, made the first time it's needed

  const S0 = {
    buf,
    /** Upload the first `floats` entries of `data`. */
    write(data, floats) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (floats > cap) {
        cap = Math.max(floats, cap * 2, floor);
        gl.bufferData(gl.ARRAY_BUFFER, cap * 4, gl.DYNAMIC_DRAW);
        grows++;
      }
      if (floats > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
    },
    /** Upload `floats` entries of `data` starting at float offset `at`, into the same place on the GPU.
     *  Only valid inside what the last write() allocated: a caller that changes the layout calls write(). */
    writeRange(data, at, floats) {
      if (!(floats > 0) || at + floats > cap) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, at * 4, data, at, floats);
    },
    /** Allocate at least `floats` on the GPU, contents undefined: for a caller about to write() all of it. */
    reserve(floats) {
      if (floats <= cap) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      cap = Math.max(floats, floor);
      gl.bufferData(gl.ARRAY_BUFFER, cap * 4, gl.DYNAMIC_DRAW);
      grows++;
    },
    /** Upload `floats` entries of `data` from its offset `src` to float offset `dst` on the GPU, inside what's
     *  allocated: a retained arena (gl/retain.js, gl/solids.js) stages only its new groups, not a CPU mirror. */
    writeAt(data, src, dst, floats) {
      if (!(floats > 0) || dst + floats > cap) return false;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, dst * 4, data, src, floats);
      return true;
    },

    /** Move what's kept to the front without reading it back, then make the buffer `room` floats: each of `pairs`
     *  ([from, to, floats], float offsets) is copied on the GPU into a scratch buffer at `to`, the buffer is
     *  reallocated, and the first `total` floats are copied back. A retained arena's rebuild (gl/solids.js retain). */
    compact(pairs, total, room) {
      if (!tmp) tmp = { buf: gl.createBuffer(), cap: 0 };
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, tmp.buf);
      if (tmp.cap < total) { tmp.cap = Math.max(total, tmp.cap * 2); gl.bufferData(gl.COPY_WRITE_BUFFER, tmp.cap * 4, gl.DYNAMIC_COPY); }
      gl.bindBuffer(gl.COPY_READ_BUFFER, buf);
      for (const [from, to, n] of pairs) gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, from * 4, to * 4, n * 4);
      S0.reserve(room);
      gl.bindBuffer(gl.COPY_READ_BUFFER, tmp.buf);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, buf);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, total * 4);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null); gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
    },
    /** Whether compact works here (WebGL2's copyBufferSubData). */
    get canCopy() { return !!gl.copyBufferSubData; },
    /** Diagnostics: how many times this layer has actually asked the driver for storage. */
    get grows() { return grows; },
    get capacity() { return cap; },
    get floor() { return floor; },
  };
  /** Send the writes a packing layer's stream recorded (`drain()`), in order. */
  S0.play = (ops) => { if (ops) playTape(ops, S0); };
  return S0;
}

/**
 * A vertex stream whose storage is split into pages of `pageV` vertices, each its own buffer and VAO, for a retained
 * arena that is written in small pieces and drawn almost whole (gl/solids.js's kept groups).
 *
 * ⚠ WHY (glass-120.md "Paging the arena", 2026-12-14). On ANGLE's D3D11 a buffer written since it was last drawn is sent
 * again, all of what the draw reads, when it's next drawn: 200 KB written into a dynamic buffer of 48 MB that was then
 * drawn whole cost 7.6 ms of GPU, into one of 8 MB 1.3 ms, and nothing when the draw read only its start. The solids'
 * arena is one buffer of tens of MB drawn almost whole, so a frame that kept one new group paid about 9 ms. Paged, a
 * write sends again only the pages it lands in.
 *
 * The address space is the plain stream's (float offsets from 0), so a caller and a tape (gl/stream-tape.js) use it as
 * they would one buffer; only a draw has to go by page (`each`). `pageV` is a whole number of triangles, so a page's
 * edge never cuts one. Pages are made as writes reach them.
 */
export function makePagedStream(gl, stride, attrs, pageV, floor = 4096) {
  if (gl && gl.__packer === true) return gl.__packStream(floor);   // records nothing for a layer the hand leaves out (__packQuiet)
  pageV = Math.max(3, Math.floor(pageV / 3) * 3);
  const PF = pageV * stride, S = stride * 4;
  let pages = [];   // { buf, vao }
  let cap = 0, grows = 0;
  const makePage = () => {
    const vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, PF * 4, gl.DYNAMIC_DRAW);
    for (const [l, n, off, type, norm] of attrs) {
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, type || gl.FLOAT, !!norm, S, off); }
    }
    gl.bindVertexArray(null);
    grows++;
    return { buf, vao };
  };
  const pageAt = (set, i) => { while (set.length <= i) set.push(makePage()); return set[i]; };
  // `floats` of `data` from its offset `src` to float offset `dst`, cut at the pages' edges
  const put = (data, src, dst, floats) => {
    while (floats > 0) {
      const p = Math.floor(dst / PF), off = dst - p * PF, n = Math.min(floats, PF - off);
      gl.bindBuffer(gl.ARRAY_BUFFER, pageAt(pages, p).buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, off * 4, data, src, n);
      src += n; dst += n; floats -= n;
    }
  };
  const S0 = {
    paged: true,
    write(data, floats) {
      if (floats > cap) cap = Math.max(floats, cap * 2, floor);
      if (floats > 0) put(data, 0, 0, floats);
    },
    writeRange(data, at, floats) { if (floats > 0 && at + floats <= cap) put(data, at, at, floats); },
    reserve(floats) { if (floats > cap) cap = Math.max(floats, floor); },
    writeAt(data, src, dst, floats) {
      if (!(floats > 0) || dst + floats > cap) return false;
      put(data, src, dst, floats);
      return true;
    },
    // As the plain stream's: the kept ranges `pairs` ([from, to, floats]) packed tight from 0, then `room` floats. Into
    // pages made for it, from the old pages, on the GPU; the old pages go.
    compact(pairs, total, room) {
      const fresh = [];
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      for (let [from, to, n] of pairs) {
        while (n > 0) {
          const ps = Math.floor(from / PF), os = from - ps * PF, pd = Math.floor(to / PF), od = to - pd * PF;
          const k = Math.min(n, PF - os, PF - od);
          if (!pages[ps]) { from += k; to += k; n -= k; continue; }
          gl.bindBuffer(gl.COPY_READ_BUFFER, pages[ps].buf);
          gl.bindBuffer(gl.COPY_WRITE_BUFFER, pageAt(fresh, pd).buf);
          gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, os * 4, od * 4, k * 4);
          from += k; to += k; n -= k;
        }
      }
      gl.bindBuffer(gl.COPY_READ_BUFFER, null); gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
      for (const pg of pages) { gl.deleteBuffer(pg.buf); gl.deleteVertexArray(pg.vao); }
      pages = fresh;
      // (never down: a tape's capacity doesn't come down either, and the two have to refuse alike; pages are made as reached)
      cap = Math.max(cap, room, total, floor);
    },
    /** The vertices [first, first + count) as one draw a page: fn(vao, first in the page, count). */
    each(first, count, fn) {
      while (count > 0) {
        const p = Math.floor(first / pageV), o = first - p * pageV, k = Math.min(count, pageV - o);
        if (p < pages.length) fn(pages[p].vao, o, k);
        first += k; count -= k;
      }
    },
    get canCopy() { return !!gl.copyBufferSubData; },
    get grows() { return grows; },
    get capacity() { return cap; },
    get floor() { return floor; },
    get pages() { return pages.length; },
    dispose() { for (const pg of pages) { gl.deleteBuffer(pg.buf); gl.deleteVertexArray(pg.vao); } pages = []; cap = 0; },
  };
  S0.play = (ops) => { if (ops) playTape(ops, S0); };
  return S0;
}
