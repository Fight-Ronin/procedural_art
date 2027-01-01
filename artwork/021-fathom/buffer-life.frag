// 021 Fathom: where everything alive or rising is now, from the eye. One table:
// texels 0.. fish (place, length), 96.. the same fish (heading, tail's phase),
// 192.. bubbles (place, radius).
#include "core/math.glsl"

uniform float uDepth; // @param 1.5 .. 9 = 4.6 "depth (m)"

/** Distance swum, in radians of the loop: they sprint and glide. */
float swum(float t, float pace) { return pace * (t - 0.75 * cos(0.83 * t) - 0.15 * cos(2.1 * t + 1.0)); }

/** One bump in every turn, about w of it wide. */
float now(float turn, float w) { return exp(-pow((fract(turn) - 0.5) / w, 2.0)); }

/** The way a school goes: a wide loop through the window. The second runs higher, and against the first. */
vec3 way(float a, bool second) {
    return second
        ? vec3(-0.1 + 1.8 * cos(-a + 2.0), 0.95 + 1.3 * sin(-a + 2.0) + 0.4 * sin(0.6 * a), 3.0 + 0.3 * sin(0.7 * a))
        : vec3(1.15 * cos(a) + 0.35 * sin(0.62 * a + 1.0), 0.65 + 0.9 * sin(a + 0.35) + 0.25 * cos(0.8 * a), 2.0 + 0.4 * sin(0.53 * a));
}

const int FIRST = 34;

vec3 fishAt(int i, float t) {
    bool second = i >= FIRST;
    vec3 r = hash33(vec3(float(i), 21.0, float(uSeed))), q = hash33(vec3(float(i), 22.0, float(uSeed)));
    // Each follows the same way a little after the one ahead, and now and then darts forward.
    float late = 3.2 * q.y * q.y - 0.75 * now(t / (6.0 + 5.0 * q.x) + q.z, 0.05);
    vec3 off = (r - 0.5) * (second ? vec3(1.3, 1.3, 0.5) : vec3(1.25, 1.25, 0.8));
    // The school breathes; every so often something startles it, and it bursts and closes again.
    off *= 0.92 + 0.22 * sin(0.9 * t + 3.0 * q.y) + 0.95 * now((t - 0.25 * q.x) / (second ? 17.0 : 13.0) + (second ? 0.2 : 0.55), 0.055);
    off += 0.06 * sin(vec3(1.5, 1.3, 1.1) * t * (0.8 + 0.4 * q.x) + TAU * q);
    return way(swum(t - late, second ? 0.36 : 0.31), second) + off;
}

void mainImage(out vec4 o, in vec2 p) {
    int me = int(p.x) + 16 * int(p.y);
    float seed = float(uSeed);
    if (me < 192) {
        int i = me % 96;
        float t = uTime + 11.0;
        bool second = i >= FIRST;
        vec3 a = fishAt(i, t), v = fishAt(i, t + 0.04) - fishAt(i, t - 0.04);
        float k = hash21(vec2(float(i), 23.0 + seed)), size = second ? mix(0.11, 0.17, k) : mix(0.18, 0.30, k);
        v.z *= 0.6;
        o = me < 96 ? vec4(a, size) : vec4(normalize(v), TAU * (k * 7.0 + 7.5 * swum(t, 0.31) * (second ? 1.4 : 1.0) + 0.7 * t));
        return;
    }
    int i = me - 192;
    vec3 r = hash33(vec3(float(i), 3.0, seed)), r2 = hash33(vec3(float(i), 9.0, seed));
    // Two loose strings of bubbles, and strays.
    float who = float(i % 5);
    vec2 at = who < 2.0 ? vec2(-0.95, 0.5) + 0.22 * (r.xy - 0.5)
            : who < 3.0 ? vec2(1.25, 1.7) + 0.35 * (r.xy - 0.5) : 4.2 * (r.xy - 0.5) + vec2(0.0, 0.8);
    float size = mix(0.008, 0.034, r2.x * r2.x * r2.x), up = 0.34 + 4.0 * size;
    float z = mix(0.35, uDepth, fract(r.z + uTime * up / uDepth));
    at += 0.04 * vec2(sin(z * 7.0 + TAU * r2.y), cos(z * 6.1 + TAU * r2.z)) + 0.05 * z * (r2.yz - 0.5);
    o = vec4(at, z, size);
}
