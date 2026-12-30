// The embossed density at twice the grid, for the many reads that need not be
// exact: shadows, and finding the empty space along a ray.
#include "./smoke.glsl"

uniform sampler3D uSkin;  // @buffer skin
uniform sampler3D uBody;  // @buffer body
uniform sampler3D uOther; // @buffer other
uniform sampler3D uGrain; // @buffer grain
uniform float uDetail;    // @param 0 .. 14 = 9 "grain"

#include "./look.glsl"

layout(location = 0) out vec4 oDetail;

void mainVolume(ivec3 c) {
    vec3 n = vec3(textureSize(uBody, 0)), x = (vec3(c) + 0.5) * n / uVol - 0.5;
    oDetail = vec4(0.0);
    if (x.y < 2.0 || x.y > n.y - 3.0) return;
    vec4 skin = texture(uSkin, (x + 0.5) / n);
    if (skin.w < 0.0025) return;
    if (skin.w > 0.93) { oDetail = vec4(1.0); return; }
    oDetail = vec4(max(0.0, body(embossed(x, n, skin, coatWeights(simTime(uFrame))), n) - KNEE));
}
