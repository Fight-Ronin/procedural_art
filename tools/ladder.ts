/**
 * Mean brightness across a ladder of output sizes.
 *
 *   npm run ladder -- 001
 *   npm run ladder -- 001 --sizes 300,600,900,1800
 *
 * test/render.test.ts bounds the difference between two sizes. This shows the
 * trend: whether it settles or keeps walking, which decides a 4000 px print. The
 * mean moves only when the shading depends on resolution.
 */
import { renderStill } from './lib/export.ts';
import { pieceRefs } from './lib/ref.ts';
import { launch } from './lib/session.ts';
// Undoing the display encode before averaging is shared with test/render.test.ts;
// see tools/lib/tone.ts for why it must be exactly one implementation.
import { levels } from './lib/tone.ts';

const args = process.argv.slice(2);
const ids = args.filter((a) => /^\d{3}$/.test(a));
const sizesArg = args[args.indexOf('--sizes') + 1];
const SIZES = args.includes('--sizes')
  ? sizesArg.split(',').map(Number)
  : [300, 600, 900, 1800];

const pieces = pieceRefs(ids.length ? ids : undefined);
if (pieces.length === 0) {
  console.error(`no pieces match ${ids.join(', ')}`);
  process.exit(2);
}

const session = await launch(5219);
try {
  for (const p of pieces) {
    const encoded: number[] = [];
    const linears: number[] = [];
    for (const size of SIZES) {
      await session.open(`?p=${p.id}`);
      const img = await renderStill(session.page, {
        width: size, height: size, tile: 1024, draws: 1, spp: 4, frame: 0,
      });
      const lv = levels(img.data);
      encoded.push(lv.encoded);
      linears.push(lv.linear);
    }
    const spread = Math.max(...encoded) - Math.min(...encoded);
    const lspread = Math.max(...linears) - Math.min(...linears);
    const cells = SIZES.map((s, i) => `${s}px ${encoded[i].toFixed(2)}`).join('   ');
    const lcells = SIZES.map((s, i) => `${s}px ${linears[i].toFixed(2)}`).join('   ');
    console.log(`  ${p.id}  encoded  ${cells}   spread ${spread.toFixed(2)}/255`);
    console.log(`  ${p.id}  linear   ${lcells}   spread ${lspread.toFixed(2)}/255`);
  }
  if (session.consoleErrors.length) {
    console.error(`console errors:\n  ${session.consoleErrors.join('\n  ')}`);
    process.exitCode = 1;
  }
} finally {
  await session.close();
}