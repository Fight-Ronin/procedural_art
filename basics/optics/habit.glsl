#pragma once

// The habit of a quartz crystal, as a convex solid a ray can be cut against.
//
// Twelve faces in the crystal's own frame, z along the c-axis: six prism faces
// m whose normals sit every 60 degrees around it, and six rhombohedral faces r
// and z closing one end, each above a prism face and tilted 51.79 degrees off
// the axis (tan = 2c / (sqrt(3) a), c / a = 1.100). The other end is open: a
// crystal in a druse stands on something, and whatever it stands on ends it.
//
// The solid is the intersection of twelve half-spaces, so growth is nothing but
// the twelve distances increasing, each at its own rate, and the shape at any
// moment costs O(1) rather than the history that led to it.
//
// FACES COME IN OPPOSITE PAIRS and every normal is a combination of three
// in-plane axes and z, so all twelve planes are four vec3 divisions and no loop.
// `mA` are the distances of the prism faces at 0, 60 and 120 degrees and `mB` of
// the ones facing them; `rA`, `rB` the rhombohedral faces above those.

const float OPT_RHOMB_SIN = 0.7857489;
const float OPT_RHOMB_COS = 0.6185455;

/** Components of `v` along the three prism axes, at 0, 60 and 120 degrees. */
vec3 optHabitAxes(vec3 v) {
    return vec3(v.x, 0.5 * v.x + 0.8660254037844386 * v.y, -0.5 * v.x + 0.8660254037844386 * v.y);
}

/** Never zero, and never a change of sign: a ray along a face misses it far away. */
vec3 optHabitSafe(vec3 v) {
    return mix(vec3(-1.0), vec3(1.0), greaterThanEqual(v, vec3(0.0))) * max(abs(v), vec3(1.0e-7));
}

/**
 * Where the line ro + t rd is inside the crystal: x = entry, y = exit, and
 * nothing where x > y. Both may be negative; the caller knows which side of the
 * surface it stands on.
 */
vec2 optHabitSpan(vec3 ro, vec3 rd, vec3 mA, vec3 mB, vec3 rA, vec3 rB) {
    vec3 P = optHabitAxes(ro), D = optHabitSafe(optHabitAxes(rd));
    vec3 a = (mA - P) / D, b = (-mB - P) / D;
    vec3 lo = min(a, b), hi = max(a, b);
    vec3 dA = optHabitSafe( OPT_RHOMB_SIN * D + OPT_RHOMB_COS * rd.z);
    vec3 dB = optHabitSafe(-OPT_RHOMB_SIN * D + OPT_RHOMB_COS * rd.z);
    vec3 c = (rA - OPT_RHOMB_SIN * P - OPT_RHOMB_COS * ro.z) / dA;
    vec3 d = (rB + OPT_RHOMB_SIN * P - OPT_RHOMB_COS * ro.z) / dB;
    // A plane is entered where the ray runs against its normal and left where it
    // runs along it; an unpaired plane bounds only one side.
    const vec3 F = vec3(1.0e9);
    vec3 cLo = mix(-F, c, lessThan(dA, vec3(0.0))), cHi = mix(c, F, lessThan(dA, vec3(0.0)));
    vec3 dLo = mix(-F, d, lessThan(dB, vec3(0.0))), dHi = mix(d, F, lessThan(dB, vec3(0.0)));
    lo = max(lo, max(cLo, dLo));
    hi = min(hi, min(cHi, dHi));
    return vec2(max(lo.x, max(lo.y, lo.z)), min(hi.x, min(hi.y, hi.z)));
}

/**
 * Outward normal of the face a surface point lies on: the plane it is least
 * inside of. Recovered from the point rather than carried out of the span, so
 * a caller cutting many crystals keeps one number each and asks once.
 */
vec3 optHabitNormal(vec3 p, vec3 mA, vec3 mB, vec3 rA, vec3 rB) {
    vec3 P = optHabitAxes(p);
    vec3 s0 = P - mA, s1 = -P - mB;
    vec3 s2 =  OPT_RHOMB_SIN * P + OPT_RHOMB_COS * p.z - rA;
    vec3 s3 = -OPT_RHOMB_SIN * P + OPT_RHOMB_COS * p.z - rB;
    float best = -1.0e9; int f = 0;
    for (int i = 0; i < 3; ++i) {
        if (s0[i] > best) { best = s0[i]; f = i; }
        if (s1[i] > best) { best = s1[i]; f = i + 3; }
        if (s2[i] > best) { best = s2[i]; f = i + 6; }
        if (s3[i] > best) { best = s3[i]; f = i + 9; }
    }
    int k = f % 3;
    vec3 n = k == 0 ? vec3(1.0, 0.0, 0.0) : vec3(k == 1 ? 0.5 : -0.5, 0.8660254037844386, 0.0);
    if ((f / 3) % 2 == 1) n = -n;
    return f < 6 ? n : vec3(OPT_RHOMB_SIN * n.xy, OPT_RHOMB_COS);
}
