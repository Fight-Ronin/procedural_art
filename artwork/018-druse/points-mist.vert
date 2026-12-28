// 018 — Druse, the light in the air
//
// The same photons, seen on the way: each one scatters once, at a point uniform
// along everything it travelled in air, and is drawn where the camera sees that
// point. The shaft from the lamp and the coloured fans leaving the crystals are
// the same estimator, so the crystals' shadow in the shaft comes for free.
//
// Drawn straight onto the frame: no crystal stands in front of the air and none
// bends it. Air behind a crystal is therefore seen as if the crystal were gone.

#include "hash/hash.glsl"
#include "./druse.glsl"

uniform sampler2D uCrystals;  // @buffer crystals "crystals"

uniform float uLightAz;    // @param -180.0 .. 180.0 = 19.0 "lamp, around (degrees)"
uniform float uLightEl;    // @param 12.0 .. 80.0 = 31.0 "lamp, height (degrees)"
uniform float uBeam;       // @param 0.1 .. 1.4 = 0.42 "beam radius"
uniform float uIor;        // @param 1.3 .. 2.4 = 1.62 "refractive index"
uniform float uSpread;     // @param 0.0 .. 0.4 = 0.28 "dispersion (index, 400 to 700 nm)"
uniform float uRipple;     // @param 0.0 .. 0.04 = 0.010 "face ripple"

void mainPoint(int index, out vec2 pos, out float size, out vec4 deposit) {
    int batch = uInit == 1 ? 0 : uFrame + 1;
    paSeedRng(paPixel, batch, uSeed + 1);
    size = 4.0; deposit = vec4(0.0); pos = vec2(1.0e4);

    vec3 e = drEven(index, batch);
    float nm = optSampleWavelength(e.z);
    vec4 aim = drAim(uCrystals, uBeam);
    DrPhoton ph = drPhoton(uCrystals, drLight(uLightAz, uLightEl), aim.xyz, aim.w, e.xy,
                           drIor(uIor, uSpread, nm), uRipple);
    if (ph.airLength <= 0.0) return;

    vec3 f = normalize(DR_AIM - DR_EYE), r = normalize(cross(f, vec3(0.0, 0.0, 1.0))), u = cross(r, f);
    vec3 q = ph.airAt - DR_EYE;
    float z = dot(q, f);
    if (z < 1.5) return;   // a scatter at the lens would be one enormous blot
    float k = 2.0 * tan(0.5 * DR_FOV);
    pos = vec2(dot(q, r), dot(q, u)) / (z * k);
    float texel = z * k / min(uFullRes.x, uFullRes.y);
    float disc = 0.23561944901923448 * size * size;
    // A texel's column of air is as long along the view ray as it is deep times
    // 1 / cos(angle off axis); without that the corners came out dark, and the
    // beam 5% under its chord (found by test/druse.test.ts).
    float slant = length(q) / z;
    float w = slant * 3.141592653589793 * aim.w * aim.w * ph.airLength
            / (float(max(uPointCount, 1)) * texel * texel * disc * 12.566370614359172);
    deposit = vec4(optWavelengthToLinearSrgb(nm), 1.0) * w;
}
