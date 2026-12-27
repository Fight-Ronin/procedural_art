// 016 — Remnant · look, 2 of 4: the neighbourhood's log density
//
// A Gaussian of 0.037 of the frame: wider than a filament, narrower than an
// arm. rnEmission reads density relative to it.

#include "./look.glsl"

uniform sampler2D uMean;   // @buffer mean "block means"
uniform sampler2D uTrend;  // @buffer trend "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 a = ivec2(fragCoord), n = textureSize(uMean, 0);
    if (!rnLookDue()) { fragColor = texelFetch(uTrend, a, 0); return; }
    ivec2 at = ivec2(paUv(fragCoord) * vec2(n));
    float sg = 0.037 * float(min(n.x, n.y)) / 2.0;       // in taps, every second texel
    vec2 o = vec2(0.0);
    for (int y = -14; y <= 14; ++y)
        for (int x = -14; x <= 14; ++x) {
            float w = exp(-0.5 * float(x * x + y * y) / (sg * sg));
            o += w * vec2(texelFetch(uMean, clamp(at + 2 * ivec2(x, y), ivec2(0), n - 1), 0).r, 1.0);
        }
    fragColor = vec4(o.x / o.y, 0.0, 0.0, 1.0);
}
