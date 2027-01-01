// The shade map. Each texel walks out from the star and keeps what the light has lost:
// O(texels x radii), once a frame, instead of a second march at every step of the picture.

#include "core/math.glsl"
#include "core/const.glsl"
#include "noise/fold.glsl"

uniform float uDust;     // @param 0.2 .. 5 = 2.1 "dust"
uniform float uDisc;     // @param 0 .. 200 = 70 "disc"
uniform float uOpen;     // @param 15 .. 70 = 48.5 "opening angle"
uniform float uWall;     // @param 0 .. 10 = 5 "cavity wall"
uniform float uHaze;     // @param 0 .. 0.3 = 0.02 "dust in the cavity"
uniform float uFold;     // @param 0 .. 2 = 1.05 "fold"
uniform float uFreq;     // @param 0.5 .. 8 = 2.4 "strand frequency"
uniform float uGrain;    // @param 0 .. 1 = 0.3 "grain along the fall"
uniform float uSharp;    // @param 1 .. 20 = 7 "strand sharpness"
uniform float uContrast; // @param 0 .. 6 = 2 "strand contrast"
uniform float uFall;     // @param 0 .. 2 = 0.7 "fall speed"

#include "./cloud.glsl"
#include "./shade.glsl"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    float side = uFullRes.x / 4.0;
    vec2 tile = floor(fragCoord / side), q = fragCoord / side - tile;
    int first = int(tile.y * 4.0 + tile.x) * 4;
    float az = TAU * q.x, mu = shadeMu(q.y), s = sqrt(max(1.0 - mu * mu, 0.0));
    vec3 u = vec3(s * cos(az), mu, s * sin(az));

    fragColor = vec4(0.0);
    float tau = 0.0, a = SHADE_IN;
    for (int i = 1; i < SHADE_N; ++i) {
        if (i > first + 3) break;
        float b = shadeRadius(float(i));
        Cloud c = cloudAt(u * 0.5 * (a + b), uTime, false);
        tau += (uDust * c.env + uDisc * c.disc) * (b - a);
        if (i >= first) fragColor[i - first] = tau;
        a = b;
    }
}
