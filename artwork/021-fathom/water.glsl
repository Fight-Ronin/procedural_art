#pragma once
// What the water does to light on its way through. The including file
// declares uMurk, uHaze and uShaft.
#include "./sky.glsl"
#include "optics/glass.glsl"

const float WATER_IOR = 1.336;

float sq(float x) { return x * x; }

// Set by hand: clearer and warmer water in the evening, or no gold would reach the eye.
/** 0 through the golden hour, 1 in the middle of the day. */
float waterDay(vec3 sun) { return smoothstep(0.10, 0.60, sun.z); }
vec3 waterAbsorb(vec3 sun) { return vec3(0.30, 0.075, 0.045) * uMurk * mix(0.16, 1.0, waterDay(sun)); }
vec3 waterScatter(vec3 sun) { return mix(vec3(0.0088, 0.0058, 0.0044), vec3(0.0065, 0.0155, 0.0245), waterDay(sun)) * uHaze; }

/** Where sunlight goes once it is under flat water. */
vec3 sunInWater(vec3 sun) {
    vec3 into;
    optRefract(-normalize(vec3(sun.xy, max(sun.z, 0.02))), vec3(0.0, 0.0, 1.0), 1.0 / WATER_IOR, into);
    return normalize(into);
}

/** How much sunlight is turned towards an eye looking along d (Henyey-Greenstein, g = 0.75). */
float beamGain(vec3 d, vec3 into, vec3 sun) {
    float c = dot(d, -into);
    return (0.0796 * 0.4375 / pow(1.5625 - 1.5 * c, 1.5) + 0.006) * 14.0 * uShaft * mix(0.5, 1.0, dayAt(sun));
}

/** Directions out to 126 degrees from the zenith, as a disc. */
const float BEAM_REACH = 2.2;
vec2 beamUv(vec3 d) { return safeNorm(d.xy) * min(acos(clamp(d.z, -1.0, 1.0)) / BEAM_REACH, 0.998) * 0.5 + 0.5; }
