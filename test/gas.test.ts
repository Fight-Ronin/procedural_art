/**
 * 016's gas dynamics: the Riemann solver, the reconstruction, and what the
 * whole chain of passes conserves and converges to.
 *
 * A gas code is wrong in ways that look right. A smeared contact is a softer
 * picture, a flux taken from the wrong face is a slightly lopsided one, and a
 * shock at the wrong speed is still a shock. So nothing here looks at a
 * picture: every check is an identity, an exact solution, or a second
 * implementation.
 *
 *   1. basics/gas as functions: consistency, the exactly preserved contact
 *      (HLL is the control), mirror symmetry, the limiter's bounds.
 *   2. Sod's (1978) shock tube through the REAL passes, against the exact
 *      Riemann solution computed here. Shock speed, contact, rarefaction and
 *      the time step all have to be right for the error to fall with the grid.
 *   3. Conservation of mass, momentum, energy and ejecta to rounding.
 *   4. A tracer that is 1 everywhere stays 1: the tracer rides the mass flux.
 *   5. Mirror symmetry, and how round the blast is.
 *   6. The numbers of the C prototype (claude/016-prototype-solver.c) in
 *      double precision, step for step.
 *   7. The medium's contrast knob means what its label says.
 *
 * (2)-(5) need the artwork's solver on another problem. The fixture copies
 * artwork/016-remnant into a temporary piece and replaces ONE file, init.glsl;
 * the passes under test are the ones the artwork runs.
 */
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { countFailures, describe, runProbe } from '../tools/lib/probe.ts';
import { launch, ROOT, type Session } from '../tools/lib/session.ts';
import { check, note, section } from './harness.ts';

section('gas');

const G = 5 / 3;
const SRC = path.join(ROOT, 'artwork', '016-remnant');

interface State { width: number; height: number; data: number[] }
interface Run { gas0: State; gas: State; tracer0: State; tracer: State; t: number; dt: number }

const chan = (s: State, c: number) => s.data.filter((_, i) => i % 4 === c);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

let seq = 50;
/** Run the piece's own passes from the initial condition `init`, for `frames` frames of 6 steps. */
async function run(
  s: Session, grid: number, frames: number, init: string,
  o: { cool?: number; edit?: [file: string, from: string, to: string] } = {},
): Promise<Run> {
  const id = `9${seq++}`;
  const dir = path.join(ROOT, 'artwork', `${id}-probe`);
  try {
    cpSync(SRC, dir, { recursive: true, filter: (f) => !/\.png$|ref\.json$|[\\/]out$/.test(f) });
    const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8'));
    for (const p of meta.passes) if (['flux', 'tracer', 'gas'].includes(p.id)) p.size = grid;
    writeFileSync(path.join(dir, 'meta.json'),
      JSON.stringify({ id, slug: 'probe', title: 'Probe', passes: meta.passes, lockstep: true }));
    writeFileSync(path.join(dir, 'init.glsl'),
      `#pragma once\nvoid rnInit(vec2 p, RnSetup k, out vec4 W, out float c) {\n${init}\n}\n`);
    if (o.edit) {
      const [file, from, to] = o.edit;
      const f = path.join(dir, file);
      const text = readFileSync(f, 'utf8');
      if (!text.includes(from)) throw new Error(`${file} has no "${from}" to edit`);
      writeFileSync(f, text.replace(from, to));
    }
    await s.open(`?p=${id}`);
    const err = await s.page.evaluate(() => window.__pa.error);
    if (err) throw new Error(`fixture failed to compile:\n${err}`);
    return await s.page.evaluate(([frames, cool]) => {
      const pa = window.__pa;
      const miss = pa.loadValues({ uCool: cool, uHold: false });
      if (miss.unknown.length || miss.changed.length) throw new Error(`the settings did not land: ${JSON.stringify(miss)}`);
      pa.seekTo(64, 64, 0);
      const gas0 = pa.passState('gas'), tracer0 = pa.passState('tracer');
      pa.seekTo(64, 64, frames);
      const clock = pa.passState('clock').data;
      return { gas0, tracer0, gas: pa.passState('gas'), tracer: pa.passState('tracer'), t: clock[1], dt: clock[0] };
    }, [frames, o.cool ?? 0] as const);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- the exact Riemann solution (Toro 2009, ch. 4), for Sod ----------------
type W3 = [rho: number, u: number, p: number];
function exactRiemann(L: W3, R: W3): (xi: number) => W3 {
  const c = (w: W3) => Math.sqrt((G * w[2]) / w[0]);
  const f = (p: number, w: W3) => (p > w[2]
    ? (p - w[2]) * Math.sqrt(2 / ((G + 1) * w[0]) / (p + ((G - 1) / (G + 1)) * w[2]))
    : ((2 * c(w)) / (G - 1)) * ((p / w[2]) ** ((G - 1) / (2 * G)) - 1));
  let lo = 1e-9, hi = 10 * Math.max(L[2], R[2]);
  for (let i = 0; i < 200; i++) {                       // f is monotone in p
    const m = 0.5 * (lo + hi);
    if (f(m, L) + f(m, R) + R[1] - L[1] > 0) hi = m; else lo = m;
  }
  const ps = 0.5 * (lo + hi);
  const us = 0.5 * (L[1] + R[1]) + 0.5 * (f(ps, R) - f(ps, L));
  const side = (w: W3, sg: number, xi: number): W3 => {  // sg = -1 left, +1 right
    const cw = c(w), q = ps / w[2], a = (G - 1) / (G + 1);
    if (ps > w[2]) {
      const S = w[1] + sg * cw * Math.sqrt(((G + 1) / (2 * G)) * q + (G - 1) / (2 * G));
      return sg * (xi - S) > 0 ? w : [w[0] * ((q + a) / (a * q + 1)), us, ps];
    }
    const cs = cw * q ** ((G - 1) / (2 * G));
    if (sg * (xi - (w[1] + sg * cw)) > 0) return w;
    if (sg * (xi - (us + sg * cs)) < 0) return [w[0] * q ** (1 / G), us, ps];
    const k = 2 / (G + 1) - ((sg * a) / cw) * (w[1] - xi);
    return [w[0] * k ** (2 / (G - 1)), (2 / (G + 1)) * (-sg * cw + ((G - 1) / 2) * w[1] + xi), w[2] * k ** ((2 * G) / (G - 1))];
  };
  return (xi) => (xi < us ? side(L, -1, xi) : side(R, 1, xi));
}

const s = await launch(5251);
try {
  // --- 1. the functions ------------------------------------------------------
  const STATE = `
vec4 st(vec2 q, float vel) {
    return vec4(pow(10.0, 3.0 * hash21(q) - 1.5), vel * (hash22(q + 5.7) * 2.0 - 1.0),
                pow(10.0, 3.0 * hash21(q + 9.1) - 1.5));
}
float rel(vec4 a, vec4 b, vec4 scale) { vec4 e = abs(a - b) / scale; return max(max(e.x, e.y), max(e.z, e.w)); }
// The size a flux component can have: what a rounding error is relative to.
vec4 mag(vec4 W) {
    float c = gasSound(W, ${G}) + length(W.yz);
    float E = gasCons(W, ${G}).w;
    return vec4(W.x * c, W.x * c * c + W.w, W.x * c * c + W.w, (E + W.w) * c);
}
`;
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'gas/riemann.glsl'], decls: STATE,
      body: `
vec4 W = st(pix + 0.37, 3.0);
float g = ${G};
ok = vec3(rel(gasHllc(W, W, g), gasFlux(W, g), mag(W)) < 1.0e-5 ? 1.0 : 0.0,
          rel(gasPrim(gasCons(W, g), g), W, vec4(W.x, vec2(length(W.yz) + 1.0e-3), W.w + W.x * dot(W.yz, W.yz))) < 1.0e-5 ? 1.0 : 0.0,
          gasSwap(gasSwap(W)) == W ? 1.0 : 0.0);`,
    }, 64);
    const c = countFailures(img);
    const l: [string, string, string] = ['consistent', 'round trip', 'swap'];
    check('HLLC of two equal states is the physical flux', c.failed[0] === 0, describe(c, l));
    check('conserved -> primitive -> conserved returns', c.failed[1] === 0, describe(c, l));
    check('the axis swap is its own inverse', c.failed[2] === 0, describe(c, l));
  }
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'gas/riemann.glsl'], decls: STATE,
      body: `
float g = ${G};
// A stationary contact with shear: equal pressure, zero normal velocity.
vec4 L = st(pix + 0.37, 3.0), R = st(pix + 77.1, 3.0);
L.y = 0.0; R.y = 0.0; R.w = L.w;
vec4 F = gasHllc(L, R, g), H = gasHll(L, R, g);
vec4 m = max(mag(L), mag(R));
// Any pair at all, and its mirror image.
vec4 A = st(pix + 3.3, 4.0), B = st(pix + 51.9, 4.0);
vec4 f0 = gasHllc(A, B, g);
vec4 f1 = gasHllc(vec4(B.x, -B.y, B.zw), vec4(A.x, -A.y, A.zw), g) * vec4(-1.0, 1.0, -1.0, -1.0);
ok = vec3(rel(F, vec4(0.0, L.w, 0.0, 0.0), m) < 1.0e-5 ? 1.0 : 0.0,
          rel(H, vec4(0.0, L.w, 0.0, 0.0), m) < 1.0e-5 ? 1.0 : 0.0,
          rel(f0, f1, max(mag(A), mag(B))) < 1.0e-5 ? 1.0 : 0.0);`,
    }, 64);
    const c = countFailures(img);
    const l: [string, string, string] = ['contact', 'HLL (control)', 'mirror'];
    check('HLLC passes nothing through a stationary contact', c.failed[0] === 0, describe(c, l));
    check('HLL does leak through it (control)', c.failed[1] > 0.9 * c.total, describe(c, l));
    check('the mirrored problem has the mirrored flux', c.failed[2] === 0, describe(c, l));
  }
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'gas/muscl.glsl'],
      body: `
vec2 d = hash22(pix + 0.37) * 2.0 - 1.0;
float q = gasSlope(d.x, d.y);
bool extremum = d.x * d.y <= 0.0;
float near = 1.0 + 0.4 * (hash21(pix + 8.8) - 0.5);       // one-sided slopes within 20%
ok = vec3(extremum ? (q == 0.0 ? 1.0 : 0.0)
                   : (abs(q) <= 2.0 * min(abs(d.x), abs(d.y)) * 1.000001 && q * d.x > 0.0 ? 1.0 : 0.0),
          abs(gasSlope(d.x, d.x * near) - 0.5 * d.x * (1.0 + near)) <= 1.0e-6 ? 1.0 : 0.0,
          gasSlope(d.x, d.y) == gasSlope(d.y, d.x) && gasSlope(-d.x, -d.y) == -q ? 1.0 : 0.0);`,
    }, 64);
    const c = countFailures(img);
    const l: [string, string, string] = ['bounded', 'central', 'symmetric'];
    check('the limited slope is zero at an extremum and bounded elsewhere', c.failed[0] === 0, describe(c, l));
    check('and is the central difference where the data is smooth', c.failed[1] === 0, describe(c, l));
    check('and prefers neither side nor sign', c.failed[2] === 0, describe(c, l));
  }

  // --- 2. Sod ----------------------------------------------------------------
  const sod = (axis: 'x' | 'y') => `
    bool l = p.${axis} < 0.0;
    W = l ? vec4(1.0, 0.0, 0.0, 1.0) : vec4(0.125, 0.0, 0.0, 0.1);
    c = l ? 1.0 : 0.0;`;
  const exact = exactRiemann([1, 0, 1], [0.125, 0, 0.1]);
  const sodError = (r: Run, axis: 'x' | 'y') => {
    const n = r.gas.width, rho = chan(r.gas, 0);
    let e = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const xi = ((axis === 'x' ? i : j) + 0.5) / n - 0.5;
      e += Math.abs(rho[j * n + i] - exact(xi / r.t)[0]);
    }
    return e / (n * n);
  };
  {
    const a = await run(s, 64, 10, sod('x'));
    const b = await run(s, 128, 20, sod('x'));
    const y = await run(s, 128, 20, sod('y'));
    const h = await run(s, 128, 20, sod('x'), { edit: ['buffer-flux.frag', 'gasHllc(', 'gasHll('] });
    const [ea, eb, ey, eh] = [sodError(a, 'x'), sodError(b, 'x'), sodError(y, 'y'), sodError(h, 'x')];
    note(`Sod at t ${b.t.toFixed(4)}: L1(rho) ${ea.toExponential(2)} at 64, ${eb.toExponential(2)} at 128, ` +
      `y ${ey.toExponential(2)}, HLL ${eh.toExponential(2)}`);
    check('the shock tube runs long enough for the waves to separate', b.t > 0.15 && b.t < 0.28, `t = ${b.t}`);
    check('Sod matches the exact Riemann solution (L1 of density < 0.006)', eb < 0.006, `${eb}`);
    // First order in L1 is the ceiling for any scheme once there is a shock.
    check('and the error falls with the grid (ratio > 1.6 per doubling)', ea / eb > 1.6, `ratio ${(ea / eb).toFixed(2)}`);
    check('HLL is worse on the same problem (control)', eh > 1.05 * eb, `${eh} vs ${eb}`);

    const rx = chan(b.gas, 0), ry = chan(y.gas, 0);
    let worst = 0;
    for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) {
      worst = Math.max(worst, Math.abs(rx[j * 128 + i] - ry[i * 128 + j]));
    }
    check('a tube along y is the tube along x, transposed', worst < 1e-5, `largest difference ${worst.toExponential(2)}`);

    // The tracer steps at the contact, which is not the shock.
    const c = chan(b.tracer, 0).slice(0, 128).map((v, i) => v / rx[i]);
    const at = (c.findIndex((v) => v < 0.5) - 64) / 128;
    let us = 0;
    for (let xi = 0; xi < 2; xi += 1e-3) if (exact(xi)[0] > 0.3) us = xi; // left star density is the last above 0.3
    check('the tracer front sits on the contact (within 2 cells)', Math.abs(at - us * b.t) < 2 / 128,
      `${at.toFixed(4)} vs ${(us * b.t).toFixed(4)}`);
  }

  // Hot gas released from rest, off centre and in a density gradient so that no
  // symmetry can cancel an error. Nothing reaches a floor or, in time, a wall.
  const HOT = `
    float q = length(p - vec2(0.05, -0.03));
    W = vec4(1.0 + 0.8 * p.x + 0.5 * p.y, 0.0, 0.0, q < 0.1 ? 10.0 : 0.1);
    W.yz = vec2(0.0);
    c = q < 0.1 ? 1.0 : 0.0;`;

  // --- 3. conservation --------------------------------------------------------
  const drifts = (r: Run) => {
    const d = (a: State, b: State, c: number, scale: number) => Math.abs(sum(chan(b, c)) - sum(chan(a, c))) / scale;
    const mom = sum(chan(r.gas, 1).map(Math.abs));
    return [d(r.gas0, r.gas, 0, sum(chan(r.gas0, 0))), d(r.gas0, r.gas, 1, mom), d(r.gas0, r.gas, 2, mom),
      d(r.gas0, r.gas, 3, sum(chan(r.gas0, 3))), d(r.tracer0, r.tracer, 0, sum(chan(r.tracer0, 0)))];
  };
  const NAMES = ['rho', 'px', 'py', 'E', 'rho c'];
  const say = (d: number[]) => d.map((v, i) => `${NAMES[i]} ${v.toExponential(1)}`).join('  ');
  {
    const d = drifts(await run(s, 128, 16, HOT));
    check('mass, momentum and ejecta are conserved (relative 2e-6)', [0, 1, 2, 4].every((k) => d[k] < 2e-6), say(d));
    check('energy is conserved (relative 2e-6)', d[3] < 2e-6, say(d));
  }

  // The piece's ejecta in a uniform medium: the hard case for the solver with
  // the composition taken out.
  const BLAST = `
    float q = length(p) / 0.05;
    W = vec4(1.0, 0.0, 0.0, 0.01);
    c = 0.0;
    if (q < 1.0) {
        W.x = 11.0 * (q < 0.55 ? 1.0 : pow(q / 0.55, -7.0)) + 1.0;
        W.yz = p / 0.05 * 7.0 * sqrt(60.0 / 11.0);
        W.w = 0.02 * W.x;
        c = 1.0;
    }`;

  // --- 4, 5. that blast -------------------------------------------------------
  {
    const n = 128, frames = 20;
    const r = await run(s, n, frames, BLAST);
    const d = drifts(r);
    check('the blast conserves mass, momentum and ejecta (relative 1e-5)', [0, 1, 2, 4].every((k) => d[k] < 1e-5), say(d));
    // Not conserved, and measured: the pressure floor in the cold ejecta.
    check('and the pressure floor adds under 1% to its energy', d[3] < 0.01, say(d));

    const rho = chan(r.gas, 0), E = chan(r.gas, 3), mx = chan(r.gas, 1), my = chan(r.gas, 2);
    const p = rho.map((q, i) => (G - 1) * (E[i] - (0.5 * (mx[i] ** 2 + my[i] ** 2)) / q));
    check('density and pressure stay positive and finite',
      rho.every((v) => v > 0 && Number.isFinite(v)) && p.every((v) => v > 0 && Number.isFinite(v)),
      `min rho ${Math.min(...rho).toExponential(2)}, min p ${Math.min(...p).toExponential(2)}`);

    // Shock radius: outermost crossing of p = 0.05 (the medium is at 0.01).
    const radius = (th: number) => {
      let out = 0;
      for (let q = 0; q < n / 2 - 1; q += 0.1) {
        const x = n / 2 - 0.5 + Math.cos(th) * q, y = n / 2 - 0.5 + Math.sin(th) * q;
        const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
        const v = (p[j * n + i] * (1 - fx) + p[j * n + i + 1] * fx) * (1 - fy)
          + (p[(j + 1) * n + i] * (1 - fx) + p[(j + 1) * n + i + 1] * fx) * fy;
        if (v > 0.05) out = q;
      }
      return out;
    };
    const ax = [0, 1, 2, 3].map((k) => radius((k * Math.PI) / 2));
    const di = [0, 1, 2, 3].map((k) => radius(((k + 0.5) * Math.PI) / 2));
    const ratio = sum(ax) / sum(di);
    check('the blast stays inside the frame', Math.max(...ax, ...di) < 0.46 * n, `radius ${Math.max(...ax)} of ${n / 2} cells`);
    check('the blast is round: axis and diagonal radii within 2.5%', Math.abs(ratio - 1) < 0.025, `ratio ${ratio.toFixed(4)}`);

    // Mirror images across both axes: what a flux read from the wrong face or an
    // axis favoured by the sweeps would break. On hot gas, not on this blast,
    // whose unstable contact amplifies rounding: there the same check read
    // 5e-4 on one software rasteriser and 1.4e-3 on another.
    const m = chan((await run(s, n, 16, `
    float q = length(p);
    W = vec4(1.0, 0.0, 0.0, q < 0.1 ? 10.0 : 0.1);
    c = q < 0.1 ? 1.0 : 0.0;`)).gas, 0);
    let mir = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = m[j * n + i];
      mir += Math.abs(v - m[j * n + n - 1 - i]) + Math.abs(v - m[(n - 1 - j) * n + i]);
    }
    mir /= 2 * sum(m);
    check('a centred release is its own mirror image in x and in y (L1 < 1e-5)', mir < 1e-5, `L1 ${mir.toExponential(2)}`);

    const one = await run(s, n, frames, `${BLAST}\nc = 1.0;`);
    const rr = chan(one.gas, 0), cc = chan(one.tracer, 0);
    const worst = Math.max(...rr.map((v, i) => Math.abs(cc[i] / v - 1)));
    check('a tracer that is 1 everywhere stays 1', worst < 1e-4, `largest |c - 1| ${worst.toExponential(2)}`);
  }

  // --- 6. the prototype -------------------------------------------------------
  // claude/016-prototype-solver.c at 64^2, 60 steps, double precision, with
  // the MC limiter at 2 and the pressure floor at 1e-5 as in the piece. On the
  // hot problem, not the piece's own: in ejecta at Mach 50 the prototype's
  // float32 and float64 builds already differ by 3e-3 after six steps, so there
  // it is not a ruler.
  for (const ref of [
    { cool: 0, t: 0.08413363, mass: 4096.000000, ejecta: 130.277344, mr2: 703.005126, cr2: 3.8558438, p: 1342.616533, max: 3.348485 },
    { cool: 1.2, t: 0.08389426, mass: 4096.083921, ejecta: 130.277344, mr2: 702.840633, cr2: 3.9468887, p: 997.058407, max: 3.751978 },
  ]) {
    const n = 64;
    const r = await run(s, n, 10, HOT, { cool: ref.cool });
    const rho = chan(r.gas, 0), rc = chan(r.tracer, 0), E = chan(r.gas, 3), mx = chan(r.gas, 1), my = chan(r.gas, 2);
    const r2 = rho.map((_, i) => ((i % n) + 0.5) / n - 0.5).map((x, i) => x * x + ((Math.floor(i / n) + 0.5) / n - 0.5) ** 2);
    const got = {
      t: r.t, mass: sum(rho), ejecta: sum(rc), mr2: sum(rho.map((v, i) => v * r2[i])), cr2: sum(rc.map((v, i) => v * r2[i])),
      p: sum(rho.map((q, i) => (G - 1) * (E[i] - (0.5 * (mx[i] ** 2 + my[i] ** 2)) / q))), max: Math.max(...rho),
    };
    const keys = ['t', 'mass', 'ejecta', 'mr2', 'cr2', 'p', 'max'] as const;
    const off = keys.map((k) => Math.abs(got[k] / ref[k] - 1));
    check(`the passes reproduce the C prototype, cooling ${ref.cool} (relative 1e-5)`, off.every((v) => v < 1e-5),
      keys.map((k, i) => `${k} ${off[i].toExponential(1)}`).join('  '));
  }

  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}

// --- 7. the piece's medium -----------------------------------------------------
//
// uContrast claims to be the rms of the log density. That rests on a noise rms
// measured once and written into init.glsl as a constant, so it is held here.
// A fresh session, because the fixtures above write and delete pieces and the
// dev server's reload after the last deletion can land on the next page load.
const m = await launch(5252);
try {
  await m.open('?p=016');
  const states = await m.page.evaluate(() => {
    const pa = window.__pa;
    for (const p of ['flux', 'tracer', 'gas']) pa.setPassSize(p, 256);
    const out: { gas: number[]; ejecta: number[] }[] = [];
    for (const seed of [0, 1, 2, 3]) {
      for (const contrast of [0, 0.5]) {
        pa.loadValues({ uContrast: contrast, uWall: 0 });
        pa.setSeed(seed);
        pa.seekTo(64, 64, 0);
        out.push({ gas: pa.passState('gas').data, ejecta: pa.passState('tracer').data });
      }
    }
    return out;
  });
  const logs = [0, 1, 2, 3].map((seed) => {
    const flat = states[2 * seed], rough = states[2 * seed + 1];
    const d: number[] = [];
    for (let i = 0; i < flat.gas.length; i += 4) {
      if (flat.ejecta[i] === 0) d.push(Math.log(rough.gas[i] / flat.gas[i]));
    }
    const mean = sum(d) / d.length;
    return { mean, sd: Math.sqrt(sum(d.map((v) => (v - mean) ** 2)) / d.length) };
  });
  const sd = sum(logs.map((l) => l.sd)) / logs.length;
  check('the cloud contrast is the rms of the log density (within 10%)', Math.abs(sd / 0.5 - 1) < 0.1,
    logs.map((l) => `${l.mean.toFixed(3)} +- ${l.sd.toFixed(3)}`).join('  '));

  // Time stops when the shock reaches the margin, and not before: the finished
  // picture is the same at every later frame.
  const ends = await m.page.evaluate(() => {
    const pa = window.__pa;
    for (const p of ['flux', 'tracer', 'gas']) pa.setPassSize(p, 128);
    pa.loadValues({ uContrast: 1, uWall: 4.2 });
    pa.setSeed(6);
    return [10, 70, 90].map((f) => {
      pa.seekTo(64, 64, f);
      const c = pa.passState('clock').data;
      return { dt: c[0], t: c[1], gas: pa.passState('gas').data };
    });
  });
  check('time runs until the shock reaches the frame, then stops', ends[0].dt > 0 && ends[1].dt === 0,
    `dt ${ends[0].dt.toExponential(2)} at frame 10, ${ends[1].dt} at 70, t = ${ends[1].t.toFixed(4)}`);
  check('and the finished state no longer changes', ends[1].t === ends[2].t
    && ends[1].gas.every((v, i) => v === ends[2].gas[i]), `t ${ends[1].t} and ${ends[2].t}`);
  check('no console errors from the piece', m.consoleErrors.length === 0, m.consoleErrors.join('\n'));
} finally {
  await m.close();
}
