// Drifting matter, nearly all of it out of focus. It sinks, and re-enters above.
#include "./jelly.glsl"
uniform float uFocus, uAperture;
out vec3 vS;              // place in the disc, light per picture area

void mainVertex(int i, vec2 uv, out vec2 pos) {
    float z = -9.0 + 15.0 * jfRand(i, 0, 5), wide = (JF_DIST - z) * 0.62;
    float asp = uFullRes.x / uFullRes.y, sx = max(asp, 1.0);
    vec2 h = vec2(jfRand(i, 1, 5), fract(jfRand(i, 2, 5) - 0.03 * uTime / wide)) - 0.5;
    vec3 p = vec3(h.x * wide * sx + 0.05 * sin(uTime * 0.3 + float(i)), h.y * wide * max(1.0 / asp, 1.0), z);
    float b = 0.010 + 0.55 * pow(jfRand(i, 3, 5), 7.0), k = jfScale(z), r = (0.004 + 0.012 * pow(jfRand(i, 4, 5), 4.0)) * k * 1.6;
    float c = jfBlur(z, uFocus, uAperture, pxSize()), rad = sqrt(r * r + c * c);
    vec2 q = uv * 2.0 - 1.0;
    pos = jfProject(p) + q * rad;
    vS = vec3(q, 3.27e-6 * b / (rad * rad));
}
