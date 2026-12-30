#pragma once
#include "./jelly.glsl"

// The two long tentacles, as curves. u runs 0 to 8, one unit a control point.
// Written, not solved: there is no fluid in this piece.

const vec3 JF_LEFT[9] = vec3[9](vec3(0.0), vec3(-0.46, 1.56, 0.45), vec3(-1.14, 1.20, 0.70), vec3(-1.50, 0.44, 0.80),
    vec3(-1.36, -0.36, 0.72), vec3(-0.86, -0.98, 0.66), vec3(-0.10, -1.34, 0.72), vec3(0.66, -1.90, 0.8), vec3(1.3, -2.7, 0.8));
const vec3 JF_RIGHT[9] = vec3[9](vec3(0.0), vec3(1.84, 0.44, -0.25), vec3(1.88, -0.18, -0.6), vec3(1.56, -0.82, -0.9),
    vec3(1.26, -1.44, -1.2), vec3(1.34, -2.1, -1.5), vec3(1.7, -2.8, -1.5), vec3(2.1, -3.4, -1.5), vec3(2.4, -4.0, -1.5));

struct JfSpine { vec3 pore, pre; int side; };
JfSpine jfSpine(JfBody b, int side) {
    vec3 a = jfPos(b, jfSurf(0.80, 0.0, b.breath)), c = jfPos(b, jfSurf(0.80, PI, b.breath));
    bool first = (side == 1) == (a.x > c.x);
    JfSpine s;
    s.side = side;
    s.pore = first ? a : c;
    s.pre = s.pore + 2.2 * (jfPos(b, vec3(first ? 0.47 : -0.47, 0.0, 0.42)) - s.pore);
    return s;
}
vec3 jfKnot(JfSpine s, int i) {
    if (i < 0) return s.pre;
    if (i == 0) return s.pore;
    if (i > 8) return s.side == 0 ? 2.0 * JF_LEFT[8] - JF_LEFT[7] : 2.0 * JF_RIGHT[8] - JF_RIGHT[7];
    return s.side == 0 ? JF_LEFT[i] : JF_RIGHT[i];
}
/** Catmull-Rom through the knots, with a slow sway that starts past the pore. */
vec3 jfSpineAt(JfSpine s, float u, float t) {
    int k = clamp(int(floor(u)), 0, 7);
    float q = u - float(k), e = float(s.side);
    vec3 a = jfKnot(s, k - 1), b = jfKnot(s, k), c = jfKnot(s, k + 1), d = jfKnot(s, k + 2);
    vec3 r = 0.5 * (2.0 * b + (c - a) * q + (2.0 * a - 5.0 * b + 4.0 * c - d) * q * q + (3.0 * b - a + d - 3.0 * c) * q * q * q);
    float g = smoothstep(0.0, 1.5, u);
    return r + g * vec3(0.07 * sin(u * 1.1 - t * 0.8 + e * 2.0), 0.06 * sin(u * 0.9 - t * 0.7 + 1.0 + e), 0.10 * sin(u * 0.7 - t * 0.5));
}
