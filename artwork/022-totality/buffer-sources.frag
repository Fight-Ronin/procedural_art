// The sources with their total taken out, and above them their images in the source
// surface: a charge q at r answers to -q R / r at R^2 / r.
#include "./sun.glsl"
uniform sampler2D uCharges;  // @buffer charges

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    o = vec4(0.0);
    if (c.x >= 16) return;
    float total = 0.0;
    for (int i = 0; i < SUN_SOURCES; i++) total += texelFetch(uCharges, ivec2(i & 15, i >> 4), 0).w;
    bool image = c.y >= 16;
    vec4 p = texelFetch(uCharges, ivec2(c.x, c.y & 15), 0);
    if ((c.y & 15) * 16 + c.x < 160) p.w -= total / 160.0;
    float r = length(p.xyz);
    o = image ? vec4(p.xyz * (SUN_TOP * SUN_TOP / (r * r)), -p.w * SUN_TOP / r) : p;
}
