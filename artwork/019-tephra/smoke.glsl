#pragma once
// Shared by the passes of 019. Lengths are in cells, velocities in cells per
// unit of time; anything meant to look the same on another grid is a fraction
// of uVol.x.

const float DT = 0.016;     // simulated time per frame
const float COAT = 0.30;    // age at which a set of material coordinates is replaced
const float KNEE = 0.012;   // density below which smoke is not drawn

/**
 * Cells one copy of the grain covers, about 32: a whole number of copies along
 * each side, because the box wraps round and the ray crosses the join.
 */
vec3 grainSpan(vec3 n) { return n / max(round(n / 32.0), 1.0); }

float simTime(int frame) { return float(frame) * DT; }

/** Which half-period of the two coordinate sets a moment falls in. */
int coatPhase(float t) { return int(floor(2.0 * t / COAT)); }

/** Weights of the two sets: each fades out before it is replaced (Neyret, 2003). */
vec2 coatWeights(float t) {
    vec2 a = fract(vec2(t / COAT, t / COAT + 0.5));
    return 1.0 - abs(2.0 * a - 1.0);
}

/** Squared distance to the nearest of one jittered point per cell, over a torus of m cells. */
float domes(vec3 p, int m) {
    ivec3 i = ivec3(floor(p));
    vec3 f = p - vec3(i);
    float best = 9.0;
    for (int c = 0; c < 27; c++) {
        ivec3 k = ivec3(c % 3, (c / 3) % 3, c / 9) - 1;
        uvec3 h = hashU33(uvec3(((i + k) % m + m) % m + m * 131));
        vec3 v = vec3(k) + vec3(h) * (1.0 / 4294967296.0) - f;
        best = min(best, dot(v, v));
    }
    return best;
}

/** Direction towards the lamp from its bearing and height in degrees; y is up. */
vec3 lampDir(float az, float el) {
    vec2 a = radians(vec2(az, el));
    return vec3(cos(a.y) * sin(a.x), sin(a.y), cos(a.y) * cos(a.x));
}

/** Extinction per cell of undiluted smoke: the box has the same optical depth on any grid. */
float extinction(float cells) { return 230.0 / cells; }
