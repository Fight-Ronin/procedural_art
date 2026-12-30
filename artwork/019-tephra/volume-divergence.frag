// What the pressure has to remove. meta.json's "solve" turns this into the pressure.
uniform sampler2D uAir; // @buffer air
layout(location = 0) out vec4 oDivergence;

void mainVolume(ivec3 c) {
    ivec2 e = ivec2(1, 0);
    vec3 v = paCellOf(uAir, c).xyz;
    oDivergence = vec4(paCellOf(uAir, c + e.xyy).x - v.x + paCellOf(uAir, c + e.yxy).y - v.y
                     + paCellOf(uAir, c + e.yyx).z - v.z);
}
