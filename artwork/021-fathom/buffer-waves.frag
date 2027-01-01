// 021 Fathom: the table of waves. One texel each: wavevector, amplitude, phase.
#include "core/math.glsl"

uniform float uSwell;  // @param 0 .. 0.36 = 0.20 "swell (rms height, m)"
uniform float uLong;   // @param 3 .. 12 = 7 "longest waves (m)"
uniform float uRipple; // @param 0.15 .. 1.2 = 0.30 "shortest waves (m)"
uniform float uRate;   // @param 0 .. 1.5 = 0.8 "speed of the water"

const float L = 24.0;
const int N = 88;

/** Wavevector on the lattice that tiles L, and the variance it carries. */
vec3 wave(int i) {
    vec3 r = hash23(vec2(float(i), float(uSeed) + 0.5));
    float lo = TAU / (1.9 * uLong), hi = TAU / (0.75 * uRipple);
    float k = lo * pow(hi / lo, (float(i) + r.x) / float(N));
    // The wind sends most of them its way, and a tenth anywhere.
    float a = r.y < 0.8 ? 0.9 + asin(clamp(r.z * 2.0 - 1.0, -0.94, 0.94)) : TAU * fract(r.y * 97.0);
    vec2 q = round(k * L / TAU * vec2(cos(a), sin(a)));
    if (q == vec2(0.0)) q = vec2(1.0, 0.0);
    vec2 K = TAU / L * q;
    float n = length(K), kp = TAU / uLong;
    return vec3(K, exp(-1.25 * kp * kp / (n * n)) * pow(n, -2.2) * exp(-(n * n) * (uRipple * uRipple) / (TAU * TAU)));
}

void mainImage(out vec4 o, in vec2 p) {
    int me = int(p.x) + 16 * int(p.y);
    o = vec4(0.0);
    if (me >= N) return;
    float all = 0.0;
    for (int i = 0; i < N; ++i) all += wave(i).z;
    vec3 w = wave(me);
    // omega^2 = g k, deep water
    float omega = sqrt(9.81 * length(w.xy));
    float at = hash21(vec2(float(me), float(uSeed) + 7.5)) - fract(omega * uRate / TAU * uTime);
    o = vec4(w.xy, uSwell * sqrt(2.0 * w.z / all), TAU * at);
}
