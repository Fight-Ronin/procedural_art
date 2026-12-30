#include "./jelly.glsl"
uniform float uOrgans;
uniform float uThread;    // @param 0 .. 3 = 1 "tentacles"
in vec4 vF;
in vec3 vQ;
flat in int vId;

void mainFragment(out vec4 light) {
    float f = vF.x, x = vF.y, w, g = uOrgans, across = jfChord(x);
    vec3 c = vec3(1.0, 0.93, 0.86);
    if (vId < 16) {
        w = 0.55 * (0.35 + 0.9 * pow(0.5 + 0.5 * jfNoise(vec3(f * 46.0, float(vId / 2) * 5.0, float(vId % 2) * 6.0), 9), 2.0));
        c = vec3(1.0, 0.90, 0.74);
    } else if (vId < 24) w = 0.17 * (1.2 - 0.7 * f);
    else if (vId < 26) { w = 0.55 * (0.45 + 0.55 * (0.5 + 0.5 * sin(f * 60.0)) + 0.35 * jfNoise(vec3(x * 1.2, f * 30.0, float(vId)), 9));
        across = jfSoft(x); c = vec3(1.0, 0.52, 0.22); }
    else if (vId < 28) { w = 0.34 * (0.66 + 0.24 * jfNoise(vec3(x * 2.5, f * 26.0, float(vId)), 7)); c = vec3(1.0, 0.66, 0.38); }
    else if (vId < 30) {
        // A cord of twisted strands, near side and far side of a hollow tube.
        float a = asin(clamp(x, -1.0, 1.0)), tw = f * 520.0, seen = vF.w * vF.w * (1.0 - smoothstep(0.4, 1.2, fwidth(f) * 520.0));
        float s = 0.5 * (pow(0.5 + 0.5 * sin(a + tw), 3.0) + pow(0.5 + 0.5 * sin(PI - a + tw), 3.0));
        float root = 1.0 - smoothstep(0.0, 0.10, f);
        w = (0.55 + 0.75 * mix(0.3125, s, seen)) * (1.0 + 1.6 * root); g = uThread;
        c = vec3(1.0, 0.93 - 0.12 * root, 0.86 - 0.30 * root);
    } else { float q = 2.0 * f - 1.0; w = 1.6 * exp(-3.0 * q * q) * (1.0 - q * q); across = jfSoft(x); c = vec3(1.0, 0.95, 0.85); }
    if (vId < 28) w *= smoothstep(0.0, 0.05, f) * smoothstep(0.0, vId < 16 ? 0.12 : 0.05, 1.0 - f);
    light = vec4(g * vF.z * w * across * c, 0.0);
}
