#pragma once
// Reading the smoke at a point finer than its grid. The including file declares
// uSkin, uBody, uOther, uGrain and uDetail.

float body(vec3 p, vec3 n) { return texture(uBody, (p + 0.5) / n).w; }

/**
 * Where to read the density for the point x: moved along the smoke's own
 * outward direction by an amount taken from the grain, which is looked up at
 * the place that bit of smoke came from. Every density moves together, so the
 * surface is embossed and never punctured, and the grain rides with the flow.
 */
vec3 embossed(vec3 x, vec3 n, vec4 skin, vec2 wt) {
    vec4 b = texture(uOther, (x + 0.5) / n);
    wt *= vec2(b.w, 1.0 - b.w);
    vec3 span = grainSpan(n);
    float m = wt.x * texture(uGrain, (x + texture(uBody, (x + 0.5) / n).xyz) / span).x
            + wt.y * texture(uGrain, (x + b.xyz + vec3(311, 77, 191)) / span).x;
    m /= length(wt);
    vec3 y = x + uDetail * m / (1.0 + 1.2 * abs(m)) * skin.xyz;
    y.y = clamp(y.y, 2.0, n.y - 3.0);
    return y;
}
