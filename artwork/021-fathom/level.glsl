#pragma once
// A map of 16 levels under the sea, 4 x 4 tiles, each of them one tile of sea.

const float LEVEL_L = 24.0;

/** Level k at x, wrapped inside its own tile. */
vec4 levelAt(sampler2D map, int k, vec2 x) {
    int n = textureSize(map, 0).x / 4;
    vec2 p = x / LEVEL_L * float(n) - 0.5, f = fract(p);
    ivec2 at = ivec2(k % 4, k / 4) * n, a = ivec2(floor(p)) & (n - 1), b = (a + 1) & (n - 1);
    return mix(mix(texelFetch(map, at + a, 0), texelFetch(map, at + ivec2(b.x, a.y), 0), f.x),
               mix(texelFetch(map, at + ivec2(a.x, b.y), 0), texelFetch(map, at + b, 0), f.x), f.y);
}
