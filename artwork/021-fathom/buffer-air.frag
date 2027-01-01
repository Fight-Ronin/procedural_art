// 021 Fathom: clear air, light scattered once, on the same disc as the sky.
#include "./sky.glsl"

uniform float uHour;     // @param 6 .. 18.2 = 15 step 0.05 "time of day"

vec3 air(vec3 d, vec3 sun) {
    float mu = dot(d, sun), oz = ozoneAt(sun);
    float b = AIR_R * d.z, T = -b + sqrt(b * b + AIR_TOP * (2.0 * AIR_R + AIR_TOP));
    vec3 col = vec3(0.0), od = vec3(0.0);
    const int N = 28;
    for (int i = 0; i < N; ++i) {
        float a = float(i) / float(N), e = float(i + 1) / float(N), t = T * (a * a + e * e) * 0.5, ds = T * (e * e - a * a);
        vec3 p = vec3(0.0, 0.0, AIR_R) + d * t;
        float r = length(p), alt = r - AIR_R, R = exp(-alt / 8.0e3) * ds, M = exp(-alt / 1.2e3) * ds;
        vec3 step = AIR_RAY * R + 1.1 * AIR_MIE * M + oz * AIR_OZONE * max(0.0, 1.0 - abs(alt - 25.0e3) / 15.0e3) * ds;
        col += exp(-od - 0.5 * step) * airOut(alt, dot(p, sun) / r, oz)
             * (AIR_RAY * R * optPhaseRayleigh(mu) + AIR_MIE * M * optPhaseCornetteShanks(mu, 0.78));
        od += step;
    }
    return col * 20.0;
}

void mainImage(out vec4 o, in vec2 p) {
    vec2 q = p / uFullRes * 2.0 - 1.0;
    float r = length(q), th = min(r, 1.0) * HALF_PI;
    o = vec4(air(vec3(q / max(r, 1.0e-6) * sin(th), cos(th)), sunAt(uHour)), 1.0);
}
