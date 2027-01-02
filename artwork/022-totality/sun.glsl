#pragma once
precision highp sampler2D;

// What every pass of 022 agrees on. Lengths are solar radii, with the sun's centre
// at the origin and +z toward the eye.

const float SUN_PI = 3.14159265;
const float SUN_ART = 0.145;     // one solar radius in art space
const float SUN_TOP = 2.5;       // the source surface: past it the field is radial
const float SUN_EDGE = 9.0;      // where a line is out of every picture
const int SUN_SOURCES = 256;
const int SUN_POINTS = 64;       // of one field line, across the line table
const int SUN_LINES = 36864;     // 192 x 192

// ---- noise of a lattice, kept here because the seeds of this piece depend on it ----
uint sunMix(uint x) {
    x ^= x >> 16; x *= 0x7feb352du;
    x ^= x >> 15; x *= 0x846ca68bu;
    return x ^ (x >> 16);
}
float sunHash(int x, int y, int z) {
    return float(sunMix(uint(x) * 73856093u ^ sunMix(uint(y) * 19349663u ^ sunMix(uint(z) * 83492791u))) & 0xffffffu) / 16777215.0;
}
float sunNoise(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    ivec3 q = ivec3(i);
    vec4 a = vec4(sunHash(q.x, q.y, q.z), sunHash(q.x + 1, q.y, q.z), sunHash(q.x, q.y + 1, q.z), sunHash(q.x + 1, q.y + 1, q.z));
    vec4 b = vec4(sunHash(q.x, q.y, q.z + 1), sunHash(q.x + 1, q.y, q.z + 1), sunHash(q.x, q.y + 1, q.z + 1), sunHash(q.x + 1, q.y + 1, q.z + 1));
    a = mix(a, b, f.z);
    a.xy = mix(a.xy, a.zw, f.y);
    return mix(a.x, a.y, f.x) * 2.0 - 1.0;
}
float sunFbm(vec3 p, int octaves) {
    float a = 0.5, r = 0.0;
    for (int i = 0; i < octaves; i++) { r += a * sunNoise(p); p = p * 2.03 + vec3(17, 5, 9); a *= 0.55; }
    return r;
}
/** A seed as a place in the noise: small, or the lattice runs out of digits. */
float sunSeed(int seed) { return float(seed % 997); }

// ---- a stream of numbers: 64-bit xorshift (Marsaglia, 2003) on a pair of words ----
float sunNext(inout uvec2 s) {
    s ^= uvec2((s.x << 13) | (s.y >> 19), s.y << 13);
    s ^= uvec2(s.x >> 7, (s.y >> 7) | (s.x << 25));
    s ^= uvec2((s.x << 17) | (s.y >> 15), s.y << 17);
    return float(s.x >> 8) / 16777216.0;
}
float sunGauss(inout uvec2 s) {
    float r = 0.0;
    for (int i = 0; i < 6; i++) r += sunNext(s);
    return (r - 3.0) * 1.414;
}
vec3 sunDir(inout uvec2 s) {
    float z = 2.0 * sunNext(s) - 1.0, p = 2.0 * SUN_PI * sunNext(s), r = sqrt(1.0 - z * z);
    return vec3(r * cos(p), z, r * sin(p));
}
uvec2 sunStream(int i, int seed, uint salt) {
    uvec2 s = uvec2(sunMix(uint(i) * 2654435761u + salt), sunMix(uint(i) + salt * 7919u + uint(seed) * 104729u) | 1u);
    for (int k = 0; k < 4; k++) sunNext(s);
    return s;
}

/**
 * The magnetic field: point sources under the surface, and their images in the
 * source surface, which make it exactly radial there. `src` is buffer-sources.
 */
vec3 sunField(sampler2D src, vec3 x) {
    vec3 b = vec3(0.0);
    for (int i = 0; i < SUN_SOURCES; i++) {
        ivec2 c = ivec2(i & 15, i >> 4);
        vec4 p = texelFetch(src, c, 0), q = texelFetch(src, c + ivec2(0, 16), 0);
        vec3 d = x - p.xyz;
        float m = dot(d, d) + 4e-4;
        b += d * (p.w / (m * sqrt(m)));
        d = x - q.xyz;
        m = dot(d, d) + 1e-4;
        b += d * (q.w / (m * sqrt(m)));
    }
    return b;
}
/** Mean strength of the field: x at the surface, y just under the source surface. */
vec2 sunMean(sampler2D parts) {
    vec2 m = vec2(0.0);
    for (int i = 0; i < 64; i++) m += texelFetch(parts, ivec2(i & 7, i >> 3), 0).xy;
    return m / 64.0;
}

/**
 * A table of lines by points: a sheet of 192 x 192 lines for each point, `side` sheets a
 * row. A step works on one sheet, so the pixels a GPU runs together all have work; with
 * the points of a line side by side, seven in eight would wait.
 */
ivec2 sunTexel(int line, int point, int side) { return ivec2(line % 192 + 192 * (point % side), line / 192 + 192 * (point / side)); }
ivec2 sunTexel(int line, int point) { return sunTexel(line, point, 8); }
/** And back: line, point. */
ivec2 sunPlace(ivec2 c, int side) { return ivec2(c.y % 192 * 192 + c.x % 192, c.y / 192 * side + c.x / 192); }

/** A direction in one float: an octahedron, folded flat, twelve bits a side. */
float sunPack(vec3 d) {
    d /= abs(d.x) + abs(d.y) + abs(d.z);
    vec2 q = d.z >= 0.0 ? d.xy : (1.0 - abs(d.yx)) * vec2(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0);
    q = floor((q * 0.5 + 0.5) * 4095.0 + 0.5);
    return q.x + 4096.0 * q.y;
}
vec3 sunUnpack(float w) {
    vec2 q = vec2(mod(w, 4096.0), floor(w / 4096.0)) / 4095.0 * 2.0 - 1.0;
    vec3 d = vec3(q, 1.0 - abs(q.x) - abs(q.y));
    if (d.z < 0.0) d.xy = (1.0 - abs(d.yx)) * vec2(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0);
    return normalize(d);
}

/** From the sun's own axes to the eye's: turned to a longitude, leaning as seen from the earth. */
vec3 sunTurn(vec3 p, float longitude) {
    float c = cos(longitude), s = sin(longitude);
    p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
    c = cos(0.12); s = sin(0.12);
    p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
    c = cos(0.35); s = sin(0.35);
    return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}
