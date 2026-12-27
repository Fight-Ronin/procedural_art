// 016 — Remnant · time step, part 2 of 3: maxima of the maxima
//
//   rg  as in buffer-cells, over blocks of its texels

#include "./solver.glsl"

uniform sampler2D uCells;  // @buffer cells "4 x 4 maxima"
uniform sampler2D uSpeed;  // @buffer speed "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) { fragColor = vec4(0.0); return; }
    ivec2 a = ivec2(fragCoord);
    if (!rnFirst()) { fragColor = texelFetch(uSpeed, a, 0); return; }

    ivec2 lo, hi;
    rnSpan(a, textureSize(uCells, 0), lo, hi);
    vec2 m = vec2(0.0);
    for (int y = lo.y; y < hi.y; ++y)
        for (int x = lo.x; x < hi.x; ++x) m = max(m, texelFetch(uCells, ivec2(x, y), 0).rg);
    fragColor = vec4(m, 0.0, 1.0);
}
