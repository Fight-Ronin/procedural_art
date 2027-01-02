// 021 Fathom: slope and height of the sea over one tile, for a picture in motion.
// A still one sums the waves at every hit instead.
uniform sampler2D uWaves; // @buffer waves
uniform sampler2D uSea;   // @buffer sea
#include "./sea.glsl"

void mainImage(out vec4 o, in vec2 p) {
    vec2 x = p / uFullRes * SEA_L;
    vec2 u = x + paBilinear(uSea, x / SEA_L).yz;
    Sea s = seaAt(u);
    // The map's own step is too coarse where a crest is pinched: once more there.
    if (determinant(s.jac) < 0.5) s = seaAt(u - inverse(s.jac) * (u + s.move - x));
    o = vec4(inverse(s.jac) * s.grad, s.h, 0.0);
}
