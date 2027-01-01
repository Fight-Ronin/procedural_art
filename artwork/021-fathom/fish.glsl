#pragma once
// One small fish, nose at x = 0.5, tail at x = -0.5, upright along z. Not a true distance.
#include "core/math.glsl"

float fishBody(vec3 p, float phase) {
    float s = 0.5 - p.x;                       // 0 at the nose, 1 at the tail
    p.y -= 0.085 * s * s * sin(phase - 5.5 * s); // the swimming wave, growing aft
    float c = clamp(s, 0.0, 0.88);
    float girth = pow(max(sin(PI * pow(c / 0.93, 0.70)), 0.0), 0.95) + 0.05 + 0.05 * smoothstep(0.0, 0.3, c);
    vec2 r = vec2(0.058, 0.150) * girth;
    float d = (length(p.yz / r) - 1.0) * r.x * 0.8;
    d = max(d, max(-s, s - 0.9));
    // A forked tail, standing upright.
    float a = (s - 0.84) / 0.17, fork = 0.03 + 0.15 * a, notch = 0.10 * max(a - 0.45, 0.0);
    d = min(d, max(max(abs(p.y) - 0.006, abs(p.z) - fork), max(max(-a, a - 1.0) * 0.17, (notch - abs(p.z)) * 0.7)));
    // Two short fins folded back along the sides, and one along the back.
    vec2 q = vec2(s - 0.33, abs(p.y));
    float fin = max(max(q.x - 0.06 - 1.1 * q.y, 1.5 * q.y - q.x), q.y - 0.105);
    d = min(d, max(abs(p.z + 0.03 + 0.25 * q.y) - 0.005, fin * 0.7));
    float back = max(max(0.36 - s, s - 0.62), p.z - 0.205 + 0.35 * (s - 0.36));
    return min(d, max(max(abs(p.y) - 0.005, -p.z), back * 0.7));
}
