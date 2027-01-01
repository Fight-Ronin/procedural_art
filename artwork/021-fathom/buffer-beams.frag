// 021 Fathom: light shafts, summed along every direction from the eye.
uniform sampler2D uSea;    // @buffer sea
uniform sampler2D uShafts; // @buffer shafts

uniform float uHour;     // @param 6 .. 18.2 = 15 step 0.05 "time of day"
uniform float uMurk;     // @param 0 .. 2 = 0.58 "absorption"
uniform float uHaze;     // @param 0 .. 2.5 = 0.5 "haze"
uniform float uShaft;    // @param 0 .. 3 = 1.3 "light shafts"
#include "./water.glsl"

uniform float uDepth;    // @param 1.5 .. 9 = 4.6 "depth (m)"

const float TILE = 24.0;

/** One level of the shaft map at x, wrapped inside its own tile. */
float level(int k, vec2 x) {
    int n = textureSize(uShafts, 0).x / 4;
    vec2 p = x / TILE * float(n) - 0.5, f = fract(p);
    ivec2 at = ivec2(k % 4, k / 4) * n, a = ivec2(floor(p)) & (n - 1), b = (a + 1) & (n - 1);
    return mix(mix(texelFetch(uShafts, at + a, 0).x, texelFetch(uShafts, at + ivec2(b.x, a.y), 0).x, f.x),
               mix(texelFetch(uShafts, at + ivec2(a.x, b.y), 0).x, texelFetch(uShafts, at + b, 0).x, f.x), f.y);
}

/** Sunlight at p, of 1 under flat water. */
float shaftAt(vec3 p, vec2 lean) {
    float D = clamp(-p.z, 0.5, 15.4) - 0.5;
    int k = int(D);
    vec2 x = p.xy + lean * p.z;
    return mix(level(k, x), level(k + 1, x), fract(D));
}

void mainImage(out vec4 o, in vec2 p) {
    vec2 q = p / uFullRes * 2.0 - 1.0;
    float r = length(q), th = r * BEAM_REACH;
    o = vec4(0.0);
    if (r > 1.02 || uShaft <= 0.0) return;
    vec3 d = vec3(q / max(r, 1.0e-6) * sin(th), cos(th)), eye = vec3(0.0, 0.0, -uDepth);
    vec3 sun = sunAt(uHour), into = sunInWater(sun);
    vec3 scatter = waterScatter(sun), ext = waterAbsorb(sun) + scatter;

    // As far as the surface, or until the water has closed in.
    float path = 22.0;
    if (d.z > 0.02) {
        float t = uDepth / d.z;
        for (int k = 0; k < 4; ++k) t = mix(t, (uDepth + paBilinear(uSea, (eye.xy + d.xy * t) / TILE).x) / d.z, 0.7);
        path = min(t, path);
    }
    const int N = 56;
    float ds = path / float(N);
    vec3 sum = vec3(0.0);
    for (int k = 0; k < N; ++k) {
        float w = (float(k) + 0.5) * ds;
        vec3 at = eye + d * w;
        // Set by hand: the exponent, which parts the shafts a little further than one scattering does.
        sum += exp(-ext * (w + max(-at.z, 0.0) / -into.z)) * pow(shaftAt(at, into.xy / -into.z), 1.6);
    }
    o = vec4(sum * ds * sunlight(sun) * scatter * beamGain(d, into, sun), 1.0);
}
