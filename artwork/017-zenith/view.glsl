#pragma once
// 017 — Zenith · the two windows on the plane, in periods across the short side
const float AU_NEAR = 0.62;
const float AU_WIDE = 1.30;
/** Integral of viz's point sprite mask over a sprite of unit size. */
const float AU_MASK = 0.23561945;    // 2 pi * int_0^1/2 (1 - smoothstep(0,1,2r)) r dr = 3 pi / 40

/** Nearest periodic image in x. */
vec2 auWrap(vec2 d) { return vec2(d.x - floor(d.x + 0.5), d.y); }
