// The other half of MacCormack (Selle et al., 2008), then what acts on the
// smoke: buoyancy, the vents, and its slow thinning.
#include "./smoke.glsl"

uniform sampler2D uAir;   // @buffer air
uniform sampler2D uGuess; // @buffer guess
uniform sampler2D uPathU; // @buffer pathU
uniform sampler2D uPathV; // @buffer pathV
uniform sampler2D uPathW; // @buffer pathW
uniform sampler2D uPathS; // @buffer pathS

uniform float uVent; // @param 0.6 .. 1.5 = 1 "eruption"
uniform float uThin; // @param 0.05 .. 0.3 = 0.125 "thinning"
uniform float uHeat; // @param 0.2 .. 1.2 = 0.62 "buoyancy"
uniform float uRise; // @param 0.04 .. 0.24 = 0.11 "updraft"

layout(location = 0) out vec4 oAir;

const float EVERY = 0.037;
const float LONGEST = 0.8;  // the longest one lasts

/** Uneven speed across a vent: 26 waves, so a burst is torn rather than a disc. */
float ragged(vec2 p, float t) {
    float s = 0.0;
    for (int i = 0; i < 26; i++) {
        float f = float(i);
        vec2 k = vec2(3.0 + mod(f * 7.0, 15.0), mod(f * 11.0, 37.0) - 18.0);
        s += sin(6.2831853 * dot(k, p) + f * 2.4 + t * (mod(f * 3.7, 10.0) - 5.0));
    }
    return s / 5.0;
}

/** Smoke at a point of the floor. Bursts are numbered from the start of time. */
float vents(vec2 p, float t) {
    float s = 0.0;
    int last = int(floor(t / EVERY));
    for (int i = 0; i <= int(LONGEST / EVERY) + 1; i++) {
        uint k = uint(last - i + 64);
        uvec3 h = hashU33(uvec3(k, uint(uSeed), 77u));
        float age = (t - float(last - i) * EVERY) / mix(0.35, LONGEST, hashUnit(h.x));
        if (age <= 0.0 || age >= 1.0) continue;
        // The R2 sequence (Roberts, 2018): successive bursts fill the gaps the
        // earlier ones left. Independent positions leave holes the size of the frame.
        uvec2 at = k * uvec2(3242174889u, 2447445414u) + hashU22(uvec2(uint(uSeed), 5u)) + (h.yz >> 3);
        vec2 d = abs(p - vec2(hashUnit(at.x), hashUnit(at.y)));
        d = min(d, 1.0 - d) * vec2(1.0, uVol.z / uVol.x);
        float r = uVent * mix(0.05, 0.145, hashUnit(hashU11(h.x))) * sqrt(sin(3.14159265 * age));
        s = max(s, clamp((1.05 - length(d) / max(r, 1.0e-3)) * 5.0, 0.0, 1.0));
    }
    return s;
}

void mainVolume(ivec3 c) {
    vec3 x = vec3(c);
    vec4 guess = paCellOf(uGuess, c);
    mat4x3 path = mat4x3(paCellOf(uPathU, c).xyz, paCellOf(uPathV, c).xyz,
                         paCellOf(uPathW, c).xyz, paCellOf(uPathS, c).xyz);

    // Trace the guess forwards again; half of what fails to come back is the error.
    vec4 back = vec4(paTrilinear(uGuess, x + path[0]).x, paTrilinear(uGuess, x + path[1]).y,
                     paTrilinear(uGuess, x + path[2]).z, paTrilinear(uGuess, x + path[3]).w);
    vec4 next = guess + vec4(0.42, 0.42, 0.42, 0.5) * (paCellOf(uAir, c) - back);
    // Outside the values it was interpolated from, the correction is a ripple: drop it.
    vec4 lo = vec4(1.0e9), hi = -lo;
    for (int f = 0; f < 4; f++) {
        ivec3 i = ivec3(floor(x - path[f]));
        for (int k = 0; k < 8; k++) {
            float s = paCellOf(uAir, i + ivec3(k & 1, (k >> 1) & 1, k >> 2))[f];
            lo[f] = min(lo[f], s); hi[f] = max(hi[f], s);
        }
    }
    next = mix(next, guess, min(vec4(1.0), vec4(lessThan(next, lo)) + vec4(greaterThan(next, hi))));

    // Lighter than the average, so it rises relative to it; the average itself is held at the updraft.
    vec4 mean = paMean(uAir);
    float here = 0.5 * (guess.w + paCellOf(uGuess, c - ivec3(0, 1, 0)).w);
    next.y += DT * uHeat * uVol.x * (here - mean.w) + uRise * uVol.x - mean.y;

    float t = simTime(uFrame), h = x.y / uVol.y;
    if (h < 0.047) {
        vec2 p = vec2(x.x, x.z + 0.5) / uVol.xz;
        float s = vents(p, t);
        next = vec4(next.x * 0.6, s * (1.0 + 0.7 * ragged(p, t)) * uVol.x * 0.16, next.z * 0.6, s);
    }
    // The top is an exit: only the smoke is taken out, since stopping the air would pile it into a lid.
    next.w *= 1.0 - 0.28 * clamp((h - 0.8) / 0.15, 0.0, 1.0);
    // Smoke caught in the air sinking between the plumes is drawn into threads that
    // read as drips, so there it thins faster. By eye, not physics.
    float sink = clamp(-paCellOf(uAir, c).y / (0.15 * uVol.x), 0.0, 1.0);
    next.w = max(0.0, next.w * (1.0 - 0.12 * DT) - uThin * (1.0 + 4.0 * sink) * DT);
    oAir = next;
}
