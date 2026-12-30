#include "./jelly.glsl"
uniform float uThread;
in vec4 vF;

void mainFragment(out vec4 light) {
    float seen = 1.0 - smoothstep(0.4, 1.0, fwidth(vF.w));
    float bead = 1.0 + 0.45 * seen * jfNoise(vec3(vF.w, 0.5, 1.0), 6);
    light = vec4(uThread * vF.z * bead * pow(max(1.0 - vF.x, 0.0), 0.62) * smoothstep(0.0, 0.07, 1.0 - vF.x) * jfChord(vF.y) * vec3(0.98, 0.94, 0.90), 0.0);
}
