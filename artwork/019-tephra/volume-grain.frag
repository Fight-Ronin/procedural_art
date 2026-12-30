// The billows too small for the solver: five octaves of round domes with sharp
// seams between them, baked once into a volume that tiles.
#include "./smoke.glsl"

layout(location = 0) out float oGrain;

void mainVolume(ivec3 c) {
    vec3 p = vec3(c) / uVol;
    oGrain = 0.46 * (0.285 - domes(p * 4.0, 4)) + 0.46 * (0.285 - domes(p * 9.0, 9))
           + 0.42 * (0.285 - domes(p * 20.0, 20)) + 0.32 * (0.285 - domes(p * 44.0, 44))
           + 0.21 * (0.285 - domes(p * 76.0, 76));
}
