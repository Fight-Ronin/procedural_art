// 015 — Parhelion, the scatter pass
//
// Sunlight through a population of hexagonal ice prisms. Each point is one
// photon: it draws a crystal orientation from the population, walks through the
// prism (basics/optics/prism.glsl), and lands at the sky direction it leaves
// in. Every arc in the picture — the parhelia, the parhelic circle, the tangent
// arcs, the 46-degree family — is the density of those landings, and that
// density is a consequence of Snell, Fresnel and the ORIENTATION DISTRIBUTION,
// with nothing else in between.
//
// WHY A SCATTER PASS. The radiance in one sky direction is an integral over
// every orientation, entry point and path class that ends there, and no
// function of the direction returns it. Forward, a photon costs O(bounces) and
// tells you where it went. Same argument as 010 and 013.
//
// WHAT IS DEPOSITED IS AN ESTIMATOR, NOT A BRIGHTNESS. Each photon adds
//
//     xsec / (N * dOmega_texel)
//
// so that the accumulated field is the orientation-averaged differential
// scattering cross-section dsigma/dOmega, in units of (apothem)^2 per
// steradian. That makes its integral over the sphere a NUMBER WITH A CLOSED
// FORM: for randomly oriented crystals the total cross-section is a quarter of
// the surface area (Cauchy), and test/halo.test.ts checks the accumulated field
// against it. A brightness knob folded in here would have made that check
// impossible, which is why viz now hands a scatter pass its point count.
//
// TWO FIELDS IN ONE DEPOSIT. .a is that bare estimator and nothing else — the
// probes read it. .rgb is the LIGHT: the same weight times everything that
// happens to this photon between the sun and the eye, at this photon's own
// wavelength — the atmosphere's transmittance down to the cirrus, the slab's
// single-scattering geometry, the transmittance from the cirrus to the eye
// (photon.glsl, phPhotonLight).
// Each of those depends only on the wavelength and the direction the photon
// lands in, and both are known here and nowhere later: once the wavelengths
// are summed into RGB, a transmittance that varies with wavelength can no
// longer be applied. The halo and the sky are therefore reddened by the SAME
// air, photon by photon, and the image pass adds .rgb as radiance.

#include "core/math.glsl"
#include "hash/hash.glsl"
#include "optics/glass.glsl"
#include "./photon.glsl"

// The population's cross-section toward the sun and its forward fraction,
// tallied this step by points-xsec.vert (photon.glsl, phCrossSection).
uniform sampler2D uXsec;   // @buffer xsec "cross-section tally"

// ---- the sun ----------------------------------------------------------------

// Declared FIRST in main.frag as well, identically. The render suite nudges the
// first float of the merged parameter list, and main.frag's declarations come
// first in that list — so declaring it first HERE did nothing, and the check
// nudged a canvas bound instead (found by review).
//
// The range stops at 28 because the frame stops at 50: the upper tangent arc
// sits 22 degrees above the sun, and past 28 it leaves the canvas. The bound is
// drawn by the composition, not by taste — the same shape as 006's uDist.
uniform float uSun;        // @param 0.0 .. 28.0 = 5.0 "sun elevation (degrees)"

// ---- the crystals -----------------------------------------------------------

// Shares of the population. Plates fall face-down, columns fall axis-
// horizontal; whatever is left over tumbles at random. Random crystals are what
// draw the 22-degree halo as a full circle, and also what turns the whole sky
// grey — the prototype measured that and the default keeps them at zero.
uniform float uPlates;     // @param 0.0 .. 1.0 = 0.6 "plates (share)"
uniform float uColumns;    // @param 0.0 .. 1.0 = 0.4 "columns (share)"

// HOW STEADILY THEY FALL, AS log10 OF THE TILT SPREAD IN DEGREES.
//
// The main knob, and logarithmic because the picture is: the prototype's sweep
// went oriented arcs at 0.5 degrees, tails at 3, the 22-degree halo appearing at
// 10, near-random at 40. A linear range would spend three quarters of its travel
// on "already random". -1 is 0.1 degrees, 0 is 1, 1.6 is 40.
//
// DEFAULT 0.5 DEGREES, NOT 1. At 1 degree the parhelic circle beyond the
// parhelia was a fat band and the stretch inside them a hairline — uneven in a
// way that read as wrong. Measured on the prototype, class by class: the plates'
// circle stays 0.4-0.8 degrees wide at every azimuth, while the columns' grows
// with it — 0.4 at 10 degrees out, 1.2 at 30, 2.8 at 80 — because a tilted
// column's side face throws its reflection off the horizontal by more the
// further round the light is turned, and in this mix the columns carry about
// three times the plates' share of the line. Halving the spread halves that
// growth; the step in BRIGHTNESS at the parhelia stays, because inside them only
// the external reflection contributes, and that is physics.
uniform float uTiltLog;    // @param -1.0 .. 1.6 = -0.30103 "tilt spread (log10 degrees)"

// A SINGLE WAVELENGTH, for looking at one arc's geometry without dispersion,
// and for the probes. Below 380 the spectrum is sampled as usual.
uniform float uMono;       // @param 0.0 .. 730.0 = 0.0 "single wavelength, nm (< 380 = spectrum)"

// ---- the cloud and the air ---------------------------------------------------

// Optical depth of the crystal layer, vertical, for the cross-section the sun
// sees (photon.glsl, phCrossSection) — the halo's brightness relative to the
// sky, as a physical quantity rather than a gain (5.6).
uniform float uTau;        // @param 0.0 .. 0.6 = 0.15 "cirrus optical depth"
uniform float uAerosol;    // @param 0.0 .. 2.0 = 0.3 "aerosol (x standard)"
uniform float uObs;        // @param 2.0 .. 2000.0 = 300.0 "observer height (m)"

// ---- the canvas -------------------------------------------------------------

// Declared here AND in main.frag, identically: both passes map between sky and
// canvas, and `mergeParams` keeps the first of two same-named specs, so a
// differing range or default would be taken silently from whichever loads first.
uniform float uElLo;       // @param -90.0 .. 0.0 = -6.0 "lowest elevation (degrees)"
uniform float uElHi;       // @param 10.0 .. 90.0 = 50.0 "highest elevation (degrees)"

// THE RANGE STARTS AT 2 BECAUSE THE NORMALISATION IS EXACT ONLY FOR THE DISC.
// viz's point fragment is a flat mask at or below 1.5 texels and a soft disc
// above; a flat mask between 1 and 1.5 covers one to four fragments depending
// on where the point lands, which is not a normalisation at all. The disc's
// integral is 0.3 pi (size / 2)^2, and because photon positions are continuous
// the expected texel sum equals that integral exactly.
uniform float uSplat;      // @param 2.0 .. 8.0 = 2.0 "splat size (texels)"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    // ONE BATCH PER DRAW. The seeding draw runs at frame 0 and so does the first
    // step after it, and the epilogue seeds the stream from the frame — so the
    // accumulator held frame 0's photons twice: unbiased, one batch fewer than
    // it claimed (found by review). The seed is batch 0 and step k is batch k+1.
    paSeedRng(paPixel, uInit == 1 ? 0 : uFrame + 1, uSeed);
    size = uSplat;
    deposit = vec4(0.0);
    pos = vec2(1.0e4);   // off the canvas unless a photon says otherwise

    vec3 s;
    float xsec, nm;
    uint replay = paRngState;
    if (phPhoton(uSun, uPlates, uColumns, uTiltLog, uMono, s, xsec, nm) != PH_SCATTERED) return;

    // THE CRYSTAL'S OWN VERTICAL. A crystal where this line of sight meets the
    // layer, tc away, falls about a vertical tilted by tc / R — 0.9 degrees at
    // 100 km — and sees the sun at its own elevation and azimuth. So the same
    // crystal and the same random numbers are traced again in that local
    // frame, with the sun carried into it, and the result carried back out.
    // The parhelic circle then sags toward the canvas edges, where the far
    // layer's vertical leans away (4.0 degrees at 90 out for a 5-degree sun,
    // by review's closed form), and does not sag toward the sun, whose local
    // elevation rises with the same lean. One iteration: the second trace's
    // direction moves the crystal by a fraction of a degree of tilt. Twice the
    // tracing, O(2 bounces) a photon. Histogramming the rotated directions
    // takes care of the change of variables by itself.
    if (s.z > 0.0) {
        mat3 L = phLocalFrame(normalize(s), uObs);
        paRngState = replay;
        if (phPhotonSun(transpose(L) * phSun(uSun), uPlates, uColumns, uTiltLog, uMono, s, xsec, nm)
            != PH_SCATTERED) return;
        s = L * s;
    }

    pos = phSkyToArt(s, uFullRes, uElLo, uElHi);

    // The estimator. One grid texel is an angular square of side
    // k / min(res), and covers cos(el) of that square in solid angle.
    float k = phRadPerArt(uFullRes, uElLo, uElHi) / min(uFullRes.x, uFullRes.y);
    float dOmega = k * k * max(cos(phElevation(s)), 1.0e-4);
    float disc = 0.23561944901923448 * size * size;   // 0.3 pi (size / 2)^2
    float w = xsec / (float(max(uPointCount, 1)) * dOmega * disc);

    // .a: the bare cross-section, for the probes.
    // .rgb: the light this photon puts in the sky, per unit solar irradiance.
    deposit = vec4(0.0, 0.0, 0.0, w);
    float meanX, f;
    phCrossSection(uXsec, meanX, f);
    bool seen;
    float light = phPhotonLight(s, phSun(uSun), nm, uObs, uAerosol, uTau, meanX, f, seen);
    if (!seen) return;

    // .rgb spectral, normalised so a uniformly sampled spectrum integrates to
    // white. In mono mode the plain factor, so a probe can read it.
    vec3 spec = uMono >= 380.0 ? vec3(1.0) : phSpectralRgb(nm);
    deposit.rgb = spec * w * light;
}
