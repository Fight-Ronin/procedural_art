// 020 — Ctenophore
//
// A comb jelly: a body you can hardly see, and eight rows of beating plates
// that break white light into colour. Nothing here is painted on. A plate
// catches a lamp only at the angle its cilia allow, so the colour travels
// because the stroke does.
//
// Every pass is a mesh (visualization/gl/mesh.ts) and adds light to one layer
// the size of the output; this pass puts the water behind it. Blur is part of
// each shape and not a filter: a thread out of focus is a wider, dimmer thread.
//
// Built against photographs of Pleurobrachia. The anatomy is the animal's; the
// shapes, the timing of the stroke and the way the tentacles trail are written
// by hand, and there is no fluid solver.

uniform sampler2D uMesh;  // @buffer mesh "the animal"
uniform vec3  uWater;     // @color = #0e2c3d "water"
uniform float uGrade;     // @param 0 .. 2 = 1.08 "saturation"

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 p = artCoord(fragCoord) + 0.5;
    float g = exp(-(1.4 * (p.x - 0.18) * (p.x - 0.18) + 1.3 * (p.y - 1.05) * (p.y - 1.05)) / 0.42);
    vec3 c = uWater * vec3(0.50, 0.17, 0.15) + uWater * vec3(1.13, 0.79, 0.69) * g;
    c += texelFetch(uMesh, ivec2(gl_FragCoord.xy), 0).rgb;
    float y = colLumaLinear(c);
    fragColor = vec4(max(mix(vec3(y), c, uGrade), 0.0), 1.0);
}
