#include "./jelly.glsl"
uniform float uLightAz, uLightEl;
uniform float uSkin;      // @param 0 .. 3 = 1 "skin"
uniform float uHaze;      // @param 0 .. 3 = 1 "haze inside"
in vec3 vP, vN, vQ;
in vec2 vPh;

void mainFragment(out vec4 light) {
    vec3 n = normalize(vN), v = jfView(vP);
    float nv = abs(dot(n, v)), ph = vPh.x;
    vec2 dir = normalize(vQ.xy + 1e-6);
    float fib = 0.75 + 0.25 * jfNoise(vec3(dir * 22.0, ph * 1.6), 5) + 0.20 * jfNoise(vec3(dir * 70.0, ph * 3.0), 6)
              + 0.16 * jfNoise(vec3(dir * 8.0, ph * 34.0), 7);
    vec3 l0 = jfLamp(0, radians(uLightAz), radians(uLightEl)), l1 = jfLamp(1, radians(uLightAz), radians(uLightEl));
    float lit = 0.30 + 0.70 * smoothstep(-0.7, 0.9, dot(n, l0)) + 0.30 * smoothstep(0.0, 1.0, dot(n, l1));
    float limb = 0.30 + 1.5 * pow(1.0 - nv, 3.0);

    // Path through a shell of thickness T on a unit sphere, over T: 1/nv where
    // the wall is met squarely, and falling to nothing exactly at the outline.
    const float T = 0.026;
    float path = (nv - sqrt(max(nv * nv - 2.0 * T, 0.0))) / T;

    vec3 wob = 0.018 * jfNoise(vQ * 9.0, 31) * vec3(1.0, -1.0, 0.0);
    float glint = dot(n, v) > 0.0 ? 70.0 * pow(max(dot(normalize(n + wob), normalize(v + l0)), 0.0), 3500.0) : 0.0;
    light.rgb = uSkin * 4.03e-3 * vPh.y * path * (fib * lit * limb + glint) * vec3(0.72, 0.86, 1.0);

    // Haze through the volume: near wall minus far wall is the depth between
    // them, so the two layers of the mesh integrate it with no march.
    float depth = gl_FrontFacing ? -vP.z : vP.z;
    light.rgb += uHaze * 0.0185 * depth * vec3(0.62, 0.80, 1.0);
    light.a = 0.0;
}
