// Build the sets HARD LANDING is shot on (data/scripts/hard_landing.bsm, docs/bsm-format.md "Action").
//
//   node scripts/content/build-hard-landing-sets.mjs
//
// WHAT IT WRITES
//   content/media_graphics/set_hl_*.json   the street outside the Solenne, its lobby, the party floor, Daniel's
//                                          office, the unfinished floor above it, the lift shaft, an air duct, the
//                                          vault, the roof, the front desk at Precinct 9, and the lobby as its
//                                          security camera sees it, in black and white
//
// The pieces with a moving part have a `pid`, which is what the script's OPEN, GLASS and SHOOT lines name. The film's
// tower is a set and not the GLASS model: only its name and its glass are the Solenne's.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { canonicalJson } from './lib.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const STAMP = '1798400000';
const M = (at, yaw, label, x = {}) => ({ at, yaw, pose: 'stand', ...x, label });
const C = (label, at, h) => ({ label, at, h });
const col = (u, v, h, x = {}) => ({ type: 'square_column', at: [u, v], w: 0.55, h, ...x });

const PARTY = {
  id: 'set_hl_party', name: 'Hard Landing: the thirtieth floor',
  description: 'The top function floor of the Solenne, dressed for a year-end party: a wall of glass over Coldwater, a banner, a stage, tables, columns to hide behind, and a lift.',
  room: { w: 16, d: 13, h: 4.2 }, focus: [0, 1.3, 6.5], ambient: 0.62,
  palette: { floor: '#4a3a34', wall: '#3a3440', ceiling: '#1c1a22', trim: '#c89a3a', accent: '#c89a3a', outside: '#0c1424', chair: '#4a3038', desk: '#4a3428', riser: '#3a2a26', curtain: '#5a1e2a' },
  lamps: [{ p: [-3.6, 3.9, 4.2], k: 1.3 }, { p: [3.6, 3.9, 4.2], k: 1.3 }, { p: [0, 3.9, 7.6], k: 1.4 }, { p: [-5.6, 3.4, 8], k: 0.8 }, { p: [0, 3.8, 0.6], k: 0.8 }],
  pieces: [
    { type: 'cw_skyline', at: [0, 12.9], yaw: 180, w: 15.6, h: 4.2, depth: 2.4, horizon: 0.9, seed: 9 },
    { type: 'pane', pid: 'glass', at: [-3.6, 9.9], yaw: 180, w: 6.6, h: 3.9, y: 0.1, bars: 3 },
    { type: 'pane', pid: 'glass2', at: [3.6, 9.9], yaw: 180, w: 6.6, h: 3.9, y: 0.1, bars: 3 },
    col(0, 9.8, 4.2), col(-7.3, 9.8, 4.2), col(7.3, 9.8, 4.2), { ...col(-4.4, 6.2, 4.2), pid: 'column' }, { ...col(4.4, 6.2, 4.2), pid: 'column2' },
    { type: 'stage_deck', at: [0, 8.5], yaw: 180, w: 5, depth: 1.7, h: 0.3, step: 1.2, colour: '#6a4a34' },
    { type: 'lectern', pid: 'lectern', at: [0.9, 8.1], yaw: 180, w: 0.6, h: 1.4, colour: '#4a3428' },
    { type: 'banner', at: [0, 9.3], yaw: 180, text: 'HAPPY YEAR END', w: 5.4, h: 0.72, y: 3.1 },
    { type: 'party_table', pid: 'table', at: [-5.6, 7.9], yaw: 160, w: 2.6 },
    { type: 'party_table', pid: 'table2', at: [5.4, 8.1], yaw: -160, w: 2.4 },
    { type: 'balloons', at: [-2.9, 9.2], n: 7, h: 2.6 }, { type: 'balloons', at: [3.1, 9.2], n: 7, h: 2.7 },
    { type: 'planter', pid: 'planter', at: [-1.9, 5.0], yaw: 180, w: 2 }, { type: 'sofa', at: [2.6, 5.4], yaw: 200, w: 2, colour: '#5a2430' }, { type: 'potted_palm', at: [6.9, 9.0] },
    { type: 'lift_doors', pid: 'lift', at: [6.7, 3.6], yaw: -90, w: 1.6, wall: 1.7, top: 1.8, floor: '30', colour: '#3a3440' },
    { type: 'exit_sign', at: [-7.92, 4.2], yaw: 90, y: 2.7 }, { type: 'slide_door', pid: 'stairs', at: [-7.86, 4.2], yaw: 90, w: 1.1, wall: 0.3, top: 0.3 },
    { type: 'rug', at: [0, 5.2], yaw: 0, w: 5, depth: 3, colour: '#6a2434' },
  ],
  marks: {
    podium: M([0.9, 8.55], 180, 'At the lectern', { lift: 0.3 }), stage: M([-0.7, 8.5], 180, 'On the stage', { lift: 0.3 }), stage2: M([-1.8, 8.4], 170, 'On the stage, left', { lift: 0.3 }), stage3: M([2.1, 8.5], -165, 'On the stage, right', { lift: 0.3 }),
    lift: M([5.7, 3.6], -90, 'Out of the lift'), inlift: M([7.4, 3.6], -90, 'In the lift car'), inlift2: M([7.45, 3.15], -90, 'In the lift, behind'), lift2: M([5.4, 4.6], -100, 'By the lift'), lift3: M([5.2, 2.6], -80, 'By the lift, near'),
    centre: M([0.2, 5.4], 180, 'Middle of the floor'), front: M([0, 3.4], 180, 'Down front'), left: M([-2.6, 3.6], 150, 'Front, left'), right: M([2.4, 3.4], -150, 'Front, right'), far: M([-3.6, 2.2], 30, 'Right down front'), near: M([1.2, 1.6], 10, 'By the cameras'),
    pillar: M([-4.4, 5.5], 160, 'Behind the column', { }), pillar2: M([4.4, 5.5], -160, 'Behind the other column'), cover: M([-1.9, 5.6], 180, 'Behind the planter'), stairs: M([-7.0, 4.2], 90, 'At the stair door'), instairs: M([-7.75, 4.2], 90, 'In the stair doorway'),
    window: M([-3.6, 9.2], 180, 'At the glass'), window2: M([3.6, 9.2], 180, 'At the other glass'), ledge2: M([3.6, 10.3], 180, 'Over the other sill, hanging off it', { lift: -0.55 }), ledge: M([-3.6, 10.15], 180, 'Over the sill'), bar: M([-5.1, 6.9], 130, 'By the drinks'), bar2: M([-6.3, 6.7], 60, 'By the drinks, left'),
    guest1: M([-3.4, 7.0], 170, 'Guest'), guest2: M([-2.6, 7.4], -150, 'Guest'), guest3: M([3.2, 7.2], 170, 'Guest'), guest4: M([4.0, 7.6], -140, 'Guest'), guest5: M([5.6, 6.9], -150, 'Guest'),
    floor1: M([-3.0, 4.3], 120, 'On the floor, left'), floor2: M([-0.9, 6.6], 160, 'On the floor, middle'), floor3: M([3.4, 6.8], -160, 'On the floor, right'),
  },
  cameras: { cam1: C('Centre', [0, 0.4], 1.6), cam2: C('Left', [-5.6, 1.6], 1.5), cam3: C('Right', [5.0, 1.2], 1.6), cam4: C('High', [-6.6, 0.6], 3.6), cam5: C('From the glass', [2.2, 9.3], 1.9), cam6: C('On the floor', [0.4, 1.4], 0.35) },
};

const LOBBY = {
  id: 'set_hl_lobby', name: 'Hard Landing: the lobby',
  description: 'The ground floor of the Solenne at night: a stone reception desk with the name lit on it, two lifts, glass doors to the street and columns wide enough to stand behind.',
  room: { w: 13, d: 11, h: 4.4 }, focus: [0, 1.3, 6], ambient: 0.58,
  palette: { floor: '#3c3a42', wall: '#5a5660', ceiling: '#26242c', trim: '#c8a868', accent: '#c8a868', chair: '#3a3440' },
  lamps: [{ p: [-2.4, 4.0, 6.4], k: 1.4 }, { p: [2.6, 4.0, 6.4], k: 1.3 }, { p: [0, 4.0, 2.4], k: 1 }, { p: [-5.2, 3, 4], k: 0.7 }],
  pieces: [
    { type: 'panelling', at: [0, 10.94], yaw: 180, w: 12.8, h: 4.2, colour: '#5a4c40' },
    { type: 'lift_doors', pid: 'lift', at: [1.4, 9.6], yaw: 180, w: 1.5, wall: 0.35, top: 1.9, floor: 'G', colour: '#5a5660' }, { type: 'lift_doors', pid: 'lift2', at: [4.2, 9.6], yaw: 180, w: 1.5, wall: 0.85, top: 1.9, floor: 'G', colour: '#5a5660' },
    { type: 'lobby_desk', pid: 'desk', at: [-2.8, 7.4], yaw: 170, w: 3.4, text: 'THE SOLENNE' }, { type: 'monitors', at: [-3.2, 9.4], yaw: 172, cols: 3, rows: 2, size: 0.5, y: 1.2 },
    col(-0.2, 7.9, 4.4), { ...col(-4.9, 4.4, 4.4), pid: 'column' }, { ...col(4.9, 4.4, 4.4), pid: 'column2' },
    { type: 'planter', pid: 'planter', at: [3.2, 6.0], yaw: 170, w: 2 }, { type: 'sofa', at: [4.9, 7.4], yaw: -120, w: 1.9, colour: '#4a3a4a' }, { type: 'potted_palm', at: [6.0, 8.8] }, { type: 'rug', at: [0.4, 5.4], yaw: 0, w: 4, depth: 3.4, colour: '#4a2a34' },
    { type: 'pane', pid: 'doors', at: [-6.4, 4.2], yaw: 90, w: 3.4, h: 3, bars: 2 }, { type: 'exit_sign', at: [6.42, 6.2], yaw: -90, y: 2.7 }, { type: 'slide_door', pid: 'service', at: [6.4, 6.2], yaw: -90, w: 1.1, wall: 0.3, top: 0.4, text: 'SERVICE' },
  ],
  marks: {
    desk: M([-2.7, 7.95], 175, 'Behind the desk'), desk2: M([-3.6, 8.1], 160, 'Behind the desk, left'), front: M([-2.2, 6.2], -10, 'At the desk'), front2: M([-1.2, 6.0], -30, 'At the desk, right'), door: M([-5.6, 4.2], 90, 'In from the street'), door2: M([-5.5, 3.2], 80, 'In from the street, near'), door3: M([-5.4, 5.2], 95, 'In from the street, far'),
    outside: M([-6.2, 4.0], 90, 'In the doorway'), centre: M([0.4, 5.2], 180, 'Middle of the floor'), lift: M([1.4, 8.7], 180, 'At the lift'), inlift: M([1.4, 10.3], 180, 'In the lift'), lift2: M([4.2, 8.7], 180, 'At the other lift'), inlift2: M([4.2, 10.3], 180, 'In the other lift'),
    pillar: M([-4.9, 3.6], 150, 'Behind the column'), pillar2: M([4.9, 3.6], -150, 'Behind the other column'), service: M([5.6, 6.2], -90, 'At the service door'), left: M([-2.4, 3.6], 150, 'Front, left'), right: M([2.4, 3.6], -150, 'Front, right'), near: M([0.6, 2.2], 170, 'By the cameras'), low: M([-0.6, 6.4], 170, 'On the floor'),
  },
  cameras: { cam1: C('Centre', [0, 0.2], 1.6), cam2: C('Left', [-4.4, 1], 1.5), cam3: C('Right', [4.6, 1], 1.5), cam4: C('Security', [5.9, 0.4], 3.9), cam5: C('Over the desk', [-4.4, 9.2], 2) },
};

const SETS = [
  PARTY, LOBBY,
  {
    ...LOBBY, id: 'set_hl_cctv', name: 'Hard Landing: the lobby, on camera 4', picture: 'mono',
    description: 'The same lobby as its security camera has it: black and white, from up in the corner. Precinct 9 watches the arrival back on this.',
  },
  {
    id: 'set_hl_street', name: 'Hard Landing: Meridian Street',
    description: 'The street at the foot of the Solenne, at night: the tower\'s glass front, kerbs and lamps, a police line, and room for cars to arrive in a hurry.',
    room: { w: 24, d: 20, h: 12 }, focus: [0, 1.4, 6], ambient: 0.8,
    palette: { floor: '#2a2c32', wall: '#0a0e1a', ceiling: '#070a14', trim: '#4a4e58', outside: '#0c1424' },
    lamps: [{ p: [-6, 5, 5], k: 1.5 }, { p: [6, 5, 5], k: 1.5 }, { p: [0, 4, 11.4], k: 1.7 }, { p: [0, 5, -0.6], k: 2.2 }, { p: [0.4, 4.6, 7], k: 1.1 }],
    pieces: [
      // the other side of the street, behind the cameras, for the shots that look back at it
      ...[[-9, 5.4, '#4a3a3c'], [-3.2, 5.8, '#3c4450'], [2.8, 5.8, '#50463c'], [8.8, 5.8, '#3a4048']].map(([u, w, colour], i) => ({ type: 'facade', at: [u, -1.88], yaw: 0, w, floors: 3, shop: i % 2, lit: 0.45, seed: 31 + i * 7, colour })),
      { type: 'street', at: [0, 5.4], yaw: 90, w: 7, depth: 24, walk: 2.4, wet: 0.8, line: 1 },
      { type: 'facade', at: [-9.2, 13.2], yaw: 180, w: 5.4, floors: 3, shop: 1, lit: 0.3, seed: 4, colour: '#4a3a3c' }, { type: 'facade', at: [9.2, 13.2], yaw: 180, w: 5.4, floors: 3, shop: 0, lit: 0.45, seed: 11, colour: '#3c4450' },
      { type: 'pane', pid: 'front', at: [-3.7, 12.4], yaw: 180, w: 4.4, h: 3.4, bars: 3, tint: '#ffdf9c' }, { type: 'pane', at: [3.7, 12.4], yaw: 180, w: 4.4, h: 3.4, bars: 3, tint: '#ffdf9c' }, { type: 'slide_door', pid: 'entrance', at: [0, 12.5], yaw: 180, w: 1.7, h: 2.7, wall: 0.45, top: 0.9, glass: 1, colour: '#4a4650' },
      { type: 'sign', at: [0, 12.2], yaw: 180, text: 'THE SOLENNE', h: 0.62, y: 3.9, glow: 2.1, colour: '#ffe2b0' }, col(-1.35, 12.3, 3.7), col(1.35, 12.3, 3.7), col(-6.2, 12.3, 3.7), col(6.2, 12.3, 3.7),
      ...[0, 1, 2].flatMap((i) => [-4.2, 0, 4.2].map((u, j) => ({ type: 'pane', ...(i === 1 && j === 0 ? { pid: 'upper' } : {}), at: [u, 12.6], yaw: 180, w: 4.0, h: 2.0, y: 4.9 + i * 2.25, bars: 2, tint: (i * 3 + j) % 4 === 1 ? '#ffd88a' : '#5a7ea0' }))),
      { type: 'wall', at: [0, 13.4], yaw: 180, w: 13, h: 11.8, door: -9, window: '', colour: '#1c2430' },
      { type: 'street_lamp', at: [-6.6, 9.6], yaw: 180, h: 4.8 }, { type: 'street_lamp', at: [6.6, 9.6], yaw: 180, h: 4.8 }, { type: 'planter', pid: 'planter', at: [-3.4, 11.4], yaw: 180, w: 2.2 }, { type: 'planter', at: [3.4, 11.4], yaw: 180, w: 2.2 },
      { type: 'police_barrier', at: [-2.4, 2.2], yaw: 0, w: 2.2 }, { type: 'police_barrier', at: [2.4, 2.2], yaw: 0, w: 2.2 }, { type: 'dumpster', at: [-10.4, 10.6], yaw: 160 },
    ],
    marks: {
      door: M([0, 11.4], 180, 'Out of the tower'), indoor: M([0, 13.0], 180, 'In the doorway'), step: M([-1.6, 10.8], 170, 'On the pavement'), step2: M([1.7, 10.7], -170, 'On the pavement, right'), kerb: M([-3.2, 9.5], 150, 'At the kerb'), kerb2: M([3.4, 9.5], -150, 'At the kerb, right'),
      line: M([-1.4, 3.2], 0, 'Behind the police line'), line2: M([0.4, 3.0], 0, 'Behind the police line, middle'), line3: M([2.0, 3.3], -10, 'Behind the police line, right'), press: M([4.6, 1.8], 200, 'Reporter, back to the tower'), press2: M([5.9, 2.6], -140, 'By the reporter'), near: M([-3.4, 1.6], 20, 'By the cameras'),
      park1: M([-6.4, 5.6], 78, 'Where a car stops'), park2: M([0.4, 6.8], 96, 'Where a car stops, middle'), park3: M([6.6, 5.4], 100, 'Where a car stops, right'), west: M([-16, 5.8], 90, 'Off, down the street west', { off: true }), east: M([16, 6.2], -90, 'Off, down the street east', { off: true }), east2: M([16, 5.0], -90, 'Off, east, near', { off: true }),
      ram: M([0, 9.3], 0, 'At the doors, nose first'), rampup: M([0, 5.4], 0, 'In the road, facing the doors'), crash: M([3.2, 8.2], 120, 'Slewed across the pavement'), sky: M([-4.6, 15], 180, 'Over the street', { lift: 9 }), impact: M([-4.2, 9.2], 180, 'Where he lands'), high: M([-4.2, 12.2], 180, 'Thirty floors up', { lift: 9.4 }),
    },
    cameras: { cam1: C('Centre', [0, -1], 1.7), cam2: C('Left', [-7.5, 0.4], 1.5), cam3: C('Right', [7.4, 0.2], 1.5), cam4: C('Low in the road', [-3.4, 4.4], 0.4), cam5: C('From the doors', [1, 11.6], 1.8), cam6: C('High', [8.5, -1], 6.5) },
  },
  {
    id: 'set_hl_office', name: 'Hard Landing: Daniel\'s office',
    description: 'A corner office on the thirtieth floor: a glass wall on the open plan, a desk with the wrong photograph on it, a view.',
    room: { w: 12, d: 10, h: 3.3 }, focus: [0, 1.3, 5.6], ambient: 0.6,
    palette: { floor: '#3c4048', wall: '#6a6c74', ceiling: '#2a2c32', trim: '#3a3c44', desk: '#5a4232', chair: '#2a2c32', outside: '#0c1424' },
    lamps: [{ p: [-1.8, 3.0, 5.6], k: 1.4 }, { p: [2.6, 3.0, 6.4], k: 1.1 }, { p: [0.4, 3.0, 2], k: 0.9 }, { p: [-4.6, 2.6, 7.6], k: 0.7 }],
    pieces: [
      { type: 'cw_skyline', at: [-2.4, 9.9], yaw: 180, w: 7, h: 3.3, depth: 1.6, horizon: 0.8, seed: 21 }, { type: 'pane', pid: 'window', at: [-2.4, 8.0], yaw: 180, w: 6.8, h: 2.7, y: 0.35, bars: 3 }, { type: 'wall', at: [-2.4, 8.02], yaw: 180, w: 7, h: 0.32, door: -9, window: '', colour: '#6a6c74' }, col(1.3, 8.0, 3.3, { w: 0.4, trim: '#5a5c64' }),
      { type: 'pane', pid: 'glasswall', at: [3.6, 6.7], yaw: 180, w: 4.4, h: 2.9, bars: 3, tint: '#a8ccd0' }, { type: 'cubicles', at: [3.7, 8.6], yaw: 180, n: 2 }, { type: 'server_rack', at: [5.0, 9.5], yaw: 180, n: 2 },
      { type: 'shoes', pid: 'shoes', at: [-0.35, 5.35], yaw: 150, aim: 0.06 }, { type: 'office_desk', pid: 'desk', at: [-1.8, 6.0], yaw: 180, w: 1.9, depth: 0.9, lamp: 1, mess: 0.4 }, { type: 'chair', at: [-1.8, 6.85], yaw: 180 }, { type: 'sofa', at: [-5.1, 4.6], yaw: 90, w: 2, colour: '#4a5060' }, { type: 'shelf', at: [-5.7, 6.9], yaw: 90, w: 1.6, h: 2.2 },
      { type: 'filing_cabinet', pid: 'cabinet', at: [0.8, 7.5], yaw: 180, n: 1, open: 0 }, { type: 'plant', at: [-5.2, 7.7] }, { type: 'slide_door', pid: 'door', at: [5.9, 3.6], yaw: -90, w: 1.05, wall: 0.7, top: 0.9 }, { type: 'rug', at: [-1.4, 4.4], yaw: 0, w: 3.4, depth: 2.2, colour: '#4a4450' },
    ],
    marks: {
      desk: M([-1.8, 6.75], 180, 'Behind the desk', { pose: 'sit' }), stand: M([-0.5, 6.4], 175, 'By the desk'), front: M([-1.4, 4.7], -10, 'Across the desk'), front2: M([-2.6, 4.6], 20, 'Across the desk, left'), sofa: M([-4.95, 4.6], 90, 'On the sofa', { pose: 'sit' }), window: M([-3.6, 7.3], 170, 'At the window'),
      door: M([4.9, 3.6], -90, 'In from the open plan'), indoor: M([5.75, 3.6], -90, 'In the doorway'), centre: M([0.8, 4.2], 180, 'Middle of the room'), right: M([2.8, 3.2], -150, 'Front, right'), glass: M([3.0, 5.8], 180, 'By the glass wall'), beyond: M([3.6, 7.5], 180, 'Beyond the glass'), beyond2: M([2.4, 7.5], 170, 'Beyond the glass, left'), under: M([-2.5, 6.62], 90, 'Behind the desk, on the floor'), near: M([-0.4, 2.2], 170, 'By the cameras'),
    },
    cameras: { cam1: C('Centre', [0, 0.2], 1.5), cam2: C('Left', [-4.6, 1.4], 1.5), cam3: C('Right', [4.4, 1], 1.5), cam4: C('Low', [-0.4, 3], 0.4), cam5: C('Under the desk', [-1.75, 5.35], 0.32) },
  },
  {
    id: 'set_hl_plant', name: 'Hard Landing: the thirty-first floor',
    description: 'The floor above the party, never finished: bare columns, ducting, crates of somebody else\'s money, and one door to the stairs.',
    room: { w: 15, d: 13, h: 3.5 }, focus: [0, 1.2, 6], ambient: 0.5,
    palette: { floor: '#4a4844', wall: '#5a5650', ceiling: '#2a2826', trim: '#3a3834', door: '#5a616c' },
    lamps: [{ p: [-3, 3.1, 4.4], k: 1.3 }, { p: [3.4, 3.1, 6.4], k: 1.2 }, { p: [0, 3.1, 10], k: 1 }, { p: [-5.6, 2.6, 9], k: 0.7 }],
    pieces: [
      { type: 'pipe_run', at: [0, 12.8], yaw: 180, w: 14, y: 2.3, n: 4, drop: 1 }, { type: 'machine', pid: 'machine', at: [3.8, 11.4], yaw: 190, w: 3, h: 2.6, wheel: 1, colour: '#4a5a4e' }, { type: 'strip_light', at: [-3, 5], n: 3, depth: 8, y: 3.2, yaw: 0, dead: 1 }, { type: 'strip_light', at: [3.4, 6], n: 3, depth: 8, y: 3.2, yaw: 0, dead: 2 },
      ...[[-3.4, 7], [0.4, 8.4], [3.6, 6.2], [-4.4, 10.6]].map(([u, v], i) => ({ type: 'square_column', pid: `post${i + 1}`, at: [u, v], w: 0.6, h: 3.5, colour: '#8a857a', trim: '#7a756a' })),
      { type: 'crates', pid: 'crates', at: [-1.2, 5.6], n: 4, seed: 3, yaw: 170 }, { type: 'crates', at: [5.4, 8.4], n: 5, seed: 8, yaw: 200 }, { type: 'drums', pid: 'drums', at: [-5.6, 7.6], yaw: 160 }, { type: 'workbench', at: [-6.6, 4.4], yaw: 90 }, { type: 'detonator_pack', pid: 'charge', at: [3.6, 5.86], yaw: 180, n: 1, y: 1.3 },
      { type: 'slide_door', pid: 'stairs', at: [7.4, 4.0], yaw: -90, w: 1.1, wall: 0.4, top: 0.6, colour: '#5a5650' }, { type: 'exit_sign', at: [7.3, 4.0], yaw: -90, y: 2.5 }, { type: 'lift_doors', pid: 'lift', at: [-6.1, 9.6], yaw: 90, w: 1.6, shaft: 1, wall: 0.5, top: 1.1, floor: '31', colour: '#5a5650' },
    ],
    marks: {
      stairs: M([6.5, 4.0], -90, 'At the stair door'), instairs: M([7.3, 4.0], -90, 'In the stair doorway'), centre: M([0.6, 4.6], 170, 'Middle of the floor'), left: M([-3.0, 3.4], 150, 'Front, left'), right: M([3.0, 3.0], -150, 'Front, right'), near: M([0.4, 1.6], 175, 'By the cameras'),
      crates: M([-1.2, 6.5], 180, 'Behind the crates'), crates2: M([-2.0, 6.4], 150, 'Behind the crates, left'), post: M([-3.4, 6.3], 160, 'At the column'), post2: M([3.6, 5.4], -170, 'At the charged column'), back: M([0.6, 10.2], 180, 'At the back'), back2: M([-1.6, 9.4], 170, 'At the back, left'), shaft: M([-5.3, 9.6], -90, 'At the open shaft'), inshaft: M([-6.7, 9.6], -90, 'In the shaft'), machine: M([2.4, 9.8], 180, 'By the machine'),
    },
    cameras: { cam1: C('Centre', [0, 0.2], 1.5), cam2: C('Left', [-6, 1.2], 1.5), cam3: C('Right', [6, 1], 1.6), cam4: C('Low', [0.6, 2.4], 0.35), cam5: C('From the back', [-1, 11.8], 1.8) },
  },
  {
    id: 'set_hl_shaft', name: 'Hard Landing: the lift shaft',
    description: 'Twelve metres of the Solenne\'s number two shaft: rails, hoist cables, a ladder, the backs of the landing doors with the floor stencilled beside each, and the roof of a stopped car.',
    room: { w: 5.6, d: 5.2, h: 13 }, focus: [0, 6, 4], ambient: 0.42,
    palette: { floor: '#0a0b0d', wall: '#3e3c38', ceiling: '#050506', trim: '#5a616c' },
    lamps: [{ p: [1.2, 11.6, 3.4], k: 1.4 }, { p: [1.2, 8.4, 3.4], k: 1.2 }, { p: [1.2, 5.2, 3.4], k: 1.1 }, { p: [1.2, 2.2, 3.4], k: 1.1 }, { p: [0, 7, 0], k: 0.5 }],
    pieces: [{ type: 'lift_shaft', at: [0, 5.1], yaw: 180, w: 5.6, h: 13, floors: 4, from: 28 }, { type: 'lift_roof', pid: 'car', at: [0, 3.4], yaw: 180, w: 2.8, depth: 1.8, y: 0.35 }],
    marks: { car: M([-0.5, 3.4], 170, 'On the roof of the car', { lift: 0.35 }), car2: M([0.7, 3.5], -160, 'On the roof of the car, right', { lift: 0.35 }), cable: M([0, 4.1], 180, 'On the cables', { lift: 7.2 }), cable2: M([0, 4.1], 180, 'On the cables, lower', { lift: 3.4 }), ladder: M([-2.4, 4.7], 0, 'On the ladder', { lift: 7 }), ladder2: M([-2.4, 4.7], 0, 'On the ladder, lower', { lift: 2 }), top: M([0, 4.2], 180, 'At the top', { lift: 10 }), bottom: M([0, 3.6], 180, 'The bottom', { lift: 0.4 }) },
    cameras: { cam1: C('Up from the car', [0.6, 0.6], 1.2), cam2: C('Level', [-1.2, -1.2], 7.4), cam3: C('Down from the top', [1.6, 0.4], 12) },
  },
  {
    id: 'set_hl_duct', name: 'Hard Landing: the duct',
    description: 'A length of air duct cut open down its side, with light coming up through the grilles.',
    room: { w: 10, d: 4.2, h: 2.2 }, focus: [0, 0.5, 2.8], ambient: 0.4, palette: { floor: '#050608', wall: '#050608', ceiling: '#050608', trim: '#8f979f' },
    lamps: [{ p: [-2.2, 0.95, 2.4], k: 0.9 }, { p: [2.2, 0.95, 2.4], k: 0.9 }, { p: [0, 1.0, 1.2], k: 0.7 }],
    pieces: [{ type: 'duct_run', at: [0, 3.0], w: 9.8, h: 1.2, depth: 1.3, grilles: 3 }],
    marks: { a: M([3.8, 3.0], -90, 'At the right-hand end', { pose: 'stand' }), b: M([0.6, 3.0], -90, 'Over the middle grille'), c: M([-1.6, 3.0], -90, 'Further on'), d: M([-4.0, 3.0], -90, 'At the left-hand end'), grille: M([0, 3.0], 180, 'The middle grille') },
    cameras: { cam1: C('Side on', [0, -0.4], 0.7), cam2: C('Close, left', [-2.6, 1.0], 0.55), cam3: C('Along it', [-4.6, 2.7], 0.5) },
  },
  {
    id: 'set_hl_vault', name: 'Hard Landing: the vault',
    description: 'Twenty-nine floors up, because the Solenne\'s owners trusted height more than earth: a round steel door that rolls aside, a drill on a stand, and what\'s behind it.',
    room: { w: 10, d: 10, h: 3.6 }, focus: [0, 1.3, 6.6], ambient: 0.5, palette: { floor: '#3a3e46', wall: '#565e6a', ceiling: '#22262c', trim: '#8a929c', door: '#5a616c' },
    lamps: [{ p: [-2.6, 3.2, 4.6], k: 1.2 }, { p: [2.6, 3.2, 4.6], k: 1.2 }, { p: [0, 3.2, 6.6], k: 1.1 }, { p: [0, 3, 1], k: 0.7 }],
    pieces: [{ type: 'vault_door', pid: 'vault', at: [0, 8.2], yaw: 180, r: 1.15, w: 9.8, h: 3.6, gold: 1 }, { type: 'drill_rig', pid: 'drill', at: [0.0, 6.5], yaw: 0 }, { type: 'server_rack', at: [-4.5, 5.6], yaw: 90, n: 2 }, { type: 'crates', at: [3.9, 6.6], n: 3, seed: 5, yaw: 200 }, { type: 'control_desk', pid: 'console', at: [-2.9, 6.2], yaw: 150 }, { type: 'strip_light', at: [0, 4], n: 2, depth: 5, y: 3.3, yaw: 0, dead: 0 }, { type: 'slide_door', pid: 'gate', at: [4.9, 3.4], yaw: -90, w: 1.1, wall: 0.5, top: 0.7 }],
    marks: { drill: M([0.75, 5.95], -20, 'At the drill'), drill2: M([-0.9, 5.9], 25, 'At the drill, left'), door: M([0, 7.4], 0, 'At the vault door'), inside: M([0.1, 7.7], 180, 'In the vault\'s mouth'), console: M([-2.6, 5.4], -20, 'At the console'), gate: M([4.1, 3.4], -90, 'In at the gate'), ingate: M([4.8, 3.4], -90, 'In the gateway'), centre: M([0.4, 4.4], 180, 'Middle of the room'), left: M([-2.2, 3.4], 150, 'Front, left'), right: M([2.3, 3.6], -150, 'Front, right'), near: M([-0.6, 1.8], 10, 'By the cameras') },
    cameras: { cam1: C('Centre', [0, 0.2], 1.5), cam2: C('Left', [-3.8, 1], 1.5), cam3: C('Right', [3.8, 0.8], 1.5), cam4: C('From inside', [0.6, 7.9], 1.5) },
  },
  {
    id: 'set_hl_roof', name: 'Hard Landing: the roof',
    description: 'The top of the Solenne: a helipad, coolers, a mast, a low parapet and a long way down.',
    room: { w: 24, d: 20, h: 13 }, focus: [0, 1.4, 7], ambient: 0.5, palette: { floor: '#33363e', wall: '#070b16', ceiling: '#050812', trim: '#4a4e58', outside: '#0c1424' },
    lamps: [{ p: [-6, 5, 6], k: 1.2 }, { p: [6, 5, 7], k: 1.2 }, { p: [0, 6, 2], k: 1.1 }, { p: [-3, 4, 11], k: 0.9 }],
    pieces: [
      { type: 'cw_skyline', at: [0, 19.9], yaw: 180, w: 23.8, h: 12.9, depth: 3, horizon: 0.5, seed: 33 }, { type: 'cw_skyline', at: [-11.9, 9.5], yaw: 90, w: 22, h: 12.9, depth: 2.2, horizon: 0.5, seed: 51 }, { type: 'cw_skyline', at: [11.9, 9.5], yaw: -90, w: 22, h: 12.9, depth: 2.2, horizon: 0.5, seed: 62 }, { type: 'helipad', at: [2, 8.6], r: 4, yaw: 180 }, { type: 'roof_edge', pid: 'edge', at: [0, 14.6], yaw: 180, w: 23.6, h: 0.5, lamps: 6 }, { type: 'mast', pid: 'mast', at: [-8.6, 11.6], h: 7 },
      { type: 'roof_plant', pid: 'cooler', at: [-5.6, 6.4], yaw: 170, w: 2.2, h: 1.5 }, { type: 'roof_plant', at: [-8.8, 7.6], yaw: 150, w: 2, h: 1.7 }, { type: 'roof_plant', pid: 'cooler2', at: [8.8, 11.6], yaw: 200, w: 2.2, h: 1.5 }, { type: 'detonator_pack', pid: 'charges', at: [-5.6, 5.8], yaw: 180, n: 3, y: 0.02 },
      { type: 'wall', at: [9.6, 5.4], yaw: -90, w: 3, h: 2.8, door: -9, window: '', colour: '#4a4e58' }, { type: 'slide_door', pid: 'stairs', at: [9.4, 5.4], yaw: -90, w: 1.1, wall: 0.8, top: 0.5, colour: '#4a4e58' }, { type: 'exit_sign', at: [9.3, 5.4], yaw: -90, y: 2.4 }, { type: 'crates', at: [7.6, 13.0], n: 3, seed: 2, yaw: 160 },
    ],
    marks: {
      stairs: M([8.4, 5.4], -90, 'At the stairhead'), stairs2: M([7.6, 4.4], -80, 'By the stairhead'), pad: M([2, 8.6], 180, 'Middle of the pad'), padair: M([2, 9.4], 200, 'Over the pad', { lift: 4.6 }), padland: M([2.4, 9.2], 205, 'On the pad', { lift: 0 }), skyw: M([-17, 16], 90, 'Off, west', { lift: 9, off: true }), skye: M([17, 15], -90, 'Off, east', { lift: 9.5, off: true }), skyn: M([1, 17], 180, 'Out over the city', { lift: 6 }), below: M([6, 18], 160, 'Falling past the edge', { lift: -7 }),
      centre: M([-1.8, 5.0], 170, 'Middle of the roof'), left: M([-4.2, 3.8], 150, 'Front, left'), right: M([3.6, 3.6], -150, 'Front, right'), near: M([0, 1.8], 175, 'By the cameras'), cooler: M([-5.4, 5.4], 140, 'In front of the cooler'), cooler2: M([-5.6, 7.7], 170, 'Behind the cooler'), edge: M([-1.4, 13.9], 180, 'At the edge'), edge2: M([0.6, 13.9], 190, 'At the edge, right'), over: M([-1.4, 15.4], 180, 'Over the edge', { lift: -0.4 }), mast: M([-7.6, 11.0], 160, 'At the mast'),
      guest1: M([-2.8, 9.6], 160, 'Hostage'), guest2: M([-1.8, 10.4], 170, 'Hostage'), guest3: M([-3.6, 10.6], 150, 'Hostage'),
    },
    cameras: { cam1: C('Centre', [0, -0.8], 1.6), cam2: C('Left', [-8, 1], 1.6), cam3: C('Right', [7.4, 0.6], 1.6), cam4: C('Low', [-1.6, 2], 0.35), cam5: C('From the edge', [-3.4, 14], 1.8), cam6: C('High', [-9, -1], 7) },
  },
  {
    id: 'set_hl_precinct', name: 'Hard Landing: the desk at Precinct 9',
    description: 'The front desk at Precinct 9 on the quietest night of the year: a radio, a cold dinner, and one constable.',
    room: { w: 8, d: 7, h: 3.1 }, focus: [0, 1.2, 4.6], ambient: 0.56, palette: { floor: '#38383e', wall: '#5e5a6a', ceiling: '#24242a', trim: '#4b2a72', desk: '#3a3444', chair: '#1b1922', door: '#2b2834' },
    lamps: [{ p: [0, 2.8, 4.6], k: 1.3 }, { p: [-2.2, 2.6, 2.6], k: 0.8 }, { p: [2.6, 2.6, 6], k: 0.7 }],
    pieces: [
      { type: 'office_desk', at: [0, 4.2], yaw: 180, w: 2, depth: 0.85, lamp: 1, mess: 0.8 }, { type: 'sign', at: [0.3, 6.9], yaw: 180, text: 'PRECINCT 9', h: 0.34, y: 2.45, glow: 1.8, colour: '#b98bff' }, { type: 'monitors', at: [2.7, 6.6], yaw: 190, cols: 2, rows: 2, size: 0.55, y: 1.1 }, { type: 'corkboard', at: [-1.9, 6.94], yaw: 180, w: 1.8, h: 1.1, y: 1.1 }, { type: 'filing_cabinet', at: [-3.5, 6.4], yaw: 140, n: 2 }, { type: 'wall_clock', at: [-3.0, 6.94], yaw: 180, y: 2.3 }, { type: 'poster', at: [-3.94, 3.6], yaw: 90 },
      { type: 'slide_door', pid: 'door', at: [3.9, 3.6], yaw: -90, w: 1, wall: 0.4, top: 0.4 }, { type: 'plant', at: [3.4, 5.4] }, { type: 'chair', at: [0, 5.0], yaw: 180 },
    ],
    marks: { desk: M([0, 4.95], 180, 'On the desk', { pose: 'sit' }), stand: M([0.6, 5.1], 180, 'Standing at the desk'), front: M([-0.8, 2.8], 0, 'At the counter'), door: M([3.0, 3.4], -90, 'In from the street'), side: M([-1.9, 5.6], 150, 'By the board') },
    cameras: { cam1: C('Centre', [0, 0.4], 1.5), cam2: C('Left', [-2.8, 1.2], 1.5), cam3: C('Right', [2.6, 1], 1.5) },
  },
];

for (const s of SETS) {
  const doc = { kind: 'set', format: 1, id: s.id, name: s.name, description: s.description, room: s.room, focus: s.focus, ambient: s.ambient, palette: s.palette, lamps: s.lamps, ...(s.picture ? { picture: s.picture } : {}), pieces: s.pieces, marks: s.marks, cameras: s.cameras };
  fs.writeFileSync(path.join(ROOT, `content/media_graphics/${s.id}.json`), canonicalJson({ content: JSON.stringify(doc, null, 1), created_at: STAMP, description: s.description, id: s.id, name: s.name, tags: ['film'], type: 'set', updated_at: STAMP }), 'utf8');
}
console.log(`wrote ${SETS.length} sets for Hard Landing`);
