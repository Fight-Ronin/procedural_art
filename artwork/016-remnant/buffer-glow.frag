// 016 — Remnant · look, 4 of 4: the light that falls on the medium
//
// Single scattering, crudely: emission blurred by a near and a far Gaussian,
// with no occlusion and no inverse square. It takes over from a wide bloom,
// and unlike one it is multiplied by the density it lands on, so the glow
// around the shell has the shape of the gas the shock is about to hit.
// The bloom that stood beside it for a while was removed after a side-by-side:
// it laid a red haze over the black by the wall, and redrew the frame at eight
// samples a pixel to do it.

#include "./look.glsl"

uniform sampler2D uLight;  // @buffer light "emission"
uniform sampler2D uGlow;   // @buffer glow "previous"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 a = ivec2(fragCoord), n = textureSize(uLight, 0);
    if (!rnLookDue()) { fragColor = texelFetch(uGlow, a, 0); return; }
    vec2 sg = vec2(0.022, 0.075) * float(min(n.x, n.y));
    vec3 near = vec3(0.0), far = vec3(0.0);
    vec2 sum = vec2(0.0);
    for (int y = -14; y <= 14; ++y)
        for (int x = -14; x <= 14; ++x) {
            ivec2 q = a + ivec2(x, y);
            vec2 w = exp(-0.5 * float(x * x + y * y) / (sg * sg));
            sum += w;
            if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, n))) continue;
            vec3 L = texelFetch(uLight, q, 0).rgb;
            near += w.x * L;
            far += w.y * L;
        }
    fragColor = vec4(0.55 * near / sum.x + 0.75 * far / sum.y, 1.0);
}
