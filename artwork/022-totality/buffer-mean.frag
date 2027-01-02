// Mean |B| over 1024 directions, sixteen a texel: see sunMean.
#include "./sun.glsl"
uniform sampler2D uSources;  // @buffer sources

void mainImage(out vec4 o, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    vec2 m = vec2(0.0);
    for (int j = 0; j < 16; j++) {
        float i = float((c.y * 8 + c.x) * 16 + j), z = -1.0 + 2.0 * (i + 0.5) / 1024.0, p = i * 2.3999632, r = sqrt(1.0 - z * z);
        vec3 d = vec3(r * cos(p), z, r * sin(p));
        m += vec2(length(sunField(uSources, d * 1.01)), length(sunField(uSources, d * SUN_TOP * 0.97)));
    }
    o = vec4(m / 16.0, 0.0, 0.0);
}
