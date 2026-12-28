// 018 — Druse
//
// A crust of crystals growing off black stone, with one white beam through it.
// The crystals take the beam apart and throw it across the floor; every face
// that moves as it grows moves its own patch of spectrum.
//
// THE FLOOR IS LIT BY PHOTONS AND SEEN BY THE EYE, in opposite directions.
// points-photons.vert carries light forward and leaves it on the floor; this
// pass goes backward from the eye through the same glass and reads what lies
// there. Neither could do both: a pinhole is never hit by a photon, and a beam
// of parallel light is never hit by a path from the eye.
//
// TWO QUALITIES. Held still, a path has one wavelength and picks reflection or
// refraction by the exact Fresnel odds, and the accumulator adds them up. While
// the picture moves there is one sample a pixel and that would be all noise, so
// uQuality 0 follows the refracted ray only, at one middle wavelength, and adds
// the first reflection by weight. No noise, and a crystal whose own edges carry
// no colour until it stops; the colour on the floor is the same in both.

#include "color/spaces.glsl"
#include "raymarch/camera.glsl"
#include "./druse.glsl"

uniform sampler2D uCrystals;  // @buffer crystals "crystals"
uniform sampler2D uFloor;     // @buffer floor "light on the floor"
uniform sampler2D uAir;       // @buffer air "light in the air"

uniform float uIor;        // @param 1.3 .. 2.4 = 1.62 "refractive index"
uniform float uSpread;     // @param 0.0 .. 0.4 = 0.28 "dispersion (index, 400 to 700 nm)"
uniform float uRipple;     // @param 0.0 .. 0.04 = 0.010 "face ripple"

uniform float uStone;      // @param 0.0 .. 1.0 = 1.0 "stone, matte"
uniform float uPolish;     // @param 0.0 .. 0.3 = 0.04 "stone, polish"
uniform float uMist;       // @param 0.0 .. 1.0 = 0.07 "mist"
uniform float uRoom;       // @param 0.0 .. 2.0 = 0.9 "room light"
uniform float uMilk;       // @param 0.0 .. 0.6 = 0.025 "glass, milkiness"

/** A pass drawn in art space, read at `art`; nothing beyond its edge unless `hold`. */
vec4 readMap(sampler2D b, vec2 art, bool hold) {
    vec2 res = vec2(textureSize(b, 0));
    vec2 p = art * min(res.x, res.y) + 0.5 * res - 0.5;
    if (hold) p = clamp(p, vec2(0.0), res - 1.001);
    vec2 f = fract(p); ivec2 i = ivec2(floor(p)), hi = ivec2(res) - 1;
    if (any(lessThan(i, ivec2(0))) || any(greaterThanEqual(i, hi))) return vec4(0.0, 0.0, 0.0, 1.0);
    return mix(mix(texelFetch(b, i, 0), texelFetch(b, i + ivec2(1, 0), 0), f.x),
               mix(texelFetch(b, i + ivec2(0, 1), 0), texelFetch(b, i + 1, 0), f.x), f.y);
}

vec3 stone(vec3 p) {
    vec4 e = readMap(uFloor, p.xy / (2.0 * DR_FLOOR), false);
    return uStone * e.rgb / max(e.a, 1.0);
}

/** A soft rectangle of light in direction `at`; `half_` is its size in tangents. */
float panel(vec3 d, vec3 at, vec2 half_, float soft) {
    vec3 c = normalize(at), u = normalize(cross(c, vec3(0.02, 0.01, 1.0))), v = cross(u, c);
    float k = dot(d, c);
    if (k <= 0.0) return 0.0;
    vec2 q = clamp((half_ - abs(vec2(dot(d, u), dot(d, v)) / k)) / soft, 0.0, 1.0);
    return q.x * q.y;
}
/**
 * The room the crystals stand in: a black one, with a tall panel either side, one
 * overhead and a low glow behind. It is seen ONLY by way of a crystal, as the
 * photographer's flags would have it; the frame's own background stays black.
 */
vec3 room(vec3 d) {
    float back = 0.5 + 0.5 * d.y;
    return uRoom * (vec3(0.55, 0.80, 1.25) * panel(d, vec3(-0.75, 0.55, 0.45), vec2(0.13, 1.1), 0.08)
                  + vec3(0.95, 0.70, 0.90) * panel(d, vec3(0.90, 0.35, 0.40), vec2(0.08, 0.9), 0.06)
                  + vec3(0.60, 0.65, 0.75) * panel(d, vec3(0.10, -0.35, 1.0), vec2(0.40, 0.14), 0.12)
                  + vec3(0.075, 0.105, 0.17) * back * back * (1.0 - 0.7 * abs(d.z)));
}

/** Length of o + t d, 0 < t < len, inside the lamp's beam: what the glass itself scatters. */
float lit(vec3 o, vec3 d, float len) {
    vec3 L = texelFetch(uCrystals, ivec2(0, 6), 0).yzw;
    vec4 aim = drAim(uCrystals, L.z);
    vec3 ax = drLight(L.x, L.y), q = o - aim.xyz;
    q -= dot(q, ax) * ax; vec3 e = d - dot(d, ax) * ax;
    float a = max(dot(e, e), 1.0e-6), b = dot(q, e), c = dot(q, q) - aim.w * aim.w, h = b * b - a * c;
    if (h <= 0.0) return 0.0;
    h = sqrt(h);
    return max(min((h - b) / a, len) - max((-h - b) / a, 0.0), 0.0);
}

const vec3 TINT = vec3(0.10, 0.05, 0.03);   // absorption per unit length

vec3 see(vec3 o, vec3 d, float ior, bool full) {
    vec3 L = vec3(0.0), T = vec3(1.0);
    bool inside = false, mirrored = false;
    int most = full ? 14 : 9;
    for (int b = 0; b < most; ++b) {
        float t; vec3 n;
        bool hit = (inside || drNear(uCrystals, o, d)) && drHit(uCrystals, o, d, inside, uRipple, t, n);
        if (!hit) t = DR_NONE;
        float f = drFloor(o, d);
        if (f < t) {
            if (inside) { L += T * uMilk * lit(o, d, f); T *= optBeer(TINT, f); }
            vec3 p = o + f * d;
            L += T * stone(p);
            // Polished stone: only the first floor seen reflects, and it
            // reflects crystals, not the panels, which would lie on it as bars.
            if (b > 0) break;
            T *= uPolish + (1.0 - uPolish) * 0.7 * pow(1.0 + d.z, 5.0);
            o = p + vec3(0.0, 0.0, 1.0e-4); d.z = -d.z; mirrored = true;
            continue;
        }
        if (!hit) { if (!mirrored && b > 0) L += T * room(d); break; }
        if (inside) { L += T * uMilk * lit(o, d, t); T *= optBeer(TINT, t); }
        vec3 face = inside ? -n : n;
        float eta = inside ? ior : 1.0 / ior;
        float R = optFresnelDielectric(max(dot(-d, face), 1.0e-5), eta);
        o += t * d;
        vec3 through;
        bool can = optRefract(d, face, eta, through);
        if (full) can = can && paRand() >= R;
        else if (can) {
            if (!inside) L += T * R * room(reflect(d, face));
            T *= 1.0 - R;
        }
        if (can) { d = normalize(through); inside = !inside; } else d = normalize(reflect(d, face));
        mirrored = mirrored && !can;
        o += 2.0e-4 * d;
    }
    return L;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = artCoord(fragCoord);
    vec3 ro, rd;
    rmCamera(uv, DR_EYE, DR_AIM, vec3(0.0, 0.0, 1.0), DR_FOV, ro, rd);
    bool full = uQuality > 0;
    float nm = full ? optSampleWavelength(paStrat(5)) : 550.0;
    vec3 c = see(ro, rd, drIor(uIor, uSpread, nm), full);
    if (full) c *= optWavelengthToLinearSrgb(nm);
    vec4 air = readMap(uAir, uv, true);
    c += uMist * air.rgb / max(air.a, 1.0);
    fragColor = vec4(c, 1.0);
}
