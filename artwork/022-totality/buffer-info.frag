// One texel a line: brightness, heat, 1 when it is open, and a number of its own.
//
// Open lines are bright near the sheet where the field turns over, which draws the
// streamers; closed ones where their foot is strong. The rest is lognormal noise of
// where a line stands, so that neighbours are alike and threads gather into strands.
#include "./sun.glsl"
uniform sampler2D uLines;    // @buffer lines
uniform sampler2D uSources;  // @buffer sources
uniform sampler2D uMean;     // @buffer mean

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    int line = c.y * 192 + c.x;
    vec2 mean = sunMean(uMean);
    vec3 d = texelFetch(uLines, sunTexel(line, 0), 0).xyz, end = texelFetch(uLines, sunTexel(line, SUN_POINTS - 1), 0).xyz, cross_ = end;
    float top = 1.0, found = 0.0;
    for (int k = 1; k < SUN_POINTS; k++) {
        vec3 p = texelFetch(uLines, sunTexel(line, k), 0).xyz;
        float r = length(p);
        top = max(top, r);
        if (found == 0.0 && r > SUN_TOP * 0.97) { cross_ = p; found = 1.0; }
    }
    bool open = top > SUN_TOP * 1.2;
    float foot = length(sunField(uSources, d)) / mean.x;
    d = normalize(d);
    uvec2 s = sunStream(line, uSeed, 29u);
    float strand = exp(2.7 * sunFbm(d * 7.0, 3) + 0.95 * sunNoise(d * 38.0) + 0.15 * sunGauss(s)), w;
    if (open) {
        vec3 way = normalize(cross_);
        float sheet = length(sunField(uSources, way * (SUN_TOP * 0.96))) / mean.y;
        float ray = exp(2.1 * sunFbm(normalize(end) * 5.5 + vec3(2.0, 7.0, sunSeed(uSeed)), 3) + 0.9 * sunNoise(normalize(end) * 31.0));
        strand /= 1.0 + 0.16 * strand;
        ray /= 1.0 + 0.10 * ray;
        w = strand * ray * (0.055 + 2.9 * exp(-sheet / 0.17) + 0.07 * min(2.5, foot));
    } else w = top < 1.012 ? 0.0 : strand * (0.55 + 0.55 * min(3.0, foot) * exp(-(top - 1.0) / 0.25) + 0.85 * (top - 1.0));
    w /= min(1.0, 0.30 + 0.35 * foot) * 0.9 + 0.1;   // feet were drawn more often where the field is strong
    o = vec4(w / (1.0 + 0.12 * w), min(3.0, foot), open ? 1.0 : 0.0, float(sunMix(uint(line) + 5u) & 0xffffu) / 65536.0);
}
