// 018 — Druse, the light on the floor
//
// Each point is one photon of one wavelength: out of the lamp, through the
// crystals, down onto the stone. The colours are where they land.
//
// WHAT IS DEPOSITED IS AN IRRADIANCE. A photon stands for beamArea / N of a beam
// of unit irradiance, so a floor lit straight down reads 1, and test/druse.test.ts
// holds the bare floor to sin(lamp height).

#include "hash/hash.glsl"
#include "./druse.glsl"

uniform sampler2D uCrystals;  // @buffer crystals "crystals"

uniform float uLightAz;    // @param -180.0 .. 180.0 = 19.0 "lamp, around (degrees)"
uniform float uLightEl;    // @param 12.0 .. 80.0 = 31.0 "lamp, height (degrees)"
uniform float uBeam;       // @param 0.1 .. 1.4 = 0.42 "beam radius"
uniform float uIor;        // @param 1.3 .. 2.4 = 1.62 "refractive index"
uniform float uSpread;     // @param 0.0 .. 0.4 = 0.28 "dispersion (index, 400 to 700 nm)"
uniform float uRipple;     // @param 0.0 .. 0.04 = 0.010 "face ripple"
uniform float uSplat;      // @param 2.0 .. 6.0 = 2.5 "splat size (texels)"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    int batch = uInit == 1 ? 0 : uFrame + 1;
    paSeedRng(paPixel, batch, uSeed);
    size = uSplat; deposit = vec4(0.0); pos = vec2(1.0e4);

    vec3 e = drEven(index, batch);
    float nm = optSampleWavelength(e.z);
    vec4 aim = drAim(uCrystals, uBeam);
    DrPhoton ph = drPhoton(uCrystals, drLight(uLightAz, uLightEl), aim.xyz, aim.w, e.xy,
                           drIor(uIor, uSpread, nm), uRipple);
    if (!ph.landed) return;

    pos = ph.floorAt.xy / (2.0 * DR_FLOOR);
    float texel = 2.0 * DR_FLOOR / min(uFullRes.x, uFullRes.y);
    float disc = 0.23561944901923448 * size * size;   // 0.3 pi (size / 2)^2
    float w = 3.141592653589793 * aim.w * aim.w / (float(max(uPointCount, 1)) * texel * texel * disc);
    deposit = vec4(optWavelengthToLinearSrgb(nm), 1.0) * w;
}
