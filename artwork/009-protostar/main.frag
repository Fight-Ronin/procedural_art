// 009 — Protostar
//
// A star being born, seen across its disc. Gas falls on the parabolas of Ulrich (1976),
// and the strands are folded noise written in where the gas came from and when, so they
// wind into the disc and go on falling. One star lights all of it. The colour is dust:
// blue scatters first and is lost first, so thin gas is blue and light from deep inside
// is red. When the star feeds it flares, the light crosses the cloud, and each jet
// carries a knot away.

#include "core/math.glsl"
#include "core/const.glsl"
#include "noise/fold.glsl"
#include "noise/gradient.glsl"
#include "raymarch/camera.glsl"
#include "volume/emission.glsl"

uniform float uTilt;     // @param 4 .. 176 = 76 "inclination"
uniform float uTurn;     // @param 0 .. 360 = 160 "turn"
uniform float uSpin;     // @param 0 .. 6 = 1.5 "degrees a second"
uniform float uRoll;     // @param -90 .. 90 = 24 "roll"
uniform float uDist;     // @param 12 .. 40 = 16 "camera distance"
uniform float uFov;      // @param 0.2 .. 1.2 = 0.5 "field of view"

uniform float uDust;     // @param 0.2 .. 5 = 2.1 "dust"
uniform float uDisc;     // @param 0 .. 200 = 70 "disc"
uniform float uOpen;     // @param 15 .. 70 = 48.5 "opening angle"
uniform float uWall;     // @param 0 .. 10 = 5 "cavity wall"
uniform float uHaze;     // @param 0 .. 0.3 = 0.02 "dust in the cavity"
uniform float uFold;     // @param 0 .. 2 = 1.05 "fold"
uniform float uFreq;     // @param 0.5 .. 8 = 2.4 "strand frequency"
uniform float uGrain;    // @param 0 .. 1 = 0.3 "grain along the fall"
uniform float uSharp;    // @param 1 .. 20 = 7 "strand sharpness"
uniform float uContrast; // @param 0 .. 6 = 2 "strand contrast"
uniform float uFall;     // @param 0 .. 2 = 0.7 "fall speed"

uniform float uStar;     // @param 0 .. 600 = 190 "star"
uniform float uFade;     // @param 1.6 .. 4 = 2.8 "falloff exponent"
uniform float uFlare;    // @param 0 .. 3 = 1 "flares"
uniform float uJet;      // @param 0 .. 4 = 1 "jets"
uniform float uBeat;     // @param 0 .. 2 = 0.5 "outbursts a second"
uniform float uSky;      // @param 0 .. 4 = 1 "stars"

uniform sampler2D uShade; // @buffer shade

#include "./cloud.glsl"
#include "./shade.glsl"

const vec3 KAPPA = vec3(0.34, 1.10, 1.72);       // extinction in red, green, blue
const float JET_PITCH = 0.8;                     // outbursts per disc radius along a jet
const float LIGHT_PITCH = 0.09;                  // the same along a ray of starlight

// ---- outbursts --------------------------------------------------------------

/** Outburst `i` near phase `u`: how far behind its head `u` is, how strong it is, a spare number. */
vec3 burst(float u, int i) {
    float id = floor(u) + float(i);
    vec2 z = hash22(vec2(id, 7.0));
    return vec3(id + 0.15 + 0.7 * z.x - u, 0.06 + 1.9 * z.y * z.y * z.y, z.y);
}

/** The star's brightness as seen at `r`, where light is late by the time it took. */
float flareAt(float r, float t) {
    float u = r * LIGHT_PITCH - t * uBeat, sum = 0.0;
    for (int i = -1; i <= 3; ++i) {
        vec3 b = burst(u, i);
        sum += b.y * smoothstep(-0.06, 0.06, b.x) * exp(-max(b.x, 0.0) * 2.2);
    }
    return 1.0 + uFlare * (sum - 0.3);
}

/** Light of a jet where the ray passes the axis: `d` beside it, `y` along it. */
vec3 jetAt(float d, float y, float t, float across) {
    float a = abs(y), side = y < 0.0 ? 1.0 : 0.0;
    if (a > CLOUD_R) return vec3(0.0);
    float u = a * JET_PITCH - t * uBeat;
    d += 0.010 * across * a * sin(u * 1.9 + side * PI);          // the axis nods, and the jet remembers
    vec2 g = vec2(d * 6.0, u * 3.5 + side * 40.0);
    float rough = nzGrad21(g) + 0.5 * nzGrad21(g * 2.3 + 5.0);
    float w = 0.005 + 0.0032 * a, l = (0.035 + 0.014 * a) / sqrt(across), knot = 0.0, wake = 0.0, beam = 0.0;
    for (int i = -1; i <= 3; ++i) {
        vec3 b = burst(u, i);
        float at = b.x / JET_PITCH, q = max(at, 0.0);
        float open = 0.02 + (0.30 + 0.25 * b.z) * sqrt(across * q * (0.12 + 0.03 * a));
        knot += b.y * exp(-cloudSq(at / l) - cloudSq(d / (2.2 * w)));
        knot += 0.45 * b.y * exp(-q / (3.5 * l) - cloudSq(d / (1.5 * w))) * smoothstep(-l, l, at);
        beam += b.y * exp(-q / 0.8) * smoothstep(-0.05, 0.05, at);
        wake += b.y * exp(-cloudSq(d / open) - q / (0.22 + 0.07 * a)) * smoothstep(-0.10, 0.10, at) * sat(0.6 + 1.5 * rough);
    }
    vec3 c = (0.10 + 0.9 * beam) * exp(-cloudSq(d / w)) * vec3(1.0, 0.58, 0.60);
    c = exp(-a * 0.20) * (c + 4.5 * knot * vec3(1.0, 0.70, 0.68) + 0.16 * wake * vec3(1.0, 0.40, 0.52));
    c += 5.0 * exp(-a / 0.4 - cloudSq(d / w)) * vec3(1.0, 0.88, 0.84);
    return c * smoothstep(0.04, 0.16, a) * (1.0 - smoothstep(6.5, 10.0, a));
}

// ---- light ------------------------------------------------------------------

float shadeTap(int i, vec2 q, int side) {
    ivec2 tile = ivec2((i / 4) % 4, i / 16) * side;
    vec2 x = q * float(side) - 0.5, f = fract(x);
    ivec2 a = ivec2(floor(x)), b = a + 1;
    a.x = (a.x + side) % side; b.x = b.x % side;                  // round the axis
    a.y = clamp(a.y, 0, side - 1); b.y = clamp(b.y, 0, side - 1);
    int ch = i % 4;
    return mix(mix(texelFetch(uShade, tile + a, 0)[ch], texelFetch(uShade, tile + ivec2(b.x, a.y), 0)[ch], f.x),
               mix(texelFetch(uShade, tile + ivec2(a.x, b.y), 0)[ch], texelFetch(uShade, tile + b, 0)[ch], f.x), f.y);
}

/** Starlight that reaches `p`: straight, and a dim part that came round the dust. */
vec3 lightAt(vec3 p, float r, float t) {
    int side = textureSize(uShade, 0).x / 4;
    vec2 q = vec2(fract(atan(p.z, p.x) / TAU), shadeRow(p.y / r));
    float x = shadeIndex(r);
    int i = min(int(x), SHADE_N - 2);
    float tau = mix(shadeTap(i, q, side), shadeTap(i + 1, q, side), x - float(i));
    vec3 through = exp(-KAPPA * tau) + 0.16 * exp(-KAPPA * tau * 0.22);
    return uStar * flareAt(r, t) * vec3(1.0, 0.94, 0.94) * through / pow(r * r + 0.02, 0.5 * uFade);
}

/** Stars behind. Each has a fixed size; a coarser pixel spreads its light. */
vec3 starsAt(vec2 uv) {
    vec3 c = vec3(0.0);
    for (int l = 0; l < 3; ++l) {
        float g = l == 0 ? 60.0 : l == 1 ? 24.0 : 7.0, w = l == 0 ? 0.00075 : l == 1 ? 0.0010 : 0.0015;
        vec2 x = uv * g + 17.3 * float(l), id = floor(x);
        vec4 z = vec4(hash22(id + float(l) * 91.0), hash22(id + float(l) * 53.0 + 400.0));
        float wide = max(w, 0.75 * pxSize()), d = length(fract(x) - (0.1 + 0.8 * z.xy)) / g;
        float b = l == 2 ? 4.0 * z.z * z.z * step(0.55, z.w) : (l == 0 ? 0.9 : 2.2) * pow(z.z, 7.0) * step(0.3, z.w);
        float halo = l == 2 ? 0.09 * cloudSq(w / (d + w)) : 0.0;
        c += b * (cloudSq(w / wide) * exp(-cloudSq(d / wide)) + halo) * mix(vec3(1.0, 0.80, 0.62), vec3(0.72, 0.85, 1.0), fract(z.w * 7.0));
    }
    return c;
}

// ---- the picture ------------------------------------------------------------

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = rot2(radians(uRoll)) * artCoord(fragCoord);
    float t = uTime, tilt = radians(uTilt), turn = radians(uTurn + uSpin * t);
    vec3 eye = uDist * vec3(-sin(tilt) * sin(turn), cos(tilt), sin(tilt) * cos(turn));
    vec3 ro, rd;
    rmCamera(uv, eye, vec3(0.0), vec3(0.0, 1.0, 0.0), uFov, ro, rd);

    // A jet is thinner than a step, so it is added whole where the ray passes the axis.
    float across = max(1.0 - rd.y * rd.y, 1.0e-3);
    float sJet = (ro.y * rd.y - dot(ro, rd)) / across;
    vec3 pJet = ro + rd * sJet;
    vec3 jet = uJet * jetAt(dot(pJet, vec3(-rd.z, 0.0, rd.x)) / sqrt(across), pJet.y, t, across) / sqrt(across);
    bool passed = false;
    float sStar = -dot(ro, rd), off = length(ro + rd * sStar);
    vec3 star = flareAt(0.0, t) * vec3(1.0, 0.86, 0.66) * (40.0 * exp(-cloudSq(off / 0.035)) + 0.6 * exp(-off / 0.10));
    bool met = false;

    vec3 L = vec3(0.0), T = vec3(1.0);
    vec2 span = volSphereSpan(ro, rd, vec3(0.0), CLOUD_R);
    bool fine = uQuality > 0;
    float pace = fine ? 1.0 : 1.25;
    // Ordered jitter (Jimenez, 2014): one sample shows a fine weave, not speckle, and it
    // moves from frame to frame, so that in motion the eye averages it away.
    float j = fract(52.9829189 * fract(dot(paPixel, vec2(0.06711056, 0.00583715))) + 0.618034 * float(paSample) + 0.381966 * float(uFrame % 1000));

    float s = max(span.x, 0.0);
    for (int i = 0; i < 260; ++i) {
        if (s >= span.y || T.r < 0.004) break;
        vec3 p = ro + rd * s;
        float h = pace * min(0.012 + 0.055 * length(p), 0.02 + 0.35 * (abs(p.y) + max(length(p.xz) - 1.1, 0.0)));
        p += rd * h * j;
        j = fract(j + 0.618034);
        if (!passed && s + h > sJet) { L += T * jet; passed = true; }
        if (!met && s + h > sStar) { L += T * star; met = true; }
        s += h;

        Cloud c = cloudAt(p, t, fine);
        float env = uDust * c.env, disc = uDisc * c.disc, ext = env + disc;
        if (ext < 1.0e-4) continue;
        float r = max(length(p), 0.02), big = disc / ext;
        float phase = 0.35 + 0.65 * TAU * 2.0 * volPhaseHg(dot(p, rd) / r, 0.45);
        // Grains in the disc have grown: they scatter grey, every way alike, and the inner ones glow.
        vec3 albedo = mix(phase * vec3(0.50, 0.66, 0.84), vec3(0.40, 0.33, 0.22), big);
        vec3 source = 0.08 * albedo * lightAt(p, r, t) + vec3(0.0010, 0.0014, 0.0022);
        source += big * 1.6 * vec3(1.0, 0.66, 0.30) * exp(-length(p.xz) / 0.13);
        vec3 pass = exp(-KAPPA * ext * h);
        L += T * (1.0 - pass) * source;
        T *= pass;
    }
    if (!passed) L += T * jet;
    fragColor = vec4(L + T * uSky * starsAt(uv), 1.0);
}
