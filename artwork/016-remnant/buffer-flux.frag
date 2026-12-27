// 016 — Remnant · flux through the faces
//
// Texel i holds the flux through the face between cell i-1 and cell i of the
// sweep axis, in grid orientation (x momentum in .y whatever the axis). Its own
// pass because both neighbours of a face need the same number: computed inside
// the update it would be solved twice, and the two answers cancelling exactly
// is what conservation IS.
//
// Cost: O(N^2) per sweep, four reads and one Riemann problem per texel.

#include "./solver.glsl"
#include "gas/riemann.glsl"
#include "gas/muscl.glsl"

uniform sampler2D uGas;    // @buffer gas "conserved state"
uniform sampler2D uClock;  // @buffer clock "time step"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) { fragColor = vec4(0.0); return; }
    ivec2 c = ivec2(fragCoord), ax = rnAxis(), top = textureSize(uGas, 0) - 1;
    float k = texelFetch(uClock, ivec2(0), 0).r * float(min(top.x, top.y) + 1);

    // Cells i-2 .. i+1. Clamping the coordinate is an open boundary: outside
    // the grid the gas is a copy of the edge cell, so the slope there is zero
    // and the edge face carries the edge cell's own flux out.
    vec4 W[4];
    for (int e = 0; e < 4; ++e) {
        vec4 U = texelFetch(uGas, clamp(c + (e - 2) * ax, ivec2(0), top), 0);
        W[e] = rnPrim(ax.x == 1 ? U : gasSwap(U));
    }
    vec4 skip, L, R;
    gasFaces(W[0], W[1], W[2], k, RN_GAMMA, RN_FLOOR, skip, L);
    gasFaces(W[1], W[2], W[3], k, RN_GAMMA, RN_FLOOR, R, skip);
    vec4 F = gasHllc(L, R, RN_GAMMA);
    fragColor = ax.x == 1 ? F : gasSwap(F);
}
