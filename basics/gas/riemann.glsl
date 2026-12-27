#pragma once
#include "gas/euler.glsl"

/**
 * Approximate Riemann solvers: the flux through a face between two states.
 *
 * Both take primitive states with `u` normal to the face, and bound the fan by
 * the direct wave-speed estimates of Davis (1988).
 */

/** x: slowest signal, y: fastest signal. */
vec2 gasFan(vec4 L, vec4 R, float g) {
    float cl = gasSound(L, g), cr = gasSound(R, g);
    return vec2(min(L.y - cl, R.y - cr), max(L.y + cl, R.y + cr));
}

/**
 * HLLC (Toro, Spruce & Speares 1994).
 *
 * Three waves: the two outer signals of HLL and the contact between them. The
 * contact is the point. Across it pressure and normal velocity are continuous
 * and density is not, and a solver that lumps the fan into one average state
 * smears that density jump at every step, moving or not. In a supernova
 * remnant the contact is the surface between the ejecta and the swept-up gas:
 * the surface that is Rayleigh-Taylor unstable, and therefore the picture.
 *
 * A stationary contact is preserved exactly; test/gas.test.ts holds this to
 * that and shows `gasHll` failing it.
 */
vec4 gasHllc(vec4 L, vec4 R, float g) {
    vec2 s = gasFan(L, R, g);
    if (s.x >= 0.0) return gasFlux(L, g);
    if (s.y <= 0.0) return gasFlux(R, g);

    float ml = L.x * (s.x - L.y), mr = R.x * (s.y - R.y);   // mass flux into each outer wave
    // ml < 0 < mr strictly: s.x < L.y and s.y > R.y by a sound speed each.
    float sm = (R.w - L.w + ml * L.y - mr * R.y) / (ml - mr);

    bool left = sm >= 0.0;
    vec4 W = left ? L : R;
    float sk = left ? s.x : s.y;
    float m = left ? ml : mr;
    vec4 U = gasCons(W, g);
    float rho = m / (sk - sm);
    vec4 star = rho * vec4(1.0, sm, W.z, U.w / W.x + (sm - W.y) * (sm + W.w / m));
    return gasFlux(W, g) + sk * (star - U);
}

/**
 * HLL (Harten, Lax & van Leer 1983): one average state between the two outer
 * signals. Kept as the CONTROL for the probes — it is consistent, conservative
 * and stable, and it diffuses contacts.
 */
vec4 gasHll(vec4 L, vec4 R, float g) {
    vec2 s = gasFan(L, R, g);
    if (s.x >= 0.0) return gasFlux(L, g);
    if (s.y <= 0.0) return gasFlux(R, g);
    return (s.y * gasFlux(L, g) - s.x * gasFlux(R, g)
            + s.x * s.y * (gasCons(R, g) - gasCons(L, g))) / (s.y - s.x);
}
