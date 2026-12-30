#include "./jelly.glsl"
uniform float uSnow;      // @param 0 .. 3 = 1 "drifting matter"
in vec3 vS;
void mainFragment(out vec4 light) {
    // A flat disc with a soft rim; the constant makes it integrate to one.
    float d = dot(vS.xy, vS.xy);
    light = vec4(uSnow * vS.z * 0.42 * (1.0 - smoothstep(0.55, 1.0, d)) * vec3(0.80, 0.90, 0.95), 0.0);
}
