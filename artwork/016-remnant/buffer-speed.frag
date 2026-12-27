// 016 — Remnant · time step, part 1 of 2
//
//   r  the fastest signal in this block of the gas grid
//   g  the highest pressure in the part of it near the frame's edge
//
// The fastest signal first. The explicit scheme is
// stable only while no signal crosses a cell in one step, so the step size
// needs a maximum over the WHOLE grid, and a fragment shader sees one texel.
// Two passes do it: blocks here, then the blocks in buffer-clock. Each gas
// texel is read once, so the reduction is O(N^2) and small beside the sweep.
//
// The step is chosen once per pair of sweeps. On the second sweep this returns
// what it had, and the clock ignores it.

#include "./solver.glsl"

uniform sampler2D uGas;    // @buffer gas "conserved state"
uniform sampler2D uSpeed;  // @buffer speed "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) { fragColor = vec4(0.0); return; }
    ivec2 a = ivec2(fragCoord);
    if (!rnFirst()) { fragColor = texelFetch(uSpeed, a, 0); return; }

    ivec2 n = ivec2(uFullRes), G = textureSize(uGas, 0);
    ivec2 lo = a * G / n;
    ivec2 hi = max(lo + 1, ((a + 1) * G + n - 1) / n);
    float s = 0.0, edge = 0.0;
    int m = int(RN_MARGIN * float(min(G.x, G.y)));
    for (int y = lo.y; y < hi.y; ++y)
        for (int x = lo.x; x < hi.x; ++x) {
            vec4 W = rnPrim(texelFetch(uGas, ivec2(x, y), 0));
            s = max(s, gasSignal(W, RN_GAMMA));
            if (min(min(x, y), min(G.x - 1 - x, G.y - 1 - y)) <= m) edge = max(edge, W.w);
        }
    fragColor = vec4(s, edge, 0.0, 1.0);
}
