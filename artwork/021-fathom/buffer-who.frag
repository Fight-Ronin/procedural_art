// 021 Fathom: who might be in the way, by direction. See who.glsl.
uniform sampler2D uLife; // @buffer life
#include "./beam.glsl"
#include "./who.glsl"

uniform int uBubbles;  // @param 0 .. 64 = 60 step 1 "bubbles"
uniform int uFish;     // @param 0 .. 96 = 64 step 1 "fish"

void mainImage(out vec4 o, in vec2 p) {
    ivec2 at = ivec2(p), tile = at / WHO_N;
    vec3 d = beamDir((vec2(at % WHO_N) + 0.5) / float(WHO_N));
    // Half a cell across its corners: the disc stretches directions, and never squeezes them.
    float cell = 1.45 * BEAM_REACH / float(WHO_N);
    o = vec4(0.0);
    for (int c = 0; c < 4; ++c) {
        int k = 4 * (tile.x + 2 * tile.y) + c;
        bool bubble = k >= WHO_BUBBLE;
        int first = (bubble ? k - WHO_BUBBLE : k) * WHO_BITS, count = bubble ? uBubbles : uFish;
        uint mask = 0u;
        for (int b = 0; b < WHO_BITS && first + b < count; ++b) {
            int i = first + b + (bubble ? 192 : 0);
            vec4 s = texelFetch(uLife, ivec2(i % 16, i / 16), 0);
            float far = length(s.xyz), r = (bubble ? 1.0 : 0.56) * s.w;
            float apart = acos(clamp(dot(d, s.xyz) / max(far, 1.0e-6), -1.0, 1.0));
            if (r >= far || apart < asin(r / far) + cell) mask |= 1u << b;
        }
        o[c] = float(mask);
    }
}
