// 022 — Totality
//
// The moon crosses the sun. For as long as it covers all of it, the corona shows, and
// the corona is the sun's magnetic field drawn in gas: every strand here is a field
// line, traced from sources under the surface (buffer-lines.frag) and hung in front of
// the sky as a ribbon (mesh-line.vert).
//
// This pass puts the layers together and decides how wide the eye is open.
#include "./sky.glsl"

uniform sampler2D uMesh;    // @buffer mesh "corona and prominences"
uniform sampler2D uBeads;   // @buffer beads "what is left of the sun"
uniform float uIron;        // @param 0 .. 1 = 0.5 "iron light: never, in mid totality, always"
uniform float uGlare;       // @param 0 .. 2 = 1 "glare"
uniform float uContrast;    // @param 1 .. 3 = 1.85 "corona contrast"
uniform float uFlame;       // @param 0 .. 2 = 1 "prominences"
uniform float uFace;        // @param -180 .. 180 = 0 "longitude"
uniform float uMoonX;       // @param -0.2 .. 0.2 = 0 "moon, sideways"
uniform float uMoonY;       // @param -0.2 .. 0.2 = 0 "moon, up"

const float PIX = 134.4;    // the lens was drawn in these units: so many to a solar radius

// Seventeen rays of a lens stopped down: how bright each is, and how long.
const vec2 RAY[17] = vec2[17](vec2(0.679, 28.649), vec2(0.801, 36.593), vec2(0.740, 50.335), vec2(0.594, 46.208), vec2(0.972, 45.013),
    vec2(0.792, 49.132), vec2(0.858, 47.683), vec2(0.750, 44.628), vec2(0.945, 32.800), vec2(0.601, 45.341), vec2(0.690, 40.575),
    vec2(0.773, 52.299), vec2(0.770, 37.078), vec2(0.691, 48.246), vec2(0.643, 43.655), vec2(0.597, 37.778), vec2(0.723, 30.284));

/** Light a lens scatters to d from a point of the given softness: two halos and the rays, red a little wider than blue. */
vec3 scatter(vec2 d, float soft) {
    vec3 r = length(d) * vec3(1.0 / 1.06, 1.0, 1.0 / 0.93), s = r * r + soft * soft, a = 1.0 + s / 9.0, b = 1.0 + s / 1764.0;
    float turn = atan(d.y, d.x) / SUN_PI * 17.0, i = floor(turn + 0.5);
    vec2 ray = RAY[int(i) + (i < 0.0 ? 17 : i > 16.0 ? -17 : 0)];
    // A point that stands for an arc has rays as wide as the arc, and no brighter in all.
    vec3 fine = 0.55 + 0.010 * r, wide = sqrt(fine * fine + 0.8 * soft * soft), q = r * sin((turn - i) * SUN_PI / 17.0) / wide;
    return 0.0045 / (a * sqrt(sqrt(a))) + 0.00013 / (b * sqrt(b)) + 0.00022 * ray.x * fine / wide * exp(-q * q - r / ray.y);
}

/**
 * Mean light of the corona round each ring, as this piece draws it: a fit over six
 * suns. Dividing by it is how eclipse pictures show the faint outer rays beside the
 * bright inner ones (Morgan et al., 2006).
 */
float ring(float r) {
    float x = log(r);
    return exp(7.8318 + x * (-5.2893 + x * (-4.3722 + x * (5.3308 - 1.4931 * x))) + 1.0483 * exp(-(r - 1.0) / 0.1));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 x = artCoord(fragCoord) / SUN_ART;
    float r = length(x), rr = max(r, 1.0), px = pxSize() / SUN_ART;
    vec2 u = x / max(r, 1e-5), moon = skyMoon(uTime) + vec2(uMoonX, uMoonY) / SUN_ART;
    vec4 mesh = texelFetch(uMesh, ivec2(gl_FragCoord.xy), 0);

    // The corona: the brightness law of Baumbach (1937), drawn in by a power, times what stands out of each ring.
    float law = (2.565 * pow(rr, -17.0) + 1.425 * pow(rr, -7.0) + 0.0532 * pow(rr, -2.5)) / 4.043;
    float over = min(mesh.x / ring(rr), 50.0);
    over /= pow(1.0 + pow(over / 2.5, 4.0), 0.15);   // dense loops keep their strands
    float light = pow(law, 0.53) * (1.0 - 0.5 * exp(-(rr - 1.0) / 0.16)) * (0.015 + 1.30 * pow(over, uContrast));
    vec3 col = light * vec3(0.93, 0.97, 1.03);

    // In the light of iron: closed loops near 1.8 million kelvin glow at 530 nm, which is
    // green; open rays near 1.2 million at 789 nm, which no eye sees and red stands for.
    float iron = clamp(2.0 * uIron - 1.0 + skyTint(uTime) * (1.0 - abs(2.0 * uIron - 1.0)), 0.0, 1.0);
    float closed = mesh.y / (mesh.y + mesh.z + 1e-6);
    col = mix(col, light * 1.35 * mix(vec3(1.42, 0.34, 0.19), vec3(0.16, 1.12, 0.66), closed), iron);

    // Cool gas: prominences, and the chromosphere under them, in hydrogen's red.
    float gas = 1.0 - exp(-mesh.w * uFlame), a = atan(x.y, x.x);
    float spikes = 0.5 + 0.5 * sin(a * 900.0 + 3.0 * sin(a * 171.0));
    col = col * (1.0 - 0.85 * min(1.0, gas * 2.2)) + pow(gas, 0.85) * vec3(2.5, 0.40, 0.70);
    col += step(0.985, r) * exp(-max(r - 1.0, 0.0) / (0.0045 + 0.0035 * spikes)) * 1.5 * vec3(2.1, 0.32, 0.48);

    // The moon in front, and the sun behind it. At the sun's own edge the two edges are
    // subtracted along the radius, so what is left keeps its light at any size.
    vec2 m = x - moon;
    float rm = length(m), seen = clamp((rm - skyLimb(atan(m.y, m.x))) / px + 0.5, 0.0, 1.0);
    float e = skyEdge(moon, u), bare;
    if (r < 1.0 - px) bare = seen;
    else if (e < 0.0) bare = clamp((1.0 - r) / px + 0.5, 0.0, 1.0) * seen;
    else bare = clamp((min(1.0, r + 0.5 * px) - max(e, r - 0.5 * px)) / px, 0.0, 1.0);
    vec3 sun = min(bare * 9000.0, 90.0) * skyDisc(min(r, 1.0)) * vec3(1.0, 0.955, 0.88);

    // Glare: O(pixels x beads).
    float flux = 0.0;
    vec3 glare = vec3(0.0);
    for (int i = 0; i < 49; i++) {
        vec4 b = texelFetch(uBeads, ivec2(i % 7, i / 7), 0);
        if (b.z <= 0.0) continue;
        flux += b.z;
        glare += b.z * scatter((x - b.xy) * PIX, b.w * PIX * 0.6);
    }
    glare *= uGlare * 9000.0 * PIX * PIX * 1.69 * vec3(1.0, 0.955, 0.88) / (1.0 + flux * 60.0);

    // The eye closes as the sun comes out, and no further than a filter would.
    float open = max(1.0 / (1.0 + pow(flux * 1000.0, 1.25)), 0.009);

    // The night side by the light of the earth, and a sky that is not quite dark.
    vec3 night = max(0.0085 + 0.0036 * sunFbm(vec3(m * 2.1, 2.0), 4), 0.0) * (1.0 - 0.5 * pow(min(rm / SKY_MOON, 1.0), 5.0)) * vec3(0.70, 0.88, 1.2);
    float low = exp(-3.0 - 6.0 * artCoord(fragCoord).y);   // daylight past the shadow; levels off in a tall picture
    vec3 sky = vec3(0.0016, 0.0042, 0.0135) + low / (1.0 + 0.3 * low) * vec3(0.013, 0.0065, 0.0053);
    col = mix(night, col + sky, seen);
    vec2 cell = floor(x * 4.0), w = x * 4.0 - cell - 0.5;
    ivec2 n = ivec2(cell);
    if (r > 1.5 && sunHash(n.x, n.y, 9) < 0.13) {
        vec2 q = (w - (vec2(sunHash(n.x, n.y, 10), sunHash(n.x, n.y, 11)) - 0.5) * 0.7) / (4.0 * px);
        float size = SUN_ART * 0.001 / px;   // a thousandth of the picture, and never under half a pixel
        col += min(0.02 / pow(sunHash(n.x, n.y, 12) + 0.03, 0.8), 0.8) * exp(-dot(q, q) / (0.3 + size * size));
    }
    fragColor = vec4((col + sun + glare) * open, 1.0);
}
