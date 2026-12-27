// 016 — Remnant · image
//
// Four things are drawn, in this order of importance:
//
//   the gas       emission by temperature and by origin (look.glsl)
//   the shocks    a thin line where the PRESSURE jumps
//   the medium    dark, and visible only where the remnant lights it
//   the star      what is left of the core: the one point in the pupil
//
// WHY PRESSURE AND NOT DENSITY FOR THE LINES. Density also jumps at a contact,
// and the ejecta's surface is one long crumpled contact: edges from the density
// etched every curl in the picture. Pressure is continuous there, so what is
// left are the shocks, which are otherwise invisible in the thin gas.
//
// A CROSS-SECTION, NOT A PHOTOGRAPH. The simulation is two-dimensional. A real
// remnant is a shell seen in projection, brightest at its limb.

#include "./solver.glsl"
#include "./look.glsl"

uniform sampler2D uGas;     // @buffer gas "conserved state"
uniform sampler2D uTracer;  // @buffer tracer "ejecta"
uniform sampler2D uMean;    // @buffer mean "smoothed density"
uniform sampler2D uTrend;   // @buffer trend "neighbourhood density"
uniform sampler2D uGlow;    // @buffer glow "light on the medium"
uniform sampler2D uClock;   // @buffer clock "time"

uniform float uMedium;  // @param 0.0 .. 2.0 = 0.6 "light on the medium"
uniform float uShocks;  // @param 0.0 .. 2.0 = 1.0 "shock lines"
uniform float uStar;    // @param 0.0 .. 3.0 = 1.0 "neutron star"
uniform vec3  uShell;   // @color = #37dbee "shell"
uniform vec3  uHot;     // @color = #4262bc "hot gas"
uniform vec3  uGold;    // @color = #ffbc68 "dense ejecta"
uniform vec3  uEmber;   // @color = #cd6c34 "thin ejecta"

/**
 * The star's velocity: a supernova kicks its remnant. Direction and size are
 * CHOSEN, to keep the star inside the pupil, which the reverse shock closes
 * from the wall's side. It has no effect on the gas.
 */
const vec2 KICK = vec2(-0.63, 0.63);

/** 1 at the explosion, gone after a few `scale`; in rnAge's stretched time. */
float rnFade(float t, float scale) { return exp(-pow(max(t, 0.0) / scale, 2.0 / 3.0)); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = paUv(fragCoord);
    ivec2 n = textureSize(uGas, 0);
    vec4 clock = texelFetch(uClock, ivec2(0), 0);
    float age = rnAge(clock.g);

    // One 4x4 neighbourhood: log density, log pressure and ejecta fraction
    // through a cubic B-spline, and the gradient of log pressure per cell from
    // the same weights. Logs, because the fields span four decades and a mean
    // of the values themselves is a mean of the largest.
    vec2 g = uv * vec2(n) - 0.5;
    ivec2 i = ivec2(floor(g));
    vec2 f = g - floor(g);
    vec4 bx = rnSpline(f.x), by = rnSpline(f.y), dx = rnSplineD(f.x), dy = rnSplineD(f.y);
    float lr = 0.0, lp = 0.0, c = 0.0, gate = 0.0;
    vec2 dlp = vec2(0.0);
    for (int y = 0; y < 4; ++y)
        for (int x = 0; x < 4; ++x) {
            ivec2 q = clamp(i + ivec2(x - 1, y - 1), ivec2(0), n - 1);
            vec4 W = rnPrim(texelFetch(uGas, q, 0));
            float w = bx[x] * by[y], l = log(W.w);
            lr += w * log(W.x);
            lp += w * l;
            c += w * sat(texelFetch(uTracer, q, 0).r / W.x);
            dlp += l * vec2(dx[x] * by[y], bx[x] * dy[y]);
            gate += w * sat((W.w - 0.25) / 0.5);
        }
    float trend = rnSmooth(uTrend, uv).r;

    vec3 L = rnEmission(lr, lp, c, trend, age, RnLook(uShell, uHot, uGold, uEmber));

    // Only where one side of the jump is hot. The gate goes through the same
    // spline, not a maximum over the cells: a maximum switches from cell to
    // cell, and at print size the outline came out as a staircase.
    float line = min(max(length(dlp) - 0.08, 0.0), 0.5) * 2.0 * sat(2.0 * gate);
    L += uShocks * line * (0.22 + 0.25 * c) * rnExposure(age) * vec3(0.5, 0.6, 0.75);

    // A knee in luminance before the display curve. Where the shell runs into
    // the wall it is ten times brighter than anywhere else, and all of that
    // landed on white; the log keeps the folds inside it.
    float y = dot(L, vec3(0.2126, 0.7152, 0.0722));
    const float KNEE = 1.6;
    L *= KNEE * log(1.0 + y / KNEE) / max(y, 1.0e-6);

    vec2 s = rnPos(fragCoord) - RN_CENTRE - KICK * clock.g;
    float d2 = dot(s, s);

    // The medium: density times the light that reaches it, saturating in the
    // wall, which is five times denser than the rest and would be a white slab.
    // The explosion's flash lights all of it once, before anything has moved:
    // the gas the shock is about to run into.
    float quiet = (1.0 - smoothstep(0.015, 0.04, exp(lp))) * (1.0 - smoothstep(0.01, 0.03, c));
    float rho = exp(mix(lr, rnSmooth(uMean, uv).r, 0.7));
    vec3 light = rnSmooth(uGlow, uv).rgb
               + vec3(1.0, 0.93, 0.85) * 1.6 * rnFade(clock.g, 1.5e-3) / (1.0 + d2 / (0.22 * 0.22));
    L += uMedium * quiet * pow(rho / (1.0 + rho / 4.5), 1.35) * light * vec3(0.23, 0.275, 0.34);

    // The star, and the flash it all began with. Both fades are grading.
    float core = 6.0 * exp(-d2 / (0.0021 * 0.0021)) + 0.55 * pow(1.0 + d2 / (0.005 * 0.005), -1.3);
    L += uStar * (1.0 + 160.0 * rnFade(clock.g, 6.0e-4)) * core * vec3(0.82, 0.92, 1.15);

    fragColor = vec4(L, 1.0);
}
