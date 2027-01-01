#pragma once
// The sea surface: a sum of deep-water waves that tiles every SEA_L metres.
// Metres throughout, z up, still water at z = 0. The including file declares uWaves.
#include "core/math.glsl"

const float SEA_L = 24.0;
const int SEA_N = 88;
const float SEA_CHOP = 0.8;

/** One wave: wavevector, amplitude, phase now. Waves run from long to short. */
vec4 seaWave(int i) { return texelFetch(uWaves, ivec2(i % 16, i / 16), 0); }

struct Sea { float h; vec2 move; vec2 grad; mat2 jac; };

/**
 * The surface over the point that rests at u (Gerstner waves: crests pinch,
 * troughs widen). `move` is how far it is carried sideways, `jac` = d(u + move)/du.
 */
Sea seaAt(vec2 u) {
    Sea s = Sea(0.0, vec2(0.0), vec2(0.0), mat2(1.0));
    for (int i = 0; i < SEA_N; ++i) {
        vec4 w = seaWave(i);
        float th = dot(w.xy, u) + w.w, c = w.z * cos(th), n = w.z * sin(th);
        vec2 d = w.xy / length(w.xy);
        s.h += c;
        s.move -= SEA_CHOP * n * d;
        s.grad -= n * w.xy;
        s.jac -= SEA_CHOP * c * outerProduct(d, w.xy);
    }
    return s;
}
