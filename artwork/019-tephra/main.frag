// Ash seen from above at a slant, close enough that nothing else is in frame.
// Parallel rays through the volume, one lamp, one sky, no colour.
#include "./smoke.glsl"

uniform highp sampler3D uSkin;   // @buffer skin
uniform highp sampler3D uBody;   // @buffer body
uniform highp sampler3D uOther;  // @buffer other
uniform highp sampler3D uGrain;  // @buffer grain
uniform highp sampler3D uCoarse; // @buffer detail
uniform highp sampler3D uLight;  // @buffer light

uniform float uDetail;  // @param 0 .. 14 = 9 "grain"
uniform float uLightAz; // @param -180 .. 180 = -79 step 1 "lamp bearing"
uniform float uLightEl; // @param 6 .. 80 = 26 step 1 "lamp height"
uniform float uSky;     // @param 0 .. 0.3 = 0.04 "sky light"
uniform float uLamp;    // @param 0.4 .. 3 = 1.35 "lamp strength"
uniform float uDepth;   // @param 0.8 .. 2.4 = 1.62 "tone"

#include "./look.glsl"

const float TILT = 0.8377580; // 48 degrees below the horizontal
const float FRAME = 0.86;     // of the box's width, along the long side of the picture

/** The two reads and the weight that replace four texels of a cubic B-spline (Sigg and Hadwiger, 2005). */
void spline(float x, out vec2 p, out float w) {
    float i = floor(x), f = x - i, g = 1.0 - f;
    float w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
    float w2 = 1.0 - w0 - w1 - w3;
    p = vec2(i - 1.0 + w1 / (w0 + w1), i + 1.0 + w3 / (w2 + w3));
    w = w2 + w3;
}
float smoothBody(vec3 x, vec3 n) {
    vec2 a, b, c;
    float u, v, w;
    spline(x.x, a, u); spline(x.y, b, v); spline(x.z, c, w);
    vec4 near = vec4(body(vec3(a.x, b.x, c.x), n), body(vec3(a.y, b.x, c.x), n), body(vec3(a.x, b.y, c.x), n), body(vec3(a.y, b.y, c.x), n));
    vec4 far = vec4(body(vec3(a.x, b.x, c.y), n), body(vec3(a.y, b.x, c.y), n), body(vec3(a.x, b.y, c.y), n), body(vec3(a.y, b.y, c.y), n));
    vec4 m = mix(near, far, w);
    return mix(mix(m.x, m.y, u), mix(m.z, m.w, u), v);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec3 n = vec3(textureSize(uBody, 0));
    vec2 p = (fragCoord - 0.5 * uFullRes) * n.x * FRAME / max(uFullRes.x, uFullRes.y);
    float ct = cos(TILT), st = sin(TILT), sigma = extinction(n.x);
    vec3 down = vec3(0.0, -st, ct);
    vec3 b = vec3(0.5 * n.x + p.x, 0.45 * n.y + p.y * ct, 0.5 * n.z + p.y * st);
    float r = (b.y - (n.y - 3.0)) / st, end = (b.y - 2.0) / st;

    vec3 k = lampDir(uLightAz, uLightEl);
    vec2 wt = coatWeights(simTime(uFrame));
    float dt = uQuality > 0 ? 0.36 : 0.5;
    float T = 1.0, lamp = 0.0, sky = 0.0, deep = 0.0;
    // Another offset every frame, or the grain it leaves stands still while the smoke moves.
    r += dt * fract(paStrat(5) + 0.6180340 * float(uFrame % 1024));
    for (; r < end && T > 0.02; r += dt) {
        vec3 x = b + r * down;
        float d = texture(uCoarse, (x + 0.5) / n).x, h = dt;
        if (d <= 0.0) {
            r += dt * (texture(uSkin, (x + 0.5) / n).w <= 0.004 ? 2.5 : 0.4);
            continue;
        }
        if (T > 0.25) {
            vec4 skin = texture(uSkin, (x + 0.5) / n);
            d = skin.w > 0.93 ? 1.0 : max(0.0, smoothBody(embossed(x, n, skin, wt), n) - KNEE);
            if (d <= 0.0) continue;
        } else {
            // Mostly hidden already: the coarse density will do, in longer steps.
            h = 1.8 * dt;
            r += 0.8 * dt;
        }
        float a = 1.0 - exp(-d * sigma * h);
        // The last cells towards the lamp at full detail, the rest from the light volume.
        float od = sigma * (0.7 * texture(uCoarse, (x + 0.75 * k + 0.5) / n).x
                          + 0.9 * texture(uCoarse, (x + 1.55 * k + 0.5) / n).x
                          + texture(uCoarse, (x + 2.5 * k + 0.5) / n).x);
        vec2 l = texture(uLight, (x + 0.5) / n).xy;
        od += l.x;
        // Light scattered many times goes deeper than light scattered once: three
        // exponentials stand in for it. Ash absorbs, so the deep ones are weak.
        lamp += T * a * (0.76 * exp(-0.62 * od) + 0.17 * exp(-0.22 * od) + 0.035 * exp(-0.07 * od));
        sky += T * a * l.y;
        deep += T * a * (n.y - x.y);
        T *= 1.0 - a;
    }

    // A print's tone curve, not a camera's: these are the greys themselves, so
    // meta.json leaves the display transform off.
    float g = 1.0 - exp(-uLamp * (lamp + uSky * sky * exp(-deep / n.x)));
    g = pow(clamp(g / 0.70, 0.0, 1.2), uDepth);
    g = 0.012 + 0.90 * g / pow(1.0 + 0.14 * g * g * g * g, 0.25);
    fragColor = vec4(colSrgbToLinear(g * vec3(1.0, 0.975, 0.935) + (1.0 - g) * vec3(0.0, 0.002, 0.008)), 1.0);
}
