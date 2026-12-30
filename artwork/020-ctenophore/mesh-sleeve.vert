// Thin sleeves inside the body: 0 the pharynx, 1 and 2 the tentacle sheaths.
// uv.x round the sleeve, uv.y along it.
#include "./jelly.glsl"
uniform float uFocus, uAperture;
out vec3 vP, vN;
out vec4 vF;              // f, angle, mass per picture area before the slant, blur
flat out int vKind;

vec3 sleeve(int kind, float f, float a, float breath) {
    if (kind == 0) {
        float w = 0.10 + 0.33 * pow(sin(clamp(f * 1.02, 0.0, 1.0) * PI * 0.80 + 0.35), 1.2), tk = 0.075 + 0.06 * (1.0 - f);
        float pl = 1.0 + 0.16 * sin(a * 17.0 + 2.5 * jfNoise(vec3(f * 3.0, cos(a), 1.0 + sin(a)), 2))
                 + 0.10 * jfNoise(vec3(cos(a) * 6.0, sin(a) * 6.0, f * 7.0), 3);
        return vec3(cos(a) * tk * pl, sin(a) * w * (1.0 + 0.06 * jfNoise(vec3(f * 8.0, sin(a) * 2.0, 4.0), 3)), -1.17 + 1.22 * f);
    }
    float sg = kind == 1 ? 1.0 : -1.0, u = 1.0 - f;
    vec3 e = jfSurf(0.80, kind == 1 ? 0.0 : PI, breath);
    vec3 p = vec3(sg * 0.44, 0.0, 0.02) * u * u + vec3(sg * 0.50, 0.0, 0.45) * 2.0 * u * f + e * f * f;
    float q = (0.105 * u + 0.040) * (1.0 + 0.05 * jfNoise(vec3(cos(a) * 3.0, sin(a) * 3.0, f * 9.0), 4));
    return p + q * vec3(cos(a) * 0.8, sin(a), -cos(a) * 0.45 * sg);
}

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    JfBody b = jfBody(uTime);
    float f = uv.y, a = TAU * uv.x;
    const float E = 0.006;
    vec3 p = sleeve(inst, f, a, b.breath);
    vec3 c = cross(sleeve(inst, f + E, a, b.breath) - sleeve(inst, f - E, a, b.breath),
                   sleeve(inst, f, a + E, b.breath) - sleeve(inst, f, a - E, b.breath)) / (4.0 * E * E);
    float area = max(length(c), 1e-4);
    vP = jfPos(b, p); vN = jfDir(b, c / area);
    float k = jfScale(vP.z);
    // Organ light: 0.0347 in all; the pharynx has 0.36 of it, each sheath 0.0525.
    vF = vec4(f, a, (inst == 0 ? 1.988e-3 : 2.90e-4) / (area * k * k), jfBlur(vP.z, uFocus, uAperture, pxSize()) / k);
    vKind = inst;
    pos = jfProject(vP);
}
