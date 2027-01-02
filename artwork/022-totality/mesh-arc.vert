// The prominences: a fine ribbon along each thread. uv.x along, uv.y across.
#include "./sky.glsl"
uniform sampler2D uArcs;    // @buffer arcs
uniform float uFace;
out vec3 vAt;
out vec2 vArc;              // across, light

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    int k = int(uv.x * 13.0 + 0.5);
    vec4 p = texelFetch(uArcs, sunTexel(inst, k, 4), 0);
    pos = vec2(9.0);
    vAt = vec3(0.0);
    vArc = vec2(0.0);
    if (p.w <= 0.0) return;
    float turn = skyLongitude(uTime, uFace), px = SUN_ART / pxSize();
    vec3 a = texelFetch(uArcs, sunTexel(inst, max(k - 1, 0), 4), 0).xyz, d = texelFetch(uArcs, sunTexel(inst, min(k + 1, 13), 4), 0).xyz;
    // Only threads on the edge can be seen past the moon; the whole thread goes or stays.
    vec3 root = sunTurn(texelFetch(uArcs, sunTexel(inst, 0, 4), 0).xyz, turn);
    if ((root.z < 0.0 && dot(root.xy, root.xy) < 0.9) || root.z > 0.6) return;
    vec3 x = sunTurn(p.xyz, turn), t = sunTurn(d - a, turn);
    float len = length(t), seen = length(t.xy), w = max(0.0038 * px, 1.0), h = 0.5 * w + 1.0, s = uv.y * 2.0 - 1.0, f = (float(k) + 0.5) / 14.0;
    vAt = x;
    vArc = vec2(s * h / (0.5 * w), len < 1e-7 ? 0.0 : p.w * 4.0 * f * (1.0 - f) * len / max(seen, 0.35 * len) * px / w);
    pos = x.xy * SUN_ART + (seen > 1e-6 ? vec2(-t.y, t.x) / seen : vec2(1.0, 0.0)) * (s * h * pxSize());
}
