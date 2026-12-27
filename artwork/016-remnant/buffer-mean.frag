// 016 — Remnant · look, 1 of 4: log density, averaged over blocks
//
// Four cells a side. The trend is built from it, and the image draws the dark
// medium from it: at full detail the wisps out there were sharp enough to
// compete with the shell. O(N^2) once a frame.

#include "./solver.glsl"
#include "./look.glsl"

uniform sampler2D uGas;   // @buffer gas "conserved state"
uniform sampler2D uMean;  // @buffer mean "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (!rnLookDue()) { fragColor = texelFetch(uMean, ivec2(fragCoord), 0); return; }
    ivec2 lo, hi;
    rnBlock(ivec2(fragCoord), textureSize(uGas, 0), lo, hi);
    float s = 0.0;
    for (int y = lo.y; y < hi.y; ++y)
        for (int x = lo.x; x < hi.x; ++x)
            s += log(max(texelFetch(uGas, ivec2(x, y), 0).x, RN_FLOOR.x));
    fragColor = vec4(s / float((hi.x - lo.x) * (hi.y - lo.y)), 0.0, 0.0, 1.0);
}
