// 016 — Remnant · ejecta tracer
//
//   r  rho c, where c is the mass fraction that came from the star
//
// The fifth conserved quantity, and the one that says which gas is gold. It
// does not fit in the gas texel, and it needs no Riemann problem of its own:
// it is carried by the mass flux the gas already has, so the flux through a
// face is that mass flux times c on the upwind side. Using the SAME mass flux
// is what keeps c = 1 exactly 1.
//
// Runs before the gas update, so uGas is still the state the flux came from.

#include "./solver.glsl"
#include "gas/muscl.glsl"
#include "./init.glsl"

uniform sampler2D uGas;     // @buffer gas "conserved state"
uniform sampler2D uFlux;    // @buffer flux "face fluxes, this sweep"
uniform sampler2D uTracer;  // @buffer tracer "previous"
uniform sampler2D uClock;   // @buffer clock "time step"

uniform float uMass;        // @param 3.0 .. 60.0 = 12.0 "ejecta mass"
uniform float uContrast;    // @param 0.0 .. 1.5 = 1.0 "cloud contrast"
uniform float uWall;        // @param 0.0 .. 8.0 = 4.2 "cloud wall"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) {
        vec4 W; float f;
        rnInit(rnPos(fragCoord), RnSetup(uMass, uContrast, uWall, false), W, f);
        fragColor = vec4(W.x * f, 0.0, 0.0, 1.0);
        return;
    }
    ivec2 c = ivec2(fragCoord), ax = rnAxis(), top = textureSize(uGas, 0) - 1;
    float k = texelFetch(uClock, ivec2(0), 0).r * float(min(top.x, top.y) + 1);

    float f[5], u[5];
    float self = 0.0;
    for (int e = 0; e < 5; ++e) {
        ivec2 q = clamp(c + (e - 2) * ax, ivec2(0), top);
        vec4 U = texelFetch(uGas, q, 0);
        float rc = texelFetch(uTracer, q, 0).r;
        if (e == 2) self = rc;
        f[e] = rc / U.x;
        u[e] = (ax.x == 1 ? U.y : U.z) / U.x;
    }
    // Mass flux through the lower and the upper face. The grid has no texel for
    // the face past its last cell; there it is the edge cell's own momentum.
    float m0 = texelFetch(uFlux, c, 0).x;
    ivec2 up = c + ax;
    bool inside = all(lessThanEqual(up, top));
    vec4 Uc = texelFetch(uGas, c, 0);
    float m1 = inside ? texelFetch(uFlux, up, 0).x : (ax.x == 1 ? Uc.y : Uc.z);

    float F[2];
    for (int s = 0; s < 2; ++s) {
        bool fwd = (s == 0 ? m0 : m1) >= 0.0;
        int i = s + (fwd ? 1 : 2);                  // the upwind cell
        float d = gasSlope(f[i] - f[i - 1], f[i + 1] - f[i]);
        float face = f[i] + ((fwd ? 0.5 : -0.5) - 0.5 * k * u[i]) * d;
        F[s] = (s == 0 ? m0 : m1) * face;
    }
    fragColor = vec4(self - k * (F[1] - F[0]), 0.0, 0.0, 1.0);
}
