#pragma once

// 015 — Parhelion: one photon through the crystal population.
//
// Shared by the three passes that trace photons: points-halo.vert draws them on
// the sky, points-xsec.vert tallies the population's cross-section toward the
// sun, and points-down.vert tallies the light they send onto level ground. One
// definition, so the tallies are of the population the picture shows.
//
// Takes the knobs as arguments rather than declaring them: every pass declares
// its own uniforms, identically, as CONTRIBUTING.md asks.

#include "core/math.glsl"
#include "optics/glass.glsl"
#include "optics/prism.glsl"
#include "sample/rotation.glsl"
#include "./sky.glsl"

// ---- ice --------------------------------------------------------------------

// Cauchy fit through n(656) = 1.3070 and n(486) = 1.3133, the magnitude of the
// ordinary index of ice Ih (Warren & Brandt 2008), not checked point by point.
// Micrometres squared, because optIorCauchy takes those — 013's note on the
// factor of a million it once cost.
const float PH_ICE_A = 1.299336;
const float PH_ICE_B = 0.003298;   // um^2

// Prism half-heights, apothem 1. A plate is thin, a column long, a tumbling
// crystal squat. Constants, not knobs: the arcs these change are second-order
// next to the orientation, and every knob here has to earn its place on the
// audit table.
const float PH_PLATE_HALF  = 0.2;
const float PH_COLUMN_HALF = 2.0;
const float PH_RANDOM_HALF = 1.0;

// Photons within this angle of the sun went straight through two parallel
// faces. They are the direct beam, not scattered light, and a quarter of the
// cross-section for tumbling crystals. They are left out of the halo and put
// back into the beam by DELTA-SCALING (see phCrossSection); the first version
// left them out of both, so the sun's disc and the snow lost them.
//
// AN ANGLE, NOT A COSINE. The first version compared dot(s, sun) against
// cos(0.5 degrees) = 1 - 3.8e-5, and the photon's direction carries the length
// error of every normalize() it went through — about 2.5e-4 each on
// SwiftShader. So the dot product of a perfectly forward photon read 0.9997, the
// test let 80% of the direct beam through as scattered light, and the field
// integrated to 126% of Cauchy. test/halo.test.ts caught it; nothing in the
// picture would have, because the extra light sat on the sun.
const float PH_FORWARD_RAD = 0.008726646;   // 0.5 degrees

/** Surface area of a hexagonal prism of half-height h, apothem 1. */
float phSurface(float h) { return 2.0 * OPT_HEX_AREA + 12.0 * OPT_HEX_EDGE * h; }

/** One standard normal from two uniforms (Box & Muller 1958). */
float phGauss(vec2 u) {
    return sqrt(-2.0 * log(max(1.0 - u.x, 1.0e-12))) * cos(6.283185307179586 * u.y);
}


const int PH_LOST = 0;
const int PH_FORWARD = 1;
const int PH_SCATTERED = 2;

/**
 * One crystal drawn from the population and one photon through it, from the
 * current paRand() stream.
 *
 * Returns PH_LOST (still inside after the bounce limit), PH_FORWARD (left within
 * PH_FORWARD_RAD of the sun) or PH_SCATTERED. `xsec`, the crystal's projected
 * area toward the sun, is set in every case — a lost photon was still taken out
 * of the beam; `s`, the sky direction the light arrives from, and `nm`, its
 * wavelength, whenever the photon left.
 */
int phPhotonSun(vec3 sun, float plates, float columns, float tiltLog, float mono,
                out vec3 s, out float xsec, out float nm) {
    s = vec3(0.0, 0.0, 1.0);
    float sigma = radians(pow(10.0, tiltLog));
    float shares = max(plates + columns, 1.0);   // over-full shares renormalise
    float pPlate = plates / shares;
    float pColumn = columns / shares;

    // The crystal: class, orientation, shape.
    float cls = paRand();
    mat3 R;
    float halfH;
    float spin = 6.283185307179586 * paRand();
    mat3 Rspin = smpRotAxisAngle(vec3(0.0, 0.0, 1.0), spin);
    if (cls < pPlate) {
        // c-axis near the zenith, tipped by |N(0, sigma)| about a random
        // horizontal axis, free to spin about itself.
        float az = 6.283185307179586 * paRand();
        float tilt = abs(phGauss(paRand2())) * sigma;
        R = smpRotAxisAngle(vec3(cos(az), sin(az), 0.0), tilt) * Rspin;
        halfH = PH_PLATE_HALF;
    } else if (cls < pPlate + pColumn) {
        // c-axis horizontal at a random azimuth, tipped out of the horizontal
        // by N(0, sigma), free to spin about itself — so no Parry orientation.
        mat3 toHoriz = smpRotAxisAngle(vec3(0.0, 1.0, 0.0), 1.5707963267948966);
        mat3 tip = smpRotAxisAngle(vec3(0.0, 1.0, 0.0), phGauss(paRand2()) * sigma);
        mat3 turn = smpRotAxisAngle(vec3(0.0, 0.0, 1.0), 6.283185307179586 * paRand());
        R = turn * tip * toHoriz * Rspin;
        halfH = PH_COLUMN_HALF;
    } else {
        R = smpRotUniform(paRand3());
        halfH = PH_RANDOM_HALF;
    }

    // The light.
    nm = mono >= 380.0 ? mono : optSampleWavelength(paRand());
    float n = optIorCauchy(PH_ICE_A, PH_ICE_B, nm);

    vec3 dIn = transpose(R) * (-sun);   // world to crystal
    vec3 dOut;
    uint rng = paRngState ^ 0x9E3779B9u;
    if (!optHexPrismTrace(dIn, n, halfH, paRand3(), rng, dOut, xsec)) return PH_LOST;

    s = -(R * dOut);               // the sky direction the light arrives from
    return atan(length(cross(s, sun)), dot(s, sun)) < PH_FORWARD_RAD ? PH_FORWARD : PH_SCATTERED;
}

/** phPhotonSun for the sun at `sunDeg`, in the observer's frame. */
int phPhoton(float sunDeg, float plates, float columns, float tiltLog, float mono,
             out vec3 s, out float xsec, out float nm) {
    return phPhotonSun(phSun(sunDeg), plates, columns, tiltLog, mono, s, xsec, nm);
}

/**
 * The rotation that carries the observer's vertical onto the local vertical
 * of the layer where the line of sight `v` (unit, above the horizontal) meets
 * it, from height hObs: a tilt of tc / R along the line of sight.
 */
mat3 phLocalFrame(vec3 v, float hObs) {
    float r0 = PH_RE + hObs;
    float rc = PH_RE + PH_CIRRUS;
    float tc = -r0 * v.z + sqrt(r0 * r0 * (v.z * v.z - 1.0) + rc * rc);
    vec3 up = vec3(tc * v.x, tc * v.y, r0 + tc * v.z) / rc;   // components direct: no cancellation
    float s = length(up.xy);
    if (s < 1.0e-7) return mat3(1.0);
    return smpRotAxisAngle(vec3(-up.y, up.x, 0.0) / s, atan(s, up.z));
}

/**
 * The population's cross-section toward the sun, as points-xsec.vert tallies
 * it: `meanX`, the mean projected area (apothem^2), and `f`, the fraction of it
 * that leaves within PH_FORWARD_RAD of the sun.
 *
 * MEASURED, NOT CAUCHY'S. A quarter of the surface is the mean projected area
 * over uniform orientations — exact for tumbling crystals, and wrong for falling
 * ones, whose area depends on where the sun is: a face-down plate under a sun 5
 * degrees up shows its thin edge, half its quarter-surface. The first version
 * used the quarter-surface for every class, so the halo's total disagreed with
 * the cloud's optical depth by the plates' share of that factor.
 *
 * f FEEDS DELTA-SCALING (Joseph, Wiscombe & Weinman 1976): the forward peak is
 * treated as never scattered, so the beam goes as exp(-tau (1 - f) / mu) instead
 * of exp(-tau / mu), and the halo's phase function is the rest of the
 * scattering renormalised. In geometric optics that peak is exact — a ray
 * through two parallel faces leaves undeviated, inside the sun's disc — and for
 * tumbling crystals it is a quarter of the cross-section (the numpy
 * prototype's 0.246).
 *
 * tau is the layer's vertical optical depth for the cross-section the SUN sees
 * (n H meanX), so the beam's slant depth is tau / muS; the view leg and the
 * sky beyond the layer reuse it, which is exact for tumbling crystals and for
 * the default mix 1.5x too little at 60 degrees from the sun (sky.glsl,
 * phCirrusTrans). One more consequence of defining it by the sun's
 * cross-section: at a fixed tau, moving the sun from 5 to 28 degrees changes
 * the number of crystals by about 27%.
 */
void phCrossSection(sampler2D tally, out float meanX, out float f) {
    vec4 t = texelFetch(tally, ivec2(0, 0), 0);
    meanX = max(t.y, 1.0e-6);
    f = t.y > 0.0 ? clamp(t.x / t.y, 0.0, 0.99) : 0.0;
}

/**
 * The light per unit cross-section that a photon leaving the layer toward an
 * observer at height `hObs` brings from sky direction `s`, per unit solar
 * irradiance: the atmosphere's transmittance sun -> layer and layer -> eye at
 * the photon's wavelength, times the slab's single scattering, delta-scaled,
 * over the population's cross-section — so that an accumulated cross-section
 * per steradian times this is radiance. `seen` is false when the line of sight
 * meets the ground before the layer.
 *
 * Only from above the horizontal: the layer is overhead.
 */
float phPhotonLight(vec3 s, vec3 sun, float nm, float hObs, float aerosol, float tau,
                    float meanX, float f, out bool seen) {
    float r0 = PH_RE + hObs;
    float rc = PH_RE + PH_CIRRUS;
    vec3 v = normalize(s);
    float mu0 = s.z / length(s);
    seen = mu0 > 0.0;
    if (!seen) return 0.0;

    // Where the line of sight meets the layer, and the local zenith cosines
    // there: the slab is plane-parallel locally, not globally.
    float tc = -r0 * mu0 + sqrt(r0 * r0 * (mu0 * mu0 - 1.0) + rc * rc);
    vec3 up = (vec3(0.0, 0.0, r0) + tc * v) / rc;
    float muS = dot(up, sun);
    float muV = dot(up, v);

    // Sun to layer, and layer to eye: the observer's column minus the part
    // beyond the layer.
    vec2 cSun = phColumns(PH_CIRRUS, muS, aerosol);
    vec2 cEye = phColumns(hObs, mu0, aerosol) - phColumns(PH_CIRRUS, muV, aerosol);
    float betaR = phBetaR(vec4(nm)).x;
    float trans = exp(-betaR * (cSun.x + cEye.x) - PH_BETA_M_EXT * (cSun.y + cEye.y));

    // Delta-scaled: attenuated by tau (1 - f), and the renormalised phase
    // function is the non-forward cross-section over (1 - f) meanX.
    float slab = optSlabSingleScatter(muS, muV, tau * (1.0 - f)) / (1.0 - f);
    return trans * slab / meanX;
}

/**
 * Linear sRGB of one wavelength, normalised so a flat spectrum over [380, 730]
 * is white — WITHOUT optWavelengthToLinearSrgb's per-wavelength clamp.
 *
 * The clamp keeps a single wavelength displayable, at the price of the colour
 * of a sum: between 480 and 510 nm the red primary is negative, and clamping it
 * to zero wavelength by wavelength adds red to every blue-green spectrum. The
 * sky went slate where the prototype (claude/015-prototype-land.py, which sums
 * in XYZ and converts once) showed it teal. Summed unclamped, the bins and the
 * photons carry exact colorimetry; a single photon may be out of gamut, its
 * accumulation is not. The normalisation integrates the unclamped fit — the
 * (2.73, 3.45, 3.61) that glass.glsl's note gives for exactly this case.
 */
vec3 phSpectralRgb(float nm) {
    return optXyzToLinearSrgb(optWavelengthToXyz(nm)) * vec3(2.726674, 3.447139, 3.605829);
}

/** Art-space centre of texel `t` on a grid of resolution `res` (the inverse of artCoord). */
vec2 phTexelArt(ivec2 t, vec2 res) {
    return (vec2(t) + 0.5 - 0.5 * res) / min(res.x, res.y);
}
