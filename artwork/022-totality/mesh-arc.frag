// Optical depth of the cool gas, in the channel the corona leaves free.
#include "./sky.glsl"
in vec3 vAt;
in vec2 vArc;

void mainFragment(out vec4 light) {
    if (vAt.z < 0.0 && dot(vAt.xy, vAt.xy) < 1.0) discard;
    light = vec4(0.0, 0.0, 0.0, vArc.y * max(0.0, 1.0 - vArc.x * vArc.x) * 1.5 * (0.00032 * 32768.0 / float(SUN_LINES)));
}
