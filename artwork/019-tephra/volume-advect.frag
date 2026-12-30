// Carry velocity, smoke and the two sets of material coordinates along the flow,
// by a midpoint trace backwards. Staggered grid: u, v and w sit on the lower
// faces of a cell and smoke at its centre, so each has its own path; the paths
// are kept for the second half of MacCormack in volume-force.frag.
#include "./smoke.glsl"

uniform sampler2D uAir;   // @buffer air
uniform sampler2D uCoatA; // @buffer coatA
uniform sampler2D uCoatB; // @buffer coatB

layout(location = 0) out vec4 oGuess;
layout(location = 1) out vec4 oCoatA;
layout(location = 2) out vec4 oCoatB;
layout(location = 3) out vec4 oPathU;
layout(location = 4) out vec4 oPathV;
layout(location = 5) out vec4 oPathW;
layout(location = 6) out vec4 oPathS;

vec3 flow(vec3 p) {
    return vec3(paTrilinear(uAir, p + vec3(0.5, 0.0, 0.0)).x,
                paTrilinear(uAir, p + vec3(0.0, 0.5, 0.0)).y,
                paTrilinear(uAir, p + vec3(0.0, 0.0, 0.5)).z);
}
/** How far the thing now at p has come in this step. */
vec3 path(vec3 p) { return DT * flow(p - 0.5 * DT * flow(p)); }

void mainVolume(ivec3 c) {
    vec3 x = vec3(c);
    vec3 u = path(x - vec3(0.5, 0.0, 0.0)), v = path(x - vec3(0.0, 0.5, 0.0));
    vec3 w = path(x - vec3(0.0, 0.0, 0.5)), s = path(x);
    oGuess = vec4(paTrilinear(uAir, x - u).x, paTrilinear(uAir, x - v).y,
                  paTrilinear(uAir, x - w).z, paTrilinear(uAir, x - s).w);
    oPathU = vec4(u, 0.0); oPathV = vec4(v, 0.0); oPathW = vec4(w, 0.0); oPathS = vec4(s, 0.0);

    int now = coatPhase(simTime(uFrame));
    bool turn = uFrame > 0 && now != coatPhase(simTime(uFrame - 1));
    float a = turn && now % 2 == 0 ? 0.0 : 1.0, b = turn && now % 2 == 1 ? 0.0 : 1.0;
    oCoatA = vec4(a * (paTrilinear(uCoatA, x - s).xyz - s), 0.0);
    oCoatB = vec4(b * (paTrilinear(uCoatB, x - s).xyz - s), 0.0);
}
