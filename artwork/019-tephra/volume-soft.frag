// A blurred copy of the smoke, one axis per substep. Its gradient is the
// direction the grain pushes in, which has to be smoother than the smoke.
uniform sampler2D uAir;  // @buffer air
uniform sampler2D uSoft; // @buffer soft
layout(location = 0) out vec4 oSoft;

void mainVolume(ivec3 c) {
    ivec3 along = ivec3(uSubstep == 0, uSubstep == 1, uSubstep == 2);
    float sum = 0.0, total = 0.0;
    for (int i = -4; i <= 4; i++) {
        float g = exp(-float(i * i) / 5.0);
        ivec3 at = c + i * along;
        at.y = clamp(at.y, 0, int(uVol.y) - 1);
        sum += g * (uSubstep == 0 ? paCellOf(uAir, at).w : paCellOf(uSoft, at).x);
        total += g;
    }
    oSoft = vec4(sum / total);
}
