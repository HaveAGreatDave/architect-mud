// ASH LYING ON A CLIFF, PER PIXEL.
//
// A cliff in ash land wears what falls on everything round it: thick on the caps, ledges and scree, and dusted down the
// walls with the rock showing through where it's too steep to hold. Both layers that draw cliffs use this one copy, as they
// do the rock (gl/cliff-rock.js, whose noise it borrows, so it's included after that).
//
// Everything is a function of the absolute world point and fades before it's finer than a pixel, as the rock does.
//
// ashRock is the bare rock there: old dark lava, not the desert's red. k is 0 to 1, the formation it's in.
// ashCover: c the cliff as it's drawn, light and all; rel how much the rock's own detail lightened or darkened it here, which
// shows through half buried; light the light on it, so the ash takes the same; N outward; ash how far into ash land this is,
// 0 to 1; apron 1 on ground known to be scree however steep it stands. 'ledge' is flat lenses of ash along the beds, and
// 'spill' the powder run down the face from them.
// ⚠ No cinders. Dark flecks of noise on the powder read as camouflage paint at any size that showed.
export const ASH_COVER_GLSL = `
vec3 ashRock(float k) { return mix(vec3(0.225, 0.208, 0.200), vec3(0.305, 0.280, 0.264), k); }
vec3 ashCover(vec3 c, float rel, vec3 light, vec3 P, vec3 N, float px, float ash, float apron) {
  float slow = ckN(vec3(P.xy * 1.7 + 5.0, P.z * 2.2)) - 0.5;
  float ledge = (ckN(vec3(P.xy * 3.1 - 9.0, P.z * 15.0)) - 0.5) * ckFade(15.0, px);
  float spill = (ckN(vec3(P.xy * 10.0 + 4.0, P.z * 1.4)) - 0.5) * ckFade(10.0, px);
  float grain = (ckN(P * 27.0) - 0.5) * ckFade(27.0, px);
  float wall = 0.86 * smoothstep(0.22, 0.80, 0.5 + slow * 0.7 + ledge * 1.25 + spill * 0.75 + grain * 0.35);
  float flatK = max(apron * 0.9, smoothstep(0.28, 0.62, N.z + slow * 0.24 + grain * 0.12));
  vec3 powder = mix(vec3(0.290, 0.275, 0.256), vec3(0.405, 0.389, 0.368), smoothstep(-0.28, 0.28, slow + spill * 0.6)) * (1.0 + grain * 0.30);
  return mix(c, powder * light * mix(1.0, clamp(rel, 0.55, 1.35), 0.70), ash * mix(wall, 0.95, flatK));
}
`;
