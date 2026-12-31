/**
 * 018's light: the crystals as solids, and where the photons go.
 *
 * A wrong caustic is still a beautiful caustic. A refraction with the ratio
 * upside down, a crystal whose far side is missed, a spectrum bent the wrong way
 * round all throw plausible colours on the floor, so nothing here looks at the
 * picture. Every check is a closed form or a second implementation.
 *
 *   1. basics/optics/habit: the span against twelve plain half-spaces.
 *   2. The dispersion law means what its two knobs say.
 *   3. The bare floor: its irradiance is sin(lamp height), its total the beam's.
 *   4. The bare beam in the air: the chord through it over 4 pi.
 *   5. The floor under a whole druse against a tracer written separately, in
 *      double precision and with another way of leaving intergrown crystals.
 *   6. The bounding balls hold every corner, for every sort of druse.
 *   7. Holding growth stops the crystals and not the light.
 *   8. The moving picture and the finished one agree on how bright they are.
 */
import { countFailures, describe, runProbe } from '../tools/lib/probe.ts';
import { launch } from '../tools/lib/session.ts';
import { check, note, section } from './harness.ts';

section('druse');

const S = 0.7857489, C = 0.6185455, FLOOR = 3.4;
type V = [number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: V, b: V, k = 1): V => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.sqrt(dot(a, a)); return [a[0] / l, a[1] / l, a[2] / l]; };
const lampDir = (az: number, el: number): V => {
  const a = az * Math.PI / 180, e = el * Math.PI / 180;
  return [-Math.cos(e) * Math.sin(a), -Math.cos(e) * Math.cos(a), -Math.sin(e)];
};

/** A crystal as twelve world-space planes n . p <= h, read out of the state texture. */
interface Solid { n: V[]; h: number[]; ball: V; r: number }
function solids(st: { width: number; data: number[] }): Solid[] {
  const at = (x: number, y: number) => st.data.slice((y * st.width + x) * 4, (y * st.width + x) * 4 + 4);
  const out: Solid[] = [];
  for (let i = 0; i < 34; i++) {
    const s = at(i, 0);
    if (s[3] <= 0) continue;
    const r1 = at(i, 1), r2 = at(i, 2), r3 = at(i, 3), r4 = at(i, 4), r5 = at(i, 5);
    const c: V = [s[0], s[1], s[2]], a: V = [r1[0], r1[1], r1[2]], u: V = [r2[0], r2[1], r2[2]], w = cross(a, u);
    const m = [r1[3], r2[3], ...r3], q = [...r4, r5[0], r5[1]];
    const n: V[] = [], h: number[] = [];
    for (let f = 0; f < 6; f++) {
      const t = f * Math.PI / 3;
      const side = add([0, 0, 0], add([Math.cos(t) * u[0], Math.cos(t) * u[1], Math.cos(t) * u[2]], w, Math.sin(t)));
      const tip = add([S * side[0], S * side[1], S * side[2]], a, C);
      n.push(side); h.push(m[f] + dot(side, c));
      n.push(tip); h.push(q[f] + dot(tip, c));
    }
    out.push({ n, h, ball: c, r: s[3] });
  }
  return out;
}

const s = await launch(5209);
try {
  {
    const img = await runProbe(s, {
      includes: ['hash/hash.glsl', 'optics/habit.glsl'],
      decls: `
vec3 r3(float a, float b) { return hash33(vec3(a, b, a * 0.37 + b)) * 2.0 - 1.0; }
vec2 plain(vec3 o, vec3 d, vec3 mA, vec3 mB, vec3 rA, vec3 rB) {
    vec2 s = vec2(-1.0e9, 1.0e9);
    for (int f = 0; f < 12; ++f) {
        float t = float(f % 6) * 1.0471975511965976;
        vec3 n = vec3(cos(t), sin(t), 0.0);
        float h = f % 6 < 3 ? mA[f % 3] : mB[f % 3];
        if (f > 5) { n = vec3(0.7857489 * n.xy, 0.6185455); h = f % 6 < 3 ? rA[f % 3] : rB[f % 3]; }
        float e = dot(n, d), g = (h - dot(n, o)) / e;
        if (e < 0.0) s.x = max(s.x, g); else s.y = min(s.y, g);
    }
    return s;
}`,
      body: `
vec3 mA = 0.3 + 0.1 * r3(pix.x, 1.0), mB = 0.3 + 0.1 * r3(pix.x, 2.0);
vec3 rA = 0.7 + 0.1 * r3(pix.x, 3.0), rB = 0.7 + 0.1 * r3(pix.x, 4.0);
vec3 aim = 0.35 * r3(pix.x, pix.y + 9.0), d = normalize(r3(pix.y, pix.x + 5.0)), o = aim - 2.0 * d;
vec2 a = optHabitSpan(o, d, mA, mB, rA, rB), b = plain(o, d, mA, mB, rA, rB), c = plain(o, d, mA, mB, rB, rA);
bool in1 = a.x < a.y, in2 = b.x < b.y;
ok.r = float(in1 == in2 && (!in1 || (abs(a.x - b.x) < 2.0e-4 && abs(a.y - b.y) < 2.0e-4)) || abs(b.x - b.y) < 1.0e-4);
vec3 p = o + a.y * d, face = optHabitNormal(p, mA, mB, rA, rB);
// Just inside along the normal the point is in the solid; just outside it is not.
vec2 i1 = plain(p - 2.0e-3 * face, face, mA, mB, rA, rB);
ok.g = float(!in1 || a.y > 50.0 || (abs(i1.y - 2.0e-3) < 3.0e-4 && dot(face, d) > -1.0e-3));
ok.b = float(!in2 || (abs(c.x - b.x) < 2.0e-4 && abs(c.y - b.y) < 2.0e-4));`,
    }, 48);
    const c = countFailures(img), say = describe(c, ['span', 'normal', 'swapped tips agree']);
    check('a ray enters and leaves a crystal where twelve half-spaces say', c.failed[0] === 0, say);
    check('the normal is the plane the exit point lies on', c.failed[1] === 0, say);
    check('swapping opposite tip faces is a different solid (control)', c.failed[2] > c.total * 0.04, say);
  }
  {
    const cauchy = (mid: number, spread: number, nm: number) => {
      const b = spread / (1 / 0.16 - 1 / 0.49);
      return mid + b * (1e6 / (nm * nm) - 1 / 0.3025);
    };
    const src = await (await import('node:fs/promises')).readFile('artwork/018-druse/druse.glsl', 'utf8');
    const k = src.match(/spread \/ ([\d.]+);\s*return optIorCauchy\(mid - b \* ([\d.]+)/)!;
    const mine = (nm: number) => { const b = 0.28 / Number(k[1]); return 1.62 - b * Number(k[2]) + b * 1e6 / (nm * nm); };
    const worst = Math.max(...[400, 480, 550, 620, 700].map((nm) => Math.abs(mine(nm) - cauchy(1.62, 0.28, nm))));
    check('index at 550 nm and spread from 400 to 700 are what the knobs say', worst < 1e-5
      && Math.abs(mine(400) - mine(700) - 0.28) < 1e-5, `worst ${worst.toExponential(1)}`);
  }

  await s.close();
} catch (e) { await s.close(); throw e; }

const t = await launch(5210);
try {
  await t.open('?p=018');
  const err = await t.page.evaluate(() => window.__pa.error);
  if (err) throw new Error(err);
  const set = (v: Record<string, number>) => t.page.evaluate((v) => { for (const k in v) window.__pa.setParam(k, v[k]); }, v);
  const seek = (frame: number, seed = 16) => t.page.evaluate(([f, sd]) => {
    window.__pa.setSeed(sd); window.__pa.seekTo(48, 48, f);
  }, [frame, seed]);
  const state = (id: string) => t.page.evaluate((id) => window.__pa.passState(id), id);
  const CELLS = 32;
  /** Mean of a map over CELLS x CELLS cells, reduced in the page: the map itself is four million floats. */
  const cells = (id: string) => t.page.evaluate(([id, n]) => {
    const st = window.__pa.passState(id as string), N = n as number, out = new Array(N * N * 3).fill(0), w = st.width / N;
    for (let y = 0; y < st.height; y++) for (let x = 0; x < st.width; x++) {
      const i = (y * st.width + x) * 4, c = (Math.floor(y / w) * N + Math.floor(x / w)) * 3;
      for (let k = 0; k < 3; k++) out[c + k] += st.data[i + k] / st.data[i + 3] / (w * w);
    }
    return out;
  }, [id, CELLS] as const);

  const EL = 31, AZ = 19, BEAM = 0.42;
  const L = lampDir(AZ, EL);
  await set({ uLife: 0, uLightAz: AZ, uLightEl: EL, uBeam: BEAM });
  {
    await set({ uCount: 0 });
    await seek(12);
    const f = await state('floor');
    const at = (x: number, y: number) => { // mean of a small patch about a point of the floor
      const cx = Math.round((x / (2 * FLOOR) + 0.5) * f.width), cy = Math.round((y / (2 * FLOOR) + 0.5) * f.height);
      const o = [0, 0, 0];
      for (let j = -12; j < 12; j++) for (let i = -12; i < 12; i++) {
        const q = ((cy + j) * f.width + cx + i) * 4;
        for (let k = 0; k < 3; k++) o[k] += f.data[q + k] / f.data[q + 3] / 576;
      }
      return o;
    };
    const top = 0.66 + 0.05, foot = add([0, 0, top], L, top / -L[2]);
    const mid = at(foot[0], foot[1]), want = Math.sin(EL * Math.PI / 180);
    check('a bare floor is lit by the sine of the lamp height', mid.every((v) => Math.abs(v / want - 1) < 0.02),
      `${mid.map((v) => v.toFixed(4))} against ${want.toFixed(4)}`);
    const sum = [0, 1, 2].map((k) => { let a = 0; for (let i = k; i < f.data.length; i += 4) a += f.data[i] / f.data[i - k + 3]; return a * (2 * FLOOR / f.width) ** 2; });
    const beam = Math.PI * BEAM * BEAM;
    check('and takes all of the beam, in white', sum.every((v) => Math.abs(v / beam - 1) < 0.01),
      `${sum.map((v) => v.toFixed(4))} against ${beam.toFixed(4)}`);

    // One scatter, isotropic: along a view ray through the axis the radiance is
    // the chord over 4 pi, and the chord is 2 r / sin(angle between them).
    const a = await state('air');
    const eye: V = [0.5, -4.7, 2.7], fwd = unit(add([0, 0, 0.52], eye, -1)), right = unit(cross(fwd, [0, 0, 1])), up = cross(right, fwd);
    const k = 2 * Math.tan(0.35);
    let got = 0, air = 0;
    // Thirteen places up the beam: one patch holds about 1400 photons, 3% of noise.
    for (let m = 0; m < 13; m++) {
      const q = add(add([0, 0, top], L, -0.4 - 0.1 * m), eye, -1), z = dot(q, fwd);
      const px = Math.round((dot(q, right) / (z * k) + 0.5) * a.width), py = Math.round((dot(q, up) / (z * k) + 0.5) * a.height);
      for (let j = -4; j < 5; j++) for (let i = -4; i < 5; i++) { const c = ((py + j) * a.width + px + i) * 4; got += (a.data[c] + a.data[c + 1] + a.data[c + 2]) / 3 / a.data[c + 3] / 81 / 13; }
      air += 2 * BEAM / Math.sqrt(1 - dot(unit(q), L) ** 2) / (4 * Math.PI) / 13;
    }
    check('the beam in the air is its chord over 4 pi', Math.abs(got / air - 1) < 0.02, `${got.toFixed(4)} against ${air.toFixed(4)}`);
  }
  {
    await set({ uCount: 34, uRipple: 0 });
    await seek(10);
    const gpu = await cells('floor'), body = solids(await state('crystals'));
    const steps = (await state('floor')).data[3];
    // Wyman et al. (2013) again, from the paper rather than from the shader.
    const g = (x: number, m: number, a: number, b: number) => Math.exp(-0.5 * ((x - m) / (x < m ? a : b)) ** 2);
    const rgb = (l: number): V => {
      const X = 1.056 * g(l, 599.8, 37.9, 31) + 0.362 * g(l, 442, 16, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2);
      const Y = 0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1);
      const Z = 1.217 * g(l, 437, 11.8, 36) + 0.681 * g(l, 459, 26, 13.8);
      return [3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z, -0.969266 * X + 1.8760108 * Y + 0.041556 * Z,
        0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z].map((v) => Math.max(v, 0)) as V;
    };
    const norm = [0, 0, 0]; for (let i = 0; i < 7000; i++) { const c = rgb(380 + 350 * (i + 0.5) / 7000); for (let k = 0; k < 3; k++) norm[k] += c[k] / 7000; }
    const holds = (b: Solid, p: V) => { for (let f = 0; f < 12; f++) if (dot(b.n[f], p) > b.h[f]) return false; return true; };
    const cut = (b: Solid, o: V, d: V) => { let a = -1e9, z = 1e9, fa = 0, fz = 0; for (let f = 0; f < 12; f++) {
      const e = dot(b.n[f], d), v = (b.h[f] - dot(b.n[f], o)) / e; if (e < 0) { if (v > a) { a = v; fa = f; } } else if (v < z) { z = v; fz = f; } } return [a, z, fa, fz]; };
    let seed = 12345; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
    /**
     * The other tracer. It leaves glass by trying every face crossed, in order,
     * and stopping at the first one with no crystal just beyond it, where the
     * shader chains spans; `mode` 1 forgets the intergrowth, 2 the dispersion.
     */
    const trace = (N: number, mode: number) => {
      const sum = new Float64Array(CELLS * CELLS * 3), sq = new Float64Array(CELLS * CELLS * 3);
      const x = unit(cross(L, [0, 0, 1])), y = cross(x, L), w = Math.PI * BEAM * BEAM / N / (2 * FLOOR / CELLS) ** 2;
      for (let i = 0; i < N; i++) {
        const nm = 380 + 350 * rnd(), r = BEAM * Math.sqrt(rnd()), a = 2 * Math.PI * rnd();
        const b = 0.28 / (1 / 0.16 - 1 / 0.49), ior = mode === 2 ? 1.62 : 1.62 + b * (1e6 / nm / nm - 1 / 0.3025);
        let o = add(add(add([0, 0, 0.71], L, -4), x, r * Math.cos(a)), y, r * Math.sin(a)), d = L, inside = false;
        for (let k = 0; k < 14; k++) {
          let t = Infinity, n: V = [0, 0, 1];
          const spans = body.map((s) => cut(s, o, d));
          if (!inside) spans.forEach((c, j) => { if (c[0] < c[1] && c[0] > 1e-7 && c[0] < t) { t = c[0]; n = body[j].n[c[2]]; } });
          else {
            const exits = spans.map((c, j) => [c[1], j, c[3], c[0]]).filter((c) => c[0] > 1e-7 && c[3] < c[0]).sort((p, q) => p[0] - q[0]);
            for (const [v, j, f] of exits) { t = v; n = body[j].n[f]; const p = add(o, d, v + 1e-6); if (mode === 1 || !body.some((s) => holds(s, p))) break; }
          }
          const fl = d[2] < 0 ? -o[2] / d[2] : Infinity;
          if (fl < t) {
            const p = add(o, d, fl), cx = Math.floor((p[0] / (2 * FLOOR) + 0.5) * CELLS), cy = Math.floor((p[1] / (2 * FLOOR) + 0.5) * CELLS);
            if (cx >= 0 && cy >= 0 && cx < CELLS && cy < CELLS) { const c = rgb(nm); for (let q = 0; q < 3; q++) { const v = w * c[q] / norm[q], z = (cy * CELLS + cx) * 3 + q; sum[z] += v; sq[z] += v * v; } }
            break;
          }
          if (t === Infinity) break;
          if (inside) n = [-n[0], -n[1], -n[2]];
          const eta = inside ? ior : 1 / ior, ci = -dot(d, n), s2 = eta * eta * (1 - ci * ci), ct = Math.sqrt(Math.max(0, 1 - s2));
          const R = s2 >= 1 ? 1 : 0.5 * (((eta * ci - ct) / (eta * ci + ct)) ** 2 + ((ci - eta * ct) / (ci + eta * ct)) ** 2);
          o = add(o, d, t);
          if (rnd() < R) d = unit(add(d, n, 2 * ci));
          else { d = unit(add([eta * d[0], eta * d[1], eta * d[2]], n, eta * ci - ct)); inside = !inside; }
          o = add(o, d, 1e-7);
        }
      }
      return { sum, sq };
    };
    const N = 400000, M = steps * 262144;
    const compare = (mode: number) => {
      const { sum, sq } = trace(N, mode);
      let chi = 0, n = 0, a = 0, b = 0, diff = 0;
      for (let i = 0; i < sum.length; i++) {
        a += sum[i]; b += gpu[i]; diff += Math.abs(sum[i] - gpu[i]);
        // Only cells with enough photons for their spread to mean something.
        if (!(sum[i] * sum[i] / sq[i] >= 40)) continue;
        chi += (sum[i] - gpu[i]) ** 2 / (sq[i] * (1 + N / M) + (0.01 * sum[i]) ** 2); n++;
      }
      return { chi: chi / n, n, flux: b / a, diff: diff / a };
    };
    const same = compare(0), split = compare(1), grey = compare(2);
    note(`${body.length} crystals, ${N} photons here, ${M} on the GPU; cell error ${(100 * same.diff).toFixed(1)}%`);
    check('the floor under a druse is what an independent tracer finds', same.chi < 1.6 && Math.abs(same.flux - 1) < 0.01,
      `chi2 per cell ${same.chi.toFixed(2)} over ${same.n}, total light ${same.flux.toFixed(4)}`);
    check('faces kept between intergrown crystals do not (control)', split.chi > 3, `chi2 per cell ${split.chi.toFixed(1)}`);
    check('one index for every colour does not (control)', grey.chi > 3, `chi2 per cell ${grey.chi.toFixed(1)}`);
    await set({ uRipple: 0.01 });
  }
  {
    let worst = -Infinity, whole = -Infinity, corners = 0;
    for (const seed of [16, 17, 18, 19, 20, 21, 22, 23]) {
      await seek(2, seed);
      const st = await state('crystals'), R = st.data[(6 * st.width + 3) * 4];
      for (const b of solids(st)) {
        const n = [...b.n, [0, 0, -1] as V], h = [...b.h, 0];
        for (let i = 0; i < 13; i++) for (let j = 0; j < i; j++) for (let k = 0; k < j; k++) {
          const jk = cross(n[j], n[k]), det = dot(n[i], jk);
          if (Math.abs(det) < 1e-9) continue;
          const p = [0, 0, 0] as V, ki = cross(n[k], n[i]), ij = cross(n[i], n[j]);
          for (let c = 0; c < 3; c++) p[c] = (h[i] * jk[c] + h[j] * ki[c] + h[k] * ij[c]) / det;
          if (n.some((m, q) => dot(m, p) > h[q] + 1e-6)) continue;
          corners++;
          const e = add(p, b.ball, -1), g = add(p, [0, 0, 0.7], -1);
          worst = Math.max(worst, Math.sqrt(dot(e, e)) - b.r); whole = Math.max(whole, Math.sqrt(dot(g, g)) - R);
        }
      }
    }
    check('every corner of every crystal is in its ball', worst < 0, `${corners} corners, nearest ${(-worst).toFixed(3)} inside`);
    check('and in the ball around them all', whole < 0, `nearest ${(-whole).toFixed(3)} inside`);
  }
  {
    await set({ uLife: 480 });
    await seek(40);
    const row = (st: { width: number; data: number[] }, x: number) => st.data.slice((6 * st.width + x) * 4, (6 * st.width + x) * 4 + 4);
    const on = async () => { await t.page.evaluate(() => window.__pa.advanceFrame(1)); return state('crystals'); };
    const a = await on(), b = await on();
    await set({ uPace: 0 });
    await on(); const c = await on(), d = await on();
    check('crystals grow, and stop when held', row(b, 0)[0] > row(a, 0)[0] && row(d, 0)[0] === row(c, 0)[0], `${row(a, 0)[0].toFixed(5)}, ${row(b, 0)[0].toFixed(5)}, held at ${row(d, 0)[0].toFixed(5)}`);
    await set({ uLightAz: AZ + 5 });
    const e = await on();
    check('held, the light still collects, and starts over when the lamp moves', row(d, 2)[0] === row(c, 2)[0] + 1 && row(e, 2)[0] === 0,
      `steady for ${row(c, 2)[0]}, ${row(d, 2)[0]}, then ${row(e, 2)[0]}`);
    await set({ uPace: 1, uLightAz: AZ, uLife: 0 });
  }
  {
    await seek(16);
    const shots = await t.page.evaluate(() => {
      window.__pa.setPaused(true);
      return [window.__pa.accumulateAt(180, 180, 16, 1, 1), window.__pa.accumulateAt(180, 180, 16, 8, 8)];
    });
    const [quick, slow] = shots.map((p) => p.reduce((a, v, i) => a + (i % 4 < 3 ? v : 0), 0) / (p.length / 4) / 3);
    check('the moving picture is as bright as the finished one', Math.abs(quick - slow) < 6, `${quick.toFixed(1)} against ${slow.toFixed(1)} of 255`);
  }
} finally { await t.close(); }
