// The field lines, 64 points each (sunTexel). A substep adds one point to every
// line: two midpoint steps along B, or along the radius past the source surface.
// The last substep spreads the points evenly over the whole of each line, and packs the
// direction of the line into w, so that a vertex needs one read.
//
// O(lines x points x sources), once for each sun.
//
// While a line is being traced, w is its state times its sense along B:
// 1 on its way, 2 past the source surface, 3 back on the sun, 4 gone.
#include "./sun.glsl"
uniform sampler2D uLines;    // @buffer lines
uniform sampler2D uSources;  // @buffer sources
uniform sampler2D uMean;     // @buffer mean

vec4 foot(int line) {
    uvec2 s = sunStream(line, uSeed, 11u);
    float mean = sunMean(uMean).x;
    vec3 d = vec3(0.0, 1.0, 0.0), b = vec3(0.0);
    // More of them where the field is strong.
    for (int t = 0; t < 7; t++) {
        d = sunDir(s);
        b = sunField(uSources, d * 1.004);
        if (sunNext(s) <= 0.30 + 0.35 * length(b) / mean) break;
    }
    return vec4(d * 1.004, dot(b, d) > 0.0 ? 1.0 : -1.0);
}

vec4 next(vec4 p, int point) {
    float sense = sign(p.w), state = abs(p.w);
    vec3 x = p.xyz;
    for (int q = 0; q < 2 && state < 2.5; q++) {
        float r = length(x);
        if (r < 1.0 && point > 1) { state = 3.0; break; }
        if (r > SUN_EDGE) { state = 4.0; break; }
        if (state > 1.5 || r > SUN_TOP * 0.97) { state = 2.0; x *= 1.0 + min(0.16, 0.03 + 0.3 * (r - SUN_TOP * 0.97)); continue; }
        float h = sense * min(0.020 * (1.0 + 1.6 * (r - 1.0)), 0.10);
        vec3 b = normalize(sunField(uSources, x) + 1e-20), m = normalize(sunField(uSources, x + b * (0.5 * h)) + 1e-20);
        // Shorter where the line turns fast: the same two readings serve.
        float cut = min(1.0, 0.11 / (length(m - b) + 1e-6));
        x += normalize(mix(b, m, cut)) * (h * cut);
    }
    return vec4(x, sense * state);
}

vec3 at(int line, int k) { return texelFetch(uLines, sunTexel(line, clamp(k, 0, SUN_POINTS - 1)), 0).xyz; }
vec3 along(int line, float t) {
    int k = min(int(t), SUN_POINTS - 2);
    float f = t - float(k);
    vec3 a = at(line, k - 1), b = at(line, k), c = at(line, k + 1), d = at(line, k + 2);
    return b + 0.5 * f * (c - a + f * (2.0 * a - 5.0 * b + 4.0 * c - d + f * (3.0 * (b - c) + d - a)));
}
/** Half the smoothing window at t, in points. Both ends of a tangent take the same one. */
int window(int line, float t) {
    float r = length(along(line, t));
    int k = int(t), h = int(7.0 * clamp((r - 1.0) * 0.8, 0.0, 1.0) * (r < SUN_TOP ? 1.0 : max(0.25, 1.0 - (r - SUN_TOP) * 0.25)));
    return max(min(min(h, k), SUN_POINTS - 2 - k), 0);
}
/** A point of the finished line. Open ones lose their elbow at the source surface, then wander a little: by hand. */
vec3 shaped(int line, float t, bool open, int h) {
    vec3 p = along(line, t);
    if (!open) return p;
    float r = length(p);
    int k = int(t);
    vec3 a = vec3(0.0);
    for (int i = -h; i <= h; i++) a += mix(at(line, k + i), at(line, k + i + 1), t - float(k));
    vec3 n = normalize(a);
    vec3 w = vec3(sunFbm(n * 2.3 + vec3(r * 0.22, 3.0, 1.0), 2), sunFbm(n * 2.3 + vec3(8.0, r * 0.22, 2.0), 2), sunFbm(n * 2.3 + vec3(4.0, 6.0, r * 0.22), 2));
    w -= n * dot(w, n);
    return normalize(n + w * (0.13 * min(1.0, (r - 1.0) * 0.35))) * r;
}

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord), at_ = sunPlace(c, 8);
    int line = at_.x, k = at_.y, now = uSubstep + 1;
    if (uInit == 1) { o = k == 0 ? foot(line) : vec4(0.0); return; }
    if (now < SUN_POINTS) {
        o = k == now ? next(texelFetch(uLines, sunTexel(line, k - 1), 0), k) : texelFetch(uLines, c, 0);
        return;
    }
    float state = abs(texelFetch(uLines, sunTexel(line, SUN_POINTS - 1), 0).w);
    bool open = state > 3.5 || (state > 1.5 && state < 2.5);
    // Its last point that counts: a finished line repeats its end, and a curve through the
    // same point twice would overshoot it.
    int a = 0, b = SUN_POINTS - 1;
    for (int i = 0; i < 6; i++) {
        int m = (a + b) / 2;
        float w = abs(texelFetch(uLines, sunTexel(line, m), 0).w);
        if (w > 2.5) b = m; else a = m;
    }
    if (b > 1 && at(line, b) == at(line, b - 1)) b--;
    float last = float(b), t = float(k) / float(SUN_POINTS - 1) * last, e = last * 0.25 / float(SUN_POINTS);
    int h = window(line, t);
    vec3 d = shaped(line, min(t + e, last), open, h) - shaped(line, max(t - e, 0.0), open, h);
    o = vec4(shaped(line, t, open, h), sunPack(d / max(length(d), 1e-9) + vec3(0.0, 0.0, 1e-6)));
}
