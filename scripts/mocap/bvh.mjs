// A BVH file read into joints and frames, and posed: each joint's world rotation (3x3, row-major) and position.
// Only what scripts/mocap/bake.mjs needs: rotation channels in any order, a root with position channels.
// Units are the file's (100STYLE: centimetres, Y up).

const DEG = Math.PI / 180;

export function readBvh(text) {
  const tok = text.split(/\s+/).filter(Boolean);
  let i = 0;
  const joints = [];
  const stack = [];
  let chan = 0;
  for (; i < tok.length && tok[i] !== 'MOTION'; i++) {
    const t = tok[i];
    if (t === 'ROOT' || t === 'JOINT') {
      const j = { name: tok[++i], parent: stack.length ? stack[stack.length - 1] : -1, offset: [0, 0, 0], channels: [], at: 0, end: null };
      joints.push(j);
      stack.push(joints.length - 1);
    } else if (t === 'End') {
      // End Site { OFFSET x y z }: kept on the joint as where its bone ends
      i += 2;   // 'Site', '{'
      const o = [+tok[i + 2], +tok[i + 3], +tok[i + 4]];
      joints[stack[stack.length - 1]].end = o;
      i += 5;   // 'OFFSET' x y z '}'
    } else if (t === 'OFFSET') {
      joints[stack[stack.length - 1]].offset = [+tok[i + 1], +tok[i + 2], +tok[i + 3]];
      i += 3;
    } else if (t === 'CHANNELS') {
      const j = joints[stack[stack.length - 1]], n = +tok[++i];
      j.at = chan;
      for (let k = 0; k < n; k++) j.channels.push(tok[++i]);
      chan += n;
    } else if (t === '}') stack.pop();
  }
  // MOTION Frames: n Frame Time: dt
  const n = +tok[i + 2], dt = +tok[i + 5];
  i += 6;
  const frames = new Array(n);
  for (let f = 0; f < n; f++) {
    const row = new Float64Array(chan);
    for (let k = 0; k < chan; k++) row[k] = +tok[i++];
    frames[f] = row;
  }
  const byName = Object.fromEntries(joints.map((j, k) => [j.name, k]));
  return { joints, frames, dt, byName };
}

// 3x3 row-major helpers
export const mul3 = (a, b) => {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
};
export const tr3 = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
export const app3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
export const rx3 = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
export const ry3 = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
export const rz3 = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const ROT = { Xrotation: rx3, Yrotation: ry3, Zrotation: rz3 };

// Frame f posed: { R: [3x3 world rotation per joint], p: [world position per joint] }. A joint's local rotation is
// its rotation channels multiplied in the order they're listed (BVH's convention: the first listed is outermost).
export function poseBvh(bvh, f) {
  const row = bvh.frames[f], R = [], p = [];
  bvh.joints.forEach((j, k) => {
    let L = [1, 0, 0, 0, 1, 0, 0, 0, 1], pos = j.offset.slice();
    j.channels.forEach((c, m) => {
      const v = row[j.at + m];
      if (ROT[c]) L = mul3(L, ROT[c](v * DEG));
      else if (c === 'Xposition') pos[0] = v;
      else if (c === 'Yposition') pos[1] = v;
      else if (c === 'Zposition') pos[2] = v;
    });
    if (j.parent < 0) { R[k] = L; p[k] = pos; }
    else {
      const PR = R[j.parent], pp = p[j.parent], o = app3(PR, j.offset);
      R[k] = mul3(PR, L); p[k] = [pp[0] + o[0], pp[1] + o[1], pp[2] + o[2]];
    }
  });
  return { R, p };
}

// Each joint's position in the rest pose (every rotation zero), for the rest directions of its bones.
export function restBvh(bvh) {
  const p = [];
  bvh.joints.forEach((j, k) => { p[k] = j.parent < 0 ? [0, 0, 0] : [p[j.parent][0] + j.offset[0], p[j.parent][1] + j.offset[1], p[j.parent][2] + j.offset[2]]; });
  return p;
}
