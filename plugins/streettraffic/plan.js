// How hard a street car hits, by its speed in m/s at the moment it reached you. Pure, so the suite can
// read it without booting the world. A crawl over a zebra bruises; a car at cruise breaks things.
import { STREET } from '../../client/shared/street-traffic.js';

export function hitPlan(v) {
  const k = Math.max(0, Math.min(1, (v - STREET.SLOW) / (STREET.CRUISE - STREET.SLOW)));
  return { hits: v < STREET.SLOW + 1 ? 1 : 1 + Math.round(k * 2), min: Math.round(3 + 9 * k), max: Math.round(8 + 22 * k) };
}
