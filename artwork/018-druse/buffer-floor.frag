// 018 — Druse, the floor
//
// The running sum of the photons in .rgb and the number of steps it holds in .a;
// the image pass divides. While the crystals grow or the lamp moves it forgets,
// so that the light follows; once nothing has changed for a while it keeps
// everything, and the picture develops for as long as it is watched.

uniform sampler2D uCrystals;  // @buffer crystals "crystals"
uniform sampler2D uDeposit;   // @buffer photons "this step's photons"
uniform sampler2D uHist;      // @buffer floor "everything so far"

uniform float uMemory;     // @param 0.3 .. 0.98 = 0.8 "memory while moving"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    ivec2 c = ivec2(fragCoord);
    float steady = texelFetch(uCrystals, ivec2(2, 6), 0).x;
    float keep = steady < 14.0 ? uMemory : 1.0;
    vec4 prev = uInit == 1 ? vec4(0.0) : texelFetch(uHist, c, 0) * keep;
    fragColor = prev + vec4(texelFetch(uDeposit, c, 0).rgb, 1.0);
}
