// The corona: a ribbon along each field line. uv.x along, uv.y across.
//
// A ribbon stands for a bundle of threads and widens as the field spreads. Its light is
// divided by its width, and by how much the view shortens it.
#include "./sky.glsl"
uniform sampler2D uLines;   // @buffer lines
uniform sampler2D uInfo;    // @buffer info
uniform float uFace;
uniform float uWidth;       // @param 0.002 .. 0.02 = 0.0078 step 0.0002 "strand width"
out vec3 vAt;
out vec2 vAcross;           // across, width in pixels
flat out vec4 vLine;
out float vLight;

void mainVertex(int inst, vec2 uv, out vec2 pos) {
    vec4 line = texelFetch(uInfo, ivec2(inst % 192, inst / 192), 0);
    vec4 p = texelFetch(uLines, sunTexel(inst, int(uv.x * float(SUN_POINTS - 1) + 0.5)), 0);
    float turn = skyLongitude(uTime, uFace), px = SUN_ART / pxSize();
    vec3 x = sunTurn(p.xyz, turn), t = sunTurn(sunUnpack(p.w), turn);
    float r = length(x), open = line.z, s = uv.y * 2.0 - 1.0, seen = length(t.xy), toward = x.z / r;
    float w = max(uWidth * r * (open > 0.5 ? 1.15 + 0.40 * min(r - 1.0, 1.5) : 1.0) * px, 1.0), h = 0.5 * w + 1.0;
    float density = (1.0 / (r * r) + 0.8 * exp(-(r - 1.0) / 0.10)) * (1.0 - 0.5 * toward * toward);
    // A ray aimed at the eye would end as a patch.
    if (open > 0.5) density *= smoothstep(0.985, 0.86, abs(toward)) * smoothstep(SUN_EDGE - 0.1, SUN_EDGE - 1.4, r);
    vAt = x;
    vLine = line;
    vAcross = vec2(s * h / (0.5 * w), w);
    // Where a loop turns at the eye its ribbon folds over, so that bit goes out.
    vLight = density * smoothstep(0.04, 0.30, seen) / max(seen, 0.35) * px / w;
    pos = x.xy * SUN_ART + vec2(-t.y, t.x) / max(seen, 1e-4) * (s * h * pxSize());
}
