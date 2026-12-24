// The WARDEN alarms the server has sent (plugins/patrol `warden_alarm`), kept apart from warden-view.js so
// dispatch.js can take one without importing the pole's model. warden-view.js is GLASS's (windshield.js imports
// it), and through gl/warden-model.js it brings in the beast kit and the ballpark mesh: about 50 KB brotli that
// sat in the boot graph for a message that only writes this map.
import { WARDEN } from '../../../shared/warden.js';

export const wardenAlarms = new Map();   // site id -> { until (performance.now ms), px, py }

// { id, px, py, s }. On the page it also starts the whoop, which is warden-view.js's (hornLoop) and is fetched for it,
// so the boot graph doesn't carry it. The street on foot is painted in a worker (glass/foot-worker.js), which gets the
// same message to draw it with `sound` false.
export function wardenAlarm(msg, { sound = true } = {}) {
  if (!msg?.id) return;
  const a = wardenAlarms.get(msg.id) || {};
  wardenAlarms.set(msg.id, { ...a, until: performance.now() + 1000 * (msg.s || WARDEN.ALARM_S), px: +msg.px, py: +msg.py });
  if (sound) import('./warden-view.js').then((V) => V.hornLoop()).catch(() => {});
}
