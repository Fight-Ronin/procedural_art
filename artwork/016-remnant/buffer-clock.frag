// 016 — Remnant · time step, part 2 of 2
//
//   r  dt, the same for both sweeps of a step; 0 once the picture is finished
//   g  time at the END of the current step
//   b  the fastest signal, for the record
//
// The step is adaptive, so frame number is not proportional to time. That is
// the right clock for this piece: the shock is the fastest thing in the frame
// and dt is set by it, so it moves about the same number of CELLS every step
// while its speed falls by an order of magnitude.

// TIME STOPS when the shock comes within a margin of the frame. The remnant
// would go on and leave the picture, at a frame that depends on every knob: a
// light medium lets the shock through sooner than a dense one. Stopping on the
// shock itself means every setting ends at its own fullest moment, and any
// frame number past that one is the finished picture. The gas is then frozen,
// so the condition keeps itself true.

#include "./solver.glsl"

uniform sampler2D uSpeed;  // @buffer speed "block maxima"
uniform sampler2D uClock;  // @buffer clock "previous"
uniform sampler2D uGas;    // @buffer gas "for its size"

uniform bool uHold;        // @toggle = true "stop at the frame"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    if (uInit == 1) { fragColor = vec4(0.0); return; }
    vec4 self = texelFetch(uClock, ivec2(0), 0);
    if (!rnFirst()) { fragColor = self; return; }

    ivec2 n = textureSize(uSpeed, 0), G = textureSize(uGas, 0);
    float s = 0.0, edge = 0.0;
    for (int y = 0; y < n.y; ++y)
        for (int x = 0; x < n.x; ++x) {
            vec2 b = texelFetch(uSpeed, ivec2(x, y), 0).rg;
            s = max(s, b.x);
            edge = max(edge, b.y);
        }
    float dt = uHold && edge > RN_ARRIVED ? 0.0 : RN_CFL / (s * float(min(G.x, G.y)));
    fragColor = vec4(dt, self.g + dt, s, 1.0);
}
