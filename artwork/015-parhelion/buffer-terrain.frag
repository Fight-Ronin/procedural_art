// 015 — Parhelion, the terrain grid
//
// The mountains' heights, evaluated once per seeding (a static pass) on a grid
// whose long side is the lateral axis, +-80 km, and whose short side runs from
// 30 km behind the observer to 80 km ahead (terrain.glsl). Height in .r.
//
// O(texels x rings x octaves) once; the image pass then reads it bilinearly,
// O(1) a lookup, where evaluating the fbm in the march would be O(24) a step.

#include "core/math.glsl"
#include "./terrain.glsl"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / uFullRes;
    vec2 q = vec2(mix(PH_T_X0, PH_T_X1, uv.y), mix(-PH_T_YEXT, PH_T_YEXT, uv.x));
    fragColor = vec4(phTerrainAt(q), 0.0, 0.0, 1.0);
}
