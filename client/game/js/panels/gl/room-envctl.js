// GLASS 2 · ROOM · the environmental control panel on a flat's wall (plugins/envcontrol). A piece is
// one when its row's `flags.look.dress` is 'envctl'; it lays out as a hung cabinet (client/shared/
// room-layout.js), so it hangs at HUNG_AT, blocks nothing, and a click runs the card's first line,
// `panel`, which opens the screen (panels/envctl.js). Pure: batches, no GL.

import { MAT } from './ballpark-mesh.js';
import { HUNG_AT } from '../../../../shared/room-layout.js';

const { GLOSS, METAL } = MAT;
export function drawEnvPanel(K, F, p) {
  const { pbox } = F, hw = p.w / 2, hd = p.d / 2, y0 = HUNG_AT, y1 = y0 + p.h, z = hd;
  // a polished gold bezel, a dark lip inside it, and a pane of black glass, flush to the wall
  pbox(-hw, hw, y0, y1, -hd, hd - 0.008, '#c9a25e', 1.1, null, METAL);
  pbox(-hw + 0.01, hw - 0.01, y0 + 0.01, y1 - 0.01, hd - 0.008, hd - 0.005, '#14110c', 1, null, METAL);
  pbox(-hw + 0.016, hw - 0.016, y0 + 0.016, y1 - 0.016, hd - 0.005, z, '#05070a', 1, null, GLOSS);
  // (the glass is bare: its screen is panels/room-envctl.js's page, laid over it. A small lit menu was modelled here,
  // and cut through the page's own words)
  return true;
}
