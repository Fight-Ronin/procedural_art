// 017 — Zenith
//
// An aurora from directly underneath. Every ray of light runs along the
// magnetic field, all of them parallel, and looking up the field they converge
// on one point of the sky: the auroral corona.
//
// THE RENDERER IS ONE LINE INTEGRAL. In coordinates aligned with the field, the
// view ray through direction d reaches altitude z over the point
//
//     foot(z) = z * d.xy / d.z
//
// of the plane across the field, and the light emitted there is
//
//     (electrons arriving at foot) * (how strongly altitude z responds).
//
// So a pixel is a weighted integral of one flat image along a straight line
// through the observer. No volume is stored. Cost: O(steps) per pixel.
//
// Layers are taken perpendicular to the field, which at auroral latitudes is
// about 12 degrees from vertical.
//
// THE COLOURS ARE ALTITUDES. Green is atomic oxygen (557.7 nm) near 110 km, the
// violet hem is ionised nitrogen where the hardest electrons stop, red is atomic
// oxygen again (630.0 nm) above 200 km. The order is physics; the profiles are
// drawn by hand, and so are the display colours and the balance between them.

#include "./view.glsl"
#include "./arcs.glsl"

uniform sampler2D uLight;  // @buffer light "arcs, near"
uniform sampler2D uSlow;   // @buffer slow "arcs, red"

uniform float uFov;        // @param 0.6 .. 3.0 = 2.3 "field of view"
uniform vec2  uAim;        // @param -0.6 .. 0.6 = 0.06,0.07 "vanishing point"
uniform float uTurn;       // @param -3.15 .. 3.15 = 0.6 "turn"

// Harder electrons go deeper before they stop: a lower hem, more violet, less
// red. In units of the default beam.
uniform float uEnergy;     // @param 0.3 .. 3.0 = 1.0 "electron energy"

uniform float uGain;       // @param 0.1 .. 4.0 = 1.0 "brightness"
uniform float uRedGain;    // @param 0.0 .. 3.0 = 1.0 "red"
uniform float uHem;        // @param 0.0 .. 3.0 = 1.0 "violet hem"
uniform vec3  uGreen;      // @color = #14ff8c "green line"
uniform vec3  uRed;        // @color = #ff2a55 "red line"
uniform vec3  uViolet;     // @color = #a64bff "nitrogen"
uniform float uStars;      // @param 0.0 .. 2.0 = 1.0 "stars"
uniform int   uSteps;      // @param 32 .. 256 = 112 step 1 "steps"

float window(sampler2D buf, vec2 q) {
    // q in short-side units; outside the window there is no light, so fade to it.
    vec2 res = vec2(textureSize(buf, 0));
    vec2 uv = q * min(res.x, res.y) / res;
    vec2 e = smoothstep(vec2(0.5), vec2(0.46), abs(uv));
    float w = e.x * e.y;
    return w <= 0.0 ? 0.0 : w * paBilinear(buf, uv + 0.5).r;
}

vec3 stars(vec2 q) {
    // One candidate per cell, in frame units, so the sky is the same at any size.
    vec2 g = q * 34.0, c = floor(g);
    vec3 h = hash23(c + 0.5);
    float mag = hash21(c + 91.5);
    vec2 d = (g - c - 0.15 - 0.7 * h.xy) / 34.0;
    float r = 0.00075;
    float on = step(0.45, h.z) * 0.05 * pow(1.0 - mag + 0.02, -1.1);
    vec3 tint = mix(vec3(1.0, 0.82, 0.66), vec3(0.72, 0.84, 1.0), hash21(c + 17.5));
    return tint * min(on, 2.5) * exp(-dot(d, d) / (r * r));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 a = artCoord(fragCoord);
    // g = d.xy / d.z about the magnetic zenith: a gnomonic view up the field.
    vec2 g = (a - uAim) * uFov;
    float slant = sqrt(1.0 + dot(g, g));
    vec2 along = rot2(uTurn) * g / AU_KM;

    float low = 104.0 - 9.0 * log2(uEnergy);        // km, where green begins
    float top = 400.0;
    int n = uQuality > 0 ? uSteps * 2 : uSteps;
    float jit = paStrat(5);
    float green = 0.0, red = 0.0, violet = 0.0;
    for (int i = 0; i < n; ++i) {
        // Steps grow with altitude: the hem is 2 km thick, the red 100.
        float t = (float(i) + jit) / float(n);
        float z = low - 8.0 + (top - low + 8.0) * t * t;
        float dz = 2.0 * (top - low + 8.0) * t / float(n);
        float h = z - low;
        vec2 q = along * z;

        float pg = h < 4.0 ? exp(-(h - 4.0) * (h - 4.0) / 9.0)
                           : 0.55 * exp(-(h - 4.0) / 16.0) + 0.45 * exp(-(h - 4.0) / 50.0);
        float pv = exp(-(h + 2.5) * (h + 2.5) / 7.0);
        float blue = h > 26.0 ? exp(-(h - 26.0) / 80.0) * (1.0 - exp(-(h - 26.0) / 25.0)) : 0.0;
        if (pg + pv + blue > 1.0e-3) {
            float s = window(uLight, q / AU_NEAR);
            green  += s * pg * dz;
            violet += (s * sqrt(s) * 0.45 * pv + 0.06 * s * blue) * dz;
        }
        float pr = exp(-(z - 240.0) * (z - 240.0) / 6000.0);
        if (pr > 1.0e-3) red += window(uSlow, q / AU_WIDE) * pr * dz;
    }
    vec3 col = slant * uGain * (uGreen * green * 0.00038
             + uRed * red * 0.000027 * uRedGain / uEnergy
             + uViolet * violet * 0.00031 * uHem * sqrt(uEnergy));
    col += vec3(0.0012, 0.0022, 0.0062) + uStars * stars(a);
    fragColor = vec4(col, 1.0);
}
