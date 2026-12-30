// Comb plates: one instance each, 8 rows of 62. uv.x across, uv.y root to tip.
//
// At rest a plate lies flat. One quick power stroke travels along the row, and
// the recovery that follows drags the tip behind the root.
#include "./jelly.glsl"
uniform float uFocus;     // @param -1.5 .. 1.5 = 0.62 "focus depth"
uniform float uAperture;  // @param 0 .. 0.03 = 0.005 step 0.0005 "aperture"
uniform float uBeat;      // @param 0 .. 3 = 1 "beat"
const int NC = 62;
out vec3 vP, vAxis, vSide;
out vec4 vUv;             // a, b, edge softness across, along
flat out vec4 vStroke;    // pulse, recovery, brightness, tint
flat out int vId;
out float vMass;

struct Plate { vec3 root, t, n, s; float half_, len, a0, curl; };
vec3 plateAt(Plate q, float a, float b) {
    float m = q.a0 + 0.5 * q.curl * b;
    return q.root + q.t * (0.010 * (1.0 - a * a)) + q.s * (a * q.half_ * (1.0 + 0.18 * b))
         + q.n * (0.012 - 0.010 * a * a) + (q.t * cos(m) + q.n * sin(m)) * (q.len * (1.0 - 0.06 * a * a) * b);
}

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    JfBody bd = jfBody(uTime);
    int k = inst / NC, j = inst - k * NC;
    float f = (float(j) + 0.5 + 0.12 * (jfRand(inst, 1, 3) - 0.5)) / float(NC);
    float ph = 0.30 + 2.10 * f, th = jfRow(k);
    float taper = smoothstep(-0.04, 0.16, f) * (1.0 - smoothstep(0.80, 1.05, f));
    float phase = TAU * (f * 2.6 + uTime * 0.95 * uBeat) + float(k / 2) * 1.35 + 0.09 * (jfRand(inst, 2, 3) - 0.5);
    float pulse = exp(3.2 * (cos(phase) - 1.0)), rec = exp(2.2 * (cos(phase - 1.5) - 1.0));

    Plate q;
    vec3 p0 = jfSurf(ph, th, bd.breath);
    vec4 n = jfNormal(ph, th, bd.breath);
    q.root = jfPos(bd, p0); q.n = jfDir(bd, n.xyz);
    q.t = normalize(jfDir(bd, jfSurf(ph + 0.02, th, bd.breath) - p0));
    q.s = cross(q.n, q.t);
    q.half_ = 0.022 + 0.054 * taper; q.len = 0.060 + 0.058 * taper;
    q.a0 = 0.16 + 1.25 * pulse;
    q.curl = -0.10 + 0.35 * pulse - 1.25 * rec * (0.35 + pulse);

    float a = uv.x * 2.0 - 1.0, b = uv.y;
    vec3 p = plateAt(q, a, b);
    // Picture-space sides of a unit of (a, b), widened by the blur so a plate
    // seen edge-on is a line of the right brightness and not a gap.
    vec2 c = jfProject(p), da = (jfProject(plateAt(q, a + 0.02, b)) - c) / 0.02, db = (jfProject(plateAt(q, a, b + 0.02)) - c) / 0.02;
    float h = jfBlur(p.z, uFocus, uAperture, pxSize()) + 0.0004;
    vec2 tdir = db / max(length(db), 1e-6), side = vec2(-tdir.y, tdir.x);
    if (dot(side, da) < 0.0) side = -side;
    vec2 wa = da + side * h, wb = db + tdir * 2.0 * h;
    pos = c + side * (h * a) + tdir * (h * (2.0 * b - 1.0));
    float fold = wa.x * wb.y - wa.y * wb.x, least = h * length(wb);
    vMass = 1.93e-4 / sqrt(fold * fold + 2.0 * least * least + 1e-18);
    vUv = vec4(a, b, h / max(length(wa), 1e-6), h / max(length(wb), 1e-6));

    float ang = q.a0 + q.curl * b;
    vP = p; vAxis = q.t * cos(ang) + q.n * sin(ang); vSide = normalize(q.s + q.n * (0.22 * a));
    float near = dot(q.n, jfView(p)) > 0.0 ? 1.0 : 0.55;
    vStroke = vec4(pulse, rec, near * (0.25 + 0.75 * taper), 5.0 * (jfRand(inst, 8, 9) - 0.5));
    vId = inst;
}
