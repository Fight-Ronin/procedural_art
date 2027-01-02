// Light in x, and the same light sorted into closed loops (y) and open rays (z).
#include "./sky.glsl"
uniform float uThread;      // @param 0 .. 1 = 0.68 "threads in a strand"
in vec3 vAt;
in vec2 vAcross;
flat in vec4 vLine;
in float vLight;

float ply(float x, float salt) {
    float i = floor(x), f = x - i;
    f = f * f * (3.0 - 2.0 * f);
    int s = int(salt * 65536.0);
    return mix(sunHash(int(i), s, 3), sunHash(int(i) + 1, s, 3), f) * 2.0 - 1.0;
}

void mainFragment(out vec4 light) {
    if (vAt.z < 0.0 && dot(vAt.xy, vAt.xy) < 1.0) discard;
    float e = 1.0 - vAcross.x * vAcross.x;
    if (e <= 0.0) discard;
    // Each octave of threads comes in once a pixel can hold it, so a larger print finds more.
    float th = 1.0, x = vAcross.x * 0.5 + 0.5;
    for (int k = 0; k < 3; k++) {
        float n = 5.0 * exp2(float(k));
        th *= 1.0 + uThread * smoothstep(0.9, 2.2, vAcross.y / n) * ply(x * n + float(k) * 37.0, vLine.w);
    }
    float v = vLine.x * vLight * e * 1.5 * th * th / (1.0 + uThread * uThread) * (32768.0 / float(SUN_LINES));
    light = vec4(v, vLine.z < 0.5 ? v * (0.35 + 0.35 * vLine.y) : 0.0, vLine.z > 0.5 ? v : 0.0, 0.0);
}
