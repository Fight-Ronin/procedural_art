/**
 * 022. The field and its lines are worked out again here in double precision, from
 * the sources the piece draws; the light the moon leaves is integrated over the sun's
 * disc; and a frame depends on nothing but its time, its seed and the parameters.
 */
import { launch } from '../tools/lib/session.ts';
import { check, note, section } from './harness.ts';

section('022 totality');

type V = [number, number, number];
const TOP = 2.5;
const s = await launch(5259);
try {
  await s.open('?p=022');
  const err = await s.page.evaluate(() => window.__pa.error);
  check('022 compiles', !err, err ?? '');

  const state = await s.page.evaluate(() => {
    const pa = window.__pa, shot = (f: number) => pa.renderAt(96, 96, f).join();
    pa.setSeed(1);
    const first = shot(600), lines = pa.passState('lines').data;
    // Every 97th line is enough to trace again. A table is a sheet of lines for each point.
    const some = Array.from({ length: 380 }, (_, i) => i * 97).map((l) => Array.from({ length: 64 }, (_, k) => {
      const o = 4 * ((Math.floor(l / 192) + 192 * (k >> 3)) * 1536 + l % 192 + 192 * (k & 7));
      return lines.slice(o, o + 4);
    }).flat());
    const info = pa.passState('info').data, open = Array.from({ length: 380 }, (_, i) => info[4 * i * 97 + 2] > 0.5);
    const all = Array.from({ length: 36864 }, (_, i) => info[4 * i + 2]).reduce((a, b) => a + b, 0) / 36864;
    const sources = pa.passState('sources').data;
    const later = shot(1500);
    pa.setSeed(2);
    const other = shot(600);
    pa.setSeed(1);
    return { some, open, all, sources, back: shot(600) === first, moved: later !== first, sun: other !== first };
  });
  check('a frame does not depend on the frame or the sun before it', state.back && state.moved && state.sun);

  // --- the field ---------------------------------------------------------------
  const src = Array.from({ length: 256 }, (_, i) => {
    const at = (y: number) => state.sources.slice(4 * ((y + (i >> 4)) * 32 + (i & 15)), 4 * ((y + (i >> 4)) * 32 + (i & 15)) + 4);
    return [at(0), at(16)];
  });
  check('the sources carry no net flux', Math.abs(src.reduce((t, [p]) => t + p[3], 0)) < 1e-4 * src.reduce((t, [p]) => t + Math.abs(p[3]), 0));
  const field = (x: V, images = true): V => {
    const b: V = [0, 0, 0];
    for (const [p, q] of src) for (const [c, soft] of (images ? [[p, 4e-4], [q, 1e-4]] : [[p, 4e-4]]) as [number[], number][]) {
      const d = [x[0] - c[0], x[1] - c[1], x[2] - c[2]], m = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 + soft, f = c[3] / (m * Math.sqrt(m));
      b[0] += d[0] * f; b[1] += d[1] * f; b[2] += d[2] * f;
    }
    return b;
  };
  const len = (v: number[]) => Math.hypot(v[0], v[1], v[2]);
  const slant = (images: boolean) => {
    let across = 0, whole = 0;
    for (let i = 0; i < 400; i++) {
      const z = 1 - (2 * i + 1) / 400, a = i * 2.399963, r = Math.sqrt(1 - z * z), n: V = [r * Math.cos(a), r * Math.sin(a), z];
      const b = field(n.map((v) => v * TOP) as V, images), out = b[0] * n[0] + b[1] * n[1] + b[2] * n[2];
      across += len(b) ** 2 - out ** 2; whole += len(b) ** 2;
    }
    return Math.sqrt(across / whole);
  };
  const flat = slant(true), bare = slant(false);
  check('the field is radial at the source surface', flat < 1e-3, flat.toExponential(1));
  check('control: without the images it is not', bare > 0.1, bare.toFixed(2));

  // --- its lines ---------------------------------------------------------------
  // Each closed line against one traced in fourth order from the same foot: how far
  // from it any of the points drawn lies.
  let worst = 0, sum = 0, n = 0, closed = 0, sunk = 0;
  state.some.forEach((flat64, i) => {
    if (state.open[i]) return;
    const pts = Array.from({ length: 64 }, (_, k) => flat64.slice(4 * k, 4 * k + 3) as V);
    if (len(pts[63]) < 1.01) sunk++;
    if (Math.max(...pts.map(len)) < 1.05) return;
    closed++;
    const go = (x: V, h: number): V => { const b = field(x), l = len(b); return [b[0] / l * h, b[1] / l * h, b[2] / l * h]; };
    const plus = (a: V, b: V, t: number): V => [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
    const k0 = go(pts[0], 1), sense = k0[0] * pts[0][0] + k0[1] * pts[0][1] + k0[2] * pts[0][2] > 0 ? 1 : -1;
    const path: V[] = [pts[0]];
    for (let j = 0, x = pts[0]; j < 4000 && (j < 5 || len(x) > 0.97); j++) {
      const h = sense * 0.004, a = go(x, h), b = go(plus(x, a, 0.5), h), c = go(plus(x, b, 0.5), h), d = go(plus(x, c, 1), h);
      x = [0, 1, 2].map((m) => x[m] + (a[m] + 2 * b[m] + 2 * c[m] + d[m]) / 6) as V;
      path.push(x);
    }
    for (const p of pts) {
      if (len(p) < 1) continue;
      let best = 9;
      for (let j = 1; j < path.length; j++) {
        const a = path[j - 1], e = path[j].map((v, m) => v - a[m]), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * e[0] + (p[1] - a[1]) * e[1] + (p[2] - a[2]) * e[2]) / (len(e) ** 2)));
        best = Math.min(best, Math.hypot(p[0] - a[0] - e[0] * t, p[1] - a[1] - e[1] * t, p[2] - a[2] - e[2] * t));
      }
      worst = Math.max(worst, best); sum += best ** 2; n++;
    }
  });
  const rms = Math.sqrt(sum / n);
  check('a loop lies on its field line', rms < 0.005 && closed > 50, `${rms.toFixed(4)} radii rms, ${worst.toFixed(3)} at worst, over ${closed} loops`);
  check('and comes back down to the sun', sunk === state.open.filter((o) => !o).length);
  note(`${(100 * state.all).toFixed(1)}% of the lines are open`);

  // --- what the moon leaves ------------------------------------------------------
  const left = (frame: number, x: number, y: number) => s.page.evaluate(([f, x, y]) => {
    const pa = window.__pa;
    pa.setParam('uMoonX', x); pa.setParam('uMoonY', y); pa.renderAt(32, 32, f);
    const { data } = pa.passState('beads');
    let t = 0;
    for (let i = 2; i < data.length; i += 4) t += data[i];
    return t;
  }, [frame, x, y]);
  // Mid totality puts the moon at a known place, near the middle; then it is carried off.
  const way = 0.72, home = [-0.006 * Math.sin(way), 0.006 * Math.cos(way)];
  for (const carried of [0.03, 0.08]) {
    const got = await left(1476, carried, 0), c = [home[0] + carried / 0.145, home[1]];
    let want = 0;
    const N = 1500;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (2 * i + 1) / N - 1, y = (2 * j + 1) / N - 1, r = x * x + y * y;
      if (r < 1 && Math.hypot(x - c[0], y - c[1]) > 1.03) want += (0.35 + 0.65 * Math.sqrt(1 - r)) * 4 / N / N;
    }
    check(`the beads carry the light of the crescent, with the moon ${carried} aside`, Math.abs(got / want - 1) < 0.02, `${got.toFixed(4)}, expected ${want.toFixed(4)}`);
  }
  check('and none in totality', await left(1476, 0, 0) === 0);

  // --- tiles ---------------------------------------------------------------------
  // A thousand ribbons add up over some pixels, so the last digit of a float moves with
  // the origin of the tile, and now and then it carries a channel over to the next step.
  const tiles = await s.page.evaluate(() => {
    const W = 320, h = 160, F = 600, whole = window.__pa.renderTile(W, W, { x: 0, y: 0, w: W, h: W }, F, 1, 1);
    let bad = 0, worst = 0;
    for (const [x, y] of [[0, 0], [h, 0], [0, h], [h, h]]) {
      const t = window.__pa.renderTile(W, W, { x, y, w: h, h }, F, 1, 1);
      for (let j = 0; j < h; j++) for (let i = 0; i < h * 4; i++) {
        const d = Math.abs(t[j * h * 4 + i] - whole[((y + j) * W + x) * 4 + i]);
        if (d) bad++;
        worst = Math.max(worst, d);
      }
    }
    return { bad, worst };
  });
  check('four tiles are the whole frame, to one step in a few channels', tiles.worst <= 1 && tiles.bad < 200, `${tiles.bad} channels off by ${tiles.worst}`);
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
