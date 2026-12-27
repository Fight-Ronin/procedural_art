// 017 — Zenith · the same arcs on a wide, coarse plane, for the red line only
//
// Red is emitted twice as high as green, so its rays meet the plane twice as
// far out and need a wider window; and it is diffuse, so a coarse one will do.

#include "./light.glsl"
#include "./view.glsl"

uniform sampler2D uArcs;   // @buffer arcs "vortices"

uniform float uFeed;       // @param 0.0 .. 1.0 = 0.55 "feed"
uniform vec2  uStand;      // @param -0.5 .. 0.5 = 0.10,0.16 "observer"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    vec2 p; float flux, spread;
    auPoint(uArcs, index, uPointCount, uFrame, 0.35, 0.0, 0.004, uFeed, uSeed, p, flux, spread);
    pos = auWrap(p - uStand) / AU_WIDE;
    size = 5.0;
    float texel = AU_WIDE / min(uFullRes.x, uFullRes.y);
    deposit = vec4(flux / (AU_MASK * size * size * texel * texel), 0.0, 0.0, 0.0);
}
