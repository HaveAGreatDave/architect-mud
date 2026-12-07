// GL CORE · BLUE NOISE, AS GLSL (core/bluenoise.js; RENDER_TUNE.glBlueNoise).
//
// blueNoise(fragCoord) is the 64x64 texture's value at this pixel, 0..1, plus uBlueOff (the frame's golden-ratio
// offset, or 0), wrapped. A caller keeps its old noise as the other side of a branch on uBlueOn, so with the switch
// off the shader computes exactly what it did before:
//     float h = uBlueOn > 0.5 ? blueNoise(gl_FragCoord.xy) : <the old hash>;
// uBlueOn is a uniform, so the branch is the same for every pixel and the fetch isn't made when it's 0.
// The half-texel centre (+0.5 / 256) keeps the values off 0 and 1, so a dither centred on 0.5 has no bias.
export const BLUE_NOISE_GLSL = `
uniform highp sampler2D uBlue;
uniform float uBlueOn;
uniform float uBlueOff;
float blueNoise(vec2 frag) {
  return fract(texelFetch(uBlue, ivec2(frag) & 63, 0).r + 0.5 / 256.0 + uBlueOff);
}
`;
