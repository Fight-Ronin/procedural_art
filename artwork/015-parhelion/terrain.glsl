#pragma once

// 015 — Parhelion: the mountains.
//
// Three ranges of ridged fbm (the ridged multifractal family, Musgrave et al.
// 1989), each a ring around the observer, each SPECIFIED BY THE ANGLE IT
// SUBTENDS rather than by its height in metres — the prototype's lesson
// (claude/015-halo-design.md, 5.8): ridged shaping halves the nominal peak, so
// a height in metres could only be found by trial, while an angle is the
// composition's own unit. Range k is a Gaussian ring at distance D_k, width
// w_k, of features f_k across, its fbm normalised so its maximum inside the
// ring is 1, and its peak solved from the target angle theta_k with the
// Earth's curvature drop:
//
//     peak_k = D_k tan(theta_k) + D_k^2 / (2 R) + h0,   h0 = 300 m.
//
// h0 is fixed, not uObs: the mountains are geography and do not grow when the
// observer climbs. Far ranges stand higher, so each shows above the one in
// front, and the air between them — the sky's own integral, not a fog — is
// what tells them apart.
//
// THE SUN SITS BEHIND THE HIGHEST RIDGE BY CONSTRUCTION. The prototype found
// the skyline's maximum, 5.95 degrees, 9.7 degrees off the sun's azimuth; the
// terrain is turned by that angle, so the default 5-degree sun is hidden.
//
// The noise is the prototype's to the bit: the same integer hash, the same
// quintic value noise, the same octave rotation and lacunarity — so the
// normalisations and the turn measured there hold here. Constants, not knobs.

const float PH_T_ROT = 0.16930;                  // 9.7 degrees: the highest ridge to the sun
const vec3 PH_T_DIST = vec3(8.0e3, 20.0e3, 50.0e3);
const vec3 PH_T_WIDTH = vec3(2.0e3, 4.0e3, 8.0e3);
const vec3 PH_T_FEAT = vec3(4.0e3, 8.0e3, 15.0e3);
const vec3 PH_T_PEAK = vec3(654.3, 1730.0, 5751.8);   // 2.5, 4, 6 degrees from 300 m
const vec3 PH_T_NORM = vec3(0.62372, 0.70884, 0.68207); // fbm maximum inside each ring (numpy)
const float PH_T_HMAX = 5760.0;

// The grid the terrain pass fills: the long canvas axis is the lateral one
// (the panorama spans +-100 degrees of it), the short one runs from behind the
// observer to the far range.
const float PH_T_YEXT = 80.0e3;
const float PH_T_X0 = -30.0e3;
const float PH_T_X1 = 80.0e3;

/** The prototype's integer hash, to [0, 1]. */
float phTHash(int ix, int iy, int seed) {
    uint h = uint(ix) * 374761393u + uint(iy) * 668265263u + uint(seed) * 2147483647u;
    h = (h ^ (h >> 13)) * 1274126177u;
    return float(h ^ (h >> 16)) / 4294967295.0;
}

/** Value noise with quintic interpolation, in [-1, 1]. */
float phTValue(vec2 p, int seed) {
    vec2 i = floor(p);
    vec2 f = p - i;
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    int ix = int(i.x), iy = int(i.y);
    float a = phTHash(ix, iy, seed), b = phTHash(ix + 1, iy, seed);
    float c = phTHash(ix, iy + 1, seed), d = phTHash(ix + 1, iy + 1, seed);
    return 2.0 * (a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y) - 1.0;
}

/** Ridged fbm: each octave (1 - |n|)^2, weighted by the previous one. O(octaves). */
float phTRidged(vec2 p, int seed) {
    float s = 0.0, amp = 1.0, w = 1.0, norm = 0.0;
    for (int o = 0; o < 8; ++o) {
        float n = 1.0 - abs(phTValue(p, seed + o));
        n *= n;
        s += amp * n * w;
        norm += amp;
        w = clamp(n * 1.6, 0.0, 1.0);
        p = 2.03 * vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y);
        amp *= 0.5;
    }
    return s / norm;
}

/** Terrain height (m) at a point of the TERRAIN frame. O(rings x octaves). */
float phTerrainAt(vec2 q) {
    float r = length(q);
    float h = 0.0;
    for (int k = 0; k < 3; ++k) {
        float z = (r - PH_T_DIST[k]) / PH_T_WIDTH[k];
        if (abs(z) > 4.0) continue;
        float rf = max(phTRidged(q / PH_T_FEAT[k], 11 + 17 * k) - 0.2, 0.0);
        h = max(h, PH_T_PEAK[k] * exp(-0.5 * z * z) * rf / PH_T_NORM[k]);
    }
    return h;
}

/** World (x toward the sun's azimuth, y left) -> terrain frame. */
vec2 phToTerrain(vec2 p) {
    float c = cos(PH_T_ROT), s = sin(PH_T_ROT);
    return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

/** Terrain-frame point -> continuous texel coordinates of the terrain grid. */
vec2 phTerrainTexel(vec2 q, vec2 res) {
    return vec2((q.y + PH_T_YEXT) / (2.0 * PH_T_YEXT), (q.x - PH_T_X0) / (PH_T_X1 - PH_T_X0)) * res - 0.5;
}

/** Height (m) at a WORLD point, bilinear from the terrain grid; 0 outside it. */
float phHeight(sampler2D grid, vec2 p) {
    vec2 q = phToTerrain(p);
    if (abs(q.y) > PH_T_YEXT || q.x < PH_T_X0 || q.x > PH_T_X1) return 0.0;
    ivec2 res = textureSize(grid, 0);
    vec2 t = phTerrainTexel(q, vec2(res));
    vec2 f = fract(t);
    ivec2 i = ivec2(floor(t));
    ivec2 hi = res - 1;
    float a = texelFetch(grid, clamp(i, ivec2(0), hi), 0).r;
    float b = texelFetch(grid, clamp(i + ivec2(1, 0), ivec2(0), hi), 0).r;
    float c = texelFetch(grid, clamp(i + ivec2(0, 1), ivec2(0), hi), 0).r;
    float d = texelFetch(grid, clamp(i + ivec2(1, 1), ivec2(0), hi), 0).r;
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

/**
 * 1 if the sun is in view from a point of the AIR (flat-map xy, altitude alt),
 * else 0: the mountains' volumetric shadow. 24 steps toward the sun out to
 * 80 km, spaced as u^1.5, with the curvature drop s^2 / 2R, stopping as soon
 * as the ray is above every peak. O(24), and only below the highest peak.
 */
float phSunVisibleAir(sampler2D grid, vec2 xy, float alt, vec3 sun) {
    if (alt > PH_T_HMAX) return 1.0;
    for (int i = 1; i <= 24; ++i) {
        float s = 80.0e3 * pow(float(i) / 24.0, 1.5);
        float z = alt + s * sun.z + s * s / (2.0 * 6.36e6);
        if (z > PH_T_HMAX) return 1.0;
        if (z < phHeight(grid, xy + s * sun.xy)) return 0.0;
    }
    return 1.0;
}
