/**
 * The public page draws what the exporter draws.
 *
 * Every other suite drives the viewer, and for a while that meant the page
 * people actually visit was covered by nothing: it had its own copy of the
 * render loop. Both now stand on visualization/stage.ts, and this holds them to
 * it: the same piece, seed, frame, size and samples, asked for through
 * site/player.ts and through the hook the exporter uses, are the same bytes.
 * With the reference images tied to the exporter, that ties them to the page.
 *
 * Compared at rest, because that is where the two promise the same thing. In
 * motion the public page spends less on a frame, on purpose.
 */
import { pieceRefs } from '../tools/lib/ref.ts';
import { launch, served } from '../tools/lib/session.ts';
import { check, section } from './harness.ts';

section('stage');

const only = process.argv.slice(2).filter((a) => /^\d{3}$/.test(a));
const ids = pieceRefs(only.length ? only : undefined).map((p) => p.id);

// Strings the page imports by, so not import statements of this file's.
const PLAYER = served('site/player.ts'), PIECES_URL = served('visualization/pieces.ts');
const W = 120, H = 80, DRAWS = 3, STEPS = 3;

const s = await launch(5271);

/** One piece through both roads, at `zoom`; `stops` brightens the exporter's, for the control. */
function both(zoom: number, stops = 0) {
  return s.page.evaluate(async ({ W, H, DRAWS, STEPS, zoom, stops, PLAYER, PIECES_URL }) => {
    const { Player } = await import(PLAYER) as typeof import('../site/player.ts');
    const { PIECES } = await import(PIECES_URL) as typeof import('../visualization/pieces.ts');
    const pa = window.__pa;

    const p = new Player();
    p.stage = [W, H]; p.crop = [W, H]; p.playing = false;
    await p.load(PIECES.find((x) => x.id === pa.piece)!, () => true);
    // At rest 018 goes on collecting light, which is the page's own doing; here both only draw.
    p.develop = 0; p.restart();
    if (p.stateful) p.advance(STEPS);
    p.view = { z: zoom, x: 0, y: 0 };
    for (let i = 0; i < DRAWS; i++) p.draw(16, false);
    const gl = p.canvas.getContext('webgl2')!, up = new Uint8Array(W * H * 4);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, up);
    const size = [p.canvas.width, p.canvas.height], frame = p.frame;
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    // The simulation is seeded for the frame, then a tile is cut from the zoomed picture.
    pa.setSeed(p.seed);
    if (stops) pa.setParam('uDisplayExposure', stops);
    pa.seekTo(W, H, frame);
    const full = [W * zoom, H * zoom];
    const tile = pa.renderTile(full[0], full[1],
      { x: (full[0] - W) / 2, y: (full[1] - H) / 2, w: W, h: H }, frame, DRAWS, p.strata);

    let differ = 0, worst = 0, lit = 0;
    for (let y = 0; y < H; y++) for (let i = 0; i < W * 4; i++) {
      const a = up[(H - 1 - y) * W * 4 + i], d = Math.abs(a - tile[y * W * 4 + i]);
      if (d) differ++;
      if (d > worst) worst = d;
      if (i % 4 < 3 && a > lit) lit = a;
    }
    return { size, frame, differ, worst, lit };
  }, { W, H, DRAWS, STEPS, zoom, stops, PLAYER, PIECES_URL });
}

try {
  for (const id of ids) {
    await s.open(`?p=${id}`);
    const err = await s.page.evaluate(() => window.__pa.error);
    if (!check(`${id} compiles`, !err, err ?? '')) continue;
    for (const zoom of [1, 3]) {
      const r = await both(zoom);
      check(`${id} is the same picture on the public page${zoom > 1 ? `, ${zoom}x in` : ''}`,
        r.differ === 0 && r.size[0] === W && r.size[1] === H,
        `frame ${r.frame}, ${r.differ} of ${W * H * 4} values differ, worst ${r.worst}, brightest ${r.lit}`);
    }
  }

  // The control: two different pictures must not pass for one.
  if (ids.includes('001')) {
    await s.open('?p=001');
    const r = await both(1, 0.05);
    check('control: a twentieth of a stop is seen', r.differ > W * H, `${r.differ} values differ, worst ${r.worst}`);
  }
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
