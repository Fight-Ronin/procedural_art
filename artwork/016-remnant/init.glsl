#pragma once
// 016 — Remnant · initial condition: the star's debris and the gas around it
//
// This file is the seam: test/gas.test.ts replaces exactly it to run the same
// solver on problems with a known answer. Knobs arrive in RnSetup, because viz
// reads @param declarations from a pass's own file only.
//
// THE MEDIUM IS THE COMPOSITION. The blast itself is a circle; every departure
// from one is something it ran into. The first prototype scattered clouds of
// one size and got curls of one size all the way round the rim. So the medium
// has every scale, plus two large facts: a wall of dense cloud on one side,
// which stops and lights the shock, and a cavity on the other, which lets it go.

#include "core/math.glsl"
#include "noise/fbm.glsl"
#include "noise/curl.glsl"

/** Curl displacement of unit rms length. 1.18 is measured over five seeds. */
vec2 rnStir(vec2 p, float freq, int k) {
    return nzCurl21s(p * freq, 2, 2.0, 0.5, uSeed + k) / 1.18;
}

/**
 * Log density of a cirrus-like medium, zero mean and unit rms.
 *
 * fbm alone is blobs. Displacing it along divergence-free fields, large stir
 * first and small last, draws the blobs into sheets and wisps without piling
 * density up anywhere: that is what turbulence does to interstellar gas, and
 * the short way to its look. The gain gives a power spectrum near k^-3.
 */
float rnCirrus(vec2 p) {
    p += 0.0072 * rnStir(p, 11.0, 31);
    p += 0.0072 * rnStir(p, 11.0, 37);
    p += 0.0180 * rnStir(p, 4.0, 41);
    return nzFbm21s(p * 7.0, 6, 2.0, 0.71, uSeed) / 0.143;   // rms, measured
}

float rnMedium(vec2 p, float contrast, float wall) {
    float rho = 0.75 * exp(contrast * rnCirrus(p) - 0.45 * contrast * contrast);
    // Distance along the axis that runs from the cavity to the wall, bent so
    // that neither edge is a ruled line.
    float s = dot(p, vec2(0.62, -0.78)) + 0.03 * nzFbm21s(p * 3.0, 4, 2.0, 0.6, uSeed + 53) / 0.143;
    rho *= 1.0 - 0.62 * (1.0 - smoothstep(-0.27, 0.17, s));
    rho *= 1.0 + wall * smoothstep(0.215, 0.305, s);
    return clamp(rho, 0.06, 14.0);
}

/**
 * Primitive state W = (rho, u, v, p) and ejecta fraction c at position p.
 *
 * Ejecta in homologous expansion (v proportional to r): a flat core and a
 * steep r^-7 envelope, after Chevalier (1982), with a third of a unit of
 * clumping to seed the instability at more than the grid's own scale. Velocity
 * scales as mass^(-1/2), so the knob changes the mass at FIXED ENERGY: what it
 * moves is the ratio of swept-up to ejected mass, which is the remnant's age.
 */
void rnInit(vec2 p, RnSetup k, out vec4 W, out float c) {
    const float R0 = 0.05;
    W = vec4(k.medium ? rnMedium(p, k.contrast, k.wall) : 1.0, 0.0, 0.0, 0.01);
    c = 0.0;
    vec2 d = p - RN_CENTRE;
    float q = length(d) / R0;
    if (q < 1.0) {
        float clump = exp(0.35 * nzFbm21s(p * 45.0, 2, 2.0, 1.2, uSeed + 61) / 0.216 - 0.06);
        W.x = k.mass * (q < 0.55 ? 1.0 : pow(q / 0.55, -7.0)) * clump + 1.0;
        W.yz = d / R0 * 7.0 * sqrt(60.0 / k.mass);
        W.w = 0.02 * W.x;
        c = 1.0;
    }
}
