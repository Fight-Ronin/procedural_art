// 015 — Parhelion, the sky's irradiance on the snow
//
// The ground is lit by the sun and by the whole sky, and the sky part is a
// hemisphere integral of the same single-scattering sky the image pass draws.
// It is one number per wavelength for the whole scene, so it is computed here,
// once a step, instead of in every ground pixel.
//
// Eight wavelength bins in two texels per row, and four rows, one per surface
// orientation: row 0 level ground (normal up), row 1 a wall facing the sun's
// azimuth (+x), row 2 a wall facing away from it (-x), row 3 a wall facing
// sideways (+y; -y is its mirror). The image pass blends them by the squared
// components of a surface's normal — an ambient cube (McTaggart 2004) — so a
// backlit slope facing the observer sees the dim antisolar sky, not the
// average of the whole dome. The walls hold the sky only; the ground's light on
// them is added in the image pass. Every other texel is zero. Recomputed every step rather than only at seeding,
// because the sun is a live knob and the simulation is not re-seeded when it
// moves — the same reason buffer-accum.frag gained retention.
//
// Under the crystal layer, which dims the beam the air below it sees and the
// sky beyond it (sky.glsl, phSkyScatter). The layer's own light on the snow is
// points-down.vert's.
//
// O(directions x steps) for eight texels: 8 elevations x 8 azimuths over the half
// sky that the sun's mirror symmetry leaves, 24 steps each. Eight elevations,
// not six: the clear sky's red bins were 1.7% off a converged quadrature with
// six and are 0.9% with eight (block 2a notes); azimuth and steps were already
// converged past that.

#include "core/math.glsl"
#include "./photon.glsl"

uniform sampler2D uXsec;   // @buffer xsec "cross-section tally"
uniform sampler2D uTerrain; // @buffer terrain "mountain heights"

// Declared identically in every pass that reads them; see points-halo.vert.
uniform float uSun;        // @param 0.0 .. 28.0 = 5.0 "sun elevation (degrees)"
uniform float uAerosol;    // @param 0.0 .. 2.0 = 0.3 "aerosol (x standard)"
uniform float uTau;        // @param 0.0 .. 0.6 = 0.15 "cirrus optical depth"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    fragColor = vec4(0.0);
    if (c.y > 3 || c.x > 1) return;
    vec3 nrm = c.y == 0 ? vec3(0.0, 0.0, 1.0) : c.y == 1 ? vec3(1.0, 0.0, 0.0)
             : c.y == 2 ? vec3(-1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    // The sky is mirror-symmetric in y; the half sky y > 0 is integrated and
    // doubled for every face but the +y wall, which sees that half only.
    float mirror = c.y == 3 ? 1.0 : 2.0;

    // At the bin CENTRES, while the image pass jitters its wavelengths within
    // each bin: the irradiance is taken as constant across a bin, a midpoint
    // rule over 44 nm. Measured in numpy at a 5-degree sun, the bin-averaged
    // irradiance differs from the centre's by 0.5% at most, in the two bluest
    // bins (block 2a notes).
    vec4 nmLo, nmHi;
    phBins(0.5, nmLo, nmHi);
    vec3 sun = phSun(uSun);
    float meanX, f;
    phCrossSection(uXsec, meanX, f);
    float tauP = uTau * (1.0 - f);
    vec4 eLo = vec4(0.0), eHi = vec4(0.0);
    const int NEL = 8, NAZ = 8;
    for (int a = 0; a < NEL; ++a) {
        // Midpoint rule in mu = sin(elevation): dOmega = dmu dphi.
        float mu = (float(a) + 0.5) / float(NEL);
        float ce = sqrt(1.0 - mu * mu);
        for (int b = 0; b < NAZ; ++b) {
            float phi = 3.141592653589793 * (float(b) + 0.5) / float(NAZ);   // half sky
            vec3 d = vec3(ce * cos(phi), ce * sin(phi), mu);
            float cosn = max(dot(d, nrm), 0.0);
            if (cosn <= 0.0) continue;
            vec4 iLo, iHi, tLo, tHi;
            bool g; float te;
            phSkyScatter(d, sun, 0.0, uAerosol, tauP, 1.0e30, 24, 0.5, uTerrain, false,
                         nmLo, nmHi, iLo, iHi, tLo, tHi, g, te);
            float w = cosn * (1.0 / float(NEL)) * (3.141592653589793 / float(NAZ)) * mirror;
            eLo += iLo * w;
            eHi += iHi * w;
        }
    }
    fragColor = c.x == 0 ? eLo : eHi;
}
