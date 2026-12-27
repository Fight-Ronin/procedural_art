// 016 — Remnant · look, 3 of 4: the remnant's emission, averaged over blocks
//
// O(N^2) once a frame. Clamped per cell, so one saturated knot does not light
// the whole neighbourhood.

#include "./solver.glsl"
#include "./look.glsl"

uniform sampler2D uGas;     // @buffer gas "conserved state"
uniform sampler2D uTracer;  // @buffer tracer "ejecta"
uniform sampler2D uTrend;   // @buffer trend "neighbourhood density"
uniform sampler2D uClock;   // @buffer clock "time"
uniform sampler2D uLight;   // @buffer light "previous"

uniform vec3 uShell;  // @color = #37dbee "shell"
uniform vec3 uHot;    // @color = #4262bc "hot gas"
uniform vec3 uGold;   // @color = #ffbc68 "dense ejecta"
uniform vec3 uEmber;  // @color = #cd6c34 "thin ejecta"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 a = ivec2(fragCoord);
    if (!rnLookDue()) { fragColor = texelFetch(uLight, a, 0); return; }
    RnLook k = RnLook(uShell, uHot, uGold, uEmber);
    float age = rnAge(texelFetch(uClock, ivec2(0), 0).g);
    float trend = texelFetch(uTrend, a, 0).r;
    ivec2 lo, hi;
    rnBlock(a, textureSize(uGas, 0), lo, hi);
    vec3 s = vec3(0.0);
    for (int y = lo.y; y < hi.y; ++y)
        for (int x = lo.x; x < hi.x; ++x) {
            vec4 W = rnPrim(texelFetch(uGas, ivec2(x, y), 0));
            float c = sat(texelFetch(uTracer, ivec2(x, y), 0).r / W.x);
            s += min(rnEmission(log(W.x), log(W.w), c, trend, age, k), 4.0);
        }
    fragColor = vec4(s / float((hi.x - lo.x) * (hi.y - lo.y)), 1.0);
}
