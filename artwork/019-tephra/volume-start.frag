// The first state: loose clumps of smoke through the whole box, already rising.
// Starting from an empty box costs a few seconds of black screen for a picture
// that forgets how it began either way.
#include "./smoke.glsl"

uniform float uRise; // @param 0.04 .. 0.24 = 0.11 "updraft"

layout(location = 0) out vec4 oAir;

void mainVolume(ivec3 c) {
    vec3 p = vec3(c) / uVol, o = hash33(vec3(float(uSeed), 1.7, 9.2));
    float big = domes((p + o) * 3.0, 3), small = domes((p + o.zxy) * 8.0, 8);
    float s = smoothstep(0.0, 0.10, 0.19 - big + 0.35 * (0.25 - small));
    // In the lower half only: under the exit it would hang there as a lid.
    s *= smoothstep(0.03, 0.10, p.y) * smoothstep(0.70, 0.45, p.y);
    oAir = vec4(0.0, uRise * uVol.x, 0.0, 0.7 * s);
}
