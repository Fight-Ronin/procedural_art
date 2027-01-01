// The layout of the shade map: optical depth from the star to a point. A tile is every
// direction from the star; 4 x 4 tiles of 4 channels are 64 radii, close near the star.

const int SHADE_N = 64;
const float SHADE_IN = 0.03;

float shadeRadius(float i) {
    float x = i / float(SHADE_N - 1);
    return mix(SHADE_IN, CLOUD_R, x * x * x);
}
float shadeIndex(float r) {
    return pow(clamp((r - SHADE_IN) / (CLOUD_R - SHADE_IN), 0.0, 1.0), 1.0 / 3.0) * float(SHADE_N - 1);
}

/** Cosine of the polar angle up a tile. Rows crowd to the disc, whose shadow is sharp. */
float shadeMu(float v) { float s = 2.0 * v - 1.0; return s * sqrt(abs(s)); }
float shadeRow(float mu) { return 0.5 + 0.5 * sign(mu) * pow(abs(mu), 2.0 / 3.0); }
