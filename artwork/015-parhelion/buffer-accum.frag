// 015 — Parhelion, accumulation pass
//
// The running sum of every frame's photons, with retention.
//
// RETENTION IS HERE FOR THE LIVE VIEW, NOT THE PICTURE. The field is static, so
// for a still every frame is another sample of the same thing and forgetting
// only adds variance — the first version had no knob for exactly that reason,
// 013's fbm argument. Review found what that costs live: the simulation is
// re-seeded only on a new seed or piece, so dragging the sun or the tilt spread
// blended the old arcs in at weight frames_old / frames_total, forever, and
// while paused the optics knobs did nothing at all. A geometric memory makes the
// live view follow the knobs; the still preset keeps everything (retention 1).
//
// .rgb is the halo's radiance per unit solar irradiance, already through the
// air and the slab (points-halo.vert); .a the bare cross-section per steradian.

#include "core/math.glsl"

uniform sampler2D uDeposit;  // @buffer halo "this frame's photons"
uniform sampler2D uHist;     // @buffer accum "everything so far"

// Declared here AND in main.frag, identically: this pass applies the retention
// and the image pass divides by the series it produces.
uniform float uDecay;        // @param 0.70 .. 1.0 = 0.99 "memory (retention)"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    vec4 add = texelFetch(uDeposit, c, 0);
    vec4 prev = uInit == 1 ? vec4(0.0) : texelFetch(uHist, c, 0) * uDecay;
    fragColor = prev + add;
}
