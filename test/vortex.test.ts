/**
 * 017's vortex sheets: the kernel, and the chain that steps the arcs.
 *
 * A wrong sign or a dropped factor in a vortex method still makes curls, only
 * the wrong way round or at the wrong speed, so nothing here looks at a picture.
 *
 *   1. The kernel is odd, and with no blob it equals the row summed one
 *      vortex at a time.
 *   2. A rippled row amplifies at the closed-form Kelvin-Helmholtz rate with the
 *      blob's correction (basics/vortex/sheet.glsl).
 *   3. The arcs' own velocities carry no net impulse: sum of circulation times
 *      velocity is zero, which holds only if every vortex reads every other.
 *   4. One step of the shader against the same step written here in doubles.
 *   5. Births land where the birth rule says, and nothing else jumps.
 */
import { countFailures, describe, runProbe } from '../tools/lib/probe.ts';
import { launch } from '../tools/lib/session.ts';
import { check, section } from './harness.ts';

section('vortex');

const ARCS = 5, LABELS = 768, DT = 0.0011, LIFE = 600, SHEAR = 0.95, BLOB = 0.045;
const TAU = 2 * Math.PI;
const age = (k: number, step: number) => (step + ((k * 2) % ARCS) * LIFE / ARCS) % LIFE;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const life = (k: number, step: number) => {
  const a = age(k, step) / LIFE;
  return smooth(0, 0.14, a) * (1 - smooth(0.8, 1, a));
};
const gamma = (k: number, step: number) => (SHEAR * (k & 1 ? -1 : 1) * life(k, step)) / LABELS;

let s = await launch(5207);
try {
  {
    const img = await runProbe(s, {
      includes: ['vortex/sheet.glsl'],
      body: `
vec2 d = (pix + 0.5) / n - 0.5;
d.y *= 0.8;
float del = 0.09 * hash21(pix + 3.5);
vec2 a = vtxPeriodic(d, del), b = vtxPeriodic(-d, del);
ok.r = float(length(a + b) <= 1.0e-5 * (1.0 + length(a)));
// The row summed vortex by vortex: 1/(2 pi) perp(r) / r^2 over 401 images, and
// the leading term of the two tails, -2 z / (N + 1/2), for the rest.
vec2 want = vec2(0.0);
for (int m = -200; m <= 200; ++m) {
    vec2 r = d - vec2(float(m), 0.0);
    want += vec2(-r.y, r.x) / dot(r, r);
}
want = (want - 2.0 / 200.5 * vec2(d.y, d.x)) / TAU;
vec2 free = vtxPeriodic(d, 0.0);
ok.g = float(length(free - want) <= 2.0e-3 * length(want));
// Control: the mirror image must be wrong nearly everywhere.
ok.b = float(length(vec2(-free.x, free.y) - want) > 2.0e-3 * length(want));
`,
    }, 64);
    const c = countFailures(img);
    check('the kernel is odd', c.failed[0] === 0, describe(c, ['odd', 'row sum', 'mirror differs']));
    check('without a blob it is the sum over the row', c.failed[1] === 0, describe(c, ['odd', 'row sum', 'mirror differs']));
    check('its mirror image is not (control)', c.failed[2] < c.total * 0.05, describe(c, ['odd', 'row sum', 'mirror differs']));
  }
  {
    // Velocity of a rippled row, projected on the ripple. X and Y perturbations
    // separately give the two halves of the rate.
    const img = await runProbe(s, {
      includes: ['vortex/sheet.glsl'],
      decls: `
const int M = 512;
void halves(float wave, float del, bool inY, out float amp) {
    const float A = 1.0e-3;
    amp = 0.0;
    float x0 = 0.25 / wave;                 // a crest of sin(2 pi n x)
    vec2 self = vec2(x0, 0.0) + (inY ? vec2(0.0, A) : vec2(A, 0.0));
    vec2 v = vec2(0.0);
    for (int j = 0; j < M; ++j) {
        float x = x0 + float(j) / float(M);
        float r = A * sin(TAU * wave * x);
        v += vtxPeriodic(self - (vec2(x, 0.0) + (inY ? vec2(0.0, r) : vec2(r, 0.0))), del);
    }
    v /= float(M);
    amp = (inY ? v.x : v.y) / A;
}`,
      body: `
float wave = 1.0 + mod(pix.x, 12.0);
float del = 0.04 + 0.10 * pix.y / n;
float c = acosh(1.0 + del * del), q = exp(-c), qn = pow(q, wave);
float uy, vx;
halves(wave, del, true, uy);
halves(wave, del, false, vx);
float wantU = -PI * (1.0 - qn) / sinh(c), wantV = -PI * wave * qn;
ok.r = float(abs(uy - wantU) < 0.02 * abs(wantU));
ok.g = float(abs(vx - wantV) < 0.02 * PI * wave);
float rate = sqrt(max(uy * vx, 0.0));
ok.b = float(rate < PI * wave);             // a blob only ever slows it
`,
    }, 24);
    const c = countFailures(img);
    check('a ripple is advected at the closed-form rate, along the row', c.failed[0] === 0, describe(c, ['along', 'across', 'slower']));
    check('a ripple is advected at the closed-form rate, across the row', c.failed[1] === 0, describe(c, ['along', 'across', 'slower']));
    check('the blob slows Kelvin-Helmholtz growth, never speeds it', c.failed[2] === 0, describe(c, ['along', 'across', 'slower']));
  }

  // A fresh page: the probes above added and removed piece directories.
  await s.close();
  s = await launch(5208);
  await s.open('?p=017');
  const err = await s.page.evaluate(() => window.__pa.error);
  if (err) throw new Error(err);
  const read = (frame: number) => s.page.evaluate((f) => {
    window.__pa.seekTo(48, 48, f);
    return window.__pa.passState('arcs');
  }, frame);
  const step = 26;
  const A = await read(step), B = await read(step + 1);
  const at = (S: typeof A, k: number, j: number, c: number) => S.data[(k * LABELS + j) * 4 + c];

  // viz hands the step from N to N + 1 the frame number N.
  let worst = 0, size = 0;
  for (let k = 0; k < ARCS; k++) {
    for (let j = 5; j < LABELS; j += 97) {
      const x = at(A, k, j, 0), y = at(A, k, j, 1);
      let u = 0, v = 0;
      for (let a = 0; a < ARCS; a++) {
        const g = gamma(a, step);
        for (let b = 0; b < LABELS; b++) {
          const dx = TAU * (x - at(A, a, b, 0)), dy = TAU * (y - at(A, a, b, 1));
          const den = Math.cosh(dy) - Math.cos(dx) + BLOB * BLOB;
          u -= (g * 0.5 * Math.sinh(dy)) / den;
          v += (g * 0.5 * Math.sin(dx)) / den;
        }
      }
      const nx = x + DT * (1.5 * u - 0.5 * at(A, k, j, 2)), ny = y + DT * (1.5 * v - 0.5 * at(A, k, j, 3));
      worst = Math.max(worst, Math.hypot(nx - at(B, k, j, 0), ny - at(B, k, j, 1)));
      size = Math.max(size, DT * Math.hypot(u, v));
    }
  }
  check('one step matches the same step in double precision', worst < 1e-3 * size,
    `largest difference ${worst.toExponential(2)} against a step of ${size.toExponential(2)}`);

  let ix = 0, iy = 0, scale = 0;
  for (let k = 0; k < ARCS; k++) {
    const g = gamma(k, step);
    for (let j = 0; j < LABELS; j++) {
      ix += g * at(B, k, j, 2); iy += g * at(B, k, j, 3);
      scale += Math.abs(g) * Math.hypot(at(B, k, j, 2), at(B, k, j, 3));
    }
  }
  check('the arcs exert no net impulse on themselves', Math.hypot(ix, iy) < 1e-3 * scale,
    `net ${Math.hypot(ix, iy).toExponential(2)} of ${scale.toExponential(2)}`);

  let spill = 0;
  for (let i = ARCS * LABELS; i < A.width * A.height; i++) spill += Math.abs(A.data[i * 4]);
  check('texels past the last vortex stay empty, and every vortex has one',
    spill === 0 && A.width * A.height >= ARCS * LABELS, `${A.width}x${A.height}`);

  // The first rebirth: arc k is reborn when its age wraps.
  const born = Array.from({ length: ARCS }, (_, k) => ({ k, at: LIFE - ((k * 2) % ARCS) * LIFE / ARCS }))
    .sort((a, b) => a.at - b.at)[0];
  const P = await read(born.at - 1), Q = await read(born.at), R = await read(born.at + 1);
  const moved = (X: typeof A, Y: typeof A, k: number) => {
    let m = 0;
    for (let j = 0; j < LABELS; j++) m = Math.max(m, Math.hypot(at(X, k, j, 0) - at(Y, k, j, 0), at(X, k, j, 1) - at(Y, k, j, 1)));
    return m;
  };
  const jump = [moved(P, Q, born.k), moved(Q, R, born.k)];
  let others = 0;
  for (let k = 0; k < ARCS; k++) if (k !== born.k) others = Math.max(others, moved(P, Q, k), moved(Q, R, k));
  check('a rebirth moves its own arc and no other', Math.max(...jump) > 20 * others,
    `arc ${born.k} at step ${born.at}: ${Math.max(...jump).toExponential(2)}, others ${others.toExponential(2)}`);
} finally {
  await s.close();
}
