#pragma once
#include "./sun.glsl"

// Where things stand at a given time. One pass of the moon takes 50 s and then it
// comes back the way it went: crescent, diamond ring, a long totality, ring, crescent.

const float SKY_MOON = 1.030;    // the moon's radius over the sun's; 0.94 to 1.08 in life

const int SKY_KEYS = 10;
const vec2 SKY_PATH[SKY_KEYS] = vec2[SKY_KEYS](vec2(0.0, 0.30), vec2(6.0, 0.060), vec2(9.0, 0.0318), vec2(11.5, 0.0292),
    vec2(14.0, 0.020), vec2(36.0, -0.020), vec2(38.5, -0.0292), vec2(41.0, -0.0318), vec2(44.0, -0.060), vec2(50.0, -0.30));

/** Seconds into the pass. Frame 600, where the piece opens, is the first diamond ring. */
float skyClock(float time) {
    float s = mod(time + 0.4, 100.0);
    return s > 50.0 ? 100.0 - s : s;
}
/** The moon's centre, before anybody has carried it off. */
vec2 skyMoon(float time) {
    float s = skyClock(time), t = SKY_PATH[SKY_KEYS - 1].y;
    for (int i = 1; i < SKY_KEYS; i++) {
        vec2 a = SKY_PATH[i - 1], b = SKY_PATH[i];
        if (s <= b.x) { t = mix(a.y, b.y, smoothstep(a.x, b.x, s)); break; }
    }
    const float way = 0.72;      // it crosses on a slant, and not quite through the middle
    return -t * vec2(cos(way), sin(way)) + 0.006 * vec2(-sin(way), cos(way));
}
/** How much of the colour has come in by itself: none at the rings, all of it in mid totality. */
float skyTint(float time) {
    float s = skyClock(time);
    return smoothstep(18.0, 26.0, s) * (1.0 - smoothstep(29.0, 35.5, s));
}
float skyLongitude(float time, float face) { return radians(face) + (time - 12.0) * 0.012; }

// ---- the moon's edge ----
float skyRidge(float turn, float n, int salt) {
    float x = turn * n, i = floor(x), f = x - i;
    f = f * f * (3.0 - 2.0 * f);
    return mix(sunHash(int(mod(i, n)), salt, 7), sunHash(int(mod(i + 1.0, n)), salt, 7), f) * 2.0 - 1.0;
}
/** Radius of the moon at this angle round it: mountains of a thousandth or so. */
float skyLimb(float angle) {
    float x = fract(angle / (2.0 * SUN_PI) + 1.0);
    return SKY_MOON + 0.0019 * (0.50 * skyRidge(x, 23.0, 1) + 0.42 * skyRidge(x, 61.0, 2) + 0.34 * skyRidge(x, 149.0, 3) + 0.24 * skyRidge(x, 367.0, 4));
}
/** Distance from the sun's centre to the far edge of the moon along u; -1 when the moon is not that way. */
float skyEdge(vec2 moon, vec2 u) {
    float d = dot(moon, u), l = skyLimb(atan(u.y * SKY_MOON - moon.y, u.x * SKY_MOON - moon.x)), q = d * d - dot(moon, moon) + l * l;
    return q > 0.0 ? d + sqrt(q) : -1.0;
}
/** The sun is darker toward its edge. */
float skyDisc(float r) { return 0.35 + 0.65 * sqrt(max(0.0, 1.0 - r * r)); }
