uniform sampler2D uAir;      // @buffer air
uniform sampler2D uPressure; // @buffer pressure
layout(location = 0) out vec4 oAir;

void mainVolume(ivec3 c) {
    ivec2 e = ivec2(1, 0);
    oAir = paCellOf(uAir, c);
    oAir.xyz -= paCellOf(uPressure, c).x - vec3(paCellOf(uPressure, c - e.xyy).x,
        paCellOf(uPressure, c - e.yxy).x, paCellOf(uPressure, c - e.yyx).x);
}
