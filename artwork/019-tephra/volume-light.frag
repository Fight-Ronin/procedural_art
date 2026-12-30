// Smoke between each point and the lamp, and how much of the sky it can see.
#include "./smoke.glsl"

uniform sampler3D uBody; // @buffer body
uniform float uLightAz;  // @param -180 .. 180 = -79 step 1 "lamp bearing"
uniform float uLightEl;  // @param 6 .. 80 = 26 step 1 "lamp height"

layout(location = 0) out vec4 oLight;

float smokeAt(vec3 p, vec3 n) { return p.y > n.y - 1.5 ? 0.0 : max(0.0, texture(uBody, (p + 0.5) / n).w - KNEE); }

void mainVolume(ivec3 c) {
    vec3 n = vec3(textureSize(uBody, 0)), x = (vec3(c) + 0.5) * n / uVol - 0.5;
    vec3 k = lampDir(uLightAz, uLightEl);
    float sigma = extinction(n.x);

    // The first 2.5 cells are left to the picture, which reads them at full detail.
    float depth = 0.0, from = 2.5;
    for (int i = 1; i <= 16; i++) {
        float to = 2.5 + 0.42 * n.x * float(i * i) / 256.0;
        depth += smokeAt(x + k * 0.5 * (from + to), n) * (to - from);
        from = to;
    }
    // Seven directions of sky, overhead and the lamp's old side weighing most.
    const vec4 SKY[7] = vec4[7](vec4(0, 1, 0, 1), vec4(-0.75, 0.66, 0, 1.1), vec4(0.75, 0.66, 0, 0.8),
        vec4(0, 0.66, 0.75, 0.8), vec4(0, 0.66, -0.75, 0.8), vec4(-0.7, 0.25, -0.66, 0.5), vec4(0.7, 0.25, -0.66, 0.4));
    float sky = 0.0;
    for (int d = 0; d < 7; d++) {
        float t = 0.0, a = 1.0;
        for (int i = 1; i <= 5; i++) {
            float b = 1.0 + 0.2 * n.x * float(i * i) / 25.0;
            t += smokeAt(x + SKY[d].xyz * 0.5 * (a + b), n) * (b - a);
            a = b;
        }
        t *= sigma;
        sky += SKY[d].w * (0.75 * exp(-0.32 * t) + 0.25 * exp(-0.07 * t));
    }
    oLight = vec4(depth * sigma, sky / 5.4, 0.0, 0.0);
}
