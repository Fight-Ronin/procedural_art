// Side filaments: 210 on each tentacle, all from one side of it. uv.x along, uv.y across.
//
// A filament leaves its tentacle square to it and bends into the water's way.
// Neighbours share that way, so they bend alike. On the left tentacle the side
// they grow from turns half round the cord, by way of the camera: a side that
// flipped instead left a tangle where the cord runs along the current.
#include "./spine.glsl"
uniform float uFocus, uAperture;
uniform float uSway;      // @param 0 .. 2 = 1 "sway"
const int NT = 210, NS = 40;
out vec4 vF;              // g, x across, light per picture area, bead phase

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    JfBody b = jfBody(uTime);
    int e = inst / NT, k = inst - e * NT;
    JfSpine sp = jfSpine(b, e);
    float f = (float(k) + 0.5 + 0.75 * (jfRand(inst, 0, 1) - 0.5)) / float(NT), u = 8.0 * f, fe = float(e), T = uTime;
    vec3 x = jfSpineAt(sp, u, T), dir = normalize(jfSpineAt(sp, u + 0.004, T) - jfSpineAt(sp, u - 0.004, T));
    vec3 n = normalize(cross(dir, vec3(0.0, 0.0, 1.0))) * (e == 0 ? 1.0 : -1.0);
    float turn = smoothstep(1.9, 4.9, u), side = e == 1 ? 1.0 : abs(cos(PI * turn));
    if (e == 0) n = n * cos(PI * (1.0 - turn)) + vec3(0.0, 0.0, sin(PI * (1.0 - turn)));

    vec3 way = normalize(vec3(e == 1 ? 0.50 + 0.22 * sin(u * 0.6 - T * 0.45) : mix(0.78, -0.34, turn) + 0.12 * sin(u * 0.75 - T * 0.45),
                              -1.0, 0.18 * sin(u * 0.8 + T * 0.3) + (1.0 - side) * 0.55));
    vec3 d = normalize(way * (0.30 + 0.5 * (1.0 - side)) - dir * (0.38 * side) + n * 0.80);
    float len = (0.05 + 0.90 * smoothstep(0.15, 2.6, u)) * (0.86 + 0.16 * sin(u * 1.7 + fe) + 0.08 * sin(u * 4.3))
              * (1.0 + 0.15 * jfGauss(inst, 1, 1)) * (1.0 - 0.25 * f) * (e == 1 ? 0.8 : 1.0);
    if (jfRand(inst, 2, 1) < 0.035) len *= 0.45;
    len = max(len, 0.01);
    float bend = (1.0 + 0.30 * sin(u * 0.9)) * (1.0 + 0.14 * jfGauss(inst, 3, 1));
    way = normalize(way + vec3(0.17 * jfGauss(inst, 4, 1), 0.0, 0.16 * jfGauss(inst, 5, 1)));

    int stop = int(uv.x * float(NS) + 0.5);
    float ds = len / float(NS), stiff = bend * ds / (0.30 + 0.70 * len);
    for (int j = 0; j < stop; j++) {
        float g = (float(j) + 0.5) / float(NS);
        vec3 w = uSway * vec3((0.5 + side) * sin(x.y * 2.9 + u * 0.8 - T * 1.1 + float(k) * 0.02), 0.0, 0.35 * sin(x.y * 3.1 + x.x * 2.0 - T * 0.8));
        d = normalize(d + (way + w * g) * (stiff * (0.7 + 2.6 * g)));
        x += d * ds;
    }
    float g = uv.x, r = 0.0022 * (1.0 - 0.6 * g), s = jfScale(x.z), blur = jfBlur(x.z, uFocus, uAperture, pxSize());
    float h = sqrt(r * r * s * s + blur * blur);
    vec2 t = d.xy * s + jfProject(x) * d.z / (JF_DIST - x.z);
    float tl = max(length(t), 0.02);
    float acr = uv.y * 2.0 - 1.0;
    pos = jfProject(x) + vec2(-t.y, t.x) / tl * (h * acr);
    float dens = 0.35 + 1.92 * jfRand(inst, 6, 1) * jfRand(inst, 7, 1);
    vF = vec4(g, acr, 2.40e-4 * (e == 1 ? 0.55 : 1.0) * dens / (tl * h), g * len * 70.0 + float(inst) * 3.7);
}
