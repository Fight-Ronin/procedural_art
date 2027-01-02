#pragma once
// Directions out to 126 degrees from the zenith, as a disc.
#include "core/math.glsl"

const float BEAM_REACH = 2.2;
vec2 beamUv(vec3 d) { return safeNorm(d.xy) * min(acos(clamp(d.z, -1.0, 1.0)) / BEAM_REACH, 0.998) * 0.5 + 0.5; }
vec3 beamDir(vec2 uv) {
    vec2 q = uv * 2.0 - 1.0;
    float r = length(q), th = r * BEAM_REACH;
    return vec3(q / max(r, 1.0e-6) * sin(th), cos(th));
}
