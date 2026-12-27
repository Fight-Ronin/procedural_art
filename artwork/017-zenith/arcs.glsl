#pragma once
// 017 — Zenith · what the passes agree on
//
// The aurora is a handful of ARCS: thin sheets of falling electrons, seen here
// as curves in the plane across the magnetic field. Each arc is a row of
// AU_LABELS vortices, and its position between two of them is a spline, so the
// light has no grid and stays sharp however far the curve is stretched.
//
// Lengths in this plane are in periods: one unit is AU_KM kilometres, and
// everything repeats along x with that period.

#include "core/const.glsl"
#include "hash/hash.glsl"
#include "core/math.glsl"

const int   AU_ARCS   = 5;
const int   AU_LABELS = 768;
const float AU_KM     = 900.0;
const float AU_DT     = 0.0011;   // time per step; the shear across an arc is about 0.7
const int   AU_LIFE   = 600;      // steps from one birth of an arc to the next

/** Texel holding label `j` (any integer, wrapped) of arc `k`. */
ivec2 auTexel(sampler2D state, int k, int j) {
    int i = k * AU_LABELS + ((j % AU_LABELS) + AU_LABELS) % AU_LABELS;
    int w = textureSize(state, 0).x;
    return ivec2(i % w, i / w);
}

/**
 * Which life an arc is on (x) and how many steps into it (y). Births are evenly
 * staggered, in an order that never renews two neighbours in a row, so the sky
 * always holds a fresh curtain, a mature curl and an arc going out.
 */
ivec2 auAge(int k, int step) {
    int t = step + (k * 2 % AU_ARCS) * AU_LIFE / AU_ARCS;
    return ivec2(t / AU_LIFE, t % AU_LIFE);
}

/** Brightness and circulation of an arc over its life: grows, holds, fades. */
float auLife(int age) {
    float a = float(age) / float(AU_LIFE);
    return smoothstep(0.0, 0.14, a) * (1.0 - smoothstep(0.80, 1.0, a));
}

/** Per-life random numbers for arc `k`. */
float auHash(int k, int life, int lane, int seed) {
    return hash21(vec2(float(k * 7 + lane * 131) + 0.5, float(life * 17 + seed * 1031) + 0.5));
}

/** Strength of arc `k`. Neighbours shear in opposite senses. */
float auSign(int k) { return (k & 1) == 0 ? 1.0 : -1.0; }

/** Birth position of label x in [0,1): a rippled line across the period. */
vec2 auBirth(float x, int k, int life, int seed) {
    float y = (float(k) + 0.5) / float(AU_ARCS) * 0.62 - 0.31;
    y += 0.05 * (auHash(k, life, 0, seed) - 0.5);
    // Three long waves that decide where the arc folds, two short ones that
    // the shear picks up into curls.
    const float N[5] = float[5](1.0, 2.0, 5.0, 11.0, 23.0);
    const float A[5] = float[5](0.030, 0.016, 0.0065, 0.0022, 0.0009);
    for (int m = 0; m < 5; ++m) {
        float amp = A[m] * (0.6 + 0.8 * auHash(k, life, 10 + m, seed));
        y += amp * sin(TAU * (N[m] * x + auHash(k, life, 20 + m, seed)));
    }
    return vec2(x, y);
}
