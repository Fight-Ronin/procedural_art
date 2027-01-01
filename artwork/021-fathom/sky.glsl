#pragma once
// The sun over one day, and the air it shines through.
#include "core/math.glsl"
#include "optics/atmosphere.glsl"

const float AIR_R = 6360.0e3;
const float AIR_TOP = 100.0e3;
const vec3 AIR_RAY = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const float AIR_MIE = 6.0e-6;
const vec3 AIR_OZONE = vec3(0.65e-6, 1.88e-6, 0.085e-6);

/** Towards the sun at an equinox, 30 degrees north. West is +y, the top of the picture. */
vec3 sunAt(float hour) {
    float a = (hour - 12.0) * PI / 12.0, lat = radians(30.0);
    return vec3(-sin(lat) * cos(a), sin(a), cos(lat) * cos(a));
}

/** 0 with the sun on the horizon, 1 by the time it is well up. */
float dayAt(vec3 sun) { return smoothstep(0.0, 0.55, sun.z); }

/** Light left after leaving height `alt` for space at zenith cosine c. Ozone is a thin shell at 25 km. */
vec3 airOut(float alt, float c, float ozone) {
    float s = (AIR_R + alt) / (AIR_R + 25.0e3);
    float o3 = alt < 25.0e3 ? 15.0e3 / sqrt(max(1.0 - s * s * (1.0 - c * c), 0.004)) : 0.0;
    vec3 t = AIR_RAY * optColumn(alt, c, 8.0e3, AIR_R) + 1.1 * AIR_MIE * optColumn(alt, c, 1.2e3, AIR_R) + ozone * AIR_OZONE * o3;
    return exp(-min(t, vec3(60.0)));
}

/** Set by hand: more ozone near sunset, for a zenith that goes to indigo and not to grey. */
float ozoneAt(vec3 sun) { return mix(2.4, 1.5, dayAt(sun)); }

/** Sunlight at the sea, of 1 above the air. The sun's own width keeps it from going out at once. */
vec3 sunlight(vec3 sun) { return airOut(2.0, max(sun.z, 0.012), ozoneAt(sun)) * smoothstep(-0.03, 0.03, sun.z); }

/** The camera's exposure: it opens up as the light goes. */
float iris(vec3 sun) { return mix(3.4, 0.70, pow(sat(sun.z / 0.62), 0.45)); }
