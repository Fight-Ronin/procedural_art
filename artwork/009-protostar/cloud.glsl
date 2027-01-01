// The cloud: how much dust there is at a point. Lengths are in disc radii and the
// axis is y. Include after the parameters it reads.

const float CLOUD_R = 11.0;      // nothing outside this

struct Cloud { float env; float disc; };

float cloudSq(float x) { return x * x; }

/** Zero on one endless surface that never meets itself (Schoen, 1970). In -1 .. 1. */
float cloudGyroid(vec3 p) { return dot(sin(p), cos(p.yzx)) * 0.667; }

/** A sheet along that surface; `k` thins it. */
float cloudSheet(float g, float k) { return pow(max(1.0 - abs(g), 0.0), k); }

/**
 * Gas let go far away with a little spin falls on a parabola and lands in the disc.
 * `mu` is the cosine of a point's polar angle; this is the cosine its gas left with,
 * the largest root of m^3 + (r - 1) m = mu r (Ulrich, 1976). Newton's method from
 * above: the cubic is convex there, so it cannot overshoot.
 */
float cloudOrigin(float r, float mu) {
    float a = r - 1.0, b = mu * r, m = 1.0;
    for (int i = 0; i < 6; ++i) m -= (m * (m * m + a) - b) / max(3.0 * m * m + a, 1.0e-3);
    return clamp(m, 0.0, 1.0);
}

Cloud cloudAt(vec3 p, float t, bool fine) {
    Cloud c;
    float r = max(length(p), 0.02), R = length(p.xz);
    float m0 = cloudOrigin(r, abs(p.y) / r);
    float k = clamp((m0 * m0 + r - 1.0) / r, 0.0, 1.0);           // mu / m0, without dividing by m0
    float s0 = sqrt(max(1.0 - m0 * m0, 0.0)), s = max(R / r, 1.0e-4);

    // Undo the turn the gas has made on its way in: n0 is where on the sky it came from.
    float cd = clamp(k * s0 / s, -1.0, 1.0), sd = sqrt(1.0 - cd * cd);
    vec2 h = p.xz / max(R, 1.0e-4);
    h = vec2(h.x * cd - h.y * sd, h.x * sd + h.y * cd);
    vec3 n0 = vec3(h.x * s0, p.y < 0.0 ? -m0 : m0, h.y * s0);

    // Free fall from rest keeps (2/3) r^1.5 + t constant, so a pattern in (n0, w) falls by itself.
    float w = 0.667 * r * sqrt(r) + t * uFall;
    vec3 f = nzFold3(n0 * uFreq + vec3(0.31, 0.17, -0.27) * w * uGrain + 11.3, 4, 1.6, 0.62, uFold);
    float broad = cloudGyroid(n0 * 3.1 + w * 0.11 + 4.0);
    float g0 = cloudGyroid(f * 2.2), g1 = cloudGyroid(f.zxy * 4.7 + 3.1), g2 = cloudGyroid(f.yzx * 10.3 + 7.7);
    float g3 = fine ? cloudGyroid(f * 22.0 + 1.3) : 0.0;
    float sheet = cloudSheet(g0 + 0.10 * g2, uSharp) + 0.6 * cloudSheet(g1 + 0.12 * g3, uSharp);
    sheet *= 1.0 + 0.45 * g2 + 0.35 * g3;
    sheet = mix(0.3, sheet, smoothstep(0.05, 0.45, abs(p.y) + max(r - 1.35, 0.0)));   // strands merge as they land

    // The outflow has swept the poles clear. Its wall is a surface the gas falls along.
    float loose = smoothstep(0.7, 3.0, r);                        // tidy at the disc, ragged further out
    float edge = cos(radians(uOpen)) + mix(0.2, 1.0, loose) * (0.07 * broad + 0.05 * g0 + 0.025 * g1);
    float shut = 1.0 - smoothstep(edge - 0.03, edge + 0.03, m0);
    float wall = exp(-cloudSq((m0 - edge) / 0.035));
    float smoothed = pow(r + 0.15, -1.5) / (sqrt(1.0 + k) * (0.5 * k + m0 * m0 / r + 0.08));
    c.env = smoothed * (1.0 - smoothstep(5.0, CLOUD_R, r))
          * (shut * (0.07 + uContrast * sheet) * exp(0.45 * broad) + uWall * wall * (0.25 + sheet) + uHaze * loose * (0.15 + sheet));

    c.disc = 0.0;
    float H = 0.055 * pow(R + 0.02, 1.25) + 0.004, z = abs(p.y) / H;
    if (z < 4.5 && R < 1.35) {
        float arm = atan(p.z, p.x) * 2.0 - 7.0 * log(R + 0.05) + t * 0.10;   // trailing, as the gas turns
        float rho = 1.0 + 0.55 * sin(arm) * smoothstep(0.15, 0.5, R) + 0.25 * sin(R * 31.0 + 2.0 * sin(R * 11.0));
        c.disc = exp(-0.5 * z * z) * rho / (R + 0.1) * (1.0 - smoothstep(0.7, 1.3, R)) * smoothstep(0.03, 0.08, R);
    }
    return c;
}
