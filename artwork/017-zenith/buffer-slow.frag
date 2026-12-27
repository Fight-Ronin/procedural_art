// 017 — Zenith · the red line's memory
//
// The oxygen state behind 630.0 nm lives for about two minutes before it
// radiates, against under a second for the green. The gas has time to drift and
// diffuse, so red lags the arcs and has no rays. A relaxation toward the present
// arcs plus a diffusion step; both rates are set by eye.

uniform sampler2D uSlow;   // @buffer slow "previous"
uniform sampler2D uGlow;   // @buffer glow "arcs now"

uniform float uLag;        // @param 0.01 .. 0.5 = 0.03 "red lag"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord), top = textureSize(uSlow, 0) - 1;
    float now = texelFetch(uGlow, c, 0).r;
    if (uInit == 1) { fragColor = vec4(now, 0.0, 0.0, 1.0); return; }
    float s = 0.0;
    for (int y = -1; y <= 1; ++y)
        for (int x = -1; x <= 1; ++x)
            s += texelFetch(uSlow, clamp(c + ivec2(x, y), ivec2(0), top), 0).r
               * (x == 0 ? 0.5 : 0.25) * (y == 0 ? 0.5 : 0.25);
    fragColor = vec4(mix(s, now, uLag), 0.0, 0.0, 1.0);
}
