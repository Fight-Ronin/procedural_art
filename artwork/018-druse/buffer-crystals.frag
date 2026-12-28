// 018 — Druse, the crystals
//
// Writes every crystal's frame and twelve face distances at this moment (layout
// in druse.glsl). The only state is an AGE: each face has a rate and a birthday,
// and its distance is one times the time since the other. Age is carried rather
// than read off the frame number so that growth can be held (uPace 0) while the
// photons go on falling and the lamp can still be moved. Growth rates, positions and tilts are drawn
// from the seed; nothing here solves for the solution the crystals grow from.
//
// The last row remembers the lamp and the knobs from the step before. The floor
// keeps its photons for as long as nothing they depend on has moved, and this is
// where that is noticed.

#include "hash/hash.glsl"
#include "./druse.glsl"

uniform sampler2D uSelf;   // @buffer crystals "previous step"

uniform float uLife;       // @param 0.0 .. 1200.0 = 480.0 "growth (steps)"
uniform float uPace;       // @param 0.0 .. 3.0 = 1.0 "growth, steps a step"
uniform int   uCount;      // @param 0 .. 34 = 34 step 1 "crystals, at most"
uniform float uStout;      // @param 0.4 .. 1.8 = 1.0 "thickness"

uniform float uLightAz;    // @param -180.0 .. 180.0 = 19.0 "lamp, around (degrees)"
uniform float uLightEl;    // @param 12.0 .. 80.0 = 31.0 "lamp, height (degrees)"
uniform float uBeam;       // @param 0.1 .. 1.4 = 0.42 "beam radius"
uniform float uIor;        // @param 1.3 .. 2.4 = 1.62 "refractive index"
uniform float uSpread;     // @param 0.0 .. 0.4 = 0.28 "dispersion (index, 400 to 700 nm)"
uniform float uRipple;     // @param 0.0 .. 0.04 = 0.010 "face ripple"

float h(int i, int k) { return hash21s(vec2(float(i) + 0.5, float(k) + 0.5), uSeed); }

/**
 * What sort of druse this seed grows. Position and tilt alone made every seed the
 * same picture with its details moved: one tall crystal in a crust of short ones.
 * So the seed picks a HABIT first, by its remainder, and the page can promise that
 * the next one is not of the same sort.
 *
 *   0 tower    one leader over a crust       1 twins    two leaders leaning apart
 *   2 fan      no leader, a comb of equals   3 needles  many, thin and long
 */
struct Habit { int count; float leaders, along, side, spread, lean, even; };
Habit habit() {
    int k = ((uSeed % 4) + 4) % 4;
    float a = h(97, 1), b = h(97, 2), c = h(97, 3);
    if (k == 0) return Habit(24 + int(10.0 * a), 1.0, 1.0, 0.85 + 0.35 * b, 0.90 + 0.2 * c, 0.85 + 0.35 * a, 0.0);
    if (k == 1) return Habit(20 + int(12.0 * a), 2.0, 0.95, 0.90 + 0.35 * b, 1.00 + 0.2 * c, 1.00, 0.1);
    if (k == 2) return Habit(16 + int(8.0 * a),  0.0, 1.25, 1.30 + 0.40 * b, 0.62 + 0.2 * c, 0.80 + 0.3 * a, 0.75);
    return Habit(34, 0.0, 1.20, 0.48 + 0.15 * b, 0.70 + 0.3 * c, 0.75 + 0.35 * a, 0.45);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    fragColor = vec4(0.0);

    // Fast at first and slower as it goes, as a closed solution runs down.
    float old = uInit == 1 ? 0.0 : texelFetch(uSelf, ivec2(2, 6), 0).y + uPace;
    float s = uLife < 1.0 ? 1.0 : clamp(old / uLife, 0.0, 1.0);
    float now = 0.06 + 0.94 * (1.0 - pow(1.0 - s, 1.7));

    vec4 a = vec4(now, uLightAz, uLightEl, uBeam);
    vec4 b = vec4(uIor, uSpread, uRipple, float(uCount) + 0.1 * uStout);
    if (c.y == 6 && c.x < 3) {
        if (c.x == 0) fragColor = a;
        else if (c.x == 1) fragColor = b;
        else {
            bool same = uInit == 0 && all(equal(a, texelFetch(uSelf, ivec2(0, 6), 0)))
                                   && all(equal(b, texelFetch(uSelf, ivec2(1, 6), 0)));
            fragColor = vec4(same ? texelFetch(uSelf, c, 0).x + 1.0 : 0.0, old, 0.0, 0.0);
        }
        return;
    }

    if (c.y == 6 && c.x == 3) {
        // From the step before, since a pass cannot read what it is writing, and
        // only if that step grew the same crystals to nearly the same age: 0.012
        // of growth moves a tip by under 0.03. Otherwise a ball that holds any.
        float r = 0.0;
        for (int i = 0; i < DR_MAX; ++i) {
            vec4 s = texelFetch(uSelf, ivec2(i, 0), 0);
            if (s.w > 0.0) r = max(r, length(s.xyz - DR_HEART) + s.w);
        }
        bool sure = uInit == 0 && all(equal(b, texelFetch(uSelf, ivec2(1, 6), 0)))
                 && abs(now - texelFetch(uSelf, ivec2(0, 6), 0).x) < 0.012;
        fragColor = vec4(sure ? r + 0.05 : 4.0, 0.0, 0.0, 0.0);
        return;
    }

    int i = c.x;
    Habit H = habit();
    if (c.y > 5 || i >= min(uCount, H.count)) return;
    bool first = float(i) < H.leaders, twins = H.leaders > 1.5;
    float r  = (0.16 + 0.62 * pow(h(i, 0), 0.8)) * H.spread;
    float ph = 2.39996 * float(i) + 0.9 * h(i, 1);
    if (first) { r = twins ? 0.17 : 0.0; ph = 6.283185 * h(0, 1) + 3.141593 * float(i); }
    else if (H.leaders < 0.5 && i == 0) r = 0.0;      // something stands in the middle
    float age = now - (first ? 0.06 * float(i) : 0.05 + 0.42 * h(i, 2) * (1.0 - 0.6 * H.even));
    if (age <= 0.01) return;

    float size = mix(pow(h(i, 3), 1.3), 0.55 + 0.45 * h(i, 3), H.even);
    float along = first ? mix(1.60, 2.00, h(i, 3)) : min((1.45 * size + 0.55) * (1.0 - 0.42 * r) * H.along, 1.95);
    float side  = (first ? mix(0.19, 0.27, h(i, 4)) : 0.075 + 0.10 * h(i, 4)) * H.side * uStout;
    // Leaning outward, more the further out: the ones that lean inward run into
    // their neighbours and stop, which is why a druse looks combed.
    float lean = (0.18 + 0.95 * r + 0.25 * (h(i, 5) - 0.5)) * H.lean;
    if (first) lean = twins ? 0.24 + 0.16 * h(i, 5) : 0.04 + 0.16 * h(i, 5);
    float az = ph + 0.5 * (h(i, 6) - 0.5);
    vec3 axis = vec3(sin(lean) * cos(az), sin(lean) * sin(az), cos(lean));
    float spin = 6.283185 * h(i, 7);
    vec3 u0 = normalize(cross(axis, vec3(0.3, 0.9, 0.1))), w0 = cross(axis, u0);
    vec3 u = cos(spin) * u0 + sin(spin) * w0;

    float L = along * age, R = side * pow(age, 0.75);
    float rise = 0.5 * L;                      // the frame's origin, up the axis
    vec3 centre = vec3(r * cos(ph), r * sin(ph), -0.04) + axis * rise;

    float m[6], q[6];
    for (int f = 0; f < 6; ++f) {
        m[f] = R * (0.82 + 0.36 * h(i * 7 + f, 8));
        // r and z faces alternate and grow at different rates, so a tip is
        // three large faces and three small ones.
        q[f] = L * OPT_RHOMB_COS * ((f & 1) == 1 ? 1.0 : 1.09) * (0.97 + 0.07 * h(i * 7 + f, 9))
             + 0.25 * R - OPT_RHOMB_COS * rise;
    }
    if (c.y == 0)      fragColor = vec4(centre, 0.62 * L + 1.5 * R);
    else if (c.y == 1) fragColor = vec4(axis, m[0]);
    else if (c.y == 2) fragColor = vec4(u, m[1]);
    else if (c.y == 3) fragColor = vec4(m[2], m[3], m[4], m[5]);
    else if (c.y == 4) fragColor = vec4(q[0], q[1], q[2], q[3]);
    else               fragColor = vec4(q[4], q[5], 0.0, 0.0);
}
