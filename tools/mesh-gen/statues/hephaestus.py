"""Hephaestus, the bronze smith in the Slagworks' forecourt, from his Modelshop reference.

    <hunyuan venv python> tools/mesh-gen/statues/hephaestus.py [--sheet <folder>]

Reads tools/mesh-gen/out/<REF>/: mesh.glb (the whole figure) and head.glb (a second pass over the
picture's head alone, which is where the curls, brow and beard come from). Writes:
  - tools/mesh-gen/out/<REF>/full.ply, the accurate version at full density, to compare against;
  - client/shared/hephaestus-statue.js, the medium-poly version the game draws.

Three sources make the figure:
  1. the reference's body, drapery, stump and rock, reduced by quadric error, each part to its own count;
  2. the head pass laid on the body where a registration put it (HEAD), its raw back edge tucked under;
  3. what a generated mesh can't hold, modelled here on axes measured off it: the hammer, the anvil, the
     tongs and billet, the fingers and the toes. Those are in full.ply as well.
Every vertex of the reduced mesh keeps the full one's normal and its own share of open sky, so folds and
muscles still read where the triangles are gone.

Reference frame: x to his left, y up, z the way he faces, about 2 tall. Out: f = z, g = x, h = y + 1.
"""
import argparse
import base64
import json
from pathlib import Path

import numpy as np
import pymeshlab as ml
import torch
import trimesh
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[3]
REF = ROOT / "tools/mesh-gen/out/image_2026-12-15_181214946"
OUT = ROOT / "client/shared/hephaestus-statue.js"
# Triangles kept: the figure with the stump and rock under him, and the head.
KEEP = dict(body=3700, close=[(-0.13, 0.17, 0.335, 0.72, 0.13, 9, 3300)])
# The head pass onto the body: scale, rotation, offset (trimmed ICP over yaw and pitch starts).
HEAD = dict(s=0.175544, R=[[0.998691, 0.006505, 0.050728], [-0.012087, 0.9938, 0.110525], [-0.049695, -0.110993, 0.992578]], t=[0.025152, 0.505357, 0.268592])

V3 = lambda *a: np.array(a, float)
unit = lambda v: v / (np.linalg.norm(v) + 1e-12)
smooth = lambda x, a, b: (lambda u: u * u * (3 - 2 * u))(np.clip((x - a) / (b - a), 0, 1))


def load(path):
    m = trimesh.load(path, force="mesh")
    m.merge_vertices()
    return m


# ---------------------------------------------------------------- modelled parts
DIGITS = []  # (line, reach, depth): the generated mitten or blunt foot sinks this much round each finger and toe
PARTS = []   # (paint, crease degrees, mesh, the same part's finer mesh)


def skin(rings, caps=(True, True)):
    """A loft through rings of equal length."""
    n, P, F = len(rings[0]), np.concatenate(rings), []
    for i in range(len(rings) - 1):
        for k in range(n):
            a, b = i * n + k, i * n + (k + 1) % n
            F += [[a, b, b + n], [a, b + n, a + n]]
    for end, on in ((0, caps[0]), (len(rings) - 1, caps[1])):
        if on:
            F += [[end * n, end * n + k, end * n + k + 1] for k in range(1, n - 1)]
    m = trimesh.Trimesh(P, F, process=False)
    m.fix_normals()
    return m


def part(paint, crease, build, lo, hi):
    PARTS.append((paint, crease, build(*lo), build(*hi)))


def tube(pts, rad, n, cuts, up=V3(0.03, 0.1, 1), tip=0.45, root=True):
    """A rounded limb through points: a finger, a rein, the haft. No `root` leaves the buried end open."""
    pts = np.array(pts, float)
    rad = np.broadcast_to(np.array(rad, float), (len(pts),)) if np.ndim(rad) < 2 else rad
    t = np.arange(len(pts))
    s = np.linspace(0, len(pts) - 1, cuts * (len(pts) - 1) + 1)
    if cuts > 1:
        from scipy.interpolate import PchipInterpolator
        C, R = PchipInterpolator(t, pts)(s), np.interp(s, t, rad)
    else:
        C, R = pts, rad
    D = np.gradient(C, axis=0)
    rings = []
    for c, d, r in zip(C, D, R):
        d = unit(d)
        u = unit(up - d * (up @ d))
        w = np.cross(d, u)
        a = (np.arange(n) + 0.5) / n * 2 * np.pi
        rings.append(c + r * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * w))
    if tip:
        for i, sg in ((0, -1), (-1, 1)) if root else ((-1, 1),):
            e = C[i] + sg * unit(D[i]) * R[i] * 0.6
            cap = e + (rings[i] - C[i]) * tip
            rings.insert(0, cap) if i == 0 else rings.append(cap)
    return skin(rings, (root, True))


def box_ring(x0, x1, y, z0, z1):
    return np.array([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]])


# The anvil, on z = ANV: foot, waist, the heel stepping out, the flat face. [y, x0, x1, half width]
ANV = 0.308
ANVIL = [[-0.596, -0.266, 0.016, 0.101], [-0.532, -0.266, 0.016, 0.101], [-0.505, -0.241, -0.022, 0.087], [-0.475, -0.221, -0.055, 0.075],
         [-0.446, -0.224, -0.058, 0.077], [-0.424, -0.243, -0.046, 0.079], [-0.421, -0.270, -0.044, 0.079], [-0.398, -0.270, -0.013, 0.08],
         [-0.379, -0.270, 0.06, 0.08], [-0.366, -0.270, 0.129, 0.08], [-0.297, -0.270, 0.129, 0.08]]
part("dark", 30, lambda: skin([box_ring(a, b, y, ANV - w, ANV + w) for y, a, b, w in ANVIL]), (), ())
# The face plate and the horn, rubbed bright. [x, y centre, half height, half width]
part("brass", 30, lambda: skin([box_ring(-0.268, 0.131, y, ANV - 0.082, ANV + 0.082) for y in (-0.309, -0.2945)]), (), ())
part("dark", 30, lambda: skin([np.array([[x, -0.425, ANV - 0.066], [x, -0.303, ANV - 0.066], [x, -0.303, ANV + 0.066], [x, -0.425, ANV + 0.066]]) for x in (-0.268, -0.304)]), (), ())
HORN = [[-0.302, -0.364, 0.059, 0.058], [-0.35, -0.356, 0.05, 0.048], [-0.42, -0.343, 0.032, 0.033], [-0.48, -0.333, 0.018, 0.019], [-0.532, -0.327, 0.005, 0.005]]
def horn(n):
    a = (np.arange(n) + 0.5) / n * 2 * np.pi
    return skin([np.stack([np.full(n, x), y + np.maximum(np.sin(a), -1) * hy, ANV + np.cos(a) * hz], 1) for x, y, hy, hz in HORN])
part("brass", 50, horn, (10,), (40,))

# The billet on the face, and the tongs on it: two reins crossing at a rivet, out through his fist.
def slab(c, d, hl, hh, hw):
    d = unit(d); up = unit(V3(0, 1, 0) - d * d[1]); w = np.cross(d, up)
    R = lambda s: np.array([c + d * s + up * hh * i + w * hw * j for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    return skin([R(-hl), R(hl)])
part("dark", 30, lambda: slab(V3(-0.105, -0.28, ANV), V3(1, 0.06, 0.02), 0.1, 0.0125, 0.021), (), ())
Z1, Z2 = 0.315, 0.302
REINS = [[[-0.062, -0.262, Z1], [-0.025, -0.238, Z1], [0.02, -0.226, Z1], [0.062, -0.242, Z1], [0.13, -0.232, Z1], [0.2, -0.214, Z1], [0.36, -0.178, Z1], [0.53, -0.153, Z1]],
         [[-0.062, -0.292, Z2], [-0.02, -0.287, Z2], [0.025, -0.272, Z2], [0.062, -0.242, Z2], [0.12, -0.205, Z2], [0.2, -0.174, Z2], [0.34, -0.135, Z2], [0.485, -0.092, Z2]]]
for r in REINS:
    part("iron", 60, lambda n, c, r=r: tube(r, [0.011, 0.0125, 0.0125, 0.016, 0.013, 0.0125, 0.0125, 0.0125], n, c), (5, 1), (16, 5))
part("iron", 40, lambda n: tube([[0.062, -0.242, 0.283], [0.062, -0.242, 0.336]], 0.0125, n, 1, up=V3(0, 1, 0), tip=0.7), (6,), (20,))

# The hammer: a haft through the right fist and a square-faced sledge head with its corners taken off.
BUTT, HEADC = V3(-0.528, 0.66, 0.223), V3(-0.176, 0.881, 0.203)
HD = unit(HEADC - BUTT)
part("haft", 60, lambda n, c: tube([BUTT, BUTT + HD * 0.13, BUTT + HD * 0.3, HEADC], [0.027, 0.026, 0.0235, 0.0235], n, c, tip=0.75), (8, 1), (24, 4))
LONG = unit(np.cross(V3(0, 0, 1), HD)); DEEP = np.cross(HD, LONG)
def sledge():
    def ring(s, k):
        a, b, c = 0.079 * k, 0.054 * k, 0.019
        q = [(a, b - c), (a - c, b), (-a + c, b), (-a, b - c), (-a, -b + c), (-a + c, -b), (a - c, -b), (a, -b + c)]
        return np.array([HEADC + LONG * s + HD * u + DEEP * v for u, v in q])
    return skin([ring(-0.112, 0.86), ring(-0.098, 1), ring(-0.03, 1.05), ring(0.03, 1.05), ring(0.098, 1), ring(0.112, 0.86)])
part("dark", 28, sledge, (), ())

# Fingers: right over the haft from the top, left over the reins from the back of the hand.
for k in range(4):
    s = 0.112 + k * 0.0305
    c, r = BUTT + HD * s, [0.0165, 0.0185, 0.0182, 0.0178][k]
    P = lambda e2, e1, c=c: c + LONG * e2 + V3(0, 0, 1) * e1
    DIGITS.append(([P(0.032, 0.014), P(0.021, 0.047), P(-0.019, 0.052)], 0.034, 0.011))
    part("bronze", 75, lambda n, q, P=P, r=r: tube([P(0.016, -0.02), P(0.032, 0.014), P(0.021, 0.047), P(-0.019, 0.052)], [r * 0.95, r * 1.06, r, r * 0.88], n, q, up=HD, root=False), (5, 2), (16, 5))
P = lambda s, e2, e1: BUTT + HD * s + LONG * e2 + V3(0, 0, 1) * e1
part("bronze", 75, lambda n, q: tube([P(0.222, -0.045, -0.01), P(0.232, -0.036, 0.03), P(0.2, -0.027, 0.05)], [0.021, 0.0195, 0.016], n, q, up=LONG, root=False), (5, 2), (16, 5))
for k in range(4):
    x = 0.246 + k * 0.0285
    y, r = -0.168 + 0.24 * (x - 0.285), [0.0168, 0.0175, 0.017, 0.0155][k]
    DIGITS.append(([[x, y - 0.006, ANV + 0.069], [x, y - 0.05, ANV + 0.055], [x, y - 0.066, ANV + 0.02]], 0.032, 0.011))
    part("bronze", 75, lambda n, q, x=x, y=y, r=r: tube([[x + 0.004, y + 0.036, ANV + 0.046], [x, y - 0.006, ANV + 0.069], [x, y - 0.05, ANV + 0.055], [x, y - 0.066, ANV + 0.02]], [r * 0.95, r * 1.05, r, r * 0.88], n, q, up=V3(1, 0, 0), root=False), (5, 2), (16, 5))

# Toes, big toe inward, fanned across the front of each foot. [big toe's tip, little toe's tip, the way the foot points]
for a, b, d in ((V3(0.256, 0, 0.482), V3(0.336, 0, 0.44), V3(0.2, 0, 0.98)), (V3(-0.345, 0, -0.176), V3(-0.442, 0, -0.232), V3(-0.5, 0, 0.86))):
    for k in range(5):
        t = [0, 0.3, 0.54, 0.77, 1][k]
        r = [0.0185, 0.0135, 0.0125, 0.0118, 0.011][k]
        e = a + (b - a) * t + unit(d) * [0.004, 0.008, 0.005, 0.001, -0.004][k]
        e[1] = -0.899 + r * 0.8
        back = e - unit(d) * (0.058 if k == 0 else 0.048)
        back[1] += 0.016
        # the toes of his forward foot are the ones hands reach
        part("brass" if a[0] > 0 else "bronze", 75, lambda n, q, e=e, back=back, r=r: tube([back, (back + e) / 2 + V3(0, 0.005, 0), e - unit(d) * r * 0.6], [r * 0.9, r * 0.95, r], n, q, root=False), (5, 1), (14, 4))
        DIGITS.append(([back, e], 0.03, 0.013))


# ---------------------------------------------------------------- the body and the head
def in_box(p, x, y, z):
    return (p[:, 0] > x[0]) & (p[:, 0] < x[1]) & (p[:, 1] > y[0]) & (p[:, 1] < y[1]) & (p[:, 2] > z[0]) & (p[:, 2] < z[1])


def near_line(p, pts, r):
    best = np.full(len(p), 9.0)
    for a, b in zip(pts[:-1], pts[1:]):
        a, b = np.array(a, float), np.array(b, float)
        t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        best = np.minimum(best, np.linalg.norm(p - a - t[:, None] * (b - a), axis=1))
    return best < r


def modelled(p):
    """Where the reference's own hammer, anvil, billet and tongs stood: the modelled ones replace them."""
    k = in_box(p, (-0.56, -0.255), (-0.44, -0.28), (0.235, 0.385)) | in_box(p, (-0.32, 0.0), (-0.425, -0.266), (0.2215, 0.4))
    # past the waist the heel runs into his knee: only the half clear of it goes
    k |= in_box(p, (-0.02, 0.142), (-0.39, -0.28), (0.318, 0.4))
    k |= in_box(p, (-0.28, -0.02), (-0.5, -0.4), (0.215, 0.4)) | in_box(p, (-0.31, 0.032), (-0.583, -0.49), (0.17, 0.425))
    clear = (p[:, 2] > 0.262) | (p[:, 0] > 0.34)
    for r in REINS:
        k |= near_line(p, r, 0.024) & clear & ~((p[:, 0] > 0.222) & (p[:, 0] < 0.35))
    k |= near_line(p, [[0.0, -0.262, ANV], [0.2, -0.205, ANV]], 0.034) & (p[:, 2] > 0.3)
    q = p - HEADC
    k |= (abs(q @ HD) < 0.1) & (abs(q @ LONG) < 0.135) & (abs(q @ DEEP) < 0.08)
    k |= near_line(p, [BUTT - HD * 0.03, BUTT + HD * 0.055], 0.045) | near_line(p, [BUTT + HD * 0.272, HEADC], 0.037)
    return k


def front(p):
    """How far a point is in front of the raking cut where the head picture was masked off."""
    corner = 0.03 * smooth(p[:, 0], 0.05, 0.09) * (1 - smooth(p[:, 1], 0.46, 0.5))   # where the mask clipped his jaw
    return p[:, 2] - corner - np.interp(p[:, 1], [0.30, 0.33, 0.5, 0.56, 0.7], [0.25, 0.236, 0.162, 0.14, 0.12])


def sub(m, keep):
    s = m.submesh([np.nonzero(keep)[0]], append=True, repair=False)
    s.merge_vertices()
    return s


def biggest(m, least):
    return trimesh.util.concatenate([c for c in m.split(only_watertight=False) if len(c.faces) >= least])


def body_and_head():
    B, H = load(REF / "mesh.glb"), load(REF / "head.glb")
    H = max(H.split(only_watertight=False), key=lambda c: len(c.faces))
    H.vertices = HEAD["s"] * H.vertices @ np.array(HEAD["R"]).T + np.array(HEAD["t"])
    H = sub(H, (front(H.triangles_center) > 0.008) & (H.triangles_center[:, 1] > 0.325))
    H = biggest(H, 20000)
    # The pass is four times finer than the body and carries its grid's steps: ironed, then evened out.
    trimesh.smoothing.filter_taubin(H, lamb=0.5, nu=0.53, iterations=12)
    H = reduce(H, 120000)
    # Tuck the shell's raw edge under the body, so the two meet in a line and not a step.
    P, fi = trimesh.sample.sample_surface(B, 1500000, seed=1)
    N = B.face_normals[fi]
    k = in_box(P, (-0.2, 0.24), (0.28, 0.72), (0.05, 0.45))
    T = cKDTree(P[k]); d, j = T.query(H.vertices)
    w = 1 - smooth(front(H.vertices), 0.008, 0.034)
    H.vertices = H.vertices + (P[k][j] - N[k][j] * 0.006 - H.vertices) * w[:, None]
    # The body's own soft head goes where the shell covers it, and sinks a little in the strip beside.
    c = B.triangles_center
    head = in_box(c, (-0.16, 0.2), (0.335, 0.72), (0.1, 0.45))
    hd, hj = cKDTree(H.triangles_center).query(c)
    gone = head & (front(c) > 0.045) & (hd < 0.045)
    v = B.vertices
    inh = in_box(v, (-0.16, 0.2), (0.335, 0.72), (0.1, 0.45))
    vd, _ = cKDTree(H.triangles_center).query(v)
    sink = inh * smooth(front(v), 0.026, 0.044) * (vd < 0.045) * 0.014
    nrm, dug = B.vertex_normals.copy(), np.zeros(len(v))
    B.vertices = v - nrm * sink[:, None]
    for line, reach, deep in DIGITS:
        on = near_line(B.vertices, line, reach)
        pts = np.array(line, float)
        d, _ = cKDTree(np.concatenate([np.linspace(a, b, 8) for a, b in zip(pts[:-1], pts[1:])])).query(B.vertices[on])
        w = deep * (1 - smooth(d, reach * 0.6, reach))
        B.vertices[on] -= np.minimum(w, np.maximum(0, w - dug[on]))[:, None] * nrm[on]
        dug[on] = np.maximum(dug[on], w)
    B = sub(B, ~gone & ~modelled(c))
    return biggest(B, 400), H


def is_rock(c):
    """The slab, and the stump the anvil stands on: everything that isn't him."""
    stump = (c[:, 1] < -0.575) & (np.hypot((c[:, 0] + 0.12) / 0.225, (c[:, 2] - 0.26) / 0.29) < 1)
    return (c[:, 1] < -0.893) | stump | ((c[:, 1] < -0.865) & (np.hypot(c[:, 0] - 0.29, (c[:, 2] - 0.37) * 0.7) > 0.12) & (np.hypot(c[:, 0] + 0.36, (c[:, 2] + 0.28) * 0.7) > 0.13))


def seen(meshes, views=160, cell=0.004, per=1200000):
    """Which faces of each mesh show from outside the whole group: a generated mesh has walls inside it, and the
    parts hide more. Points splatted into a depth grid from every side."""
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    P, N, who = [], [], []
    for k, m in enumerate(meshes):
        p, fi = trimesh.sample.sample_surface(m, per, seed=5)
        p = np.concatenate([p, m.triangles_center]); fi = np.concatenate([fi, np.arange(len(m.faces))])
        P.append(p); N.append(m.face_normals[fi]); who.append(np.stack([np.full(len(fi), k), fi], 1))
    P = torch.tensor(np.concatenate(P), dtype=torch.float32, device=dev)
    N = torch.tensor(np.concatenate(N), dtype=torch.float32, device=dev)
    who = np.concatenate(who)
    hit = torch.zeros(len(P), dtype=torch.bool, device=dev)
    i = np.arange(views) + 0.5
    y, ph = 1 - 2 * i / views, np.pi * (1 + 5 ** 0.5) * i
    for d in np.stack([np.cos(ph) * np.sqrt(1 - y * y), y, np.sin(ph) * np.sqrt(1 - y * y)], 1):
        if d[1] < -0.6: continue   # nobody looks up through the slab
        u = unit(np.cross(d, V3(0, 1, 0) if abs(d[1]) < 0.9 else V3(1, 0, 0))); w = np.cross(d, u)
        q = P @ torch.tensor(np.stack([u, w, d], 1), dtype=torch.float32, device=dev)
        W = int(3 / cell)
        at = ((q[:, 0] / cell).long() + W // 2) * W + (q[:, 1] / cell).long() + W // 2
        z = torch.full((W * W,), -9.0, device=dev).scatter_reduce(0, at, q[:, 2], "amax")
        hit |= (q[:, 2] > z[at] - 0.007) & (N @ torch.tensor(d, dtype=torch.float32, device=dev) > 0.05)
    hit = hit.cpu().numpy()
    out = []
    for k, m in enumerate(meshes):
        v = np.zeros(len(m.vertices), bool)
        v[m.faces[who[hit & (who[:, 0] == k), 1]]] = True
        out.append(v[m.faces].any(1))   # and the ring beside them
    return out


def reduce(m, n, keep=()):
    """Quadric reduction to n triangles, plus each `keep` box (x0, x1, y0, y1, z0, z1, triangles) to its own count."""
    s = ml.MeshSet()
    s.add_mesh(ml.Mesh(m.vertices, m.faces))
    # with `selected`, the target is what's left of the selection
    go = lambda total, sel: s.meshing_decimation_quadric_edge_collapse(targetfacenum=int(total), qualitythr=0.3, preservenormal=True, optimalplacement=True, selected=sel)
    inside = lambda b: " && ".join(f"({a}{k} > {b[2 * q]}) && ({a}{k} < {b[2 * q + 1]})" for k in range(3) for q, a in enumerate("xyz"))
    if keep:
        s.compute_selection_by_condition_per_face(condselect=" || ".join(f"({inside(b)})" for b in keep))
        s.apply_selection_inverse(invfaces=True, invverts=False)
        go(n, True)
        for b in keep:
            s.compute_selection_by_condition_per_face(condselect=inside(b))
            go(b[6], True)
    else:
        go(n, False)
    c = s.current_mesh()
    d = trimesh.Trimesh(c.vertex_matrix(), c.face_matrix(), process=False)
    return sub(d, d.area_faces > 1e-10)


def one_surface(B, H, vb, vh):
    """The body and the head shell as one closed skin, from the points of them that show."""
    P, N = [], []
    for m, v, n in ((B, vb, 1600000), (H, vh, 900000)):
        p, fi = trimesh.sample.sample_surface(m, n, seed=6)
        k = v[fi]
        P.append(p[k]); N.append(m.face_normals[fi][k])
    s = ml.MeshSet()
    s.add_mesh(ml.Mesh(vertex_matrix=np.concatenate(P), v_normals_matrix=np.concatenate(N)))
    s.generate_surface_reconstruction_screened_poisson(depth=10, samplespernode=2.0, pointweight=6.0, preclean=True)
    c = s.current_mesh()
    m = trimesh.Trimesh(c.vertex_matrix(), c.face_matrix(), process=False)
    m = max(m.split(only_watertight=False), key=lambda q: len(q.faces))
    return reduce(m, 600000)


# ---------------------------------------------------------------- normals and open sky
def corner_normals(m, crease):
    """One normal a corner: the neighbours turned less than the crease angle, by area."""
    fn, ar, lim = m.face_normals, m.area_faces, np.cos(np.radians(crease))
    key = {}
    ids = [key.setdefault(tuple(np.round(p, 5)), len(key)) for p in m.vertices]
    at = [[] for _ in key]
    for i, f in enumerate(m.faces):
        for v in f: at[ids[v]].append(i)
    out = np.zeros((len(m.faces), 3, 3))
    for i, f in enumerate(m.faces):
        for k, v in enumerate(f):
            j = [q for q in at[ids[v]] if fn[q] @ fn[i] >= lim]
            out[i, k] = unit((fn[j] * ar[j][:, None]).sum(0))
    return out


def lent_normals(low, high):
    """The full mesh's normals at the reduced one's corners, never turned past the corner's own face."""
    P, fi = trimesh.sample.sample_surface(high, 900000, seed=4)
    N, T, own = high.face_normals[fi], cKDTree(P), corner_normals(low, 60)
    # each corner takes the patch it stands for, about 0.45 of its shortest way to the next corner
    e = low.edges_unique; length = low.edges_unique_length
    near = np.full(len(low.vertices), 0.05)
    for k in (0, 1): np.minimum.at(near, e[:, k], length)
    j = T.query_ball_point(low.vertices, np.clip(near * 0.45, 0.005, 0.025))
    out = own.copy()
    for i, f in enumerate(low.faces):
        for k, v in enumerate(f):
            n = N[np.array(j[v], int)]; ok = n @ own[i, k] > 0.35
            if ok.sum() >= 4:
                q = unit(n[ok].sum(0) / ok.sum() + own[i, k] * 0.35)
                if q @ low.face_normals[i] > 0.15: out[i, k] = q
    return out


def open_sky(P, N, solid, rays=96, reach=0.55):
    """How much of the sky over each point is clear of the figure, 0 to 1."""
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    tri = torch.tensor(np.asarray(solid.triangles), dtype=torch.float32, device=dev)
    a, e1, e2 = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]
    i = np.arange(rays) + 0.5
    z, ph = np.sqrt(1 - i / rays), np.pi * (1 + 5 ** 0.5) * i
    local = np.stack([np.cos(ph) * np.sqrt(i / rays), np.sin(ph) * np.sqrt(i / rays), z], 1)
    out = np.zeros(len(P))
    for q in range(len(P)):
        n = N[q]; u = unit(np.cross(n, V3(1, 0, 0) if abs(n[0]) < 0.8 else V3(0, 1, 0))); w = np.cross(n, u)
        D = torch.tensor(local @ np.stack([u, w, n]), dtype=torch.float32, device=dev)
        o = torch.tensor(P[q] + n * 0.006, dtype=torch.float32, device=dev)
        near = ((a - o).norm(dim=1) < reach + 0.2)
        A, E1, E2 = a[near], e1[near], e2[near]
        h = torch.linalg.cross(D[:, None].expand(-1, len(A), -1), E2[None].expand(rays, -1, -1))
        det = (E1[None] * h).sum(2); inv = 1 / torch.where(det.abs() < 1e-12, torch.full_like(det, 1e-12), det)
        s = o - A; uu = inv * (s[None] * h).sum(2)
        c = torch.linalg.cross(s, E1); vv = inv * (D @ c.T); t = inv * (E2 * c).sum(1)[None]
        hit = ((uu >= 0) & (vv >= 0) & (uu + vv <= 1) & (t > 1e-4) & (t < reach)).any(1)
        out[q] = 1 - hit.float().mean().item()
    return out


def quads(tris, P):
    """Pairs of triangles of one paint lying within a few degrees, joined across their longest shared edge."""
    nrm = [unit(np.cross(P[b] - P[a], P[c] - P[a])) for _, (a, b, c) in tris]
    pos = [tuple(np.round(p, 5)) for p in P]
    edge, pairs = {}, []
    for i, (_, t) in enumerate(tris):
        for k in range(3):
            a, b = t[k], t[(k + 1) % 3]
            j = edge.pop((b, a), None)
            if j is None: edge[(a, b)] = (i, k); continue
            o, q = j
            if tris[o][0] != tris[i][0] or nrm[o] @ nrm[i] < np.cos(np.radians(14)): continue
            u = tris[o][1]
            loop = [u[(q + 1) % 3], u[(q + 2) % 3], u[q], t[(k + 2) % 3]]
            c = [np.cross(P[loop[(m + 1) % 4]] - P[loop[m]], P[loop[(m + 2) % 4]] - P[loop[(m + 1) % 4]]) @ nrm[i] for m in range(4)]
            if min(c) > 1e-9: pairs.append((-np.linalg.norm(P[a] - P[b]), o, i, loop))
    used, out = set(), []
    for _, o, i, loop in sorted(pairs, key=lambda p: p[0]):
        if o in used or i in used: continue
        used |= {o, i}; out.append((tris[i][0], loop))
    return out + [(p, [*t, 65535]) for i, (p, t) in enumerate(tris) if i not in used]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--low", action="store_true", help="take the full version from full.ply and only reduce it again")
    ap.add_argument("--sheet", type=Path, help="write low.npz here, for a turntable")
    a = ap.parse_args()
    if a.low:
        full = trimesh.load(REF / "full.ply", process=False)
        skin_ = sub(full, np.arange(len(full.faces)) < len(full.faces) - sum(len(p[3].faces) for p in PARTS))
    else:
        B, H = body_and_head()
        vb, vh, *_ = seen([B, H, trimesh.util.concatenate([p[3] for p in PARTS])])
        print(f"seen: {vb.mean():.0%} of the body, {vh.mean():.0%} of the head")
        skin_ = one_surface(B, H, vb, vh)
        high = trimesh.util.concatenate([skin_] + [p[3] for p in PARTS])
        high.export(REF / "full.ply")
        print("full:", len(high.faces), "triangles")
    low = []
    d = reduce(skin_, KEEP["body"], KEEP["close"])
    low.append(("bronze", d, lent_normals(d, skin_)))
    print(f"skin: {len(skin_.faces)} to {len(d.faces)}")
    n0 = sum(len(d.faces) for _, d, _ in low)
    for paint, crease, m, _ in PARTS:
        low.append((paint, m, corner_normals(m, crease)))
    solid = trimesh.util.concatenate([d for _, d, _ in low])
    # What no open sky reaches at any of four points is sealed inside him, and the rock's underside is on the plinth.
    T, fn = solid.triangles, solid.face_normals
    sky = np.zeros(len(T))
    for w in ((1, 1, 1), (8, 1, 1), (1, 8, 1), (1, 1, 8)):
        sky = np.maximum(sky, open_sky(np.einsum("k,nkj->nj", np.array(w) / sum(w), T), fn, solid, rays=320, reach=3))
    shown = (sky > 0) & ~((fn[:, 1] < -0.7) & (T[:, :, 1].max(1) < -0.96))
    print("hidden:", (~shown).sum())
    print("modelled:", len(solid.faces) - n0, " all:", len(solid.faces))
    paints = ["bronze", "rock", "dark", "iron", "haft", "brass"]
    verts, index, vs, fs = [], {}, [], []
    shown = iter(shown)
    for paint, m, N in low:
        for tri, nn in zip(m.triangles, N):
            if not next(shown): continue
            c, row = tri.mean(0), []
            p = "rock" if paint == "bronze" and is_rock(c[None])[0] else paint
            for q, n in zip(tri, nn):
                k = (tuple(np.round(q * 8000).astype(int)), tuple(np.round(n * 24).astype(int)))
                if k not in index:
                    index[k] = len(vs); vs.append((q, n))
                row.append(index[k])
            fs.append((paints.index(p), row))
    P, N = np.array([v[0] for v in vs]), np.array([unit(v[1]) for v in vs])
    ao = open_sky(P, N, solid)
    f = np.stack([P[:, 2], P[:, 0], P[:, 1] + 1], 1); nf = np.stack([N[:, 2], N[:, 0], N[:, 1]], 1)
    if a.sheet:
        np.savez(a.sheet / "low.npz", P=P, N=N, ao=ao, F=np.array([r for _, r in fs]), paint=np.array([p for p, _ in fs]))
    b64 = lambda x: base64.b64encode(x.tobytes()).decode()
    lo, hi = f.min(0), f.max(0)
    faces = quads(fs, P)
    OUT.write_text("\n".join([
        "// Hephaestus, the bronze smith outside the Slagworks, baked by tools/mesh-gen/statues/hephaestus.py (edit that,",
        "// not this) from the Modelshop reference. Frame: f the way he faces, g toward his LEFT, h up from the rock's",
        "// foot; he's about 2 units tall to the top of the hammer. Base64, little-endian:",
        "//   POS     int16 x 3 a vertex, at 1/8000 of a unit (f, g, h)",
        "//   NORMAL  int8 x 3 a vertex, over 127, the full-density sculpture's own",
        "//   SKY     uint8 a vertex, over 255: how much of the sky the rest of him leaves it",
        "//   FACE    uint16 x 5 a face: the paint, then its vertices anticlockwise from outside, the last 65535 on a triangle",
        f"export const HEPHAESTUS_PAINTS = {json.dumps(paints)};",
        f"export const HEPHAESTUS_BOUNDS = {json.dumps([lo.round(4).tolist(), hi.round(4).tolist()])};",
        f"export const HEPHAESTUS_POS = '{b64(np.round(f * 8000).astype('<i2'))}';",
        f"export const HEPHAESTUS_NORMAL = '{b64(np.round(nf * 127).astype('i1'))}';",
        f"export const HEPHAESTUS_SKY = '{b64(np.round(ao * 255).astype('u1'))}';",
        f"export const HEPHAESTUS_FACE = '{b64(np.array([[p, *r] for p, r in faces], '<u2'))}';", ""]), encoding="utf-8", newline="\n")
    print(f"{len(vs)} vertices, {len(fs)} triangles in {len(faces)} faces, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
