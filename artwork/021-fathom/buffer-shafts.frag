// 021 Fathom: sunlight under the waves, on the levels of the lens: x at this one, y at
// the next. Each is shifted back along the refracted sun, so a shaft stands still in it.
uniform sampler2D uLens; // @buffer lens
#include "./sky.glsl"
#include "./level.glsl"
#include "./cubic.glsl"

uniform float uHour; // @param 6 .. 18.2 = 15 step 0.05 "time of day"

const float IOR = 1.336;

float shine(int k, vec2 q, float bend) {
    int n = textureSize(uLens, 0).x / 4;
    float D = float(k) + 0.5;
    bend *= D;
    // Light leaves the surface at u and lands at u + D bend(u), to first order in the slope.
    vec2 u = q;
    for (int i = 0; i < 2; ++i) u += 0.6 * (q - u - bend * levelAt(uLens, k, u).xy);
    // The light is 1 / det(I + bend H), which is exp(-bend tr H) while the lens is
    // weak. That form has no focus to blow up at, where the true one flickers. Set by
    // hand: the 2, which parts the shafts as far as the folds it leaves out would.
    float focus = bend * cubicAt(uLens, ivec2(k % 4, k / 4) * n, n, u / LEVEL_L).z;
    return exp(2.0 * focus / (1.0 + 0.8 * abs(focus)));
}

void mainImage(out vec4 o, in vec2 p) {
    ivec2 cell = ivec2(p / uFullRes * 4.0);
    vec2 q = fract(p / uFullRes * 4.0) * LEVEL_L;
    int k = cell.x + 4 * cell.y;
    vec3 sun = sunAt(uHour);
    float cs = max(sun.z, 0.03), ct = sqrt(1.0 - (1.0 - cs * cs) / (IOR * IOR));
    float bend = (ct - cs / IOR) / ct;
    o = vec4(shine(k, q, bend), shine(min(k + 1, 15), q, bend), 0.0, 0.0);
}
