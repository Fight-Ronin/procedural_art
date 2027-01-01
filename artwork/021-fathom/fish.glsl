#pragma once
// One small silver fish, a length of 1: nose at s = 0, tail at s = 1, upright along z.
// Shapes are not true distances.
#include "core/math.glsl"
#include "hash/hash.glsl"
#include "noise/gradient.glsl"

/** Undo the swimming wave, which grows aft. x becomes s. */
vec3 fishStraight(vec3 p, float phase) {
    float s = 0.5 - p.x;
    return vec3(s, p.y - 0.085 * s * s * sin(phase - 5.5 * s), p.z);
}

/** Half width and half height of the trunk. Deepest at two fifths, and flat-sided. */
vec2 fishGirth(float s) {
    float c = clamp(s, 0.0, 0.88);
    float g = pow(max(sin(PI * pow(c / 0.93, 0.70)), 0.0), 0.95) + 0.045 + 0.05 * smoothstep(0.0, 0.3, c);
    return vec2(0.050, 0.135) * g;
}

float fishTrunk(vec3 q) {
    vec2 r = fishGirth(q.x), a = abs(q.yz + vec2(0.0, 0.012)) / r;
    float d = (pow(pow(a.x, 2.5) + pow(a.y, 1.9), 0.45) - 1.0) * r.x * 0.75;
    return max(d, max(-q.x, q.x - 0.9));
}

/** Thin sheets: a forked tail, a fin along the back, one under it, and two at the sides. */
float fishFins(vec3 q) {
    float s = q.x, y = abs(q.y), a = (s - 0.84) / 0.18, z = abs(q.z);
    float outer = 0.022 + 0.135 * pow(max(a, 0.0), 1.25), inner = 0.105 * (a - 0.30) / 0.70;
    float d = max(y - 0.0035, max(max(z - outer, (inner - z) * 0.6), max(0.84 - s, s - 0.99 - 0.25 * (z - 0.1)) * 0.8));
    float back = max(max(0.40 - s, s - 0.58), q.z - 0.195 + 0.75 * (s - 0.41));
    d = min(d, max(max(y - 0.003, 0.05 - q.z), back * 0.6));
    float under = max(max(0.62 - s, s - 0.76), -q.z - 0.135 + 0.55 * (s - 0.62));
    d = min(d, max(max(y - 0.003, 0.03 + q.z), under * 0.6));
    vec2 f = vec2(s - 0.30, y - 0.03);
    float side = max(max(f.x - 0.05 - 1.2 * f.y, 1.7 * f.y - f.x), f.y - 0.075);
    return min(d, max(abs(q.z + 0.055 + 0.5 * f.y) - 0.003, side * 0.6));
}

/** How the skin is made at q, `px` being a pixel's width on it. */
struct FishSkin { vec3 plate; float silver; float dark; };

/**
 * The silver of a fish is stacks of crystal in its scales, and they stand upright
 * however the body curves (Denton, 1970). So `plate`, the normal that mirrors, is
 * the side of the fish and not its surface, a little different from scale to scale.
 */
FishSkin fishSkin(vec3 q, vec3 n, float px, float seed) {
    FishSkin k;
    vec2 girth = fishGirth(q.x);
    float s = q.x, v = (q.z + 0.012) / girth.y, w0 = q.y / girth.x, side = w0 < 0.0 ? -1.0 : 1.0;
    // Overlapping scales in staggered rows, which close up towards the tail.
    vec2 g = vec2(s * 52.0, atan(v, abs(w0)) * 6.2);
    float row = floor(g.y);
    g.x += 0.5 * mod(row, 2.0);
    vec2 cell = vec2(floor(g.x), row), f = fract(g) - 0.5;
    vec3 r = hash23(cell + seed * 17.0 + 40.0 * side);
    float seen = smoothstep(0.022, 0.006, px) * smoothstep(0.19, 0.26, s);   // none on the head
    float rim = smoothstep(0.40, 0.56, length(f * vec2(1.0, 0.9) - vec2(-0.12, 0.0)));
    // Broader patches, which still show when a scale is less than a pixel.
    vec2 w = vec2(nzGrad21s(vec2(s * 13.0, v * 2.2) + seed * 9.0, 5), nzGrad21s(vec2(s * 9.0, v * 1.7) + seed * 9.0, 6));
    vec2 tilt = 0.20 * w + seen * 0.22 * (r.xy - 0.5) + vec2(0.0, 0.16 * f.y * seen);
    k.plate = normalize(vec3(tilt.x, clamp(2.2 * w0, -1.0, 1.0), tilt.y) + 0.30 * n);   // the keel joins the sides

    // The back is pigment, with an uneven edge and wavering bars.
    float edge = 0.20 + 0.13 * w.x + 0.05 * sin(s * 31.0 + 2.0 * w.y);
    k.dark = smoothstep(edge - 0.12, edge + 0.34, v);
    k.dark *= 1.0 - 0.35 * smoothstep(0.0, 0.5, sin(s * 64.0 + 5.0 * w.x + 2.5 * v)) * smoothstep(0.95, 0.5, v);
    k.silver = (0.74 - 0.30 * rim * seen) * (0.84 + 0.32 * (r.z - 0.5) * seen);
    k.silver *= mix(1.0, 0.45, smoothstep(-0.45, -1.0, v));

    // The head: the edge of the gill cover, the mouth, the eye.
    float gill = abs(length(vec2(s - 0.075, 0.9 * (q.z + 0.005))) - 0.118);
    k.silver *= 1.0 - 0.55 * smoothstep(0.010, 0.002, gill) * smoothstep(0.09, 0.14, s) * smoothstep(0.9, 0.5, abs(v));
    k.silver *= 1.0 - 0.6 * smoothstep(0.006, 0.001, abs(q.z + 0.018 + 0.35 * s)) * smoothstep(0.055, 0.035, s);
    float eye = length(vec2(s - 0.078, q.z - 0.008));
    k.silver *= smoothstep(0.0125, 0.0150, eye) * (1.0 - 0.5 * smoothstep(0.026, 0.022, eye) * smoothstep(0.019, 0.022, eye));
    k.dark *= smoothstep(0.018, 0.028, eye);
    return k;
}
