// 021 Fathom: the sea from below. Notes in meta.json.
uniform sampler2D uWaves;  // @buffer waves
uniform sampler2D uSea;    // @buffer sea
uniform sampler2D uSky;    // @buffer sky
uniform sampler2D uBeams;  // @buffer beams
uniform sampler2D uLife;   // @buffer life
uniform sampler2D uSlope;  // @buffer slope
uniform sampler2D uWho;    // @buffer who
#include "./sea.glsl"

uniform float uHour;     // @param 6 .. 18.2 = 15 step 0.05 "time of day"
uniform float uMurk;     // @param 0 .. 2 = 0.58 "absorption"
uniform float uHaze;     // @param 0 .. 2.5 = 0.5 "haze"
uniform float uShaft;    // @param 0 .. 3 = 1.3 "light shafts"
#include "./water.glsl"
#include "./fish.glsl"
#include "./who.glsl"
#include "./cubic.glsl"

uniform float uSwell;    // @param 0 .. 0.36 = 0.20 "swell (rms height, m)"
uniform float uDepth;    // @param 1.5 .. 9 = 4.6 "depth (m)"
uniform float uFov;      // @param 80 .. 160 = 116 "field of view (degrees)"
uniform vec2  uTilt;     // @param -0.8 .. 0.8 = 0,0.30 "tilt from straight up"
uniform float uAmbient;  // @param 0 .. 2 = 0.42 "light in the deep"
uniform float uSpread;   // @param 0 .. 6 = 2.5 "dispersion (water is 1)"
uniform float uFalloff; // @param 0 .. 1 = 0.5 "lens falloff"

const float SUN_WIDTH = 0.016;

vec4 seaMap(vec2 x) { return paBilinear(uSea, x / SEA_L); }

vec3 skyAt(vec3 d, vec3 sun, vec3 light) {
    float r = acos(min(d.z, 1.0)) / HALF_PI;
    vec4 s = paBilinear(uSky, safeNorm(d.xy) * min(r, 0.998) * 0.5 + 0.5);
    float a = acos(min(dot(d, sun), 1.0));
    return s.rgb + light * 260.0 * s.a * (exp(-sq(a / SUN_WIDTH)) + 0.004 * exp(-a / 0.09));
}

vec4 lifeAt(int i) { return texelFetch(uLife, ivec2(i % 16, i / 16), 0); }

/** Channel k of the mask of those a ray from the eye along d might meet. */
uint whoAt(vec3 d, int k) {
    ivec2 at = ivec2(beamUv(d) * float(WHO_N)) + WHO_N * ivec2((k >> 2) & 1, k >> 3);
    return uint(texelFetch(uWho, at, 0)[k & 3]);
}

/** A ball of air in the way turns the ray, twice, or mirrors it: near the rim it always does. */
void bubbles(inout vec3 o, inout vec3 d, inout float dim) {
    float best = BIG;
    vec4 hit = vec4(0.0);
    for (int c = WHO_BUBBLE; c < 15; ++c) for (uint mask = whoAt(d, c); mask != 0u;) {
        vec4 k = lifeAt(192 + (c - WHO_BUBBLE) * WHO_BITS + whoNext(mask));
        float b = dot(k.xyz, d), q = dot(k.xyz, k.xyz) - b * b;
        if (b > 0.0 && b < best && q < k.w * k.w) { best = b; hit = k; }
    }
    if (best == BIG) return;
    float t = best - sqrt(max(hit.w * hit.w - dot(hit.xyz, hit.xyz) + best * best, 0.0));
    vec3 n = (d * t - hit.xyz) / hit.w, e;
    float eta = 1.336, F = optFresnelDielectric(dot(-d, n), eta);
    o += d * t;
    if (!optRefract(d, n, eta, e)) { d = e; dim = 0.92; return; }
    float chord = -2.0 * dot(e, n) * hit.w;
    vec3 m = -(n * hit.w + e * chord) / hit.w, x;
    o += e * chord;
    optRefract(e, m, 1.0 / eta, x);
    d = x;
    dim = (1.0 - F) * (1.0 - F);
}

/** Light reaching a fish from direction m: the water there, and past it the sky through still water. */
vec3 around(vec3 m, vec3 sun, vec3 light, vec3 ext, vec3 deep) {
    vec3 c = paBilinear(uBeams, beamUv(m)).rgb + deep * (1.1 + 0.9 * m.z), x;
    float open = smoothstep(0.15, 0.95, m.z);   // soft: no scale is a perfect mirror
    m = normalize(vec3(safeNorm(m.xy) * min(length(m.xy), 0.68), max(m.z, 0.74)));   // kept inside the window
    if (open > 0.0 && optRefract(m, vec3(0.0, 0.0, -1.0), WATER_IOR, x)) c += open * min(skyAt(x, sun, light), vec3(5.0)) * 1.25 * exp(-ext * 1.3 * uDepth);
    return c;
}

/** The nearest fish along d from the eye: distance, or BIG; its colour, and how much it hides. */
float fish(vec3 d, vec3 sun, vec3 light, vec3 ext, vec3 deep, out vec4 col) {
    float best = BIG, trunk, size;
    int who = -1;
    vec3 q;
    mat3 M;
    col = vec4(0.0);
    for (int c = 0; c < WHO_BUBBLE; ++c) for (uint mask = whoAt(d, c); mask != 0u;) {
        int i = c * WHO_BITS + whoNext(mask);
        vec4 at = lifeAt(i);
        float b = dot(at.xyz, d), c2 = dot(at.xyz, at.xyz) - b * b, r = 0.56 * at.w;
        if (b < 0.0 || b - r > best || c2 > r * r) continue;
        vec4 go = lifeAt(96 + i);
        vec3 x = go.xyz, y = normalize(cross(vec3(0.0, 0.0, 1.0), x)), z = cross(x, y);
        // They lean into the turn, and show a flank.
        float roll = 0.52 + 0.30 * sin(go.w * 0.21 + float(i));
        vec3 lean = y * cos(roll) + z * sin(roll);
        z = z * cos(roll) - y * sin(roll);
        y = lean;
        mat3 frame = mat3(x, y, z);           // fish to world
        vec3 o = -at.xyz * frame / at.w, e = d * frame, place;
        float t = (b - r) / at.w, end = (b + r) / at.w, h = 1.0, body = 1.0;
        for (int k = 0; k < 44 && t < end; ++k) {
            place = fishStraight(o + e * t, go.w);
            body = fishTrunk(place);
            h = min(body, fishFins(place));
            if (h < 0.0012) break;
            t += max(h, 0.0025);
        }
        if (h >= 0.0012 || t * at.w > best) continue;
        best = t * at.w;
        who = i; q = place; trunk = body; M = frame; size = at.w;
    }
    if (who < 0) return BIG;
    float t = best / size;

    vec4 here;
    if (trunk > 0.004) {
        // A fin: a few rays in a clear skin, lit from behind.
        bool tail = q.x > 0.8;
        float along = tail ? abs(q.z) / (q.x - 0.74) : q.z < 0.0 && abs(q.y) > 0.02 ? abs(q.y) / (q.x - 0.24) : q.x + 0.5 * abs(q.z);
        float rays = 0.5 + 0.5 * sin(along * (tail ? 62.0 : 190.0));
        here = vec4(around(d, sun, light, ext, deep) * vec3(0.22, 0.34, 0.37) * (abs(q.y) > 0.02 && !tail ? 0.45 : 1.0), (tail ? 0.52 : 0.40) + 0.34 * rays);
    } else {
        vec2 g = vec2(0.004, 0.0);
        vec3 n = vec3(fishTrunk(q + g.xyy), fishTrunk(q + g.yxy), fishTrunk(q + g.yyx)) - fishTrunk(q);
        n = normalize(n + 1.0e-6) * vec3(-1.0, 1.0, 1.0);          // s runs against x
        FishSkin k = fishSkin(q, n, 2.0 * t * pxSize(), hash21(vec2(float(who), 31.0)));
        vec3 N = M * n, P = M * k.plate;
        P = normalize(P - d * max(dot(P, d) + 0.12, 0.0));   // none is seen from behind
        vec3 m = reflect(d, P), mirror = around(m, sun, light, ext, deep);
        vec3 above = around(vec3(0.0, 0.0, 1.0), sun, light, ext, deep), below = 0.5 * deep + 0.05 * above;
        vec3 soft = mix(below, above, sq(0.5 + 0.5 * N.z));         // light from all round on a dull skin
        // Set by hand: duller than a live fish, which would match the water and vanish;
        // and the flash when a scale finds the sun.
        vec3 silver = mirror * k.silver * vec3(0.50, 0.70, 0.70) * mix(0.50, 1.0, dayAt(sun)) + 0.05 * soft
            + light * k.silver * 1.6 * pow(sat(dot(m, -sunInWater(sun))), 40.0);
        vec3 pigment = soft * vec3(0.035, 0.11, 0.13) + 0.05 * mirror * vec3(0.6, 1.0, 1.0);
        // The outline is skin and slime, which the light comes through.
        float edge = sat(-dot(N, d) / 0.34);
        here = vec4(mix(silver, pigment, k.dark), mix(0.45, 1.0, edge));
    }
    // Water between: its share of the shafts, and a fading into the light around.
    vec3 veil = exp(-(ext * 1.6 + 0.045) * best);
    col = vec4(here.rgb * veil + (1.0 - veil.b) * 0.6 * around(d, sun, light, ext, deep)
        + paBilinear(uBeams, beamUv(d)).rgb * sat(best * max(d.z, 0.05) / uDepth), here.a);
    return best;
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 q = artCoord(fragCoord) * 2.0;
    vec3 fw = normalize(vec3(sin(uTilt.x), sin(uTilt.y), cos(uTilt.x) * cos(uTilt.y)));
    vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), fw)), up = cross(fw, rt);
    float r = length(q), th = 2.0 * atan(r * tan(radians(uFov) * 0.25));
    vec3 d = fw * cos(th) + (rt * q.x + up * q.y) / max(r, 1.0e-6) * sin(th);
    vec3 o = vec3(0.0, 0.0, -uDepth);

    vec3 sun = sunAt(uHour), light = sunlight(sun), into = sunInWater(sun);
    vec3 scatter = waterScatter(sun), ext = waterAbsorb(sun) + scatter;
    vec3 deep = vec3(0.02, 0.13, 0.36) * uAmbient * mix(0.60, 1.0, dayAt(sun));
    vec3 ior = WATER_IOR + vec3(-0.0045, 0.0, 0.0055) * uSpread;

    // A wide lens gathers less towards its edge.
    float open = iris(sun) * mix(1.0, pow(cos(min(0.62 * r, 1.2)), 3.0), uFalloff);

    vec3 col = vec3(0.0), T = vec3(1.0);
    float dim = 1.0;
    // The shafts depend on the direction alone, and are summed along it beforehand.
    vec3 beams = paBilinear(uBeams, beamUv(d)).rgb;
    vec4 near = vec4(0.0);
    if (fish(d, sun, light, ext, deep, near) < BIG && near.a >= 0.999) {
        fragColor = vec4(near.rgb * open, 1.0);
        return;
    }
    col += beams;
    bubbles(o, d, dim);
    T *= dim;

    float top = 3.6 * uSwell + 0.01, far = 60.0;
    int bounces = uQuality > 0 ? 4 : 3, march = uQuality > 0 ? 64 : 34;
    for (int n = 0; n < bounces; ++n) {
        // Below the lowest trough there is nothing to meet.
        float t = d.z > 1.0e-3 ? max((-top - o.z) / d.z, 0.0) : 0.0, last = t, gap = 0.0, before = 0.0;
        float end = d.z > 1.0e-3 ? min(far, (top - o.z) / d.z + 0.3) : (o.z > -top ? min(far, (-top - o.z) / min(d.z, -1.0e-3)) : 0.0);
        // How fast a ray can close on the sea, whose slope passes this in one place of a
        // thousand. One that only draws away is done.
        float closing = d.z + (0.1 + 6.0 * uSwell) * length(d.xy);
        if (closing <= 0.0) end = 0.0;
        bool hit = false;
        if (n > 0) t += 0.03;
        for (int k = 0; k < march && t < end; ++k) {
            vec3 p = o + d * t;
            gap = seaMap(p.xy).x - p.z;
            if (gap <= 0.0) { hit = true; break; }
            last = t;
            before = gap;
            t += max(gap / closing, 0.02 + 0.006 * t);
        }
        Sea s;
        if (hit) {
            // Where the two gaps would meet zero, twice.
            for (int k = 0; k < 2; ++k) {
                float m = mix(last, t, clamp(before / max(before - gap, 1.0e-6), 0.02, 0.98));
                vec3 p = o + d * m;
                float g = seaMap(p.xy).x - p.z;
                if (g > 0.0) { last = m; before = g; } else { t = m; gap = g; }
            }
            t = mix(last, t, clamp(before / max(before - gap, 1.0e-6), 0.0, 1.0));
            if (uQuality == 0) {
                vec3 p = o + d * t, m = cubicAt(uSlope, ivec2(0), textureSize(uSlope, 0).x, p.xy / SEA_L).xyz;
                s.grad = m.xy;
                t += clamp((m.z - p.z) / (d.z - dot(m.xy, d.xy) + 1.0e-3), -0.05, 0.05);
            }
            // At rest the waves themselves, not a map: no zoom finds its grid.
            else for (int k = 0; k < 2; ++k) {
                vec3 p = o + d * t;
                vec2 u = p.xy + seaMap(p.xy).yz;
                s = seaAt(u);
                s.grad = inverse(s.jac) * s.grad;
                float h = s.h + dot(s.grad, p.xy - u - s.move);
                t += clamp((h - p.z) / (d.z - dot(s.grad, d.xy) + 1.0e-3), -0.05, 0.05);
            }
        }
        float path = hit ? t : far;

        // Daylight scattered in the water, in closed form: it falls off with depth.
        const float KD = 0.055;
        vec3 e = ext + KD * -d.z;
        col += T * deep * scatter * 1.6 * exp(KD * o.z) * (1.0 - exp(-e * path)) / e;
        // Sunlight scattered once. After a mirror the shafts are too faint to tell apart.
        if (n > 0) {
            vec3 g = ext * (1.0 - d.z / -into.z);
            g = mix(g, vec3(1.0e-4), lessThan(abs(g), vec3(1.0e-4)));
            col += T * light * scatter * beamGain(d, into, sun) * exp(ext * min(o.z, 0.0) / -into.z) * (1.0 - exp(-g * min(path, 22.0))) / g;
        }
        T *= exp(-ext * path);
        if (!hit) break;

        vec3 p = o + d * t, m = normalize(vec3(s.grad, -1.0));
        float ci = -dot(d, m);
        if (ci < 1.0e-3) break;
        // Each colour leaves in its own direction; what is mirrored stays together.
        vec3 F;
        for (int c = 0; c < 3; ++c) {
            F[c] = optFresnelDielectric(ci, ior[c]);
            vec3 x;
            if (F[c] < 1.0 && optRefract(d, m, ior[c], x)) {
                x.z = abs(x.z);
                col[c] += T[c] * (1.0 - F[c]) * skyAt(normalize(x), sun, light)[c];
            }
        }
        T *= F;
        if (max(T.r, max(T.g, T.b)) < 0.03) break;
        o = p + m * 0.003;
        d = reflect(d, m);
    }
    fragColor = vec4(mix(min(col, vec3(40.0)), near.rgb, near.a) * open, 1.0);
}
