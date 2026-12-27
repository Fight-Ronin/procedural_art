#pragma once
#include "hash/hash.glsl"
#include "optics/glass.glsl"

// A ray through a hexagonal prism, as a Monte Carlo walk.
//
// The prism is the shape of an atmospheric ice crystal: six side faces around
// the c-axis (crystal z) and two hexagonal basal faces. Apothem 1, so the side
// faces sit at distance 1 from the axis and the basal faces at +-halfH. A plate
// has halfH well below 1, a column well above.
//
// THE WALK IS UNBIASED WITHOUT SPLITTING. At every interface the ray reflects
// with probability R (exact unpolarised Fresnel, R = 1 under total internal
// reflection) and refracts otherwise, so the expected outgoing flux in every
// direction is what a ray tree would give, at the cost of one path per photon.
//
// THE PHOTON CARRIES THE CROSS-SECTION, AND THE ENTRY FACE IS CHOSEN BY
// PROJECTED AREA. A crystal intercepts sunlight in proportion to the area it
// presents to the beam, A_f * max(0, -n_f . d) summed over faces, and which
// face a ray enters through is distributed the same way. Choosing the face by
// its area alone looks equally plausible, leaves every arc in exactly the right
// place, and gets their relative brightness wrong — so the probe pins the
// probabilities against the closed form at fixed directions, with the
// area-weighted choice as its control.
//
// Face order: 0..5 the sides at angles k pi/3, 6 the top basal face, 7 the
// bottom one.

const float OPT_HEX_EDGE = 1.1547005383792515;   // side length, 2 / sqrt(3)
const float OPT_HEX_AREA = 3.4641016151377544;   // basal area, 2 sqrt(3)
const int   OPT_PRISM_BOUNCES = 12;

/** Outward unit normal of face f. */
vec3 optHexNormal(int f) {
    if (f == 6) return vec3(0.0, 0.0, 1.0);
    if (f == 7) return vec3(0.0, 0.0, -1.0);
    float a = 1.0471975511965976 * float(f);
    return vec3(cos(a), sin(a), 0.0);
}

/** Distance of face f's plane from the centre. */
float optHexOffset(int f, float halfH) { return f >= 6 ? halfH : 1.0; }

/** Area of face f. */
float optHexArea(int f, float halfH) { return f >= 6 ? OPT_HEX_AREA : OPT_HEX_EDGE * 2.0 * halfH; }

/**
 * Area the prism presents to a beam travelling along `d` (crystal frame, unit):
 * the geometric cross-section. Its mean over uniform orientations is a quarter
 * of the surface area, exactly (Cauchy).
 */
float optHexPrismCrossSection(vec3 d, float halfH) {
    float s = 0.0;
    for (int f = 0; f < 8; ++f) s += optHexArea(f, halfH) * max(0.0, -dot(optHexNormal(f), d));
    return s;
}

/**
 * Where a ray travelling along `d` enters: a face chosen with probability
 * proportional to its projected area, and a point uniform on that face.
 * `u` is three uniforms in [0,1). Returns the face index, or -1 if nothing
 * faces the beam (only for a degenerate d). `xsec` is the cross-section.
 */
int optHexPrismEnter(vec3 d, float halfH, vec3 u, out vec3 p, out float xsec) {
    xsec = optHexPrismCrossSection(d, halfH);
    p = vec3(0.0);
    if (xsec <= 0.0) return -1;
    float target = u.x * xsec;
    float run = 0.0;
    int face = -1;
    for (int f = 0; f < 8; ++f) {
        float a = optHexArea(f, halfH) * max(0.0, -dot(optHexNormal(f), d));
        run += a;
        // The a > 0 guard keeps a face that does not face the beam from being
        // chosen when u.x lands exactly on a running total.
        if (face < 0 && a > 0.0 && target < run) face = f;
    }
    if (face < 0) {
        // Rounding put target at the very end of the run: take the last facing face.
        for (int f = 7; f >= 0; --f) {
            if (face < 0 && dot(optHexNormal(f), d) < 0.0) face = f;
        }
    }
    vec3 n = optHexNormal(face);
    if (face < 6) {
        // A side face: a rectangle, edge-long and 2 halfH tall.
        vec3 t = vec3(-n.y, n.x, 0.0);
        p = n + (u.y - 0.5) * OPT_HEX_EDGE * t + vec3(0.0, 0.0, (u.z - 0.5) * 2.0 * halfH);
    } else {
        // A hexagon: one of six equilateral triangles from the centre, then a
        // uniform point in it. The triangle index and the first barycentric
        // share u.y — floor and fract of a scaled uniform are independent and
        // each uniform, so no fourth random number is needed.
        float s6 = u.y * 6.0;
        float k = min(floor(s6), 5.0);
        float b1 = s6 - k;
        float b2 = u.z;
        if (b1 + b2 > 1.0) { b1 = 1.0 - b1; b2 = 1.0 - b2; }
        float a0 = 1.0471975511965976 * k - 0.5235987755982988;
        float a1 = a0 + 1.0471975511965976;
        vec2 q = OPT_HEX_EDGE * (b1 * vec2(cos(a0), sin(a0)) + b2 * vec2(cos(a1), sin(a1)));
        p = vec3(q, face == 6 ? halfH : -halfH);
    }
    return face;
}

/** Uniform in [0,1) from a running hash state. */
float optPrismRand(inout uint rng) {
    rng = hashU11(rng);
    return hashUnit(rng);
}

/**
 * The face a ray inside the prism leaves through, and the distance to it.
 * Only faces the ray is moving toward can be the exit.
 */
int optHexPrismExit(vec3 p, vec3 d, float halfH, out float tExit) {
    tExit = 1.0e30;
    int face = -1;
    for (int f = 0; f < 8; ++f) {
        vec3 n = optHexNormal(f);
        float nd = dot(n, d);
        if (nd > 1.0e-7) {
            float t = (optHexOffset(f, halfH) - dot(p, n)) / nd;
            if (t < tExit) { tExit = t; face = f; }
        }
    }
    tExit = max(tExit, 0.0);
    return face;
}

/**
 * One photon through the prism, in the crystal frame.
 *
 *   d       incoming direction (unit)
 *   n       refractive index of the crystal
 *   halfH   half the prism height (apothem 1)
 *   u       three uniforms for the entry point
 *   rng     hash state for the Fresnel decisions
 *
 * `dirOut` is the outgoing direction; `xsec` the cross-section this photon
 * stands for. Returns false if the photon was still inside after
 * OPT_PRISM_BOUNCES interfaces (a fraction of a percent at ice's index), in
 * which case it carries nothing.
 *
 * The reflection off the outside of the entry face is included: it is what
 * draws the parhelic circle's outer contribution and the sun pillar.
 */
bool optHexPrismTrace(vec3 d, float n, float halfH, vec3 u, inout uint rng,
                      out vec3 dirOut, out float xsec) {
    dirOut = d;
    vec3 p;
    int face = optHexPrismEnter(d, halfH, u, p, xsec);
    if (face < 0) return false;

    vec3 nf = optHexNormal(face);
    float cosI = -dot(d, nf);
    if (optPrismRand(rng) < optFresnelDielectric(cosI, 1.0 / n)) {
        dirOut = reflect(d, nf);
        return true;
    }
    vec3 t;
    optRefract(d, nf, 1.0 / n, t);   // air to ice never reflects totally
    d = normalize(t);

    for (int b = 0; b < OPT_PRISM_BOUNCES; ++b) {
        float tx;
        int f = optHexPrismExit(p, d, halfH, tx);
        if (f < 0) return false;
        p += tx * d;
        vec3 m = optHexNormal(f);          // outward; the ray is moving along it
        float ci = dot(d, m);
        float r = optFresnelDielectric(ci, n);   // 1 under total internal reflection
        if (optPrismRand(rng) < r) {
            d = reflect(d, m);
            // Back off the face so the next exit search does not find it at t = 0.
            p -= 1.0e-5 * m;
        } else {
            vec3 o;
            optRefract(d, -m, n, o);
            dirOut = normalize(o);
            return true;
        }
    }
    return false;
}
