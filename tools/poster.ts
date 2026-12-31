/**
 * The picture each piece is shown by: `poster.webp`, beside its meta.json.
 *
 *   npm run poster                  # every piece that has none
 *   npm run poster -- 003           # one piece, if it has none
 *   npm run poster -- 003 --force   # again, after an intentional visual change
 *
 * It is what hangs on the public wall until the piece itself is running, so it
 * has to be the same picture: the frame and seed of the piece's own `poster`
 * block, and a square, which is what the wall crops its strips from. Committed,
 * because exports land in a gitignored `out/` and the wall is built from a clone.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderStill } from './lib/export.ts';
import { usePreset } from './lib/preset.ts';
import { pieceRefs } from './lib/ref.ts';
import { wholeSamples } from './lib/samples.ts';
import { launch, ROOT } from './lib/session.ts';
import { encodeWebp, POSTER } from './lib/webp.ts';

const DRAWS = 8;
const SPP = 4;
const QUALITY = 0.9;

interface Meta {
  poster?: { frame?: number; seed?: number; draws?: number; spp?: number };
  run?: { strata?: number };
  preset?: string;
  presets?: { name: string; values: Record<string, unknown> }[];
}

const argv = process.argv.slice(2);
// A flag's value is not a piece id, even when it looks like one.
const ids = argv.filter((a, i) => /^\d{3}$/.test(a) && !(i > 0 && argv[i - 1] === '--preset'));
const force = argv.includes('--force');
const presetFlag = argv.includes('--preset') ? argv[argv.indexOf('--preset') + 1] : undefined;
const pieces = pieceRefs(ids.length ? ids : undefined);
if (pieces.length === 0) {
  console.error(`no pieces match ${ids.join(', ')}`);
  process.exit(2);
}
// Presets are per piece, so one name over several would either refuse on the
// first that lacks it or mean a different look in each that has it.
if (presetFlag !== undefined && pieces.length !== 1) {
  console.error('--preset names one piece\'s look: pass a piece id too, or set "preset" in each meta.json');
  process.exit(2);
}
const due = pieces.filter((p) => force || !existsSync(path.join(ROOT, p.dir, 'poster.webp')));
if (due.length === 0) {
  console.log(`  ${pieces.length === 1 ? `${pieces[0].id} has its poster` : 'every piece has its poster'} (--force to render again)`);
  process.exit(0);
}

const session = await launch(5217);
try {
  for (const p of due) {
    const meta = JSON.parse(readFileSync(path.join(ROOT, p.dir, 'meta.json'), 'utf8')) as Meta;
    const { frame = 0, seed = 0, draws = DRAWS, spp = SPP } = meta.poster ?? {};
    await session.open(`?p=${p.id}`);
    const err = await session.page.evaluate(() => window.__pa.error);
    if (err) {
      console.error(`  ${p.id}  shader failed to compile\n${err}`);
      process.exitCode = 1;
      continue;
    }
    await session.page.evaluate((s: number) => window.__pa.setSeed(s), seed);
    const preset = await usePreset(session.page, meta, presetFlag, `poster ${p.id}`);
    const began = Date.now(), each = wholeSamples(meta, spp);
    const image = await renderStill(session.page, { width: POSTER, height: POSTER, tile: 512, draws, spp: each, frame });
    const bytes = await encodeWebp(session.page, image, QUALITY);
    writeFileSync(path.join(ROOT, p.dir, 'poster.webp'), bytes);
    console.log(`  ${p.id}  frame ${frame}, ${draws * each} samples${preset ? `, preset "${preset}"` : ''}  ->  ` +
      `${p.dir}/poster.webp  (${Math.round(bytes.length / 1024)} KB, ${((Date.now() - began) / 1000).toFixed(1)}s)`);
  }
  if (session.consoleErrors.length) {
    console.error(`console errors:\n  ${session.consoleErrors.join('\n  ')}`);
    process.exitCode = 1;
  }
} finally {
  await session.close();
}
