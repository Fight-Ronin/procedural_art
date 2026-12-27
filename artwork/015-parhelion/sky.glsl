#pragma once

// 015 — Parhelion: the panorama's geometry, shared by every pass.
//
// An equirectangular horizon panorama: x is azimuth relative to the sun, y is
// elevation. ONE ANGLE PER ART UNIT IN BOTH DIRECTIONS, so a degree is the same
// length across and up, and the horizontal field of view follows the aspect —
// a 3.57:1 still spans +-100 degrees over an elevation band of 56. The
// elevation band is the composition and the aspect is the canvas; neither is
// allowed to pick the other's number.
//
// World frame: +x toward the sun's azimuth, +y to its left, +z up. The canvas
// is drawn as the observer sees it facing the sun, so azimuth grows to the
// RIGHT, toward -y. (The first version plotted +y to the right — a mirror image,
// invisible while every arc is symmetric and wrong the moment a ridge hides one
// parhelion and not the other. Found by review.) Every
// constant-elevation circle (the parhelic circle, the circumzenithal arc) is
// therefore a horizontal line on the canvas, and every circle around the sun
// stays a ring. That split — layers and rings — is the panorama's reason to
// exist; see claude/015-halo-design.md, section 5.5.
//
// Lives beside the passes rather than in basics/: it is this piece's
// composition, not a mechanism anyone else needs.

/** Radians per art unit for a canvas of resolution `res`. */
float phRadPerArt(vec2 res, float elLo, float elHi) {
    float artHeight = res.y / min(res.x, res.y);
    return radians(elHi - elLo) / artHeight;
}

/**
 * Elevation of a direction that need not be unit length.
 *
 * SCALE-INVARIANT ON PURPOSE. A direction that has been through a few
 * refractions carries the length error of every normalize() on the way, and
 * SwiftShader's normalize is a fast reciprocal square root good to about
 * 2.5e-4. asin(s.z) reads that length error as an angle; atan of two components
 * cannot, because both carry the same scale.
 */
float phElevation(vec3 s) { return atan(s.z, length(s.xy)); }

/** Sky direction (any length) -> art coordinates. Azimuth wraps at +-pi (the antisun). */
vec2 phSkyToArt(vec3 s, vec2 res, float elLo, float elHi) {
    float k = phRadPerArt(res, elLo, elHi);
    float az = atan(-s.y, s.x);   // rightward positive: see the frame note above
    float el = phElevation(s);
    float elMid = radians(0.5 * (elLo + elHi));
    return vec2(az, el - elMid) / k;
}

/** Art coordinates -> unit sky direction. */
vec3 phArtToSky(vec2 a, vec2 res, float elLo, float elHi) {
    float k = phRadPerArt(res, elLo, elHi);
    float az = a.x * k;
    float el = a.y * k + radians(0.5 * (elLo + elHi));
    return vec3(cos(el) * cos(az), -cos(el) * sin(az), sin(el));
}

/** Unit vector toward the sun at elevation `elevDeg`, azimuth 0. */
vec3 phSun(float elevDeg) {
    float e = radians(elevDeg);
    return vec3(cos(e), 0.0, sin(e));
}

// ---- the atmosphere ----------------------------------------------------------
//
// Constants as commonly used since Nishita et al. (1993) and Bruneton & Neyret
// (2008): a 6360 km planet, Rayleigh scale height 8 km with
// beta_R(lambda) = 5.8e-6 (680 / lambda)^4 per metre, Mie scale height 1.2 km,
// beta_M = 21e-6 per metre scattering and 21e-6 / 0.9 extinction, g = 0.76.
// The aerosol knob scales the Mie density; 0.3 of the standard value was chosen
// on the prototype (claude/015-halo-design.md, 5.6).

#include "optics/atmosphere.glsl"
#include "./terrain.glsl"

const float PH_RE = 6360.0e3;
const float PH_RT = 6420.0e3;
const float PH_HR = 8.0e3;
const float PH_HM = 1.2e3;
const float PH_BETA_M = 21.0e-6;
const float PH_BETA_M_EXT = 21.0e-6 / 0.9;
const float PH_G = 0.76;
const float PH_CIRRUS = 9.0e3;          // altitude of the crystal layer
const float PH_SUN_RADIUS = 0.0047124;  // 0.27 degrees

/** Rayleigh scattering coefficient per metre, four wavelengths at once. */
vec4 phBetaR(vec4 nm) {
    vec4 x = 680.0 / nm;
    return 5.8e-6 * x * x * x * x;
}

/**
 * Column densities (Rayleigh, Mie) from altitude `alt` toward zenith cosine
 * `mu`, with the aerosol scale folded into the Mie one. 1e30 toward the ground.
 */
vec2 phColumns(float alt, float mu, float aerosol) {
    return vec2(optColumn(alt, mu, PH_HR, PH_RE), aerosol * optColumn(alt, mu, PH_HM, PH_RE));
}

/** Transmittance through columns `c` at four wavelengths. */
vec4 phTrans(vec2 c, vec4 nm) {
    return exp(-phBetaR(nm) * c.x - PH_BETA_M_EXT * c.y);
}

/**
 * Transmittance through the crystal layer along a ray from radius `r` at zenith
 * cosine `mu`: exp(-tauP / muC) for each time the ray crosses the shell, muC
 * being the local zenith cosine where it does.
 *
 * muC from the impact parameter, which a straight ray keeps:
 * rc sin(zC) = r sin(z), so muC = sqrt(1 - r^2 (1 - mu^2) / rc^2) at either
 * crossing. From inside the shell a ray crosses once, unless it meets the
 * ground first (and then its air column is 1e30 anyway); from outside it
 * crosses twice if it is heading down and passes inside rc, else never.
 *
 * tauP is the DELTA-SCALED depth tau (1 - f): see photon.glsl, phCrossSection.
 * One depth for every direction through the layer — the depth the sun's beam
 * sees, reused for the eye's. Exact for tumbling crystals; for falling ones
 * the projected area grows away from the sun's direction (1.5x at 60 degrees
 * for the default mix, by the closed forms of test 13), so the sky beyond the
 * layer is seen through too little of it near the zenith, about 5% too bright.
 */
float phCirrusTrans(float r, float mu, float tauP) {
    float rc = PH_RE + PH_CIRRUS;
    float b2 = r * r * max(1.0 - mu * mu, 0.0);
    if (b2 >= rc * rc) return 1.0;
    float muC = sqrt(1.0 - b2 / (rc * rc));
    float crossings = r < rc ? 1.0 : (mu < 0.0 ? 2.0 : 0.0);
    return exp(-tauP * crossings / max(muC, 1.0e-4));
}

/**
 * Single-scattering sky along the view ray `d` from an observer at height
 * `hObs` (below the crystal layer), for unit solar irradiance at the top of the
 * atmosphere, at eight wavelengths (`nmLo`, `nmHi`), under a crystal layer of
 * delta-scaled depth `tauP`. Returns the in-scattered radiance in `insLo` /
 * `insHi` and the ray's transmittance to its end in `tLo` / `tHi`, the layer
 * included; `ground` says whether that end is the planet's surface. `tMax`
 * stops the ray short (a mountain); 1e30 for none.
 *
 * `shadows`: each sample below the highest peak asks the terrain whether it
 * sees the sun (terrain.glsl, phSunVisibleAir) — the mountains' shadows in
 * the air, the crepuscular rays. O(steps x 24) where it applies. `jit` in
 * [0, 1) offsets every sample within its interval; per pixel sample, so the
 * binary shadow converges to a soft one instead of stepping in 32 bands.
 *
 * THE LAYER DIMS WHAT IT DOES NOT SCATTER. Air under it is lit by the beam
 * that came through, exp(-tauP / muC) of it; air beyond it is seen through it.
 * The light the crystals took out of the beam is the halo, which the photons
 * carry — lighting the air under the layer with the full beam as well, as the
 * first version did, counted it twice: the low sky at a 5-degree sun was
 * 25-76% too bright (found by review). What the crystals scatter onto the air
 * below, which the air then scatters to the eye, is double scattering and is
 * left out, as all of it is here.
 *
 * O(steps): the view ray is marched, and the sun's column from every sample is
 * Chapman's function in closed form — no transmittance table, which would have
 * been a pass of its own and a horizon parametrisation to get right (the
 * prototype's table failed at exactly the horizon row; 5.6).
 */
void phSkyScatter(vec3 d, vec3 sun, float hObs, float aerosol, float tauP, float tMax, int steps,
                  float jit, sampler2D terrain, bool shadows,
                  vec4 nmLo, vec4 nmHi,
                  out vec4 insLo, out vec4 insHi, out vec4 tLo, out vec4 tHi,
                  out bool ground, out float tEnd) {
    float r0 = PH_RE + hObs;
    float rc = PH_RE + PH_CIRRUS;
    float mu0 = d.z;
    float discG = r0 * r0 * (mu0 * mu0 - 1.0) + PH_RE * PH_RE;
    ground = mu0 < 0.0 && discG >= 0.0;
    tEnd = ground ? -r0 * mu0 - sqrt(discG)
                  : -r0 * mu0 + sqrt(max(r0 * r0 * (mu0 * mu0 - 1.0) + PH_RT * PH_RT, 0.0));
    tEnd = min(tEnd, tMax);   // a mountain in the way
    // The view ray leaves the layer once, at tc, if it does not meet the ground.
    float beyond = ground ? 1.0 : phCirrusTrans(r0, mu0, tauP);
    float tc = ground ? 1.0e30 : -r0 * mu0 + sqrt(r0 * r0 * (mu0 * mu0 - 1.0) + rc * rc);
    float cosTh = dot(d, sun);
    float pR = optPhaseRayleigh(cosTh);
    float pM = optPhaseCornetteShanks(cosTh, PH_G);
    vec4 bLo = phBetaR(nmLo), bHi = phBetaR(nmHi);
    insLo = vec4(0.0); insHi = vec4(0.0);
    vec2 cum = vec2(0.0);
    for (int i = 0; i < steps; ++i) {
        // Quadratic spacing: dense near the eye, where the air is densest along
        // a low ray and the aerial perspective is decided. Sample i stands for
        // the interval [t0, t1], which is dt long.
        float u = (float(i) + 0.5) / float(steps);
        float t0 = tEnd * (float(i) / float(steps)) * (float(i) / float(steps));
        float dt = tEnd * 2.0 * u / float(steps);
        float t1 = t0 + dt;
        float t = t0 + jit * dt;
        vec3 p = vec3(0.0, 0.0, r0) + t * d;
        float r = length(p);
        float alt = max(r - PH_RE, 0.0);
        vec2 rho = vec2(exp(-alt / PH_HR), aerosol * exp(-alt / PH_HM));
        vec2 view = cum + 0.5 * rho * dt;
        float muSun = dot(p, sun) / r;
        vec2 toSun = phColumns(alt, muSun, aerosol);
        vec2 c = view + toSun;

        // The layer, split at tc: below it the sun beam has crossed the layer
        // once; beyond it the beam has not (or twice, if it comes up from
        // below the local horizontal) and the eye looks through it. The
        // interval that straddles tc takes each side by its share of the
        // length. A step function sampled at one point per interval was
        // 1.8% off at 400 nm in the sky's irradiance at a 5-degree sun
        // (test/halo.test.ts, 12b); split, 0.4%.
        //
        // THE BELOW-SIDE CROSSING IS TAKEN AT min(r, rc). In the straddling
        // interval the sample itself may lie above the shell, and with the sun
        // near its local horizontal its own impact parameter then misses the
        // shell — the first version read that as no layer at all and lit the
        // part of the interval below the shell with the full sun: 25% too
        // bright low in the sky at a sun of 0 degrees, 21% at 1, nothing from 2
        // up (found by review; 12b now runs at 1 degree as well).
        float rb = min(r, rc);
        float muCb = sqrt(max(1.0 - rb * rb * max(1.0 - muSun * muSun, 0.0) / (rc * rc), 0.0));
        float sunBelow = exp(-tauP / max(muCb, 1.0e-4));
        float b2 = r * r * max(1.0 - muSun * muSun, 0.0);
        float muC = sqrt(max(1.0 - b2 / (rc * rc), 0.0));
        float sunAbove = (b2 >= rc * rc || muSun >= 0.0) ? 1.0 : exp(-2.0 * tauP / max(muC, 1.0e-4));
        float layer = mix(sunBelow, beyond * sunAbove, clamp((t1 - tc) / dt, 0.0, 1.0));
        if (shadows) layer *= phSunVisibleAir(terrain, t * d.xy, alt, sun);

        vec4 eLo = exp(-bLo * c.x - PH_BETA_M_EXT * c.y) * layer;
        vec4 eHi = exp(-bHi * c.x - PH_BETA_M_EXT * c.y) * layer;
        insLo += (bLo * rho.x * pR + PH_BETA_M * rho.y * pM) * eLo * dt;
        insHi += (bHi * rho.x * pR + PH_BETA_M * rho.y * pM) * eHi * dt;
        cum += rho * dt;
    }
    float past = tEnd > tc ? beyond : 1.0;
    tLo = exp(-bLo * cum.x - PH_BETA_M_EXT * cum.y) * past;
    tHi = exp(-bHi * cum.x - PH_BETA_M_EXT * cum.y) * past;
}

/** Centres of the eight wavelength bins over [380, 730] nm, jittered by `j` in [0,1). */
void phBins(float j, out vec4 nmLo, out vec4 nmHi) {
    const float W = 43.75;
    nmLo = 380.0 + W * (vec4(0.0, 1.0, 2.0, 3.0) + j);
    nmHi = 380.0 + W * (vec4(4.0, 5.0, 6.0, 7.0) + j);
}
