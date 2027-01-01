// 021 Fathom: sunlight under the waves, on 16 levels one metre apart (4 x 4 tiles).
// Each level is shifted back along the refracted sun, so a shaft stands still in it.
uniform sampler2D uWaves; // @buffer waves
#include "./sea.glsl"
#include "./sky.glsl"

uniform float uHour; // @param 6 .. 18.2 = 15 step 0.05 "time of day"

const float IOR = 1.336;

void mainImage(out vec4 o, in vec2 p) {
    ivec2 cell = ivec2(p / uFullRes * 4.0);
    vec2 q = fract(p / uFullRes * 4.0) * SEA_L;
    float D = float(cell.x + 4 * cell.y) + 0.5;
    // Light leaves the surface at u and lands at u + D bend(u), to first order in the slope.
    vec3 sun = sunAt(uHour);
    float cs = max(sun.z, 0.03), ct = sqrt(1.0 - (1.0 - cs * cs) / (IOR * IOR));
    float bend = (ct - cs / IOR) / ct * D;
    // Ripples focus and spread again within a hand's depth; deep down only long waves are left.
    float cut = TAU / (0.24 + 0.075 * D);
    vec2 u = q;
    float focus = 0.0;
    for (int n = 0; n < 3; ++n) {
        vec2 g = vec2(0.0);
        focus = 0.0;
        for (int i = 0; i < SEA_N; ++i) {
            vec4 w = seaWave(i);
            float k2 = dot(w.xy, w.xy);
            if (k2 > 9.0 * cut * cut) break;   // the rest are shorter still
            float a = w.z * exp(-k2 / (cut * cut)), th = dot(w.xy, u) + w.w;
            g -= a * sin(th) * w.xy;
            focus += a * cos(th) * k2;
        }
        if (n < 2) u += 0.6 * (q - u - bend * g);
    }
    // The light is 1 / det(I + bend H), which is exp(-bend tr H) while the lens is
    // weak. That form has no focus to blow up at, where the true one flickers. Set by
    // hand: the 2, which parts the shafts as far as the folds it leaves out would.
    focus *= bend;
    o = vec4(exp(2.0 * focus / (1.0 + 0.8 * abs(focus))), 0.0, 0.0, 0.0);
}
