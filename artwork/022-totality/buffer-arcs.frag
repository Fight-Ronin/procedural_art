// Prominences: threads of cool gas hung where the field at the surface turns over.
//
// A random point walks to that line by Newton's method, and some stretches of the line
// carry gas. Where they stand is solved; how they droop is written by hand. Sixteen
// sheets (sunTexel): fourteen points with the thread's light in w, one spare, then its
// tangent and its stride.
#include "./sun.glsl"
uniform sampler2D uArcs;     // @buffer arcs
uniform sampler2D uSources;  // @buffer sources

float radial(vec3 d) { return dot(sunField(uSources, d * 1.03), d); }

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord), at = sunPlace(c, 4);
    int thread = at.x, k = at.y;
    o = vec4(0.0);
    if (uInit == 0) {
        o = texelFetch(uArcs, c, 0);
        if (k != uSubstep + 1) return;
        vec4 p = texelFetch(uArcs, sunTexel(thread, k - 1, 4), 0), t = texelFetch(uArcs, sunTexel(thread, 15, 4), 0);
        vec3 x = p.xyz;
        if (p.w > 0.0 && dot(x, x) > 1.002) {
            vec3 up = normalize(x), side = cross(t.xyz, up);
            bool swept = t.w < 0.0;
            vec3 w = vec3(sunFbm(x * 13.0 + vec3(1, 2, 3), 2), sunFbm(x * 13.0 + vec3(7, 1, 9), 2), sunFbm(x * 13.0 + vec3(4, 8, 2), 2));
            x += normalize(-up * (swept ? 0.25 : 1.0) + t.xyz * (1.5 * w.x + (swept ? 1.2 : 0.0)) + up * (1.1 * w.y) + side * (0.4 * w.z)) * (abs(t.w) / 14.0);
        }
        o = vec4(x, p.w);
        return;
    }
    if (k != 0 && k != 15) return;
    uvec2 s = sunStream(thread, uSeed, 77u);
    vec3 d = sunDir(s), g = vec3(0.0);
    const float e = 0.01;
    bool there = false;
    for (int i = 0; i < 7; i++) {
        float b = radial(d);
        vec3 u = normalize(cross(d, vec3(0.3, 1.0, 0.2))), v = cross(d, u);
        float gu = (radial(normalize(d + u * e)) - b) / e, gv = (radial(normalize(d + v * e)) - b) / e, q = gu * gu + gv * gv + 1e-12;
        float walk = b / q, far = abs(walk) * sqrt(q);
        if (far > 0.12) walk *= 0.12 / far;
        g = normalize(u * gu + v * gv);
        d = normalize(d - u * (gu * walk) - v * (gv * walk));
        if (far < 0.002) { there = true; break; }
    }
    float gas = clamp((sunFbm(d * 2.3 + vec3(5.0, 1.0, sunSeed(uSeed) * 1.3), 3) + 0.02) * 3.0, 0.0, 1.0);
    float top = (0.04 + 0.24 * gas) * (0.55 + 0.9 * max(0.0, 0.5 + 0.5 * sunNoise(d * 16.0))) * (0.6 + 0.4 * sunNoise(d * 45.0));
    if (!there || gas <= 0.0 || top < 0.008) return;
    float y = top * pow(sunNext(s), 0.75), off = 0.006 * sunGauss(s), stride = (0.018 + 0.05 * sunNext(s)) * (0.5 + gas);
    bool swept = sunNext(s) < 0.25;
    float light = exp(0.8 * sunGauss(s)) * (0.4 + gas) * (0.35 + 2.0 * abs(sunFbm(d * 30.0 + vec3(0.0, y * 60.0, 0.0), 2)));
    o = k == 0 ? vec4(d * (1.003 + y) + g * off, light) : vec4(normalize(cross(d, g)), swept ? -stride : stride);
}
