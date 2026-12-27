#pragma once
#include "core/const.glsl"

/**
 * Velocity at offset `d` from a row of vortices of circulation 1 spaced one
 * unit apart along x, counter-clockwise positive, regularised by `delta`.
 *
 * This is Krasny's (1986) vortex-blob kernel. With delta = 0 it is the exact
 * periodic Biot-Savart sum (Lamb, 1932), which is singular at the vortex; the
 * delta^2 in the denominator spreads each vortex over a blob of radius about
 * delta / (sqrt(2) pi), and a sheet made of blobs rolls up into smooth spirals
 * where a sheet of points turns to noise.
 *
 * The kernel is odd in d. Total impulse, the circulation-weighted mean
 * position, is therefore conserved by any set of these whatever delta is.
 *
 * A flat row carrying unit circulation per unit length amplifies a ripple of n
 * waves per unit length at the rate
 *
 *     pi sqrt( n q^n (1 - q^n) / sinh c ),   cosh c = 1 + delta^2,   q = exp(-c)
 *
 * which is the Kelvin-Helmholtz rate pi n when delta = 0 and falls off for
 * waves shorter than the blob. test/vortex.test.ts measures it.
 *
 * Written in half angles, with the sign of y taken out. cosh - cos cancels as
 * two vortices approach, which is where the force is largest, and the sum of
 * squares does not; and exp(y) times exp(-y) is not exactly 1, so the direct
 * form is only odd to rounding, less on a rasteriser with a coarse exp.
 */
vec2 vtxPeriodic(vec2 d, float delta) {
    float s = sin(PI * d.x), c = cos(PI * d.x);
    float e = exp(min(PI * abs(d.y), 20.0)), i = 1.0 / e;
    float sh = 0.5 * (e - i), ch = 0.5 * (e + i);
    return vec2(d.y < 0.0 ? sh * ch : -sh * ch, s * c)
         / (2.0 * (sh * sh + s * s) + delta * delta);
}
