/**
 * Mesh passes (visualization/gl/mesh.ts) and 020. Tiles reproduce the whole frame
 * byte for byte; and every pass of 020 divides a mass of light by the area it
 * covers, so defocus moves light and makes none.
 */
import { gridIndex } from '../visualization/gl/mesh.ts';
import { buildPiece, type ShaderModule } from '../visualization/piece.ts';
import { launch } from '../tools/lib/session.ts';
import { check, section, throwsMessage } from './harness.ts';

section('mesh passes');

const mod = (kind: ShaderModule['kind']): ShaderModule => ({ code: '', map: [], entry: 'x', kind, params: [], buffers: [] });
const files = { 'main.frag': mod('image'), 'mesh-a.vert': mod('mesh-vert'), 'mesh-a.frag': mod('mesh-frag'), 'mesh-b.vert': mod('mesh-vert') };
const build = (meshes: unknown) => () => buildPiece('900-probe', { id: '900', title: 'Probe', meshes }, files);
{
  const p = build([{ id: 'a', shader: 'mesh-a', grid: [4, 2] }])();
  check('a mesh is two files and a grid, one instance unless told', p.meshes.length === 1 && p.meshes[0].count === 1);
  check('and it does not make the piece stateful', p.passes.length === 0);
}
await throwsMessage('a mesh missing a stage is refused', build([{ id: 'b', shader: 'mesh-b', grid: [1, 1] }]), 'needs both');
await throwsMessage('a mesh with no grid is refused', build([{ id: 'a', shader: 'mesh-a' }]), 'needs a "grid"');
await throwsMessage('two meshes cannot share an id',
  build([{ id: 'a', shader: 'mesh-a', grid: [1, 1] }, { id: 'a', shader: 'mesh-a', grid: [1, 1] }]), 'share the id');

{
  // What the epilogue makes of a vertex number, against what the index calls each corner.
  const grid: [number, number] = [5, 3], index = gridIndex(grid);
  const place = (v: number) => {
    const cell = Math.floor(v / 6), k = v % 6, x = k === 1 || k === 2 || k === 4 ? 1 : 0, y = k === 2 || k === 4 || k === 5 ? 1 : 0;
    return `${cell % grid[0] + x},${Math.floor(cell / grid[0]) + y}`;
  };
  check('the index draws the triangles of the grid, in order', Array.from(index).every((v, i) => place(v) === place(i)));
  check('and names every corner once', new Set(index).size === 6 * 4);
}
{
  const reads = (name: string, pass: string): ShaderModule => ({ ...mod('mesh-vert'), buffers: [{ name, pass, label: '' }] });
  const with_ = (vert: ShaderModule) => () => buildPiece('900-probe',
    { id: '900', title: 'Probe', passes: [{ id: 'q', shader: 'buffer-q.frag', size: 8 }], meshes: [{ id: 'a', shader: 'mesh-a', grid: [1, 1] }] },
    { ...files, 'main.frag': { ...mod('image'), buffers: [{ name: 'uQ', pass: 'q', label: '' }] }, 'buffer-q.frag': mod('buffer'), 'mesh-a.vert': vert });
  check('a mesh may read a buffer the picture does not', with_(reads('uOther', 'q'))().buffers.length === 2);
  await throwsMessage('one name is one buffer', with_(reads('uQ', 'mesh')), 'is buffer "q" in one shader');
  await throwsMessage('and a buffer is a pass', with_(reads('uOther', 'none')), 'which is no pass');
}

const s = await launch(5257);
try {
  await s.open('?p=020');
  const err = await s.page.evaluate(() => window.__pa.error);
  check('020 compiles', !err, err ?? '');

  const tiles = await s.page.evaluate(() => {
    const W = 512, h = 256, F = 30, whole = window.__pa.renderTile(W, W, { x: 0, y: 0, w: W, h: W }, F, 1, 1);
    let bad = 0, lit = 0;
    for (let i = 0; i < whole.length; i += 4) if (whole[i] > 90) lit++;
    for (const [x, y] of [[0, 0], [h, 0], [0, h], [h, h]]) {
      const t = window.__pa.renderTile(W, W, { x, y, w: h, h }, F, 1, 1);
      for (let j = 0; j < h; j++) for (let i = 0; i < h * 4; i++) if (t[j * h * 4 + i] !== whole[((y + j) * W + x) * 4 + i]) bad++;
    }
    return { bad, lit };
  });
  check('four tiles are the whole frame, byte for byte', tiles.bad === 0, `${tiles.bad} channels differ`);
  check('and there is a picture in them', tiles.lit > 5000, `${tiles.lit} bright pixels`);

  // Linear light in the frame, less the same frame with the pass switched off.
  const total = (set: Record<string, number>) => s.page.evaluate((set) => {
    for (const k in set) window.__pa.setParam(k, set[k]);
    const px = window.__pa.accumulateAt(700, 700, 0, 1, 1);
    let t = 0;
    for (let i = 0; i < px.length; i++) if (i % 4 < 3) { const c = px[i] / 255; t += c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
    return t;
  }, set);
  const OFF = { uSkin: 0, uHaze: 0, uOrgans: 0, uThread: 0, uSnow: 0, uBloomStrength: 0, uDisplayTonemap: 0, uDisplayExposure: -2, uGrade: 1 };
  const light = async (set: { uAperture: number } & Record<string, number>) =>
    await total({ ...OFF, ...set }) - await total({ ...OFF, uAperture: set.uAperture });
  for (const [name, knob] of [['tentacles', 'uThread'], ['organs', 'uOrgans']] as const) {
    const sharp = await light({ [knob]: 1, uAperture: 0.002 }), soft = await light({ [knob]: 1, uAperture: 0.012 });
    check(`defocus spreads the light of the ${name} and keeps its sum`, sharp > 0 && Math.abs(soft / sharp - 1) < 0.05,
      `${sharp.toFixed(0)} sharp, ${soft.toFixed(0)} soft`);
  }
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
