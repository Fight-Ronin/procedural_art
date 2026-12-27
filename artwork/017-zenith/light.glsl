#pragma once
// 017 — Zenith · a point on an arc, shared by the two scatter passes
#include "./arcs.glsl"

/**
 * Brightness along an arc, a function of the LABEL alone. The structure is
 * therefore carried by the electrons: rays stretch, crowd and fold with the
 * curve, and cannot read as spots, which a 2D noise did.
 */
float auRays(float x, int k, float time, int seed) {
    float s = 0.0, amp = 1.0, f = 18.0, sum = 0.0;
    for (int o = 0; o < 6; ++o) {
        // Octaves drift at different speeds, so the rays shimmer in place.
        float p = x * f + time * (o % 2 == 0 ? 1.0 : -1.3) * (1.0 + 0.7 * float(o));
        float i = floor(p), q = quintic(p - i);
        float h0 = hash21(vec2(mod(i, f) + 0.5, float(k * 97 + o * 13 + seed * 389) + 0.5));
        float h1 = hash21(vec2(mod(i + 1.0, f) + 0.5, float(k * 97 + o * 13 + seed * 389) + 0.5));
        s += amp * (mix(h0, h1, q) * 2.0 - 1.0);
        sum += amp * amp;
        amp *= 0.80; f *= 2.0;
    }
    return s / sqrt(sum / 3.0);        // unit variance, near enough
}

/**
 * The curve at label x in [0,1): Catmull-Rom through the vortices. `side` is
 * the unit normal, `stretch` the length of curve per unit of label, 1 at birth.
 */
vec2 auCurve(sampler2D state, int k, float x, out vec2 side, out float stretch) {
    float p = x * float(AU_LABELS) - 0.5;
    int j = int(floor(p));
    float t = p - float(j);
    vec2 P[4];
    for (int e = 0; e < 4; ++e) {
        int n = j - 1 + e;
        // Positions are unwrapped, so a neighbour across the seam is one period on.
        float turn = n < 0 ? -1.0 : (n >= AU_LABELS ? 1.0 : 0.0);
        P[e] = texelFetch(state, auTexel(state, k, n), 0).xy + vec2(turn, 0.0);
    }
    vec2 a = 2.0 * P[1], b = P[2] - P[0];
    vec2 c = 2.0 * P[0] - 5.0 * P[1] + 4.0 * P[2] - P[3];
    vec2 d = 3.0 * (P[1] - P[2]) + P[3] - P[0];
    vec2 tan_ = b + t * (2.0 * c + 3.0 * t * d);
    stretch = 0.5 * length(tan_) * float(AU_LABELS);
    side = normalize(vec2(-tan_.y, tan_.x) + vec2(0.0, 1.0e-9));
    return 0.5 * (a + t * (b + t * (c + t * d)));
}

/**
 * Point `index` of `count`: where it is and how much light it carries.
 *
 * `feed` says what stretching does to the light. At 0 the electrons are a fixed
 * number per label, and all of it ends up in the cores of the curls. At 1 they
 * keep raining evenly on every kilometre of arc, however long it has become. An
 * arc is fed from above, so the truth is not 0; the value in between is chosen
 * for the picture. The arc is sharp on one side and trails off on the other.
 */
void auPoint(sampler2D state, int index, int count, int step, float rays,
             float shimmer, float skirt, float feed, int seed, out vec2 p, out float flux, out float spread) {
    int k = index % AU_ARCS, n = index / AU_ARCS, per = count / AU_ARCS;
    float x = (float(n) + 0.5) / float(per);
    ivec2 now = auAge(k, step);
    vec2 side; float stretch;
    p = auCurve(state, k, x, side, stretch);
    // Golden-ratio sequence across the arc, so neighbours on the curve spread
    // evenly. The skirt is covered uniformly and its fall-off is in the WEIGHT:
    // importance-sampled, its far points are few and bright, and near the
    // vanishing point each one was drawn out into a dash.
    float r = fract(float(n) * 0.618033988749895);
    float o = max(r - 0.45, 0.0) / 0.55 * 4.0;
    float w = r < 0.45 ? 1.0 : 4.0 * exp(-o);
    // Wider sprites where the skirt is thin, or its points show as a lattice.
    spread = 1.0 + 1.25 * smoothstep(0.0, 1.5, o);
    // The flow is incompressible: an arc drawn out by some factor is thinner by
    // the same factor.
    p += side * auSign(k) * o * skirt / max(stretch, 1.0);
    float e = auRays(x, k, float(step) * AU_DT * shimmer, seed + now.x * 7);
    flux = w * auLife(now.y) * pow(clamp(stretch, 0.2, 40.0), feed) * exp(rays * clamp(e, -2.6, 2.2) - 0.35 * rays)
         * (0.7 + 0.6 * auHash(k, now.x, 3, seed)) / float(per);
}
