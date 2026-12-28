#pragma once
#include "core/math.glsl"
#include "optics/glass.glsl"
#include "optics/habit.glsl"

// 018 — what the photons and the eye share: the crystals, the glass and the lamp.
//
// THE CRYSTALS LIVE IN A TEXTURE, one column each, written by
// buffer-crystals.frag:
//   row 0  bounding sphere (centre, radius); the centre is the frame's origin
//   row 1  c-axis,  mA.x      row 2  a-axis, mA.y
//   row 3  mA.z, mB           row 4  rA, rB.x         row 5  rB.yz
//   row 6  growth, lamp and knobs, for noticing a change; then how long nothing
//          has changed, and the ball around them all
// The first row alone rejects most of them, so a segment costs O(crystals)
// sphere tests and a full cut only for the few it passes near.

const int DR_MAX = 34;
/** Half the floor's short side, in world units. */
const float DR_FLOOR = 3.4;
const float DR_NONE = 1.0e8;
/** Centre of the ball that holds every crystal; its radius is in the texture, row 6. */
const vec3 DR_HEART = vec3(0.0, 0.0, 0.7);

/** The camera, fixed: the image pass looks through it and the mist pass draws into it. */
const vec3  DR_EYE = vec3(0.5, -4.7, 2.7);
const vec3  DR_AIM = vec3(0.0, 0.0, 0.52);
const float DR_FOV = 0.70;

struct DrFrame { vec3 c, a, u, w, mA, mB, rA, rB; };

DrFrame drFrame(sampler2D K, int i, vec3 centre) {
    vec4 r1 = texelFetch(K, ivec2(i, 1), 0), r2 = texelFetch(K, ivec2(i, 2), 0),
         r3 = texelFetch(K, ivec2(i, 3), 0), r4 = texelFetch(K, ivec2(i, 4), 0),
         r5 = texelFetch(K, ivec2(i, 5), 0);
    return DrFrame(centre, r1.xyz, r2.xyz, cross(r1.xyz, r2.xyz),
                   vec3(r1.w, r2.w, r3.x), r3.yzw, r4.xyz, vec3(r4.w, r5.xy));
}
vec3 drInto(DrFrame f, vec3 v) { return vec3(dot(v, f.u), dot(v, f.w), dot(v, f.a)); }

/**
 * Faces are flat to within a small slow tilt, as vicinal faces are. Drawn, not
 * grown. It is what gives the patches of light on the floor their folds.
 */
vec3 drRipple(vec3 n, vec3 p, float amount) {
    vec3 s = vec3(sin(9.0 * p.z + 5.0 * p.x) + 0.5 * sin(31.0 * p.z + 3.0 * p.y),
                  sin(8.0 * p.x - 7.0 * p.z + 2.0) + 0.5 * sin(27.0 * p.z + 11.0 * p.x),
                  0.6 * sin(12.0 * p.y + 6.0 * p.z + 1.0));
    return normalize(n + amount * s);
}

/**
 * Whether a ray meets the ball that holds every crystal. One test in
 * place of DR_MAX for the ray that sees only stone, which is most of the picture:
 * 9.7 -> 6.6 ms for the image pass at 3024 x 1720 on an M6, with a ball of 1.55. The photons do NOT ask,
 * because the lamp is aimed at the crystals and nearly all of them would pass
 * (7.2 -> 8.5 ms).
 */
bool drNear(sampler2D K, vec3 o, vec3 d) {
    vec3 q = o - DR_HEART;
    float r = texelFetch(K, ivec2(3, 6), 0).x, b = dot(q, d), h = b * b - dot(q, q) + r * r;
    return h > 0.0 && sqrt(h) > b;
}

/**
 * The next surface along a ray, or false. `inside` says which side it starts on.
 *
 * INTERGROWN CRYSTALS ARE ONE PIECE OF GLASS. Quartz against quartz has no
 * interface to speak of, so a ray inside leaves the UNION: it goes on through
 * every crystal that overlaps where the last one ended. The spans are collected
 * once and then chained.
 */
bool drHit(sampler2D K, vec3 o, vec3 d, bool inside, float ripple, out float t, out vec3 n) {
    const int KEEP = 10;
    vec2 span[KEEP]; int who[KEEP]; int m = 0;
    int best = -1;
    t = DR_NONE; n = vec3(0.0, 0.0, 1.0);
    for (int i = 0; i < DR_MAX; ++i) {
        vec4 s = texelFetch(K, ivec2(i, 0), 0);
        if (s.w <= 0.0) continue;
        vec3 q = o - s.xyz;
        float b = dot(q, d), disc = b * b - dot(q, q) + s.w * s.w;
        if (disc < 0.0) continue;
        disc = sqrt(disc);
        if (disc - b < 0.0 || (!inside && -b - disc > t)) continue;
        DrFrame f = drFrame(K, i, s.xyz);
        vec2 h = optHabitSpan(drInto(f, q), drInto(f, d), f.mA, f.mB, f.rA, f.rB);
        if (h.x > h.y || h.y < 1.0e-4) continue;
        if (!inside) { if (h.x > 1.0e-4 && h.x < t) { t = h.x; best = i; } }
        else if (m < KEEP) { span[m] = h; who[m] = i; ++m; }
    }
    if (inside) {
        float e = 1.0e-4;
        for (int pass = 0; pass < 6; ++pass) {
            bool grew = false;
            for (int i = 0; i < m; ++i)
                if (span[i].x <= e + 3.0e-5 && span[i].y > e + 3.0e-5) { e = span[i].y; best = who[i]; grew = true; }
            if (!grew) break;
        }
        t = e;
    }
    if (best < 0) return false;
    vec3 p = o + t * d;
    DrFrame f = drFrame(K, best, texelFetch(K, ivec2(best, 0), 0).xyz);
    vec3 l = optHabitNormal(drInto(f, p - f.c), f.mA, f.mB, f.rA, f.rB);
    n = drRipple(l.x * f.u + l.y * f.w + l.z * f.a, p, ripple);
    return true;
}

/** Distance to the floor, z = 0. The crystals are cemented to it: it ends a ray inside one too. */
float drFloor(vec3 o, vec3 d) { return d.z < -1.0e-5 ? max(-o.z / d.z, 0.0) : DR_NONE; }

/**
 * Cauchy's law through the index at 550 nm, `spread` being the index at 400 nm
 * minus the index at 700. Quartz is 1.546 and 0.017.
 */
float drIor(float mid, float spread, float nm) {
    float b = spread / 4.209184;
    return optIorCauchy(mid - b * 3.305785, b, nm);
}

/** Travel direction of the light, from the lamp's azimuth and elevation in degrees. */
vec3 drLight(float az, float el) {
    float a = radians(az), e = radians(el);
    return -vec3(cos(e) * sin(a), cos(e) * cos(a), sin(e));
}

struct DrPhoton {
    bool  landed;
    vec3  floorAt;    // where, if it landed
    vec3  airAt;      // one point, uniform along everything it travelled in air
    float airLength;  // and how long that was
};

/**
 * One photon, from the lamp to the floor or away. The lamp is a parallel beam of
 * radius `beam` aimed at `aim`; `u` places it in the beam. At each face it reflects with
 * the exact Fresnel probability and refracts otherwise, so it always carries
 * its whole weight. Uses the caller's random stream.
 */
DrPhoton drPhoton(sampler2D K, vec3 L, vec3 aim, float beam, vec2 u, float ior, float ripple) {
    vec3 x = normalize(cross(L, vec3(0.0, 0.0, 1.0))), y = cross(x, L);
    float r = beam * sqrt(u.x), a = 6.283185307179586 * u.y;
    vec3 o = aim - 4.0 * L + r * (cos(a) * x + sin(a) * y), d = L;
    DrPhoton ph = DrPhoton(false, vec3(0.0), o, 0.0);
    bool inside = false;
    for (int b = 0; b < 14; ++b) {
        float t; vec3 n;
        bool hit = drHit(K, o, d, inside, ripple, t, n);
        float f = drFloor(o, d);
        bool down = f < t;
        float len = min(down ? f : t, 5.0);
        if (!inside) {
            ph.airLength += len;
            if (paRand() * ph.airLength < len) ph.airAt = o + d * len * paRand();
        }
        if (down) { ph.landed = true; ph.floorAt = o + f * d; return ph; }
        if (!hit) return ph;
        vec3 face = inside ? -n : n;
        float eta = inside ? ior : 1.0 / ior;
        float R = optFresnelDielectric(max(dot(-d, face), 1.0e-5), eta);
        o += t * d;
        vec3 through;
        if (paRand() >= R && optRefract(d, face, eta, through)) { d = normalize(through); inside = !inside; }
        else d = normalize(reflect(d, face));
        o += 2.0e-4 * d;
    }
    return ph;
}

/**
 * Three numbers for photon `index` of this step, evenly spread over the unit cube
 * across steps as well as within one (the additive recurrence R3, Roberts 2018).
 * In integers, so it is exact for as long as the piece runs. A patch of light is
 * a smooth image of the lamp, and an even lamp makes an even patch: white noise
 * needed many times the photons for the same floor.
 */
vec3 drEven(int index, int batch) {
    uint i = uint(batch) * uint(max(uPointCount, 1)) + uint(index) + 1u;
    return vec3(hashUnit(i * 3518319155u), hashUnit(i * 2882110345u), hashUnit(i * 2360945575u));
}

/** Where the beam points, up the middle as the crystals grow, and in .w its radius: the iris opens with them. */
vec4 drAim(sampler2D K, float beam) {
    float now = texelFetch(K, ivec2(0, 6), 0).x;
    return vec4(0.0, 0.0, 0.66 * now + 0.05, beam * (0.3 + 0.7 * now));
}
