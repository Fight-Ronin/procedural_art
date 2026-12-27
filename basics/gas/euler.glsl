#pragma once

/**
 * The compressible Euler equations of an ideal gas, at a point.
 *
 *   U = (rho, rho u, rho v, E)      conserved
 *   W = (rho, u, v, p)              primitive
 *   E = p / (gamma - 1) + rho (u^2 + v^2) / 2
 *
 * Everything here treats +x as the sweep direction: `u` is the velocity normal
 * to a face and `v` the one along it. A sweep in y is the same code on swapped
 * components — `gasSwap` in, `gasSwap` out. The swap is a reflection rather
 * than a rotation, and the equations do not know the difference.
 */

/** Exchange the two velocity (or momentum) components. Its own inverse. */
vec4 gasSwap(vec4 q) {
    return q.xzyw;
}

vec4 gasPrim(vec4 U, float g) {
    vec2 v = U.yz / U.x;
    return vec4(U.x, v, (g - 1.0) * (U.w - 0.5 * dot(U.yz, v)));
}

vec4 gasCons(vec4 W, float g) {
    return vec4(W.x, W.x * W.yz, W.w / (g - 1.0) + 0.5 * W.x * dot(W.yz, W.yz));
}

float gasSound(vec4 W, float g) {
    return sqrt(g * W.w / W.x);
}

/** Flux of the conserved quantities through a face whose normal is +x. */
vec4 gasFlux(vec4 W, float g) {
    float m = W.x * W.y;
    float E = W.w / (g - 1.0) + 0.5 * W.x * dot(W.yz, W.yz);
    return vec4(m, m * W.y + W.w, m * W.z, (E + W.w) * W.y);
}

/**
 * The fastest signal through a cell, over both axes: what the time step is
 * limited by. A split scheme is stable for dt max(|u| + c, |v| + c) / h < 1.
 */
float gasSignal(vec4 W, float g) {
    return max(abs(W.y), abs(W.z)) + gasSound(W, g);
}
