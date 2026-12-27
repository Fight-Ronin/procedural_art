#pragma once

// Clear-sky optics: column densities on a spherical planet, and the phase
// functions and single-scattering layer that go with them.
//
// The atmosphere's constants — planet radius, scale heights, scattering
// coefficients — are a MODEL CHOICE and belong to the piece that makes it.
// Everything here takes them as arguments.

/**
 * exp(y^2) erfc(y) for y >= 0, to a relative error under 1e-5.
 *
 * The scaled form, because erfc itself underflows long before it stops
 * mattering: a sun ray through the full Rayleigh column has y ~ 20, where
 * erfc is 1e-176 and exp(y^2) erfc(y) is 0.028. Below 1.5 the rational fit of
 * Abramowitz & Stegun (1964, 7.1.26) times exp(-y^2)'s inverse; above it the
 * continued fraction for erfc (Abramowitz & Stegun 7.1.14), twelve levels deep.
 * The fit alone is good to 1.5e-7 ABSOLUTE in erf, which is 10x relative at
 * y = 4 — the split point is where neither half loses its digits (measured
 * against scipy over [0, 60]: 8.1e-6 worst).
 */
float optErfcx(float y) {
    if (y < 1.5) {
        float t = 1.0 / (1.0 + 0.3275911 * y);
        return t * (0.254829592 + t * (-0.284496736 + t * (1.421413741
             + t * (-1.453152027 + t * 1.061405429))));
    }
    float f = y;
    for (int k = 12; k >= 1; --k) f = y + 0.5 * float(k) / f;
    return 0.5641895835477563 / f;   // 1 / (sqrt(pi) f)
}

/**
 * Chapman's grazing-incidence function Ch(X, chi) (Chapman 1931): the column
 * of an exponential atmosphere along a ray, in units of the vertical column,
 * for X = r / H and cosChi the cosine of the ray's zenith angle.
 *
 * Here to first order in 1/X, Ch = sqrt(pi X / 2) exp(y^2) erfc(y) with
 * y = sqrt(X / 2) cosChi, which is exact in the flat-earth limit (it is the
 * secant 1 / cosChi for large y) and holds the curvature where the secant
 * diverges. Below the horizontal the ray passes a perigee and climbs out again,
 * and erfc(-y) = 2 - erfc(y) gives that branch in the same form.
 *
 * Measured in float64 against quadrature on a 6360 km planet with no top
 * (claude/015-parhelion-built.md, block 2a): 0.13% worst for H = 8 km and 0.02%
 * for H = 1.2 km from the zenith to the horizontal, at every altitude from 0 to
 * 60 km — the first-order term's error, a function of X alone. Below the
 * horizontal it grows with depth: at cosChi = -0.05, 0.04% and 0.36%; at -0.1,
 * 0.8% and 6.3%. Rays that deep below their local horizontal that do not meet
 * the ground start above 40 km, where the density they carry is e^-5 of the
 * ground's for Rayleigh and e^-33 for haze. The two-point rational
 * interpolation between the zenith and horizontal values that this replaced
 * was off by 14% at a sun 3 degrees up — 0.4 in optical depth at 440 nm.
 */
float optChapman(float X, float cosChi) {
    float k = sqrt(1.5707963267948966 * X);
    float y = sqrt(0.5 * X) * cosChi;
    if (y >= 0.0) return k * optErfcx(y);
    float y2 = min(y * y, 80.0);   // deep below the horizon a ray has met the ground anyway
    return k * (2.0 * exp(y2) - optErfcx(-y));
}

/**
 * Column density (density times path length, density 1 at the ground) from
 * altitude `alt` along a ray of zenith cosine `cosZen`, to the top of an
 * exponential atmosphere of scale height `H` on a planet of radius `R`.
 * A ray that meets the ground returns 1e30: nothing from that direction
 * arrives.
 */
float optColumn(float alt, float cosZen, float H, float R) {
    float r = R + alt;
    float sinZen2 = max(1.0 - cosZen * cosZen, 0.0);
    if (cosZen < 0.0 && r * r * sinZen2 <= R * R) return 1.0e30;
    return H * exp(-alt / H) * optChapman(r / H, cosZen);
}

/** Rayleigh phase function, per steradian. */
float optPhaseRayleigh(float cosTheta) {
    return 0.05968310365946075 * (1.0 + cosTheta * cosTheta);   // 3 / (16 pi)
}

/**
 * Cornette & Shanks (1992) phase function, per steradian: Henyey-Greenstein
 * with the Rayleigh (1 + cos^2) factor and its normalisation, the usual
 * stand-in for haze.
 */
float optPhaseCornetteShanks(float cosTheta, float g) {
    float g2 = g * g;
    float d = 1.0 + g2 - 2.0 * g * cosTheta;
    return 0.11936620731892151 * (1.0 - g2) * (1.0 + cosTheta * cosTheta)
         / ((2.0 + g2) * d * sqrt(d));   // 3 / (8 pi)
}

/**
 * Single scattering by a plane-parallel slab of optical depth `tau`, lit from
 * zenith cosine `muS` and seen from below at zenith cosine `muV`, per unit
 * phase function and unit incident irradiance:
 *
 *     muS / (muS - muV) (exp(-tau / muS) - exp(-tau / muV))
 *
 * Its thin limit is tau / muV, and it stays finite where muV goes to zero —
 * the slab saturates toward the horizon instead of diverging.
 *
 * WRITTEN AS (tau / muV) exp(-tau / max(muS, muV)) g(|y|), with
 * y = tau (1/muV - 1/muS) and g(y) = (1 - e^-y) / y. The textbook form
 * subtracts two exponentials that are nearly equal whenever tau is small or muS
 * is near muV, and in float32 — with SwiftShader's approximate exp — that cost
 * 7% of the probe's thin-limit cases and 5% of its muS = muV cases. In this
 * form nothing cancels and the muS = muV limit needs no branch: g(0) = 1.
 *
 * |y| AND THE LARGER COSINE, NOT y AND muS. The two are the same function —
 * swapping which exponential is factored out turns y into -y — but g(y) for
 * y < 0 is exp(|y|) / |y|, which overflows float32 past |y| = 88: a sun on
 * the horizon (muS clamped to 1e-4) over a line of sight 30 degrees up, at
 * tau = 0.15, is y = -1500. The first version returned zero times infinity
 * there — NaN — at the bottom of the sun knob's range. Found by review.
 */
float optSlabSingleScatter(float muS, float muV, float tau) {
    muS = max(muS, 1.0e-4);
    muV = max(muV, 1.0e-4);
    float y = abs(tau * (1.0 / muV - 1.0 / muS));
    float g = y < 1.0e-3 ? 1.0 - 0.5 * y + y * y / 6.0 : (1.0 - exp(-y)) / y;
    return tau / muV * exp(-tau / max(muS, muV)) * g;
}
