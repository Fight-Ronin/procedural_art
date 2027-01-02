/**
 * Artwork discovery. A piece is a directory, so a wrong id, a missing shader or a
 * duplicate pass is a run-time problem. The refusals are the feature, and this
 * holds them.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PA_TONEMAP, buildPiece, DIR_PATTERN, type ShaderModule } from '../visualization/piece.ts';
import { wholeSamples } from '../tools/lib/samples.ts';
import { launch, ROOT } from '../tools/lib/session.ts';
import { check, note, section, throwsMessage } from './harness.ts';

section('pieces');

const shader = (kind: 'image' | 'buffer' | 'points'): ShaderModule => ({
  code: '', map: [], entry: 'x.frag', kind, params: [], buffers: [],
});

const META = { id: '004', slug: 'lattice', title: 'Lattice' };
const FILES = { 'main.frag': shader('image') };

// --- the happy path ----------------------------------------------------------

{
  const p = buildPiece('004-lattice', META, FILES);
  check('a directory with meta.json and main.frag is a piece',
    p.id === '004' && p.title === 'Lattice' && p.dir === 'artwork/004-lattice',
    `${p.id} ${p.title} ${p.dir}`);
  check('a piece with no passes declares none', p.passes.length === 0);
}

{
  const p = buildPiece(
    '004-lattice',
    { ...META, passes: [{ id: 'a', shader: 'buffer-a.frag', size: 256, substeps: 4 }] },
    { ...FILES, 'buffer-a.frag': shader('buffer') },
  );
  check('a declared pass is wired to its shader',
    p.passes.length === 1 && p.passes[0].id === 'a' && p.passes[0].size === 256 &&
      p.passes[0].substeps === 4);
}

{
  const withParams = (name: string, kind: 'image' | 'buffer') => ({
    ...shader(kind),
    params: [{ name, kind: 'float', label: name, min: 0, max: 1, value: 0 }],
  }) as unknown as ShaderModule;
  const p = buildPiece(
    '004-lattice',
    { ...META, passes: [{ id: 'a', shader: 'buffer-a.frag' }] },
    { 'main.frag': withParams('uContrast', 'image'),
      'buffer-a.frag': withParams('uFeed', 'buffer') },
  );
  // A piece's parameters live where they are used — feed in the simulation,
  // contrast in the display — but the GUI and the URL hash need one flat set.
  //
  // The display rows come last and come from viz, not from any shader:
  // exposure, tonemap and bloom are the resolve pass's business, declared in
  // meta.json. They are ordinary parameters on purpose, which is what gets
  // them a GUI row, a slot in the URL hash and a slot in a captured preset
  // without a second mechanism.
  const DISPLAY = 'uDisplayExposure,uBloomStrength,uBloomThreshold,uDisplayTonemap';
  const names = p.params.map((s) => s.name).join(',');
  check('parameters from the image pass and the buffer passes are merged',
    names === `uContrast,uFeed,${DISPLAY}`, names);

  // Every piece gets them, whether or not meta.json mentions display.
  const bare = buildPiece('004-lattice', META, { 'main.frag': withParams('uContrast', 'image') });
  check('a piece with no display block still gets the display transform',
    bare.params.map((s) => s.name).join(',') === `uContrast,${DISPLAY}`,
    bare.params.map((s) => s.name).join(','));
  check('bloom is off unless the piece asks for it',
    (bare.params.find((s) => s.name === 'uBloomStrength') as { def: number }).def === 0);
  const tm = bare.params.find((s) => s.name === 'uDisplayTonemap');
  check('the default transform is ACES at zero stops',
    tm?.kind === 'enum' && tm.def === PA_TONEMAP.indexOf('aces') &&
      (bare.params.find((s) => s.name === 'uDisplayExposure') as { def: number }).def === 0,
    `tonemap def ${tm && 'def' in tm ? tm.def : '?'}`);
}

// --- the refusals ------------------------------------------------------------

// The display block is the one part of meta.json a person types by hand and
// gets wrong by typo, so it refuses by name rather than falling back silently.
await throwsMessage('an unknown tonemap name is refused',
  () => buildPiece('004-lattice', { ...META, display: { tonemap: 'filmic' } }, FILES),
  'display.tonemap');

await throwsMessage('an absurd exposure is refused',
  () => buildPiece('004-lattice', { ...META, display: { exposure: 40 } }, FILES),
  'display.exposure');


await throwsMessage('a directory not named <id>-<slug> is refused',
  () => buildPiece('lattice', META, FILES), '<id>-<slug>');

await throwsMessage('an id that disagrees with the directory is refused',
  () => buildPiece('004-lattice', { ...META, id: '005' }, FILES), 'expected "004"');

await throwsMessage('a slug that disagrees with the directory is refused',
  () => buildPiece('004-lattice', { ...META, slug: 'trellis' }, FILES), 'expected "lattice"');

await throwsMessage('a missing meta.json is refused',
  () => buildPiece('004-lattice', undefined, FILES), 'meta.json id');

await throwsMessage('a piece with no title is refused',
  () => buildPiece('004-lattice', { id: '004', slug: 'lattice' }, FILES), 'needs a title');

await throwsMessage('a directory with no main.frag is refused',
  () => buildPiece('004-lattice', META, { 'buffer-a.frag': shader('buffer') }), 'no main.frag');

await throwsMessage('a main.frag that is a buffer pass is refused',
  () => buildPiece('004-lattice', META, { 'main.frag': shader('buffer') }),
  'image pass must be main.frag');

// --- scatter passes ----------------------------------------------------------
//
// A point pass is the first thing in the repo that draws something other than a
// fullscreen triangle, and the two kinds are distinguished only by a filename.
// Everything that can be confused between them is refused by name.
{
  const withPoints = { ...FILES, 'points-p.vert': shader('points'), 'buffer-a.frag': shader('buffer') };

  // `count` is the one field a scatter pass cannot default sensibly: a buffer
  // pass covers its target exactly once whatever its size, while a point pass
  // draws however many points it is told to and no number is more natural than
  // another. Guessing one would be inventing the artwork's resolution for it.
  await throwsMessage('a point pass with no count is refused',
    () => buildPiece('004-lattice', { ...META, passes: [{ id: 'p', shader: 'points-p.vert' }] },
      withPoints),
    'needs a positive integer "count"');

  await throwsMessage('a point pass with a nonsense count is refused',
    () => buildPiece('004-lattice',
      { ...META, passes: [{ id: 'p', shader: 'points-p.vert', count: 0 }] }, withPoints),
    'needs a positive integer "count"');

  // The reverse confusion: a count on a gather pass is not harmless, it is a
  // sign the author thinks that pass draws points.
  await throwsMessage('a count on a buffer pass is refused',
    () => buildPiece('004-lattice',
      { ...META, passes: [{ id: 'a', shader: 'buffer-a.frag', count: 100 }] }, withPoints),
    'so "count" means nothing');

  // Substeps advance state; a scatter pass is cleared and redrawn every step,
  // so it holds none. Running it twice is running it once, slower — and the
  // author who wrote it meant the substeps for the pass that feeds it.
  await throwsMessage('substeps on a point pass are refused',
    () => buildPiece('004-lattice',
      { ...META, passes: [{ id: 'p', shader: 'points-p.vert', count: 10, substeps: 4 }] },
      withPoints),
    'hold no state between substeps');

  const built = buildPiece('004-lattice', {
    ...META,
    passes: [
      { id: 'p', shader: 'points-p.vert', size: 512, count: 4096 },
      { id: 'a', shader: 'buffer-a.frag', size: 512 },
    ],
  }, withPoints);
  check('a point pass and a buffer pass coexist in one chain',
    built.passes.length === 2 &&
    built.passes[0].kind === 'points' && built.passes[0].count === 4096 &&
    built.passes[1].kind === 'buffer',
    built.passes.map((x) => `${x.id}:${x.kind ?? 'buffer'}`).join(' '));
}

// Presets are addressed by name everywhere — the GUI dropdown, every CLI's
// --preset, meta.json's own `preset` field — so a duplicate name makes one of
// them permanently unreachable, and the unreachable one is whichever was
// captured second. That is the one you just made.
await throwsMessage('two presets sharing a name are refused',
  () => buildPiece('004-lattice', {
    ...META,
    presets: [{ name: 'dusk', values: {} }, { name: 'dusk', values: { uA: 1 } }],
  }, FILES),
  'two presets named "dusk"');

await throwsMessage('a preset with no name is refused',
  () => buildPiece('004-lattice', { ...META, presets: [{ values: {} }] }, FILES),
  'preset with no name');

// Without this the piece renders its defaults from every CLI at once, which is
// indistinguishable from a piece that declared no preset at all.
await throwsMessage('naming a default preset the piece does not have is refused',
  () => buildPiece('004-lattice', {
    ...META, preset: 'noon', presets: [{ name: 'dusk', values: {} }],
  }, FILES),
  'not one of its presets (dusk)');

check('a piece may declare one of its own presets as the default',
  buildPiece('004-lattice', {
    ...META, preset: 'dusk', presets: [{ name: 'dusk', values: {} }],
  }, FILES).meta.preset === 'dusk');

// The one most likely to happen: renaming buffer-a.frag and forgetting meta.json.
await throwsMessage('a pass naming a shader that is not there is refused, and lists what is',
  () => buildPiece('004-lattice', { ...META, passes: [{ id: 'a', shader: 'buffer-b.frag' }] },
    { ...FILES, 'buffer-a.frag': shader('buffer') }),
  'found: buffer-a.frag, main.frag');

await throwsMessage('a pass pointing at the image shader is refused',
  () => buildPiece('004-lattice', { ...META, passes: [{ id: 'a', shader: 'main.frag' }] }, FILES),
  'not a pass shader');

// lockstep interleaves substeps, so it only means something for two or more
// buffer passes stepping at the same rate. Each refusal names what is wrong.
await throwsMessage('lockstep with passes on different substep counts is refused',
  () => buildPiece('004-lattice', {
    ...META, lockstep: true,
    passes: [{ id: 'a', shader: 'buffer-a.frag', substeps: 4 },
             { id: 'b', shader: 'buffer-b.frag', substeps: 2 }],
  }, { ...FILES, 'buffer-a.frag': shader('buffer'), 'buffer-b.frag': shader('buffer') }),
  'must share one substep count (a 4, b 2)');

await throwsMessage('lockstep with a single pass is refused',
  () => buildPiece('004-lattice', {
    ...META, lockstep: true, passes: [{ id: 'a', shader: 'buffer-a.frag' }],
  }, { ...FILES, 'buffer-a.frag': shader('buffer') }),
  'needs two or more passes');

check('lockstep with matching buffer passes is accepted',
  buildPiece('004-lattice', {
    ...META, lockstep: true,
    passes: [{ id: 'a', shader: 'buffer-a.frag', substeps: 3 },
             { id: 'b', shader: 'buffer-b.frag', substeps: 3 }],
  }, { ...FILES, 'buffer-a.frag': shader('buffer'), 'buffer-b.frag': shader('buffer') }).meta.lockstep === true);

await throwsMessage('an unknown precision is refused',
  () => buildPiece('004-lattice', {
    ...META, precision: 'float16', passes: [{ id: 'a', shader: 'buffer-a.frag' }],
  }, { ...FILES, 'buffer-a.frag': shader('buffer') }),
  'expected "float32"');

await throwsMessage('precision on a piece with no passes is refused',
  () => buildPiece('004-lattice', { ...META, precision: 'float32' }, FILES),
  'has no passes');

await throwsMessage('two passes with the same id are refused',
  () => buildPiece('004-lattice',
    { ...META, passes: [{ id: 'a', shader: 'buffer-a.frag' },
                        { id: 'a', shader: 'buffer-a.frag' }] },
    { ...FILES, 'buffer-a.frag': shader('buffer') }),
  'share the id');

// --- run and site ------------------------------------------------------------
//
// The two blocks a person writes by hand for a live page. A wrong one used to be
// invisible: a misspelt knob was skipped, and the page had one slider fewer.
{
  const num = (name: string, kind = 'float') => ({ name, kind, label: name, min: 0, max: 1, def: 0 });
  const has = (...params: object[]) => ({ 'main.frag': { ...shader('image'), params } as unknown as ShaderModule });
  const site = { ground: '#0d1820', ink: '#cfe6ee', about: 'A lattice.', knobs: ['uA|Short', 'uN'] };
  const sim = { passes: [{ id: 'a', shader: 'buffer-a.frag' }], poster: { frame: 90 } };
  const files = { ...has(num('uA'), num('uN', 'int'), num('uC', 'color')), 'buffer-a.frag': shader('buffer') };
  const build = (more: object) => buildPiece('004-lattice', { ...META, ...more }, files);

  const p = build({ ...sim, site, run: { warm: 4, finishes: true, strata: 5 } });
  check('a piece may say how it runs and how it hangs', p.meta.site?.knobs.length === 2 && p.meta.run?.warm === 4);
  for (const [what, more, says] of [
    ['a knob that names no parameter', { site: { ...site, knobs: ['uTypo'] } }, 'uTypo'],
    ['a knob that is not a number', { site: { ...site, knobs: ['uC'] } }, 'uC'],
    ['a lamp with one angle', { site: { ...site, lamp: ['uA'] } }, 'site.lamp'],
    ['a drag that turns nothing', { site: { ...site, drag: 'turn it' } }, 'site.drag'],
    ['a knob that waits for something else', { site: { ...site, knobs: ['uA|Short|later'] } }, '"release"'],
    ['a carry that does not say what it moves', { site: { ...site, carry: ['uA', 'uA'] } }, 'site.carry'],
    ['a carry beside a lamp', { site: { ...site, lamp: ['uA', 'uA'], carry: ['uA', 'uA'], drag: 'move it' } }, 'one hand'],
    ['a colour that is not one', { site: { ...site, ink: 'white' } }, 'site.ink'],
    ['a misspelt site key', { site: { ...site, depth: 3 } }, '"depth"'],
    ['a misspelt run key', { run: { strat: 5 } }, '"strat"'],
    ['a run key about a simulation the piece does not have', { run: { warm: 4 } }, 'run.warm'],
    ['finishing with no frame to finish at', { ...sim, poster: undefined, run: { finishes: true } }, 'poster.frame'],
    ['developing without the parameters that hold it', { ...sim, run: { develop: 9 } }, 'uPace and uLife'],
  ] as const) await throwsMessage(`${what} is refused`, () => build(more), says);

  check('sample counts are rounded up to whole strata',
    [[1, 2], [5, 2], [5, 4], [5, 5], [5, 64]].map(([strata, n]) => wholeSamples({ run: { strata } }, n)).join() === '2,5,5,5,65');
}

// --- the real directories ----------------------------------------------------

const dirs = readdirSync(path.join(ROOT, 'artwork'))
  .filter((d) => !d.startsWith('.') && d !== 'out')
  .sort();

{
  check('every directory under artwork/ is named <id>-<slug>',
    dirs.every((d) => DIR_PATTERN.test(d)),
    dirs.join(', '));

  // The consistency the CLIs depend on: `npm run render -- 003` finds the
  // directory by its numeric prefix, the page finds the piece by meta.id, and
  // the video CLI names its output from meta.slug. If those three disagree,
  // three tools are looking at different artworks with the same name.
  const bad: string[] = [];
  for (const d of dirs) {
    const meta = JSON.parse(
      readFileSync(path.join(ROOT, 'artwork', d, 'meta.json'), 'utf8'),
    ) as { id?: string; slug?: string };
    const [id, ...slug] = d.split('-');
    if (meta.id !== id) bad.push(`${d}: id ${meta.id}`);
    if (meta.slug !== undefined && meta.slug !== slug.join('-')) bad.push(`${d}: slug ${meta.slug}`);
  }
  check('every meta.json agrees with its directory name', bad.length === 0, bad.join('; '));
  note(`${dirs.length} pieces: ${dirs.join(', ')}`);
}

// --- the actual claim: a piece is a directory --------------------------------

/**
 * Everything above tests the validation. This tests the promise: drop a
 * directory into artwork/ and it is a piece, with no TypeScript edited
 * anywhere. Worth doing against the real toolchain rather than by argument —
 * `import.meta.glob` is resolved at build time, and whether a directory that
 * appears AFTER the dev server started is picked up is a property of Vite, not
 * of anything in this repo.
 */
{
  const probe = path.join(ROOT, 'artwork', '999-probe');
  const s = await launch(5207);
  try {
    // Derived from the directory listing, never hardcoded: a hardcoded list is
    // a second registry, and re-introducing one here would be the exact thing
    // this whole mechanism removed.
    const expected = dirs.map((d) => d.split('-')[0]).join(',');
    const before = await (async () => {
      await s.open('?p=001');
      return s.page.evaluate(() => window.__pa.pieces);
    })();
    check('the page discovers every committed piece', before.join(',') === expected,
      `${before.join(',')} vs ${expected}`);

    mkdirSync(probe, { recursive: true });
    writeFileSync(path.join(probe, 'meta.json'),
      JSON.stringify({ id: '999', slug: 'probe', title: 'Probe' }, null, 2));
    writeFileSync(path.join(probe, 'main.frag'),
      'void mainImage(out vec4 o, in vec2 f) { o = vec4(artCoord(f), 0.0, 1.0); }\n');

    await s.open('?p=999');
    const after = await s.page.evaluate(() => ({
      pieces: window.__pa.pieces, piece: window.__pa.piece, error: window.__pa.error,
    }));
    check('a directory added to artwork/ becomes a piece with no code changes',
      after.pieces.includes('999') && after.piece === '999' && !after.error,
      `${after.pieces.join(',')}${after.error ? `\n        ${after.error}` : ''}`);
  } finally {
    rmSync(probe, { recursive: true, force: true });
    await s.close();
  }
}
