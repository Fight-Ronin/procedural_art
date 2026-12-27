#pragma once

/**
 * Random rotations.
 *
 * THE UNIFORM ONE IS NOT THREE UNIFORM ANGLES. Drawing yaw, pitch and roll each
 * uniformly in [0, 2 pi) crowds orientations near the poles of the middle axis,
 * and nothing in a picture says so — every orientation is still reachable, the
 * distribution is merely wrong. It has a measurable consequence, though: the
 * mean projected area of a convex body over UNIFORM orientations is exactly a
 * quarter of its surface area (Cauchy's surface-area formula), and the naive
 * angles miss that by 3.5% for a squat hexagonal prism and 14% for a thin
 * plate. test/halo.test.ts uses exactly that as the check, with the naive
 * construction as its control.
 */

/**
 * Uniform rotation from three uniforms in [0,1), via a uniform unit quaternion
 * (Shoemake 1992, "Uniform random rotations", Graphics Gems III).
 *
 * The quaternion is uniform on S^3, and the double cover maps that to the Haar
 * measure on SO(3), so every orientation is equally likely.
 */
mat3 smpRotUniform(vec3 u) {
    float a = sqrt(1.0 - u.x);
    float b = sqrt(u.x);
    float t1 = 6.283185307179586 * u.y;
    float t2 = 6.283185307179586 * u.z;
    float w = a * sin(t1);
    float x = a * cos(t1);
    float y = b * sin(t2);
    float z = b * cos(t2);
    // Column-major: each vec3 below is a COLUMN of the matrix.
    return mat3(
        1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y + z * w),       2.0 * (x * z - y * w),
        2.0 * (x * y - z * w),       1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z + x * w),
        2.0 * (x * z + y * w),       2.0 * (y * z - x * w),       1.0 - 2.0 * (x * x + y * y));
}

/**
 * Rotation by `angle` radians about the unit vector `axis` (Rodrigues).
 * Right-handed: a positive angle turns x toward y about +z.
 */
mat3 smpRotAxisAngle(vec3 axis, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    float k = 1.0 - c;
    vec3 a = axis;
    return mat3(
        c + a.x * a.x * k,       a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s,
        a.x * a.y * k - a.z * s, c + a.y * a.y * k,       a.z * a.y * k + a.x * s,
        a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
