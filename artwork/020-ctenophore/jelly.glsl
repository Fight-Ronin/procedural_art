#pragma once
#include "core/const.glsl"
#include "core/math.glsl"
#include "hash/hash.glsl"
#include "optics/glass.glsl"

// The animal, as every pass sees it: one body frame, one surface, one camera.
//
// Lengths are body radii. The camera sits at z = JF_DIST looking down -z, and
// 2 * JF_HALF of the plane z = 0 fills the short side of the picture.
//
// LIGHT IS ADDED, never occluded: the tissue is nearly index-matched to water
// and only scatters. Every pass therefore carries a mass of light and divides
// it by the area it is spread over on the picture, which is what keeps the
// brightness right when focus widens a thread to ten times its own width.

const float JF_DIST = 9.0, JF_HALF = 2.15;

struct JfBody { vec3 c, x, y, z; float breath; };

JfBody jfBody(float t) {
    float tl = 0.60 + 0.03 * sin(t * 0.5), tp = 0.36, q = -0.30 + 0.12 * sin(t * 0.45);
    JfBody b;
    b.z = normalize(vec3(sin(tl), cos(tl) * cos(tp), sin(tp) * cos(tl)));
    vec3 x = normalize(cross(vec3(0.25, 0.0, 1.0), b.z)), y = cross(b.z, x);
    b.x = cos(q) * x + sin(q) * y;
    b.y = cross(b.z, b.x);
    b.c = vec3(0.40, 0.42 + 0.03 * sin(t * 0.7), 0.0);
    b.breath = 0.018 * sin(t * 1.1);
    return b;
}
vec3 jfDir(JfBody b, vec3 v) { return b.x * v.x + b.y * v.y + b.z * v.z; }
vec3 jfPos(JfBody b, vec3 p) { return b.c + jfDir(b, p); }

/** Art units per body radius at depth z, and a point's place on the picture. */
float jfScale(float z) { return JF_DIST / (JF_DIST - z) / (2.0 * JF_HALF); }
vec2  jfProject(vec3 p) { return p.xy * jfScale(p.z); }
vec3  jfView(vec3 p) { return normalize(vec3(0.0, 0.0, JF_DIST) - p); }
/** Radius of the disc a point becomes: defocus, and never less than a pixel. */
float jfBlur(float z, float focus, float aperture, float px) {
    float c = abs(z - focus) * aperture * 0.5 * JF_DIST / (JF_DIST - z);
    return sqrt(c * c + 0.36 * px * px);
}

/** Azimuth of comb row k: eight rows in four pairs. */
float jfRow(int k) { return 0.40 + float(k / 2) * 1.57 + float(k % 2) * 0.77; }

/** Body surface; ph runs from the aboral pole (0) to the mouth (pi). */
vec3 jfSurf(float ph, float th, float breath) {
    float sp = max(sin(ph), 0.0), ridge = 0.0;
    for (int k = 0; k < 8; k++) {
        float d = th - jfRow(k);
        d -= TAU * floor(d / TAU + 0.5);
        ridge += exp(-34.0 * d * d);
    }
    float r = pow(sp, 0.9) * (1.0 + 0.05 * cos(ph)) * (1.0 + breath * sp);
    r *= 1.0 + 0.040 * (ridge - 0.35) * smoothstep(0.15, 0.8, ph) * (1.0 - smoothstep(2.2, 2.95, ph));
    r *= 1.0 + 0.035 * cos(2.0 * th);
    float z = 1.14 * cos(ph) - 0.10 * exp(-16.0 * ph * ph);
    float q = max(ph - 2.7, 0.0) / 0.4416;
    z -= 0.07 * q * q * (3.0 - 2.0 * q);
    r += 0.05 * sin(q * PI);
    return vec3(r * cos(th), r * sin(th), z);
}
/** Outward normal; w is the area of surface per unit ph per unit th. */
vec4 jfNormal(float ph, float th, float breath) {
    const float E = 0.004;
    vec3 c = cross(jfSurf(ph + E, th, breath) - jfSurf(ph - E, th, breath),
                   jfSurf(ph, th + E, breath) - jfSurf(ph, th - E, breath)) / (4.0 * E * E);
    float a = max(length(c), 1e-6);
    c /= a;
    return vec4(dot(c, jfSurf(ph, th, breath)) < 0.0 ? -c : c, a);
}

/** Value noise in [-1,1]. */
float jfHash(ivec3 p, int s) { return hashUnit(hashU33(uvec3(p) + uint(s) * 7919u).x); }
float jfNoise(vec3 p, int s) {
    ivec3 i = ivec3(floor(p));
    vec3 f = quintic(p - floor(p));
    vec4 a = vec4(jfHash(i, s), jfHash(i + ivec3(1, 0, 0), s), jfHash(i + ivec3(0, 1, 0), s), jfHash(i + ivec3(1, 1, 0), s));
    vec4 b = vec4(jfHash(i + ivec3(0, 0, 1), s), jfHash(i + ivec3(1, 0, 1), s), jfHash(i + ivec3(0, 1, 1), s), jfHash(i + 1, s));
    vec4 c = mix(a, b, f.z);
    return 2.0 * mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y) - 1.0;
}
/** A number in [0,1) belonging to item `i`, lane `lane`. */
float jfRand(int i, int lane, int seed) { return hashUnit(hashU33(uvec3(i, lane, seed)).x); }
float jfGauss(int i, int lane, int seed) {
    return sqrt(-2.0 * log(jfRand(i, lane, seed) + 1e-6)) * cos(TAU * jfRand(i, lane + 64, seed));
}

/** Three lamps. The first is the one that can be moved; the others follow its azimuth. */
vec3 jfLamp(int i, float az, float el) {
    if (i == 0) return vec3(cos(el) * vec2(cos(az), sin(az)), sin(el));
    vec3 l = i == 1 ? vec3(0.803, 0.351, 0.482) : vec3(-0.254, -0.863, 0.457);
    float d = az - 2.4169;
    return vec3(cos(d) * l.x - sin(d) * l.y, sin(d) * l.x + cos(d) * l.y, l.z);
}
float jfLampPower(int i) { return i == 0 ? 1.0 : i == 1 ? 0.75 : 0.55; }

/** A narrow line at `nm`, pulled only part of the way into gamut so it stays vivid. */
vec3 jfLine(float nm) {
    if (nm < 370.0 || nm > 740.0) return vec3(0.0);
    vec3 s = optXyzToLinearSrgb(optWavelengthToXyz(nm));
    float m = min(s.x, min(s.y, s.z)), y = dot(s, vec3(0.2126, 0.7152, 0.0722));
    if (y <= 0.0) return vec3(0.0);
    if (m < 0.0) s = mix(vec3(y), s, 1.0 - 0.35 * (1.0 - y / (y - m)));
    return max(s, 0.0);
}

/**
 * Light across a thread of half-width h blurred by a disc: both are the chord
 * of a circle, so one profile serves for either. x in [-1,1]; integrates to 1.
 */
/** The same, for something with no edge: a bell cut off at x = 1. */
float jfSoft(float x) { float q = max(1.0 - x * x, 0.0); return 1.09375 * q * q * q; }
float jfChord(float x) { return 2.0 / PI * sqrt(max(1.0 - x * x, 0.0)); }
