// Everything the picture needs, out of the atlases and into real 3D textures.
uniform sampler2D uAir;   // @buffer air
uniform sampler2D uSoft;  // @buffer soft
uniform sampler2D uCoatA; // @buffer coatA
uniform sampler2D uCoatB; // @buffer coatB
layout(location = 0) out vec4 oSkin;  // outward direction of the smoke, and its blurred density
layout(location = 1) out vec4 oBody;  // material coordinates A, and the density itself
layout(location = 2) out vec4 oOther; // material coordinates B, and how much to trust A over B

/** uVolCols belongs to this pass's grid, which is the atlases' own. */
float soft(ivec3 c) { return paCellOf(uSoft, c).x; }
float smoke(ivec3 c) { return paCellOf(uAir, c).w; }
/** How far a set of coordinates is sheared: the squared size of its gradient. */
float shear(sampler2D coat, ivec3 c) {
    ivec2 e = ivec2(1, 0);
    vec3 a = paCellOf(coat, c + e.xyy).xyz - paCellOf(coat, c - e.xyy).xyz;
    vec3 b = paCellOf(coat, c + e.yyx).xyz - paCellOf(coat, c - e.yyx).xyz;
    vec3 d = c.y == 0 || c.y == int(uVol.y) - 1 ? vec3(0.0) : paCellOf(coat, c + e.yxy).xyz - paCellOf(coat, c - e.yxy).xyz;
    return 0.25 * (dot(a, a) + dot(b, b) + dot(d, d));
}

void mainVolume(ivec3 c) {
    ivec2 e = ivec2(1, 0);
    bool edge = c.y == 0 || c.y == int(uVol.y) - 1;
    vec3 g = vec3(soft(c + e.xyy) - soft(c - e.xyy), edge ? 0.0 : soft(c + e.yxy) - soft(c - e.yxy),
                  soft(c + e.yyx) - soft(c - e.yyx));
    // Air rising faster on one side than the other squeezes the grain into upright
    // streaks. Prefer the set that is squeezed less, and where both are, use less of it.
    float a = shear(uCoatA, c), b = shear(uCoatB, c);
    float fade = 1.0 / (1.0 + 0.5 * min(a, b));
    // The vents themselves are a row of cells being filled: keep them out of sight.
    float shown = smoothstep(0.03, 0.10, float(c.y) / uVol.y);
    oSkin = vec4(fade * g / (length(g) + 0.012), shown * soft(c));

    // The picture reads this through a cubic B-spline, which blurs; undo that first, to first order.
    float s = smoke(c);
    float lap = smoke(c + e.xyy) + smoke(c - e.xyy) + smoke(c + e.yxy) + smoke(c - e.yxy)
              + smoke(c + e.yyx) + smoke(c - e.yyx) - 6.0 * s;
    oBody = vec4(paCellOf(uCoatA, c).xyz, shown * max(0.0, s - lap * 0.2083));
    oOther = vec4(paCellOf(uCoatB, c).xyz, (b + 0.1) / (a + b + 0.2));
}
