#pragma once
#include "core/math.glsl"

/** Narkowicz's ACES fit. Fast, filmic shoulder, keeps highlights from clipping flat. */
vec3 colTonemapAces(vec3 x) {
    const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return sat((x * (a * x + b)) / (x * (c * x + d) + e));
}

/** Reinhard with a white point. Gentler than ACES, less contrast. */
vec3 colTonemapReinhard(vec3 x, float white) {
    return sat(x * (1.0 + x / (white * white)) / (1.0 + x));
}

/**
 * Per-channel hyperbolic roll-off: `tanh`.
 *
 * The soft clip that emissive accumulation work tends to want. It is the
 * gentlest of the three here — slope exactly 1 at the origin, so everything
 * below about 0.5 comes through essentially untouched, and then it approaches 1
 * asymptotically and NEVER clips however large the input. ACES has a filmic toe
 * that lifts blacks and a shoulder that starts early, which is right for a lit
 * scene and wrong for a bright object on true black: it greys the void.
 *
 * The cost is that it is per-channel, so a saturated highlight desaturates
 * toward white as it saturates rather than holding its hue. For a star that is
 * the correct behaviour and not an artefact — a hot core reads white.
 */
vec3 colTonemapTanh(vec3 x) {
    // tanh saturates in float32 well before this, and exp(large) is inf.
    return tanh(min(max(x, 0.0), 16.0));
}

/**
 * Luminance roll-off that keeps chromaticity: Y -> 1 - exp(-Y), every channel
 * scaled by the same factor, and a channel that would still leave the gamut
 * pulled toward the mapped luminance by how far it overflows, rather than
 * clipped on its own (soft desaturation, half-way at an overflow of 0.6).
 *
 * The per-channel curves above turn a saturated highlight white as it
 * saturates. Right for a hot star; wrong for a spectral arc on a sky, whose
 * colour IS the subject — 015's halo went white at its brightest under ACES and
 * kept its red inner edge under this. Taken from 015's numpy prototype
 * (claude/015-prototype-land.py, tone_luma). Rec. 709 luminance weights.
 */
vec3 colTonemapLuma(vec3 x) {
    x = max(x, 0.0);
    float y = dot(x, vec3(0.2126, 0.7152, 0.0722));
    float ym = 1.0 - exp(-y);
    vec3 o = x * (ym / max(y, 1.0e-12));
    float over = max(max(o.r, max(o.g, o.b)) - 1.0, 0.0);
    float t = over / (over + 0.6);
    return sat(mix(o, vec3(ym), t));
}

/** Exposure in stops, applied in linear light. Apply before tonemapping. */
vec3 colExposure(vec3 x, float stops) { return x * exp2(stops); }
