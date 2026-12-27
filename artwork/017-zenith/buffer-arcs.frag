// 017 — Zenith · the arcs move each other
//
//   rg  position of this vortex, unwrapped in x
//   ba  its velocity on the previous step
//
// Vortex sheets by the blob method (Krasny 1986). There is no Poisson solve
// and no velocity grid: every vortex reads every other one. The curl of the
// arcs, and which way they fold, comes from here and nowhere else.
//
// Real arcs curl because the sheet of falling charge shears the plasma on its
// two sides in opposite directions. The 2D vortex sheet is the standard analogy
// for that, not a model of the magnetosphere; speeds are not calibrated.
//
// Cost: O(M^2) per step for M = AU_ARCS * AU_LABELS vortices.

#include "./arcs.glsl"
#include "vortex/sheet.glsl"

uniform sampler2D uArcs;   // @buffer arcs "previous state"

uniform float uShear;      // @param 0.0 .. 1.6 = 0.95 "shear"
uniform float uBlob;       // @param 0.02 .. 0.12 = 0.045 "curl size"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    int w = textureSize(uArcs, 0).x;
    int i = int(fragCoord.y) * w + int(fragCoord.x);
    if (i >= AU_ARCS * AU_LABELS) { fragColor = vec4(0.0); return; }
    int k = i / AU_LABELS, j = i % AU_LABELS;
    float x = (float(j) + 0.5) / float(AU_LABELS);

    // uFrame is the number of steps already taken, on this pass and every other.
    ivec2 now = auAge(k, uFrame);
    if (uInit == 1 || now.y == 0) {
        fragColor = vec4(auBirth(x, k, now.x, uSeed), 0.0, 0.0);
        return;
    }
    vec4 self = texelFetch(uArcs, ivec2(fragCoord), 0);

    vec2 v = vec2(0.0);
    for (int a = 0; a < AU_ARCS; ++a) {
        float g = uShear * auSign(a) * auLife(auAge(a, uFrame).y) / float(AU_LABELS);
        vec2 s = vec2(0.0);
        for (int b = 0; b < AU_LABELS; ++b) {
            int n = a * AU_LABELS + b;
            s += vtxPeriodic(self.xy - texelFetch(uArcs, ivec2(n % w, n / w), 0).xy, uBlob);
        }
        v += g * s;
    }
    // Adams-Bashforth 2: second order for one evaluation. The first step of a
    // life has no previous velocity and is plain Euler.
    vec2 old = now.y == 1 ? v : self.zw;
    fragColor = vec4(self.xy + AU_DT * (1.5 * v - 0.5 * old), v);
}
