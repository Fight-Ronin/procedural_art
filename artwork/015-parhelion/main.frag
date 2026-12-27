// 015 — Parhelion
//
// Halos in a cirrus layer over a horizon, seen through one atmosphere.
//
// Three things are added here and all three are radiance per unit solar
// irradiance at the top of the atmosphere, so no gain stands between them:
//
//   * the sky — single scattering along the line of sight, Rayleigh and haze,
//     at eight wavelengths (phSkyScatter in sky.glsl);
//   * the halo — the accumulated photons, which arrive already carrying the
//     atmosphere's transmittance and the slab's geometry at their own
//     wavelengths (see points-halo.vert);
//   * the sun's disc, through the air and through the cloud.
//
// Below the skyline, three ranges of mountains (terrain.glsl), and a snow plain
// in front of them, lit by the sun, the sky and the crystals, with the same
// aerial perspective as the sky in front of them. The mountains hide the halo
// by construction: the halo is added only where the line of sight reaches the
// sky.
//
// UNDER THE LAYER, THE BEAM IS WHAT THE CRYSTALS LEFT. The sun's disc, the
// air below the cirrus and the snow see it through the delta-scaled depth
// tau (1 - f) (photon.glsl, phCrossSection); the light the crystals took out is
// the halo on the sky and points-down.vert's irradiance on the snow. A forward
// photon is in the beam, a scattered one in the halo and, if it comes down, on
// the snow; one scattered upward goes to space and a lost one counts as
// absorbed. The same depth serves every direction through the layer, the
// eye's included — exact for tumbling crystals (sky.glsl, phCirrusTrans).
//
// THE HALO AND THE SKY GO RED TOGETHER. Nothing in this pass colours the halo:
// its warmth at a low sun is the same transmittance that warms the sky's
// horizon, applied photon by photon. A tint here would be a second opinion.

#include "core/math.glsl"
#include "optics/glass.glsl"
#include "./photon.glsl"
#include "./terrain.glsl"

uniform sampler2D uHist;   // @buffer accum "accumulated halo light"
uniform sampler2D uSkyE;   // @buffer irradiance "sky irradiance on the snow"
uniform sampler2D uDown;   // @buffer down "the crystals' light on the snow"
uniform sampler2D uXsec;   // @buffer xsec "cross-section tally"
uniform sampler2D uTerrain; // @buffer terrain "mountain heights"

// Declared FIRST and identically to points-halo.vert: main.frag's parameters
// lead the merged list, and the render suite nudges the first float in it.
uniform float uSun;        // @param 0.0 .. 28.0 = 5.0 "sun elevation (degrees)"

uniform float uDecay;      // @param 0.70 .. 1.0 = 0.99 "memory (retention)"
uniform float uElLo;       // @param -90.0 .. 0.0 = -6.0 "lowest elevation (degrees)"
uniform float uElHi;       // @param 10.0 .. 90.0 = 50.0 "highest elevation (degrees)"
uniform float uTau;        // @param 0.0 .. 0.6 = 0.15 "cirrus optical depth"
uniform float uAerosol;    // @param 0.0 .. 2.0 = 0.3 "aerosol (x standard)"
uniform float uObs;        // @param 2.0 .. 2000.0 = 300.0 "observer height (m)"

const float PH_SNOW = 0.85;   // albedo of old snow, broadband
const float PH_ROCK = 0.18;   // albedo of bare rock
const int PH_SKY_STEPS = 32;
const int PH_MARCH = 320;     // terrain march steps
const int PH_SHADOW = 48;     // shadow march steps

/** Sky plus crystal irradiance on face `face` (0 up, 1 +x, 2 -x, 3 +y), bins `hb` (0: 0..3, 1: 4..7). */
vec4 phFace(int hb, int face) {
    ivec2 t = ivec2(hb, face);
    return texelFetch(uSkyE, t, 0) + texelFetch(uDown, t, 0);
}

/** Altitude above the sphere at distance t along a ray from height h0, zenith cosine mu. */
float phRayAlt(float t, float mu, float h0) {
    float r0 = PH_RE + h0;
    float r = sqrt(r0 * r0 + t * t + 2.0 * r0 * t * mu);
    return (t * t + 2.0 * r0 * t * mu) / (r + r0) + h0;   // r - R without the cancellation
}

/**
 * First hit of the line of sight with the terrain, or -1.
 *
 * Heights on a flat map, altitude on the sphere — the prototype's scheme, and
 * the reason the far range's 6 degrees include the curvature drop. Steps go as
 * u^1.6 out to 150 km, dense near the eye, then 8 bisections. Stops once the
 * ray climbs past the highest peak. O(steps) per pixel, only below 8 degrees.
 */
float phMarchTerrain(vec3 d, float h0) {
    if (d.z > 0.14) return -1.0;
    float tPrev = 0.0;
    for (int i = 1; i <= PH_MARCH; ++i) {
        float t = 150.0e3 * pow(float(i) / float(PH_MARCH), 1.6);
        float z = phRayAlt(t, d.z, h0);
        if (z > PH_T_HMAX && d.z > 0.0) return -1.0;
        if (z <= phHeight(uTerrain, t * d.xy)) {
            float lo = tPrev, hi = t;
            for (int b = 0; b < 8; ++b) {
                float m = 0.5 * (lo + hi);
                if (phRayAlt(m, d.z, h0) <= phHeight(uTerrain, m * d.xy)) hi = m; else lo = m;
            }
            return hi;
        }
        tPrev = t;
    }
    return -1.0;
}

/** 1 if the sun is in view from p (flat-map xy, height z), else 0. O(PH_SHADOW). */
float phSunVisible(vec3 p, vec3 sun) {
    vec3 start = p + vec3(0.0, 0.0, 5.0);
    for (int i = 1; i <= PH_SHADOW; ++i) {
        vec3 q = start + 40.0e3 * pow(float(i) / float(PH_SHADOW), 1.5) * sun;
        if (q.z > PH_T_HMAX) return 1.0;
        if (q.z < phHeight(uTerrain, q.xy)) return 0.0;
    }
    return 1.0;
}

/**
 * Bilinear read that CLAMPS at the canvas edge.
 *
 * paBilinear wraps toroidally, which is right for a simulation on a torus and
 * wrong here: the top row (50 degrees up) took up to half its value from the
 * bottom one (6 below), so the subsun, five degrees under the horizon at the
 * default sun, printed a smudge at the top centre of every still. Found by
 * review; the preamble's own note on why the bloom pass clamps says the same.
 */
vec4 phBilinear(sampler2D buf, vec2 uv) {
    ivec2 res = textureSize(buf, 0);
    vec2 p = uv * vec2(res) - 0.5;
    vec2 f = fract(p);
    ivec2 i = ivec2(floor(p));
    ivec2 lo = ivec2(0), hi = res - 1;
    vec4 a = texelFetch(buf, clamp(i,               lo, hi), 0);
    vec4 b = texelFetch(buf, clamp(i + ivec2(1, 0), lo, hi), 0);
    vec4 c = texelFetch(buf, clamp(i + ivec2(0, 1), lo, hi), 0);
    vec4 d = texelFetch(buf, clamp(i + ivec2(1, 1), lo, hi), 0);
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/** The accumulated halo light at this pixel: a box over the pixel, as in 013. */
vec3 phHalo(vec2 fragCoord) {
    vec2 gres = vec2(textureSize(uHist, 0));
    float ratio = max(gres.x / uFullRes.x, gres.y / uFullRes.y);
    int taps = clamp(int(ceil(ratio)), 1, 5);
    vec4 h = vec4(0.0);
    for (int j = 0; j < taps; ++j) {
        for (int i = 0; i < taps; ++i) {
            vec2 o = (vec2(float(i), float(j)) + 0.5) / float(taps) - 0.5;
            h += phBilinear(uHist, paUv(fragCoord) + o / uFullRes);
        }
    }
    h /= float(taps * taps);
    // EFFECTIVE frames: the accumulator keeps uDecay of itself each step, a
    // geometric series; the closed form is 013's.
    float frames = float(uFrame) + 1.0;
    float eff = uDecay > 0.999 ? frames : (1.0 - pow(uDecay, frames)) / (1.0 - uDecay);
    return h.rgb / eff;
}

/** Eight bins of radiance to linear sRGB, normalised as the halo's spectrum is (phSpectralRgb). */
vec3 phToRgb(vec4 lo, vec4 hi, vec4 nmLo, vec4 nmHi) {
    vec3 c = lo.x * phSpectralRgb(nmLo.x) + lo.y * phSpectralRgb(nmLo.y)
           + lo.z * phSpectralRgb(nmLo.z) + lo.w * phSpectralRgb(nmLo.w)
           + hi.x * phSpectralRgb(nmHi.x) + hi.y * phSpectralRgb(nmHi.y)
           + hi.z * phSpectralRgb(nmHi.z) + hi.w * phSpectralRgb(nmHi.w);
    return c * 0.125;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec3 d = phArtToSky(artCoord(fragCoord), uFullRes, uElLo, uElHi);
    vec3 sun = phSun(uSun);

    // Eight wavelength bins, each jittered within itself per sample: the
    // integral over the band is stratified, and converges with the sample count.
    vec4 nmLo, nmHi;
    phBins(paStrat(5), nmLo, nmHi);

    float meanX, f;
    phCrossSection(uXsec, meanX, f);
    float tauP = uTau * (1.0 - f);

    float tHit = phMarchTerrain(d, uObs);
    bool mountain = tHit > 0.0;

    vec4 iLo, iHi, tLo, tHi;
    bool ground;
    float tEnd;
    phSkyScatter(d, sun, uObs, uAerosol, tauP, mountain ? tHit : 1.0e30, PH_SKY_STEPS,
                 paRand(), uTerrain, true, nmLo, nmHi, iLo, iHi, tLo, tHi, ground, tEnd);
    ground = ground && !mountain;

    // The direct beam, through the air and the layer: at the eye for the disc,
    // at the ground for the snow. The first version took the disc's air column
    // from the ground and the layer's slant from sun.z, the flat-earth cosine,
    // where the shell's own is the one a low sun sees (found by review).
    vec2 cEye = phColumns(uObs, sun.z, uAerosol);
    float layerEye = phCirrusTrans(PH_RE + uObs, sun.z, tauP);


    vec4 lLo = iLo, lHi = iHi;
    if (ground || mountain) {
        // Lambertian surface: albedo / pi times the irradiance from the sun's
        // disc (shadowed by the terrain, at the surface's own altitude and
        // slope), from the sky (buffer-irradiance.frag), from the crystals
        // (points-down.vert) and from the snow below, seen through the air in
        // front of it.
        vec3 n = vec3(0.0, 0.0, 1.0);
        float h = 0.0, lit = 1.0;
        if (mountain) {
            vec2 xy = tHit * d.xy;
            h = phHeight(uTerrain, xy);
            const float e = 60.0;
            float gx = phHeight(uTerrain, xy + vec2(e, 0.0)) - phHeight(uTerrain, xy - vec2(e, 0.0));
            float gy = phHeight(uTerrain, xy + vec2(0.0, e)) - phHeight(uTerrain, xy - vec2(0.0, e));
            n = normalize(vec3(-gx, -gy, 2.0 * e));
            lit = phSunVisible(vec3(xy, h), sun);
        }
        // Snow holds on gentle slopes, rock shows on steep ones: a heuristic,
        // not a derivation (5.7).
        float albedo = mix(PH_ROCK, PH_SNOW, smoothstep(0.88, 0.97, n.z));
        vec2 cSurf = phColumns(h, sun.z, uAerosol);
        float layerSurf = phCirrusTrans(PH_RE + h, sun.z, tauP);
        float cosi = max(dot(n, sun), 0.0) * lit;
        // Sky and crystals by an ambient cube (McTaggart 2004): the four faces
        // the tallies hold, weighted by the squared normal components. The
        // part of a tilted surface's view below the horizontal sees the snow
        // plain, lit by everything level ground gets: albedo times that
        // irradiance times (1 - n_z) / 2.
        int fx = n.x >= 0.0 ? 1 : 2;
        vec3 w2 = n * n;
        vec4 skyLo = w2.z * phFace(0, 0) + w2.x * phFace(0, fx) + w2.y * phFace(0, 3);
        vec4 skyHi = w2.z * phFace(1, 0) + w2.x * phFace(1, fx) + w2.y * phFace(1, 3);
        vec4 levelLo = sun.z * phTrans(phColumns(0.0, sun.z, uAerosol), nmLo) * phCirrusTrans(PH_RE, sun.z, tauP)
                     + phFace(0, 0);
        vec4 levelHi = sun.z * phTrans(phColumns(0.0, sun.z, uAerosol), nmHi) * phCirrusTrans(PH_RE, sun.z, tauP)
                     + phFace(1, 0);
        float bounce = PH_SNOW * 0.5 * (1.0 - n.z);
        vec4 eLo = cosi * phTrans(cSurf, nmLo) * layerSurf + skyLo + bounce * levelLo;
        vec4 eHi = cosi * phTrans(cSurf, nmHi) * layerSurf + skyHi + bounce * levelHi;
        lLo += albedo / 3.141592653589793 * eLo * tLo;
        lHi += albedo / 3.141592653589793 * eHi * tHi;
    } else if (atan(length(cross(d, sun)), dot(d, sun)) < PH_SUN_RADIUS) {
        // An angle, not a cosine: 1 - cos(0.27 degrees) is 1.1e-5, the trap
        // PH_FORWARD_RAD's note describes.
        // The disc: unit irradiance spread over its solid angle, attenuated.
        float omega = 3.141592653589793 * PH_SUN_RADIUS * PH_SUN_RADIUS;
        lLo += phTrans(cEye, nmLo) * layerEye / omega;
        lHi += phTrans(cEye, nmHi) * layerEye / omega;
    }

    vec3 col = phToRgb(lLo, lHi, nmLo, nmHi);
    if (!ground && !mountain) col += phHalo(fragCoord);

    fragColor = vec4(max(col, 0.0), 1.0);
}
