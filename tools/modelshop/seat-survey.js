// THE SEAT SURVEY: every seat in seat-list.js from the driver's eye, on the same frame, so a change to the
// cockpits is judged across all of them at once. From the console:
//   const S = await import('/seat-survey.js');
//   await S.surveySheet({ name: 'day', hour: 13 })                // contact sheets of every seat, ahead
//   await S.surveySheet({ ids: ['drake', 'merlin'], cols: 2 })    // a few, bigger
//   await S.shotSeat('drake', { pitch: -14, w: 1600, h: 900 })    // one picture
// ⚠ `comic` sets the page's comic look for the shot and puts it back.
import { openSeatSession, postShot } from '/mesh-editor.js';
import { RENDER_TUNE } from '/client/game/js/panels/windshield.js';
import { cabinPainted } from '/client/game/js/panels/gl/core/detail/cabin-textures.js';
import { SEATS, seatById, seatExtra } from '/seat-list.js';
import { hoverBike } from '/client/shared/hover-bikes.js';

// A bike has no cabin: the game draws the whole bike under the rider's eye (cockpit.js), so this does too.
const bikeView = (cls) => { const b = hoverBike(cls); return b ? { seatModel: 'body', seatSlide: b.seatSlide ?? 0.12, seatEye: b.seatEye ?? 0.11, nearMax: 0.01 } : {}; };

// The materials' layers are painted in workers, and a picture taken before they're up has the old grain in it.
const painted = async () => { for (let i = 0; i < 300 && !cabinPainted(); i++) await new Promise((r) => setTimeout(r, 100)); };

async function withLook(o, fn) {
  const was = globalThis.__houseComic, keep = {};
  if (o.comic != null) globalThis.__houseComic = !!o.comic;
  for (const k in o.tune || {}) { keep[k] = RENDER_TUNE[k]; RENDER_TUNE[k] = o.tune[k]; }
  try { return await fn(); } finally { globalThis.__houseComic = was; Object.assign(RENDER_TUNE, keep); }
}
const optsOf = (s, o) => ({ armed: s.armed, w: o.w || 1280, h: o.h || 720, yaw: o.yaw || 0, pitch: o.pitch || 0, hour: o.hour ?? 13,
  frames: o.frames || 5, dome: o.dome, instr: { ...((o.hour ?? 13) > 19 || (o.hour ?? 13) < 6 ? { panelLight: 1 } : {}), powered: true, engineOn: true, ...(s.live || {}), ...(o.instr || {}) },
  extra: { ...seatExtra(s), ...bikeView(s.cls), ...(o.extra || {}) } });

export async function shotSeat(id, o = {}) {
  const s = seatById(id); if (!s) return { error: 'no seat ' + id };
  await painted();
  const q = optsOf(s, o), ses = openSeatSession(q.w, q.h);
  try { return await withLook(o, () => ses.paint(s.cls, q, (cv) => postShot(cv, o.name || 'ck-' + id))); } finally { ses.close(); }
}
export async function surveySheet(o = {}) {
  const list = (o.ids ? o.ids.map(seatById).filter(Boolean) : SEATS), cols = o.cols || 3, per = o.per || cols * 4;
  const W = o.w || 640, H = o.h || 360, out = [];
  await painted();
  const rw = o.rw || 1280, rh = o.rh || 720, ses = openSeatSession(rw, rh);
  try {
  for (let at = 0; at < list.length; at += per) {
    const part = list.slice(at, at + per), sheet = document.createElement('canvas');
    sheet.width = W * cols; sheet.height = H * Math.ceil(part.length / cols);
    const g = sheet.getContext('2d');
    for (const [i, s] of part.entries()) {
      const x = (i % cols) * W, y = Math.floor(i / cols) * H;
      try { await withLook(o, () => ses.paint(s.cls, optsOf(s, { ...o, w: rw, h: rh }), (cv) => g.drawImage(cv, x, y, W, H))); }
      catch (e) { g.fillStyle = '#f66'; g.fillText(String(e && e.message || e).slice(0, 80), x + 10, y + 60); }
      g.font = 'bold 18px system-ui, sans-serif'; g.fillStyle = 'rgba(0,0,0,0.65)'; g.fillRect(x, y, g.measureText(s.id).width + 16, 26);
      g.fillStyle = '#fff'; g.fillText(s.id, x + 8, y + 19);
    }
    out.push(await postShot(sheet, (o.name || 'ck-sheet') + '-' + (at / per + 1)));
  }
  } finally { ses.close(); }
  return out;
}
