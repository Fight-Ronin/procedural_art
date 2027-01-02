// 021 Fathom: how the waves bend light on its way down to 16 levels one metre apart
// (4 x 4 tiles): slope and curl of the surface at u, as that level feels them.
uniform sampler2D uWaves; // @buffer waves
#include "./sea.glsl"

void mainImage(out vec4 o, in vec2 p) {
    ivec2 cell = ivec2(p / uFullRes * 4.0);
    vec2 u = fract(p / uFullRes * 4.0) * SEA_L;
    float D = float(cell.x + 4 * cell.y) + 0.5;
    // Ripples focus and spread again within a hand's depth; deep down only long waves are left.
    float cut = TAU / (0.24 + 0.075 * D);
    o = vec4(0.0);
    for (int i = 0; i < SEA_N; ++i) {
        vec4 w = seaWave(i);
        float k2 = dot(w.xy, w.xy);
        if (k2 > 9.0 * cut * cut) break;   // the rest are shorter still
        float a = w.z * exp(-k2 / (cut * cut)), th = dot(w.xy, u) + w.w;
        o.xyz += a * vec3(-sin(th) * w.xy, cos(th) * k2);
    }
}
