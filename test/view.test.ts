/**
 * View passes (visualization/graph/chain.ts) and 021, which has no others. The
 * sea is checked against a second solution of the same waves in double
 * precision, and the window against the critical angle of water.
 */
import { buildPiece, type ShaderModule } from '../visualization/piece.ts';
import { launch } from '../tools/lib/session.ts';
import { check, note, section, throwsMessage } from './harness.ts';

section('view passes');

const mod = (kind: ShaderModule['kind'], ...reads: string[]): ShaderModule =>
  ({ code: '', map: [], entry: 'x', kind, params: [], buffers: reads.map((pass) => ({ name: `u${pass}`, pass })) as ShaderModule['buffers'] });
const files = {
  'main.frag': mod('image'), 'buffer-a.frag': mod('buffer'), 'buffer-b.frag': mod('buffer', 'a'), 'buffer-c.frag': mod('buffer', 'c'), 'points-p.vert': mod('points'),
};
const build = (passes: unknown, more = {}) => () => buildPiece('900-probe', { id: '900', title: 'Probe', passes, ...more }, files);
const A = { id: 'a', shader: 'buffer-a.frag', view: true }, B = { id: 'b', shader: 'buffer-b.frag', view: true };
check('a view pass may read one before it', build([A, B])().passes.every((p) => p.view === true));
await throwsMessage('but not one after it', build([B, A]), 'not drawn before it');
await throwsMessage('a pass that steps cannot read one', build([A, { ...B, view: false }]), 'drawn only for the picture');
await throwsMessage('a view pass draws no points', build([{ id: 'p', shader: 'points-p.vert', count: 4, view: true }]), 'only on a buffer or volume pass');
const SELF = { id: 'c', shader: 'buffer-c.frag', view: true };
check('a view pass with substeps may read itself', build([{ ...SELF, substeps: 2 }])().passes[0].substeps === 2);
await throwsMessage('and one without may not', build([SELF]), 'only with "substeps"');
await throwsMessage('a piece with no other passes is no simulation', build([A], { run: { warm: 3 } }), 'this piece has none');

const s = await launch(5258);
try {
  await s.open('?p=021');
  const err = await s.page.evaluate(() => window.__pa.error);
  check('021 compiles', !err, err ?? '');

  // Square maps, and nothing carried from one frame to the next.
  const jump = await s.page.evaluate(() => {
    const pa = window.__pa, shot = (f: number) => pa.renderAt(120, 90, f).join();
    const first = shot(300), other = shot(40), again = shot(300);
    pa.setParam('uHour', 8);
    const early = shot(300), sea = pa.passState('sea').data.join();
    pa.setParam('uHour', 15);
    const back = shot(300), sky = pa.passState('sky');
    return { same: first === again, moved: first !== other, knob: early !== first, back: back === first,
      sea: sea === pa.passState('sea').data.join(), square: sky.width === sky.height };
  });
  check('a frame does not depend on the frame before it', jump.same && jump.moved);
  check('a knob redraws the picture without a step, and back again exactly', jump.knob && jump.back);
  check('the hour leaves the sea alone', jump.sea);
  check('the maps are square in a frame that is not', jump.square);

  // The waves, and the sea they make.
  const at = (frame: number) => s.page.evaluate((f) => {
    window.__pa.renderAt(64, 64, f);
    return { waves: window.__pa.passState('waves').data, sea: window.__pa.passState('sea'), slope: window.__pa.passState('slope') };
  }, frame);
  const one = await at(60), two = await at(66);
  const table = (d: number[]) => Array.from({ length: 88 }, (_, i) => d.slice(4 * i, 4 * i + 4));
  const w1 = table(one.waves), w2 = table(two.waves);
  const rms = Math.sqrt(w1.reduce((t, w) => t + w[2] ** 2 / 2, 0));
  check('the swell is the rms height', Math.abs(rms - 0.2) < 1e-5, rms.toFixed(6));
  const off = (x: number) => Math.abs(x - Math.round(x));
  const tile = Math.max(...w1.flatMap((w) => [off(w[0] * 24 / (2 * Math.PI)), off(w[1] * 24 / (2 * Math.PI))]));
  check('every wave fits the tile a whole number of times', tile < 1e-4, String(tile));
  const slip = Math.max(...w1.map((w, i) => off((w2[i][3] - w[3] + Math.sqrt(9.81 * Math.hypot(w[0], w[1])) * 0.8 * 0.1) / (2 * Math.PI))));
  check('and runs at sqrt(g k)', slip < 1e-4, String(slip));

  const { width: n, data } = one.sea;
  const m = one.slope.width;
  let worst = 0, control = 0, tilt = 0;
  for (let k = 0; k < 400; k++) {
    const i = (k * 197) % n, j = (k * 311 + 7) % n, x = (i + 0.5) * 24 / n, y = (j + 0.5) * 24 / n;
    let u = x, v = y, h = 0, flat = 0;
    for (let it = 0; it < 60; it++) {
      let mx = 0, my = 0; h = 0;
      for (const [kx, ky, a, ph] of w1) {
        const th = kx * u + ky * v + ph, K = Math.hypot(kx, ky);
        h += a * Math.cos(th); mx -= 0.8 * a * Math.sin(th) * kx / K; my -= 0.8 * a * Math.sin(th) * ky / K;
      }
      if (it === 0) flat = h;
      u += 0.7 * (x - mx - u); v += 0.7 * (y - my - v);
    }
    worst = Math.max(worst, Math.abs(h - data[4 * (j * n + i)])); control = Math.max(control, Math.abs(flat - h));
  }
  for (let k = 0; k < 200; k++) {
    const i = (k * 197) % m, j = (k * 311 + 7) % m, x = (i + 0.5) * 24 / m, y = (j + 0.5) * 24 / m;
    // The slope at x, as a difference between heights a millimetre apart.
    const high = (x: number, y: number) => {
      let u = x, v = y, h = 0;
      for (let it = 0; it < 80; it++) {
        let mx = 0, my = 0; h = 0;
        for (const [kx, ky, a, ph] of w1) {
          const th = kx * u + ky * v + ph, K = Math.hypot(kx, ky);
          h += a * Math.cos(th); mx -= 0.8 * a * Math.sin(th) * kx / K; my -= 0.8 * a * Math.sin(th) * ky / K;
        }
        u += 0.7 * (x - mx - u); v += 0.7 * (y - my - v);
      }
      return h;
    };
    const e = 5e-4, at = 4 * (j * m + i);
    tilt = Math.max(tilt, Math.abs((high(x + e, y) - high(x - e, y)) / (2 * e) - one.slope.data[at]),
      Math.abs((high(x, y + e) - high(x, y - e)) / (2 * e) - one.slope.data[at + 1]));
  }
  check('the slope map is its slope, to 0.02', tilt < 0.02, tilt.toFixed(4));
  check('the map is the pinched surface, to 5 mm', worst < 0.005, `${(worst * 1000).toFixed(2)} mm`);
  check('control: unpinched, it would be out by far more', control > 0.02, `${(control * 1000).toFixed(0)} mm`);

  // Nobody in the way may be missing from the mask of who might be.
  const who = await s.page.evaluate(() => {
    const pa = window.__pa, life = pa.passState('life').data, { width: n, data } = pa.passState('who');
    let missed = 0, asked = 0, bits = 0;
    for (const v of data) for (let b = v; b > 0; b >>= 1) bits += b & 1;
    for (const [from, count, channel, share] of [[0, 64, 0, 0.56], [192, 60, 9, 1]]) for (let i = 0; i < count; i++) {
      const [x, y, z, size] = life.slice(4 * (from + i), 4 * (from + i) + 4), c = channel + Math.floor(i / 11);
      for (let k = 0; k < 60; k++) {
        // A point on its sphere, and the way there from the eye.
        const t = 2.399963 * k, w = 1 - (2 * k + 1) / 60, q = Math.sqrt(1 - w * w), r = size * share * 0.999;
        const p = [x + r * q * Math.cos(t), y + r * q * Math.sin(t), z + r * w], far = Math.hypot(...p), flat = Math.hypot(p[0], p[1]) || 1;
        const reach = Math.acos(p[2] / far) / 2.2, cell = (v: number) => Math.floor((v / flat * reach * 0.5 + 0.5) * 64);
        const at = 4 * ((cell(p[1]) + 64 * (c >> 3)) * n + cell(p[0]) + 64 * ((c >> 2) & 1)) + (c & 3);
        asked++;
        if (!((data[at] >> (i % 11)) & 1)) missed++;
      }
    }
    return { missed, asked, mean: bits / 4096 };
  });
  check('every fish and bubble is in the mask of the rays that meet it', who.missed === 0, `${who.missed} of ${who.asked}`);
  check('and the mask is short', who.mean < 12, `${who.mean.toFixed(1)} of 124 to a direction`);

  const levels = await s.page.evaluate(() => {
    const { width: n, data } = window.__pa.passState('shafts'), m = new Array(16).fill(0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) m[Math.floor(4 * i / n) + 4 * Math.floor(4 * j / n)] += data[4 * (j * n + i)] * 16 / n / n;
    return m;
  });
  note(`mean light by level: ${levels.map((v) => v.toFixed(2)).join(' ')}`);

  // Still water: a disc of sky whose rim is the critical angle.
  const rim = await s.page.evaluate(() => {
    const pa = window.__pa, W = 1200, fov = 116;
    for (const [k, v] of Object.entries({ uSwell: 0, uBubbles: 0, uFish: 0, uHaze: 0, uShaft: 0, uFalloff: 0, uAmbient: 0, uMurk: 0, uCloud: 0, uSpread: 4, uFov: fov })) pa.setParam(k, v);
    pa.setParam('uTilt', [0, 0]);
    const px = pa.renderAt(W, W, 0), row = W / 2, deg = 180 / Math.PI;
    return [0, 1, 2].map((c) => {
      let i = W - 1;
      while (i > W / 2 && px[4 * (row * W + i) + c] < 24) i--;
      return 2 * Math.atan((2 * (i + 1) / W - 1) * Math.tan(fov / 4 / deg)) * deg;
    });
  });
  const want = [-0.0045, 0, 0.0055].map((d) => Math.asin(1 / (1.336 + 4 * d)) * 180 / Math.PI);
  check('the rim of the window is the critical angle, in each colour', rim.every((r, c) => Math.abs(r - want[c]) < 0.25),
    `${rim.map((r) => r.toFixed(2))} degrees, expected ${want.map((r) => r.toFixed(2))}`);
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
