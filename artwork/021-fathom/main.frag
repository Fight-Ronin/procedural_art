// 021 Fathom: the sea from below. Notes in meta.json.
uniform sampler2D uWaves;  // @buffer waves
uniform sampler2D uSea;    // @buffer sea
uniform sampler2D uSky;    // @buffer sky
uniform sampler2D uBeams;  // @buffer beams
uniform sampler2D uLife;   // @buffer life
#include "./sea.glsl"

uniform float uHour;     // @param 6 .. 18.2 = 15 step 0.05 "time of day"
uniform float uMurk;     // @param 0 .. 2 = 0.7 "absorption"
uniform float uHaze;     // @param 0 .. 2.5 = 0.5 "haze"
uniform float uShaft;    // @param 0 .. 3 = 1.3 "light shafts"
#include "./water.glsl"
#include "./fish.glsl"

uniform float uSwell;    // @param 0 .. 0.36 = 0.20 "swell (rms height, m)"
uniform float uDepth;    // @param 1.5 .. 9 = 4.6 "depth (m)"
uniform float uFov;      // @param 80 .. 160 = 116 "field of view (degrees)"
uniform vec2  uTilt;     // @param -0.8 .. 0.8 = 0,0.30 "tilt from straight up"
uniform float uAmbient;  // @param 0 .. 2 = 0.3 "light in the deep"
uniform float uSpread;   // @param 0 .. 6 = 1 "dispersion (water is 1)"
uniform int   uBubbles;  // @param 0 .. 64 = 60 step 1 "bubbles"
uniform int   uFish;     // @param 0 .. 96 = 64 step 1 "fish"

const float SUN_WIDTH = 0.016;

vec4 seaMap(vec2 x) { return paBilinear(uSea, x / SEA_L); }

vec3 skyAt(vec3 d, vec3 sun, vec3 light) {
    float r = acos(min(d.z, 1.0)) / HALF_PI;
    vec4 s = paBilinear(uSky, safeNorm(d.xy) * min(r, 0.998) * 0.5 + 0.5);
    float a = acos(min(dot(d, sun), 1.0));
    return s.rgb + light * 260.0 * s.a * (exp(-sq(a / SUN_WIDTH)) + 0.004 * exp(-a / 0.09));
}

vec4 lifeAt(int i) { return texelFetch(uLife, ivec2(i % 16, i / 16), 0); }

/** A ball of air in the way turns the ray, twice, or mirrors it: near the rim it always does. */
void bubbles(inout vec3 o, inout vec3 d, inout float dim) {
    float best = BIG;
    vec4 hit = vec4(0.0);
    for (int i = 0; i < uBubbles; ++i) {
        vec4 k = lifeAt(192 + i);
        vec3 c = k.xyz;
        float size = k.w;
        float b = dot(c, d), q = dot(c, c) - b * b;
        if (b > 0.0 && b < best && q < size * size) { best = b; hit = vec4(c, size); }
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

/**
 * The nearest fish along d from the eye: distance, or BIG. Lit from above through
 * the water, so from here it is mostly a shape against the light.
 */
float fish(vec3 d, vec3 into, vec3 light, vec3 glow, vec3 deep, out vec3 col) {
    float best = BIG;
    col = vec3(0.0);
    for (int i = 0; i < uFish; ++i) {
        vec4 at = lifeAt(i);
        float b = dot(at.xyz, d), q = dot(at.xyz, at.xyz) - b * b, r = 0.56 * at.w;
        if (b < 0.0 || b - r > best || q > r * r) continue;
        vec4 go = lifeAt(96 + i);
        vec3 x = go.xyz, y = normalize(cross(vec3(0.0, 0.0, 1.0), x)), z = cross(x, y);
        // They lean into the turn, and show a flank.
        float roll = 0.62 + 0.30 * sin(go.w * 0.21 + float(i));
        vec3 lean = y * cos(roll) + z * sin(roll);
        z = z * cos(roll) - y * sin(roll);
        y = lean;
        mat3 M = mat3(x, y, z);               // fish to world
        vec3 o = -at.xyz * M / at.w, e = d * M;
        float t = (b - r) / at.w, end = (b + r) / at.w, h = 1.0;
        for (int k = 0; k < 40 && t < end; ++k) {
            h = fishBody(o + e * t, go.w);
            if (h < 0.0015) break;
            t += max(h, 0.003);
        }
        if (h >= 0.0015 || t * at.w > best) continue;
        best = t * at.w;
        vec3 p = o + e * t;
        vec2 g = vec2(0.004, 0.0);
        vec3 n = M * normalize(vec3(fishBody(p + g.xyy, go.w), fishBody(p + g.yxy, go.w), fishBody(p + g.yyx, go.w)) - fishBody(p, go.w) + 1.0e-6);
        // A dark back; a silver flank, which is a mirror of the water around it; an eye.
        vec3 m = reflect(d, n), silver = mix(deep, glow, smoothstep(-0.5, 0.75, m.z));
        float s = 0.5 - p.x, belly = smoothstep(0.045, -0.015, p.z), facing = sq(dot(n, y));
        float scales = 0.88 + 0.12 * sin(150.0 * s + 90.0 * p.z) * sin(150.0 * s - 90.0 * p.z);
        col = mix(glow * vec3(0.05, 0.09, 0.10), silver * scales, mix(0.12, 0.85, belly * (0.35 + 0.65 * facing)));
        col *= mix(0.45, 1.0, smoothstep(0.9, 0.8, s));
        float eye = length(vec2(s - 0.085, p.z - 0.012));
        col = mix(col, glow * 0.75, smoothstep(0.024, 0.019, eye)) * smoothstep(0.010, 0.014, eye);
        col += light * (0.8 * pow(sat(dot(m, -into)), 30.0) * belly + 0.06 * sat(dot(n, -into)));
    }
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
    vec3 deep = vec3(0.02, 0.13, 0.36) * uAmbient * mix(0.35, 1.0, dayAt(sun));
    vec3 ior = WATER_IOR + vec3(-0.0045, 0.0, 0.0055) * uSpread;

    vec3 col = vec3(0.0), T = vec3(1.0);
    float dim = 1.0;
    // The shafts depend on the direction alone, and are summed along it beforehand.
    vec3 beams = paBilinear(uBeams, beamUv(d)).rgb;
    if (uFish > 0) {
        // What a fish mirrors is the sky, spread by the water.
        float day = dayAt(sun);
        vec3 glow = 0.6 * paBilinear(uSky, vec2(0.5)).rgb + mix(0.05, 0.42, day) * light * vec3(0.55, 0.9, 1.0), skin;
        float t = fish(d, into, light, mix(0.35, 1.0, day) * glow, 0.4 * deep, skin);
        if (t < BIG) {
            float near = sat(t * max(d.z, 0.05) / uDepth);
            fragColor = vec4((beams * near + skin * exp(-ext * (t + uDepth - t * d.z))
                + deep * scatter * 1.6 * t) * iris(sun), 1.0);
            return;
        }
    }
    col += beams;
    bubbles(o, d, dim);
    T *= dim;

    float top = 3.6 * uSwell + 0.01, far = 60.0;
    int bounces = uQuality > 0 ? 4 : 3, march = uQuality > 0 ? 64 : 34;
    for (int n = 0; n < bounces; ++n) {
        // Below the lowest trough there is nothing to meet.
        float t = d.z > 1.0e-3 ? max((-top - o.z) / d.z, 0.0) : 0.0, last = t, gap = 0.0;
        float end = d.z > 1.0e-3 ? min(far, (top - o.z) / d.z + 0.3) : (o.z > -top ? min(far, (-top - o.z) / min(d.z, -1.0e-3)) : 0.0);
        bool hit = false;
        if (n > 0) t += 0.03;
        for (int k = 0; k < march && t < end; ++k) {
            vec3 p = o + d * t;
            gap = seaMap(p.xy).x - p.z;
            if (gap <= 0.0) { hit = true; break; }
            last = t;
            t += max(gap * 0.62, 0.02 + 0.006 * t);
        }
        Sea s;
        if (hit) {
            for (int k = 0; k < 5; ++k) {
                float m = 0.5 * (last + t);
                vec3 p = o + d * m;
                if (seaMap(p.xy).x > p.z) last = m; else t = m;
            }
            // From here the waves themselves, not the map: no zoom finds its grid.
            t = 0.5 * (last + t);
            for (int k = 0; k <= min(uQuality, 1); ++k) {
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
    fragColor = vec4(min(col, vec3(40.0)) * iris(sun), 1.0);
}
