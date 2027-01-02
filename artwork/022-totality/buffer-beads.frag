// What the moon leaves of the sun, as 49 points of light: place, flux, spacing.
//
// The uncovered part is integrated along each radius, so a valley on the moon's edge
// lets through its light however much thinner than a pixel it is.
#include "./sky.glsl"
uniform float uMoonX, uMoonY;

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    o = vec4(0.0);
    vec2 moon = skyMoon(uTime) + vec2(uMoonX, uMoonY) / SUN_ART;
    float m = length(moon), gap = m - (SKY_MOON - 1.0) + 0.0035;
    if (gap <= 0.0) return;
    float mid = atan(-moon.y, -moon.x);
    float reach = acos(clamp((SKY_MOON * SKY_MOON - 0.006 - 1.0 - m * m) / (2.0 * m), -1.0, 1.0)), step_ = 2.0 * reach / 49.0;
    vec3 sum = vec3(0.0);
    for (int k = 0; k < 24; k++) {
        float a = mid - reach + step_ * (float(c.y * 7 + c.x) + (float(k) + 0.5) / 24.0);
        vec2 u = vec2(cos(a), sin(a));
        float e = max(skyEdge(moon, u), 0.0);
        if (e >= 1.0) continue;
        float q = 1.0 - e * e;
        sum += vec3(u * 0.5 * (e + 1.0), 1.0) * (step_ / 24.0 * (q * 0.175 + q * sqrt(q) * 0.65 / 3.0));   // skyDisc times r, from e to 1
    }
    if (sum.z > 0.0) o = vec4(sum.xy / sum.z, sum.z, step_);
}
