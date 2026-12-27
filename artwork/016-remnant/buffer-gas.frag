// 016 — Remnant · gas
//
// The compressible Euler equations on a grid: what goes in through a cell's
// faces minus what comes out. Godunov's method with MUSCL-Hancock
// reconstruction (van Leer 1984) and the HLLC flux (Toro, Spruce & Speares
// 1994), one axis per sweep.
//
//   rgba  rho, rho u, rho v, E
//
// FLOAT32 STATE. Total energy is mostly kinetic in the cold ejecta, and the
// pressure is the small difference left over; half floats do not have it. So
// meta.json declares "precision": "float32".

#include "./solver.glsl"
#include "./init.glsl"

uniform sampler2D uGas;    // @buffer gas "previous state"
uniform sampler2D uFlux;   // @buffer flux "face fluxes, this sweep"
uniform sampler2D uClock;  // @buffer clock "time step"

uniform float uMass;       // @param 3.0 .. 60.0 = 12.0 "ejecta mass"
uniform float uContrast;   // @param 0.0 .. 1.5 = 1.0 "cloud contrast"
uniform float uWall;       // @param 0.0 .. 8.0 = 4.2 "cloud wall"
uniform float uCool;       // @param 0.0 .. 6.0 = 1.2 "cooling"

/**
 * Radiative cooling, applied once per step after both sweeps: a loss rate
 * proportional to density, constant below T = 1 and falling as T^-0.7 above,
 * with a floor. The shape is that of an optically thin plasma's cooling curve;
 * the constants are not. It is what lets the shocked shell collapse into
 * filaments instead of staying a thick, smooth layer.
 */
float cooled(float T, float rho, float dt) {
    const float T0 = 0.02;
    if (T <= T0) return T;
    return max(T0, T - uCool * rho * dt * (T < 1.0 ? 1.0 : pow(T, -0.7)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) {
        vec4 W; float f;
        rnInit(rnPos(fragCoord), RnSetup(uMass, uContrast, uWall, true), W, f);
        fragColor = gasCons(W, RN_GAMMA);
        return;
    }
    ivec2 c = ivec2(fragCoord), ax = rnAxis(), top = textureSize(uGas, 0) - 1;
    float dt = texelFetch(uClock, ivec2(0), 0).r;
    float k = dt * float(min(top.x, top.y) + 1);

    vec4 U = texelFetch(uGas, c, 0);
    vec4 F0 = texelFetch(uFlux, c, 0), F1;
    ivec2 up = c + ax;
    if (all(lessThanEqual(up, top))) {
        F1 = texelFetch(uFlux, up, 0);
    } else {                                       // open boundary, see buffer-flux
        vec4 F = gasFlux(rnPrim(ax.x == 1 ? U : gasSwap(U)), RN_GAMMA);
        F1 = ax.x == 1 ? F : gasSwap(F);
    }
    U -= k * (F1 - F0);

    vec4 W = rnPrim(U);
    // The floors are written back. Left as a debt in E, the pressure deficit of
    // the cold ejecta accumulates and the centre evacuates: density 0.008 after
    // 30 steps on a 64 grid, against 0.17 for free expansion. Writing it back
    // adds energy, and only there; test/gas.test.ts measures how much.
    bool touched = U.x < RN_FLOOR.x
                || gasPrim(U, RN_GAMMA).w < RN_FLOOR.y;
    if (!rnFirst() && uCool > 0.0) {
        float T = W.w / W.x, Tc = cooled(T, W.x, dt);
        if (Tc != T) { W.w = W.x * Tc; touched = true; }
    }
    // Only rebuild the conserved state where something changed it: a round
    // trip through the primitives costs a rounding error per cell per sweep,
    // and conservation is a claim about exactly that.
    fragColor = touched ? gasCons(W, RN_GAMMA) : U;
}
