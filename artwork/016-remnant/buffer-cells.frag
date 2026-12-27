// 016 — Remnant · time step, part 1 of 3
//
//   r  the fastest signal in this block of the gas grid, four cells a side
//   g  the highest pressure in the part of it near the frame's edge
//
// The explicit scheme is stable only while no signal crosses a cell in one
// step, so the step size needs a maximum over the WHOLE grid, and a fragment
// shader sees one texel. Three passes do it: 4 x 4 cells here, blocks of those
// in buffer-speed, all of them in buffer-clock.
//
// THE FIRST LEVEL IS SMALL ON PURPOSE. Every level reads each texel once, so
// one level or two is the same O(N^2); what differs is how many fragments share
// it. Reducing 32 x 32 blocks directly left 1800 fragments with 1024 reads
// each, which a GPU cannot spread out: on an M6 that one pass was most of an
// 84 ms step, beside about 1 ms for the Riemann solves. A maximum does not
// depend on the order it is taken in, so the time step is bit for bit the same.
//
// The step is chosen once per pair of sweeps. On the second sweep this returns
// what it had, and the clock ignores it.

#include "./solver.glsl"

uniform sampler2D uGas;    // @buffer gas "conserved state"
uniform sampler2D uCells;  // @buffer cells "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) { fragColor = vec4(0.0); return; }
    ivec2 a = ivec2(fragCoord);
    if (!rnFirst()) { fragColor = texelFetch(uCells, a, 0); return; }

    ivec2 G = textureSize(uGas, 0), lo, hi;
    rnSpan(a, G, lo, hi);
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
