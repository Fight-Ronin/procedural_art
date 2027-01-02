// The magnetic sources, one a texel: position, strength.
//
// Two polar caps of opposite sign over a weak patchy ground, and pairs of active
// regions in low latitudes. The leading spot of a pair has opposite signs in the two
// hemispheres (Hale et al., 1919), and the pair leans toward the equator (Joy's law).
#include "./sun.glsl"
uniform float uActivity;  // @param 0.2 .. 1 = 0.75 step 0.05 "solar activity"

vec3 onSphere(float lat, float lon) { return vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)); }

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    int i = c.y * 16 + c.x;
    o = vec4(0.0, 0.0, 0.9, 0.0);
    if (i < 160) {
        float z = -1.0 + 2.0 * (float(i) + 0.5) / 160.0, ph = float(i) * 2.3999632, r = sqrt(1.0 - z * z);
        vec3 d = vec3(r * cos(ph), z, r * sin(ph));
        float cap = (1.0 - 0.75 * uActivity) * sign(z) * pow(abs(z), 5.0) * 0.10;
        o = vec4(normalize(d) * 0.88, cap + (0.010 + 0.02 * uActivity) * sunFbm(d * 2.2 + vec3(sunSeed(uSeed) * 3.7, 0.0, 0.0), 2) * 2.0);
        return;
    }
    int want = (i - 160) / 8, k = (i - 160) % 8, regions = int(3.0 + uActivity * 13.0);
    if (want >= regions) return;
    uvec2 s = uvec2(0u, uint(uSeed) * 7919u + 12345u);
    for (int j = 0; j < 20; j++) sunNext(s);
    for (int a = 0; a <= want; a++) {
        float hem = (a & 1) == 1 ? 1.0 : -1.0;
        float lat = hem * (0.18 + 0.38 * sunNext(s)), lon = 2.0 * SUN_PI * (float(a) * 0.381966 + 0.25 * sunNext(s));
        float size = 0.09 + 0.15 * sunNext(s), q = (0.10 + 0.22 * sunNext(s)) * (0.5 + 0.7 * uActivity);
        float lean = 0.15 + 0.5 * abs(lat) + 0.175 * sunGauss(s), lead = hem > 0.0 ? -1.0 : 1.0;
        for (int m = 0; m < 4; m++) {
            float j = size * 0.35, x1 = sunGauss(s), y1 = sunGauss(s), x2 = sunGauss(s), y2 = sunGauss(s);
            if (a < want) continue;
            if (k == 2 * m) o = vec4(onSphere(lat - hem * size * sin(lean) * 0.5 + j * y1 * 0.6, lon + size * cos(lean) * 0.5 + j * x1 * 0.6) * 0.955, q * lead * 0.28);
            if (k == 2 * m + 1) o = vec4(onSphere(lat + hem * size * sin(lean) * 0.9 + j * y2, lon - size * cos(lean) * 0.9 + j * x2) * 0.94, -q * lead * 0.25);
        }
    }
}
