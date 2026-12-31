/**
 * Volume passes (visualization/gl/volume.ts) and 019, the first piece made of them.
 *
 * A wrong step still looks like smoke. While this was written, reading a field
 * through a blurred mipmap got every velocity wrong and the picture was merely
 * a little dull, so the step is checked in numbers: the smoke it moves against
 * the same step in double precision written here, and the velocity against the
 * two things the solver promises, no divergence and a fixed average rise.
 */
import { buildPiece, type ShaderModule } from '../visualization/piece.ts';
import { launch } from '../tools/lib/session.ts';
import { check, section, throwsMessage } from './harness.ts';

section('volume passes');

const mod = (kind: ShaderModule['kind'], ...reads: string[]): ShaderModule => ({
  code: '', map: [], entry: 'x', kind, params: [], buffers: reads.map((pass) => ({ name: pass, pass, label: pass })) });
const files = { 'main.frag': mod('image'), 'volume-a.frag': mod('volume', 'air'), 'buffer-b.frag': mod('buffer') };
const volume = { grid: [8, 8, 8], fields: { air: { format: 'rgba16f' } } };
const build = (passes: unknown, v: unknown = volume) => () =>
  buildPiece('900-probe', { id: '900', title: 'Probe', volume: v, passes }, files);
check('a volume pass names the fields it writes', build([{ id: 'a', shader: 'volume-a.frag', into: ['air'] }])().passes[0].kind === 'volume');
await throwsMessage('one that writes nothing is refused', build([{ id: 'a', shader: 'volume-a.frag' }]), 'needs "into"');
await throwsMessage('a field that is not declared is refused by name',
  build([{ id: 'a', shader: 'volume-a.frag', into: ['smoke'] }]), 'missing: smoke');
await throwsMessage('so is one that is only read', build([{ id: 'a', shader: 'volume-a.frag', into: ['b'] }],
  { grid: [8, 8, 8], fields: { b: { format: 'r8' } } }), 'missing: air');
await throwsMessage('volume and buffer passes do not mix', build([{ id: 'a', shader: 'volume-a.frag', into: ['air'] },
  { id: 'b', shader: 'buffer-b.frag' }]), 'no defined order');

const N = [32, 32, 40] as const, [X, Y, Z] = N;
const s = await launch(5261);
try {
  await s.open('?p=019');
  const err = await s.page.evaluate(() => window.__pa.error);
  check('019 compiles', !err, err ?? '');

  const state = () => s.page.evaluate(() => window.__pa.passState('air').data);
  await s.page.evaluate(() => { window.__pa.setPassSize('advect', 32); window.__pa.seekTo(64, 64, 40); });
  const before = await state();
  await s.page.evaluate(() => window.__pa.advanceFrame(1));
  const after = await state();

  const wrap = (i: number, n: number) => ((i % n) + n) % n;
  type Sampler = (x: number, y: number, z: number, c: number) => number;
  const cell = (d: number[]): Sampler => (x, y, z, c) => d[((wrap(z, Z) * Y + wrap(y, Y)) * X + wrap(x, X)) * 4 + c];
  const between = (f: Sampler): Sampler => (x, y, z, c) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let sum = 0;
    for (let q = 0; q < 8; q++) {
      const a = q & 1, b = (q >> 1) & 1, e = q >> 2;
      sum += (a ? x - i : 1 - x + i) * (b ? y - j : 1 - y + j) * (e ? z - k : 1 - z + k) * f(i + a, j + b, k + e, c);
    }
    return sum;
  };
  const DT = 0.016, THIN = 0.125, exact = cell(before), old = between(exact);
  const flow = (x: number, y: number, z: number) => [old(x + 0.5, y, z, 0), old(x, y + 0.5, z, 1), old(x, y, z + 0.5, 2)];
  const paths: number[][] = [], guess: number[] = [];
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) {
    const h = flow(x, y, z).map((v) => 0.5 * DT * v);
    const d = flow(x - h[0], y - h[1], z - h[2]).map((v) => DT * v);
    paths.push(d);
    guess.push(0, 0, 0, old(x - d[0], y - d[1], z - d[2], 3));
  }
  const forth = between(cell(guess));
  let sum = 0, plain = 0, moved = 0, worst = 0, count = 0;
  for (let z = 0; z < Z; z++) for (let y = 3; y < Math.floor(0.8 * Y); y++) for (let x = 0; x < X; x++) {
    const i = (z * Y + y) * X + x, d = paths[i], g = guess[i * 4 + 3];
    let v = g + 0.5 * (exact(x, y, z, 3) - forth(x + d[0], y + d[1], z + d[2], 3)), lo = Infinity, hi = -Infinity;
    for (let q = 0; q < 8; q++) {
      const c = exact(Math.floor(x - d[0]) + (q & 1), Math.floor(y - d[1]) + ((q >> 1) & 1), Math.floor(z - d[2]) + (q >> 2), 3);
      lo = Math.min(lo, c); hi = Math.max(hi, c);
    }
    if (v < lo || v > hi) v = g;
    const sink = Math.min(1, Math.max(0, -exact(x, y, z, 1) / (0.15 * X)));
    const thin = (w: number) => Math.max(0, w * (1 - 0.12 * DT) - THIN * (1 + 4 * sink) * DT);
    v = thin(v);
    plain += (after[i * 4 + 3] - thin(g)) ** 2;
    const off = after[i * 4 + 3] - v, was = after[i * 4 + 3] - exact(x, y, z, 3);
    sum += off * off; moved += was * was; worst = Math.max(worst, Math.abs(off)); count++;
  }
  const off = Math.sqrt(sum / count), scale = Math.sqrt(moved / count), first = Math.sqrt(plain / count);
  // What is left is the sampler's: hardware filters with weights in 256ths.
  check('one step moves the smoke as the same step in double precision', off < 0.04 * scale,
    `rms difference ${off.toExponential(1)}, rms change in the step ${scale.toExponential(1)}, worst ${worst.toFixed(3)}`);
  check('and not as the first-order step, which looks much the same (control)', first > 4 * off,
    `rms difference ${first.toExponential(1)}`);

  const v = cell(after);
  let div = 0, grad = 0, rise = 0, low = Infinity, high = 0;
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) {
    const a = v(x + 1, y, z, 0) - v(x, y, z, 0), b = v(x, y + 1, z, 1) - v(x, y, z, 1), c = v(x, y, z + 1, 2) - v(x, y, z, 2);
    div += (a + b + c) ** 2; grad += a * a + b * b + c * c; rise += v(x, y, z, 1);
    low = Math.min(low, v(x, y, z, 3)); high = Math.max(high, v(x, y, z, 3));
  }
  const left = Math.sqrt(div / grad), up = rise / (X * Y * Z) / X;
  check('the pressure leaves almost no divergence', left < 0.12, `${(100 * left).toFixed(1)}% of the velocity gradient`);
  check('the air rises at the updraft on average', Math.abs(up / 0.11 - 1) < 0.15, `${up.toFixed(4)} boxes a unit of time, 0.11 asked`);
  check('smoke stays between none and full', low >= 0 && high <= 1.001, `${low} to ${high.toFixed(3)}`);
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
