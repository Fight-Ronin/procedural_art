#pragma once
// 016 — Remnant · light: what the gas emits, shared by the image and by the
// passes that light the medium
//
// THIS IS A PALETTE, NOT A SPECTRUM. Swept-up gas is coloured by temperature in
// three bands and the ejecta by the tracer; the bands stand where the picture
// wants them, not at any line's excitation energy.

#include "core/math.glsl"

struct RnLook {
    vec3 shell;   // shocked gas that has begun to cool
    vec3 hot;     // the thin hot gas between shell and ejecta
    vec3 gold;    // dense ejecta
    vec3 ember;   // thin ejecta
};

/** How far along the remnant is: 0 at the explosion, 1 near the poster. */
float rnAge(float t) { return pow(max(t, 0.0) / 0.087, 2.0 / 3.0); }

/** Exposure over the life of the remnant. Grading: the first frames are tiny and dense. */
float rnExposure(float age) { return 1.4 * mix(0.45, 1.0, sat(age / 0.45)); }

float rnBand(float lT, float at, float width) {
    float x = (lT - log(at)) / width;
    return exp(-x * x);
}

/**
 * Emission from log density, log pressure, ejecta fraction, and `trend`: the
 * log density averaged over the neighbourhood.
 *
 * DENSITY AGAINST ITS NEIGHBOURHOOD, not density. Brightness from the density
 * alone made the ejecta one flat brown, the trap 001 and 004 fell into: a
 * quantity that varies slowly across the picture gives a middling tone
 * everywhere. What the eye wants from a filament is that it is denser than
 * what surrounds it.
 */
vec3 rnEmission(float lr, float lp, float c, float trend, float age, RnLook k) {
    float r = exp(lr), lT = lp - lr;
    float rel = exp(clamp(lr - trend, -2.0, 1.8));

    float swept = 1.0 - c;
    float em = pow(r / 8.0, 1.7) * pow(rel, 0.9) * swept;
    vec3 L = em * rnBand(lT, 0.06, 0.8) * 0.8 * vec3(1.0, 0.16, 0.10)
           + em * rnBand(lT, 0.35, 0.9) * 2.7 * k.shell
           + pow(r / 6.0, 1.1) * pow(rel, 1.4) * swept * rnBand(lT, 3.0, 1.5) * 0.9 * k.hot;

    // Ejecta light up when the reverse shock reaches them; before that they are
    // cold, and they are the dark pupil.
    float shocked = 1.0 / (1.0 + exp(-(lT - log(0.035)) / 0.25));
    float e = (0.7 + 1.8 * min(age * age, 1.4)) * pow(c, 1.6) * pow(min(r / 5.0, 5.0), 1.1)
            * pow(rel, 1.5) * (shocked + 0.03);
    float heat = pow(sat((e - 0.12) / 1.5), 0.75);
    L += e * mix(0.55, 1.30, heat) * mix(2.1 * k.ember, 2.0 * k.gold + 0.12, heat);

    // Unshocked medium has no light of its own.
    float p = exp(lp);
    float lit = max(smoothstep(0.02, 0.05, p), smoothstep(0.01, 0.04, c));
    return L * lit * rnExposure(age);
}

/** Uniform cubic B-spline weights at fraction t: positive, sum to 1, C2. */
vec4 rnSpline(float t) {
    float t2 = t * t, t3 = t2 * t;
    return vec4((1.0 - t) * (1.0 - t) * (1.0 - t), 3.0 * t3 - 6.0 * t2 + 4.0,
                -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0, t3) / 6.0;
}

/** Its derivative. */
vec4 rnSplineD(float t) {
    float t2 = t * t;
    return vec4(-(1.0 - t) * (1.0 - t), 3.0 * t2 - 4.0 * t, -3.0 * t2 + 2.0 * t + 1.0, t2) * 0.5;
}

/** B-spline read of a small field at `uv`, clamped at its edges. */
vec4 rnSmooth(sampler2D s, vec2 uv) {
    ivec2 n = textureSize(s, 0);
    vec2 p = uv * vec2(n) - 0.5;
    ivec2 i = ivec2(floor(p));
    vec4 bx = rnSpline(p.x - floor(p.x)), by = rnSpline(p.y - floor(p.y));
    vec4 o = vec4(0.0);
    for (int y = 0; y < 4; ++y)
        for (int x = 0; x < 4; ++x)
            o += bx[x] * by[y] * texelFetch(s, clamp(i + ivec2(x - 1, y - 1), ivec2(0), n - 1), 0);
    return o;
}

/**
 * The look passes run in the same lockstep chain as the solver but are wanted
 * once a frame: true on the last sweep, and on the seeding step. On the others
 * they copy themselves, which on a 64 grid costs nothing.
 */
bool rnLookDue() { return uInit == 1 || uSubstep == uSubsteps - 1; }

/** Block of `src` texels covered by texel `a` of this pass: [lo, hi). */
void rnBlock(ivec2 a, ivec2 src, out ivec2 lo, out ivec2 hi) {
    ivec2 n = ivec2(uFullRes);
    lo = a * src / n;
    hi = max(lo + 1, ((a + 1) * src + n - 1) / n);
}
