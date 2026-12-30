#include "./jelly.glsl"
uniform float uOrgans;    // @param 0 .. 3 = 1 "organs"
in vec3 vP, vN;
in vec4 vF;
flat in int vKind;

void mainFragment(out vec4 light) {
    float f = vF.x, a = vF.y, nv = abs(dot(normalize(vN), jfView(vP)));
    float w; vec3 c;
    if (vKind == 0) {
        float rib = pow(abs(sin(a)), 8.0);
        float tex = 0.25 + 1.1 * pow(0.5 + 0.5 * jfNoise(vec3(cos(a) * 11.0, sin(a) * 11.0, f * 2.2), 3), 2.0);
        float end = 1.0 - smoothstep(0.50, 1.0, f + 0.10 * jfNoise(vec3(cos(a) * 2.0, sin(a) * 2.0, f * 4.0), 5));
        w = (0.62 * tex * (0.45 + 0.55 * smoothstep(0.0, 0.25, f)) + 0.28 * rib) * end;
        c = vec3(1.0, 0.93, 0.84);
    } else {
        w = 0.40 * smoothstep(0.0, 0.3, f) * (0.6 + 0.6 * jfNoise(vec3(cos(a) * 5.0, sin(a) * 5.0, f * 3.0), 4));
        c = vec3(0.95, 0.95, 1.0);
    }
    // The path through a wall of some thickness, as on the skin: a fold seen
    // along itself is as bright as the blur lets it be, and its outline is soft.
    float t = min((0.004 + vF.w) / 0.03, 0.25), path = (nv - sqrt(max(nv * nv - 2.0 * t, 0.0))) / t;
    light = vec4(uOrgans * vF.z * w * path * c, 0.0);
}
