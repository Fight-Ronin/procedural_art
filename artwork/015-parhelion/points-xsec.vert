// 015 — Parhelion, the cross-section tally
//
// The population's mean projected area toward the sun, and the part of it that
// leaves forward, for photon.glsl's phCrossSection: the halo's normalisation and
// the delta-scaled depth of the layer that the sky, the disc and the snow see.
//
// A FIXED SET OF PHOTONS, RE-TRACED EVERY STEP. The stream is seeded from the
// photon's index alone, so every step traces the same 32768 crystals and gets
// the same two numbers for the same knobs: a quadrature, not an estimate. An
// estimate redrawn every step would make the whole sky flicker by its noise;
// one accumulated with retention would lag the sun knob. Its error is that of
// one 32768-photon sample, 0.25% absolute in f and 0.2% in the mean.
//
// Every photon deposits into texel (0, 0), one texel wide, so the additive
// blend sums them; each adds 1 / N of
//
//     (xsec if forward, xsec, xsec if lost, 1).
//
// O(N bounces) per step for N = 32768, an eighth of the halo pass.

#include "core/math.glsl"
#include "hash/hash.glsl"
#include "./photon.glsl"

// Declared identically to points-halo.vert.
uniform float uSun;        // @param 0.0 .. 28.0 = 5.0 "sun elevation (degrees)"
uniform float uPlates;     // @param 0.0 .. 1.0 = 0.6 "plates (share)"
uniform float uColumns;    // @param 0.0 .. 1.0 = 0.4 "columns (share)"
uniform float uTiltLog;    // @param -1.0 .. 1.6 = -0.30103 "tilt spread (log10 degrees)"
uniform float uMono;       // @param 0.0 .. 730.0 = 0.0 "single wavelength, nm (< 380 = spectrum)"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    // Batch 0 always, on rows of the hash the halo pass never reaches (its
    // 262144 photons are rows 0..3).
    paSeedRng(paPixel + vec2(0.0, 64.0), 0, uSeed);
    size = 1.0;
    pos = phTexelArt(ivec2(0, 0), uFullRes);

    vec3 s;
    float xsec, nm;
    int status = phPhoton(uSun, uPlates, uColumns, uTiltLog, uMono, s, xsec, nm);
    float n = float(max(uPointCount, 1));
    deposit = vec4(status == PH_FORWARD ? xsec : 0.0, xsec, status == PH_LOST ? xsec : 0.0, 1.0) / n;
}
