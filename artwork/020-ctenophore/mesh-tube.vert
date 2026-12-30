// Everything long and round, as ribbons facing the camera. uv.x along, uv.y across.
//   0-15  beaded lines beside each comb row      16-23  canals out to the rows
//  24-25  ridges inside the pharynx              26-27  tentacle bulbs
//  28-29  the tentacles' own cords               30     the balance organ
#include "./spine.glsl"
uniform float uFocus, uAperture;
out vec4 vF;              // f, x across, light per picture area, twist
out vec3 vQ;
flat out int vId;

/** Centre in the world, half-width in w. */
vec4 tube(int i, float f, JfBody b, JfSpine sp) {
    if (i < 16) {
        int k = i / 2; float sg = i % 2 == 0 ? -1.0 : 1.0, ph = 0.22 + 2.35 * f;
        float w = 0.085 * smoothstep(-0.05, 0.25, f) * (1.0 - smoothstep(0.7, 1.05, f));
        vec3 p = jfSurf(ph, jfRow(k) + sg * w / max(sin(ph), 0.2), b.breath) * (0.972 + 0.006 * jfNoise(vec3(f * 9.0, float(k) * 3.0, sg), 8));
        return vec4(jfPos(b, p), 0.0125);
    }
    if (i < 24) {
        int k = i - 16; float th = jfRow(k), u = 1.0 - f, sx = cos(th) > 0.0 ? 1.0 : -1.0, sy = sin(th) > 0.0 ? 1.0 : -1.0, kk = float(k) * 7.0;
        vec3 p = vec3(sx * 0.09, 0.0, 0.10) * u * u + vec3(sx * 0.30, sy * 0.16, 0.16) * 2.0 * u * f + jfSurf(1.45, th, b.breath) * 0.955 * f * f;
        float g = 4.0 * f * u;
        p.z += 0.16 * sin(f * PI) + 0.035 * jfNoise(vec3(f * 5.0, kk, 1.0), 14) * g;
        p.y += 0.09 * sin(f * PI) * sy + 0.05 * jfNoise(vec3(f * 4.0, kk, 5.0), 15) * g;
        return vec4(jfPos(b, p), 0.017 * (1.0 - 0.4 * f));
    }
    if (i < 26) {
        float sg = i == 24 ? -1.0 : 1.0, q = 0.30 + 0.55 * f;
        vec3 p = vec3(sg * 0.035 + 0.012 * jfNoise(vec3(f * 14.0, sg, 2.0), 5), sg * (0.15 - 0.10 * f) + 0.018 * jfNoise(vec3(f * 17.0, sg, 8.0), 5), -0.97 + 1.22 * q);
        return vec4(jfPos(b, p), 0.034);
    }
    if (i < 28) {
        float sg = i == 26 ? -1.0 : 1.0;
        float w = 0.062 * pow(sin(clamp(0.06 + f * 0.92, 0.0, 1.0) * PI), 0.7) * (1.0 + 0.10 * jfNoise(vec3(2.0, sg, f * 14.0), 6));
        return vec4(jfPos(b, vec3(sg * (0.36 + 0.07 * sin(f * 3.0) + 0.05 * f), 0.0, -0.12 + 0.50 * f)), w);
    }
    if (i < 30) return vec4(jfSpineAt(sp, 8.0 * f, uTime), 0.0075 * (1.0 - 0.35 * f) * (1.0 + 0.10 * jfNoise(vec3(f * 300.0, float(i), 2.0), 5)));
    vec3 o = jfSurf(0.0, 0.0, b.breath) + vec3(0.0, 0.0, -0.03);
    return vec4(jfPos(b, o) + vec3(0.06 * (f - 0.5), 0.0, 0.0), 0.030);
}

void mainVertex(int i, vec2 uv, out vec2 pos) {
    JfBody b = jfBody(uTime);
    JfSpine sp = jfSpine(b, i == 29 ? 1 : 0);
    float f = uv.x, x = uv.y * 2.0 - 1.0;
    const float E = 0.0016;
    vec4 p = tube(i, f, b, sp), p1 = tube(i, f + E, b, sp), p0 = tube(i, f - E, b, sp);
    vec2 c = jfProject(p.xyz), d = (jfProject(p1.xyz) - jfProject(p0.xyz)) / (2.0 * E);
    float per = max(length(d), 1e-5), k = jfScale(p.z), blur = jfBlur(p.z, uFocus, uAperture, pxSize());
    float h = sqrt(p.w * p.w * k * k + blur * blur);
    pos = c + vec2(-d.y, d.x) / per * (h * x);
    // Light in each tube, over its length on the picture and its width.
    float m = i < 16 ? 4.34e-4 : i < 24 ? 2.82e-4 : i < 26 ? 1.30e-3 : i < 28 ? 2.78e-3 : i < 30 ? 3.83e-3 : 1.1e-4;
    vF = vec4(f, x, m / (per * h), p.w * k / h);
    vQ = p.xyz;
    vId = i;
}
