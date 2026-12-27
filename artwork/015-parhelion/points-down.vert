// 015 — Parhelion, the crystals' light on the snow
//
// The layer's scattered light lights the ground as well as the eye, and for
// level snow under a 5-degree sun it is a third of what arrives at 550 nm (a
// sixth in the blue, two fifths in the red): the beam has crossed the layer at
// a slant of ten, and most of what the crystals took out of it went on
// downward within a few tens of degrees. At 15 degrees, a seventh. (Measured
// from the xsec, down and irradiance passes against the closed-form beam;
// claude/015-parhelion-built.md, block 2a.) The halo pass draws
// only the canvas; the irradiance needs the whole sky above the horizontal, so
// it is tallied here, from photons of its own.
//
//     E = integral over s.z > 0 of L(s) s.z dOmega
//       = (1 / N) sum over photons of xsec * light(s) * s.z,
//
// light() being photon.glsl's phPhotonLight for an observer on the ground —
// the same factor the halo's radiance carries, so this is that radiance's
// irradiance and not a second model of it.
//
// EIGHT WAVELENGTH BINS, as the sky's: texel (0, face) holds bins 0..3 and
// (1, face) bins 4..7. A photon of wavelength nm lands in its bin with weight 8, since a
// bin catches an eighth of a uniformly sampled spectrum. In mono mode every
// bin gets the photon's light (each texel half the photons, at weight 2), so
// the snow stays as white as the mono halo is.
//
// FOUR SURFACE ORIENTATIONS, as buffer-irradiance.frag's rows: level, walls
// facing toward the sun's azimuth, away from it, and sideways; each photon
// goes to one of them by its index, at weight 4. The crystals' light comes
// from within a few tens of degrees of the sun, so a slope facing away from it
// gets little — which is what makes the backlit ridges dark.
//
// FIXED PHOTONS, as points-xsec.vert's and for its reason. O(N bounces) per
// step for N = 32768.

#include "core/math.glsl"
#include "hash/hash.glsl"
#include "./photon.glsl"

uniform sampler2D uXsec;   // @buffer xsec "cross-section tally"

// Declared identically to points-halo.vert.
uniform float uSun;        // @param 0.0 .. 28.0 = 5.0 "sun elevation (degrees)"
uniform float uPlates;     // @param 0.0 .. 1.0 = 0.6 "plates (share)"
uniform float uColumns;    // @param 0.0 .. 1.0 = 0.4 "columns (share)"
uniform float uTiltLog;    // @param -1.0 .. 1.6 = -0.30103 "tilt spread (log10 degrees)"
uniform float uMono;       // @param 0.0 .. 730.0 = 0.0 "single wavelength, nm (< 380 = spectrum)"
uniform float uTau;        // @param 0.0 .. 0.6 = 0.15 "cirrus optical depth"
uniform float uAerosol;    // @param 0.0 .. 2.0 = 0.3 "aerosol (x standard)"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    paSeedRng(paPixel + vec2(0.0, 128.0), 0, uSeed);
    size = 1.0;
    deposit = vec4(0.0);
    pos = vec2(1.0e4);

    vec3 s;
    float xsec, nm;
    if (phPhoton(uSun, uPlates, uColumns, uTiltLog, uMono, s, xsec, nm) != PH_SCATTERED) return;
    vec3 v = normalize(s);
    if (v.z <= 0.0) return;   // from below the horizontal: the layer is overhead

    int face = index & 3;
    vec3 nrm = face == 0 ? vec3(0.0, 0.0, 1.0) : face == 1 ? vec3(1.0, 0.0, 0.0)
             : face == 2 ? vec3(-1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    float cosn = max(dot(v, nrm), 0.0);
    if (cosn <= 0.0) return;

    float meanX, f;
    phCrossSection(uXsec, meanX, f);
    bool seen;
    float e = 4.0 * xsec * phPhotonLight(s, phSun(uSun), nm, 0.0, uAerosol, uTau, meanX, f, seen) * cosn
            / float(max(uPointCount, 1));

    if (uMono >= 380.0) {
        pos = phTexelArt(ivec2((index >> 2) & 1, face), uFullRes);
        deposit = vec4(2.0 * e);
        return;
    }
    int bin = clamp(int((nm - 380.0) / 43.75), 0, 7);
    pos = phTexelArt(ivec2(bin / 4, face), uFullRes);
    deposit[bin % 4] = 8.0 * e;
}
