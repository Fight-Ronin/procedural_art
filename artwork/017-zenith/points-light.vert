// 017 — Zenith · where the electrons come down
//
// The arcs drawn as light on the plane across the field, rebuilt every step
// from the curves. The window is AU_NEAR periods across the frame's short side,
// centred on the field line through the observer.

#include "./light.glsl"
#include "./view.glsl"

uniform sampler2D uArcs;   // @buffer arcs "vortices"

uniform float uRays;       // @param 0.0 .. 1.4 = 0.75 "rays"
uniform float uShimmer;    // @param 0.0 .. 12.0 = 3.0 "shimmer"
uniform float uSkirt;      // @param 0.0 .. 0.012 = 0.0030 "skirt"
uniform float uFeed;       // @param 0.0 .. 1.0 = 0.55 "feed"
uniform vec2  uStand;      // @param -0.5 .. 0.5 = 0.10,0.16 "observer"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    vec2 p; float flux, spread;
    auPoint(uArcs, index, uPointCount, uFrame, uRays, uShimmer, uSkirt, uFeed, uSeed, p, flux, spread);
    pos = auWrap(p - uStand) / AU_NEAR;
    size = 4.0 * spread;
    // Light per unit area of the plane: the sprite is spread over size^2 texels
    // of (AU_NEAR / short)^2 each, and its mask integrates to 0.3 pi / 2 size^2 / 2.
    float texel = AU_NEAR / min(uFullRes.x, uFullRes.y);
    deposit = vec4(flux / (AU_MASK * size * size * texel * texel), 0.0, 0.0, 0.0);
}
