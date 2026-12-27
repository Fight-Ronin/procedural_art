#pragma once
// 016 — Remnant · what the simulation passes agree on
//
// One STEP is two sweeps, one per axis, and one substep of the chain is one
// sweep (meta.json "lockstep"). The axis order alternates between steps —
// x y, y x, x y ... — which is Strang's (1968) splitting written out, and what
// makes two one-dimensional updates second-order in two dimensions.
//
// Lengths are in units of the frame's short side, so a cell is 1 / short.

#include "gas/euler.glsl"

const float RN_GAMMA = 5.0 / 3.0;
const float RN_CFL   = 0.4;
// Density and pressure floors. Not conservative: a cell that hits one gains
// mass or energy from nowhere, so they sit far under anything the picture shows.
const vec2  RN_FLOOR = vec2(1.0e-3, 1.0e-5);

/** The shock has arrived when this pressure (five times the medium's) is met
    within this distance of the frame. */
const float RN_ARRIVED = 0.05;
const float RN_MARGIN  = 0.035;

/** The star sits off centre, toward the wall, so the finished shell is centred. */
const vec2 RN_CENTRE = vec2(0.04, -0.05);

/** Sweeps completed so far; the ordinal of the sweep now running. */
int rnSweep() { return paSample; }

/** True on the first sweep of a step, when the time step is chosen. */
bool rnFirst() { return (rnSweep() & 1) == 0; }

/** The axis of this sweep as a cell offset: (1,0) or (0,1). */
ivec2 rnAxis() {
    int s = rnSweep();
    return ((s + s / 2) & 1) == 0 ? ivec2(1, 0) : ivec2(0, 1);
}

/** The source texels [lo, hi) under texel `a` of this pass. Together the spans
    cover the source, whichever grid is the finer. */
void rnSpan(ivec2 a, ivec2 source, out ivec2 lo, out ivec2 hi) {
    ivec2 n = ivec2(uFullRes);
    lo = a * source / n;
    hi = max(lo + 1, ((a + 1) * source + n - 1) / n);
}

/** Cell centre, origin at the middle of the frame, short side = 1. */
vec2 rnPos(vec2 fragCoord) {
    return (fragCoord - 0.5 * uFullRes) / min(uFullRes.x, uFullRes.y);
}

/**
 * Primitive state of a cell, floored. Every read of the gas goes through here.
 *
 * Flooring on write is not enough. The ejecta move at Mach 50 and more, so E is
 * nearly all kinetic and the pressure is what two large numbers leave over;
 * in float32 that difference can come back negative from a state that was
 * written positive. The sound speed is then the root of a negative number.
 */
vec4 rnPrim(vec4 U) {
    vec4 W = gasPrim(vec4(max(U.x, RN_FLOOR.x), U.yzw), RN_GAMMA);
    W.w = max(W.w, RN_FLOOR.y);
    return W;
}

/** The initial condition's knobs, declared in every pass that seeds itself. */
struct RnSetup {
    float mass;      // ejecta mass, at fixed energy
    float contrast;  // rms of the medium's log density
    float wall;      // extra density of the cloud wall
    bool medium;     // false for a pass that only wants the ejecta: skips the clouds
};
