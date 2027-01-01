// 021 Fathom: the whole sky as a disc, r = angle from the zenith over 90 degrees.
// rgb is radiance, a is how much of the sun gets through the cloud.
#include "./sky.glsl"

uniform sampler2D uAir;  // @buffer air
uniform sampler2D uDeck; // @buffer deck
uniform float uHour;     // @param 6 .. 18.2 = 15 step 0.05 "time of day"

vec3 airAt(vec2 uv) { return paBilinear(uAir, uv).rgb; }
float deck(vec2 q) { return paBilinear(uDeck, q / 16.0 + 0.5).x; }

void mainImage(out vec4 o, in vec2 p) {
    vec2 q = p / uFullRes * 2.0 - 1.0;
    float r = length(q), th = min(r, 1.0) * HALF_PI;
    vec3 sun = sunAt(uHour), d = vec3(q / max(r, 1.0e-6) * sin(th), cos(th));
    float day = dayAt(sun);
    // Light scattered more than once: a constant, by hand.
    vec3 sky = airAt(p / uFullRes) + mix(0.12, 0.30, day) * mix(0.55, 0.9, day) * vec3(0.06, 0.42, 1.70) * mix(0.15, 0.46, day);
    vec3 zen = airAt(vec2(0.5));

    vec2 at = d.xy / (d.z + 0.10);
    float a = deck(at), tau = 0.0;
    // The sun is low over a thin deck: what shades a cloud is the cloud beside it.
    vec2 to = safeNorm(sun.xy) * (1.0 - 0.7 * day);
    tau += deck(at + to * 0.012) + 1.3 * deck(at + to * 0.028) + 1.6 * deck(at + to * 0.06)
         + 1.6 * deck(at + to * 0.12) + 1.2 * deck(at + to * 0.24);
    vec3 s = sunlight(sun);
    // The deck stands above most of the haze, so it is lit less red than the sea.
    vec3 lit = pow(s / max(max(s.r, max(s.g, s.b)), 1.0e-5), vec3(0.85)) * mix(1.0, 2.3, day) * smoothstep(-0.06, 0.02, sun.z);
    float ph = 0.55 + 1.5 * pow(sat(dot(d, sun)), 6.0);
    // White where the sun gets in, and the blue of the sky where it does not.
    vec3 cloud = exp(-mix(0.62, 1.05, day) * tau) * ph * 1.25 * lit + zen * mix(vec3(0.55), vec3(0.75, 0.95, 1.1), day);
    float cover = (1.0 - exp(-mix(2.6, 1.9, day) * a)) * sat(d.z * 9.0);
    o = vec4(mix(sky, cloud, cover), exp(-4.0 * a));
}
