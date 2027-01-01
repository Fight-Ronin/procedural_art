// 021 Fathom: height over one tile of sea, and where the water there came from.
uniform sampler2D uWaves; // @buffer waves
#include "./sea.glsl"

void mainImage(out vec4 o, in vec2 p) {
    vec2 x = p / uFullRes * SEA_L, u = x;
    Sea s = seaAt(u);
    // Newton: near a pinched crest the plain fixed point crawls.
    for (int i = 0; i < 4; ++i) { u -= inverse(s.jac) * (u + s.move - x) * (i == 0 ? 0.7 : 1.0); s = seaAt(u); }
    o = vec4(s.h, u - x, 0.0);
}
