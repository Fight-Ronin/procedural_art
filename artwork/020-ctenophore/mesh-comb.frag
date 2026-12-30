// A plate is a sheet of parallel cilia. Parallel rods diffract into the cone
// square to them, so a lamp lights a plate only where the half vector is square
// to the cilium; the spacing then picks the wavelength. The iridescence of comb
// plates comes from that packing (Welch et al. 2006, Phys. Rev. E 73, 041916).
//
// The cone is geometry. The map from angle to wavelength below is TUNED, not
// derived: it spans the spectrum over one stroke.
#include "./jelly.glsl"
uniform float uLightAz, uLightEl;
uniform float uColour;    // @param 0 .. 3 = 1 "iridescence"
uniform float uCone;      // @param 0.03 .. 0.3 = 0.085 "cone width"
in vec3 vP, vAxis, vSide;
in vec4 vUv;
flat in vec4 vStroke;
flat in int vId;
in float vMass;

void mainFragment(out vec4 light) {
    float a = vUv.x, b = vUv.y, pulse = vStroke.x, rec = vStroke.y;
    // Single cilia, until they are finer than the pixel; then their average.
    float strand = floor((a + 1.0) * 38.0), blend = smoothstep(0.4, 1.0, fwidth(a) * 38.0);
    float r0 = jfRand(vId, 100 + int(strand), 1), r1 = jfRand(vId, 200 + int(strand), 1);
    float dens = mix(0.45 + 1.1 * r0, 1.0, blend);
    vec3 axis = normalize(vAxis + vSide * (0.055 * (r1 - 0.5) * (1.0 - blend) + 0.018 * (vStroke.w * 0.2)));
    vec3 n = normalize(cross(axis, vSide)), v = jfView(vP);
    float s2 = uCone * uCone + blend * 2.5e-4;

    vec3 col = vec3(0.86, 0.93, 1.0) * 0.085 * (0.55 + pow(1.0 - abs(dot(n, v)), 2.0)) * (1.0 + 1.2 * pulse);
    float wake = 0.05 + 1.25 * smoothstep(0.05, 0.55, pulse + 0.8 * rec * (1.0 - pulse));
    for (int i = 0; i < 3; i++) {
        vec3 h = v + jfLamp(i, radians(uLightAz), radians(uLightEl));
        float hl = length(h);
        h /= max(hl, 1e-4);
        float off = dot(h, axis), nh = abs(dot(h, n));
        float cone = exp(-0.5 * off * off / s2) * uCone / sqrt(s2);
        float nm = vStroke.w + 395.0 + 250.0 * smoothstep(0.30, 1.0, nh) * (0.55 + 0.45 * pulse)
                 + 26.0 * (hl - 1.5) + 46.0 * b * rec;
        col += uColour * jfLampPower(i) * cone * wake * (0.25 + nh) * 1.15 * jfLine(nm);
    }
    float edge = smoothstep(0.0, 2.0 * vUv.z + 1e-4, 1.0 - abs(a)) * smoothstep(0.0, 2.0 * vUv.w + 1e-4, b)
               * smoothstep(0.0, 2.0 * vUv.w + 1e-4, 1.0 - b);
    float shape = (1.0 + 0.9 * smoothstep(0.86, 1.0, b)) * (1.0 + 1.1 * exp(-160.0 * b * b));
    light = vec4(col * vMass * vStroke.z * dens * edge * shape, 0.0);
}
