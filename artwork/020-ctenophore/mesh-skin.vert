// The body wall: ph along uv.y, th along uv.x.
#include "./jelly.glsl"
uniform float uLightAz;   // @param -180 .. 180 = 138.5 step 0.5 "lamp azimuth"
uniform float uLightEl;   // @param -20 .. 80 = 21 step 0.5 "lamp height"
out vec3 vP, vN, vQ;
out vec2 vPh;             // ph, light mass per unit of picture area before the slant

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    JfBody b = jfBody(uTime);
    float ph = mix(0.004, PI - 0.004, uv.y), th = TAU * uv.x;
    vec3 p = jfSurf(ph, th, b.breath);
    vec4 n = jfNormal(ph, th, b.breath);
    vQ = p; vP = jfPos(b, p); vN = jfDir(b, n.xyz);
    float k = jfScale(vP.z);
    vPh = vec2(ph, sin(ph) / (n.w * k * k));
    pos = jfProject(vP);
}
