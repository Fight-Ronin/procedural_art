// 021 Fathom: how thick the cloud is, over a flat plane. It does not know the hour.
#include "noise/fbm.glsl"

uniform float uCloud; // @param 0 .. 1 = 0.46 "cloud"

void mainImage(out vec4 o, in vec2 p) {
    vec2 q = (p / uFullRes - 0.5) * 16.0;
    int s = uSeed;
    vec2 w = vec2(nzFbm21s(q * 0.16, 4, 2.0, 0.45, s + 3), nzFbm21s(q * 0.16 + 31.0, 4, 2.0, 0.45, s + 4)) * 1.9
           + vec2(nzFbm21s(q * 1.3, 4, 2.0, 0.5, s + 5), nzFbm21s(q * 1.3 + 17.0, 4, 2.0, 0.5, s + 6)) * 0.12;
    // Wisps: noise stretched one way, then folded by both scales of w.
    vec2 r = mat2(0.878, -0.479, 0.479, 0.878) * q;
    float big = nzFbm21s(q * 0.17 + 5.0, 5, 2.0, 0.55, s) * 3.6;
    float f1 = nzFbm21s(r * vec2(0.13, 0.55) + w, 7, 2.0, 0.72, s + 2) * 2.7;
    float f2 = nzFbm21s(r * vec2(1.2, 2.9) + w * 2.0, 6, 2.0, 0.8, s + 7) * 2.4;
    float d = max(0.75 * big + 0.65 * f1 + 0.22 * f2 + (uCloud - 0.5) * 3.0, 0.0);
    o = vec4(1.0 - exp(-0.8 * pow(d, 1.3)), 0.0, 0.0, 0.0);
}
