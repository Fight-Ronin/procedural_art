#pragma once
#include "gas/euler.glsl"

/**
 * Second-order reconstruction for a Godunov scheme: limited slopes, and
 * Hancock's half-step predictor (van Leer 1984).
 */

float gasMinmod(float a, float b) {
    return a * b <= 0.0 ? 0.0 : (abs(a) < abs(b) ? a : b);
}

/**
 * Monotonized-central slope (van Leer 1977) from the two one-sided
 * differences: the central difference where the data is smooth, never more than
 * twice the smaller side, zero at an extremum. That last clause is what keeps
 * the scheme from inventing new maxima at a shock.
 */
float gasSlope(float dl, float dr) {
    return gasMinmod(0.5 * (dl + dr), 2.0 * gasMinmod(dl, dr));
}

vec4 gasSlope(vec4 dl, vec4 dr) {
    return vec4(gasSlope(dl.x, dr.x), gasSlope(dl.y, dr.y),
                gasSlope(dl.z, dr.z), gasSlope(dl.w, dr.w));
}

/**
 * The state of a cell half a time step on, from its slope `d` (per cell) and
 * `k` = dt / h, by the primitive form of the equations. The face values are
 * then this plus and minus d / 2.
 */
vec4 gasHalfStep(vec4 W, vec4 d, float k, float g) {
    return W - 0.5 * k * vec4(W.y * d.x + W.x * d.y,
                              W.y * d.y + d.w / W.x,
                              W.y * d.z,
                              W.y * d.w + g * W.w * d.y);
}

/**
 * Both face states of a cell: `lo` at its -x face, `hi` at its +x face.
 *
 * Where the linear profile would give a face a density or a pressure under the
 * floor, the cell falls back to its own value at both faces — first order,
 * there and for that step only. The strong rarefaction inside a blast reaches
 * this; without it the sound speed takes the root of a negative number and one
 * NaN spreads a cell per step.
 */
void gasFaces(vec4 Wm, vec4 W, vec4 Wp, float k, float g, vec2 floors,
              out vec4 lo, out vec4 hi) {
    vec4 d = gasSlope(W - Wm, Wp - W);
    vec4 h = gasHalfStep(W, d, k, g);
    lo = h - 0.5 * d;
    hi = h + 0.5 * d;
    if (min(lo.x, hi.x) < floors.x || min(lo.w, hi.w) < floors.y) {
        lo = W;
        hi = W;
    }
}
