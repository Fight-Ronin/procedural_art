#pragma once

/** The n x n tile of a map that starts at `at`, wrapped, at uv: Catmull-Rom, which shows no grid. */
vec4 cubicAt(sampler2D map, ivec2 at, int n, vec2 uv) {
    vec2 p = uv * float(n) - 0.5, f = fract(p);
    ivec2 a = ivec2(floor(p));
    vec2 f2 = f * f, f3 = f2 * f;
    vec2 w[4] = vec2[4](-0.5 * f + f2 - 0.5 * f3, 1.0 - 2.5 * f2 + 1.5 * f3, 0.5 * f + 2.0 * f2 - 1.5 * f3, 0.5 * (f3 - f2));
    vec4 s = vec4(0.0);
    for (int j = 0; j < 4; ++j) for (int i = 0; i < 4; ++i) {
        ivec2 c = (a + ivec2(i, j) - 1) % n;
        s += w[i].x * w[j].y * texelFetch(map, at + c + n * ivec2(lessThan(c, ivec2(0))), 0);
    }
    return s;
}
