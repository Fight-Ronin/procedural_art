/**
 * What a piece IS, and the rules a directory must satisfy to be one.
 *
 * Separate from `pieces.ts` because that file uses `import.meta.glob`, which
 * only Vite understands — so anything living beside it cannot be tested outside
 * a browser. The validation below is pure, and it is the part most worth
 * testing cheaply: it replaces guarantees that hand-written imports used to get
 * from the compiler.
 */
import type { MeshSpec } from './gl/mesh.ts';
import type { VolumeConfig } from './gl/volume.ts';
import type { PassSpec } from './graph/chain.ts';
import { checkRun, checkSite, type RunConfig, type SiteConfig } from './live.ts';
import type { Preset } from './params/store.ts';
import type { ParamSpec } from './params/schema.ts';

/** The shape the GLSL plugin hands back for a `.frag`. */
type ShaderModule = {
  code: string;
  map: { file: string; line: number }[];
  entry: string;
  kind: 'image' | 'buffer' | 'points' | 'mesh-vert' | 'mesh-frag' | 'volume';
  params: ParamSpec[];
  buffers: import('./params/schema.ts').BufferBinding[];
};

export type { ShaderModule };

export interface PassConfig {
  id: string;
  shader: string;
  /** Grid texels on the short side. Absolute, so the piece is size-independent. */
  size?: number;
  substeps?: number;
  /**
   * Points drawn per step. Required by a `points-*.vert` pass and meaningless
   * to any other, both of which are refused by name in `buildPiece`.
   */
  count?: number;
  /**
   * Drawn only when the chain is seeded, never on a step: a field that is a
   * function of the piece alone (015's terrain), recomputed only when the grid
   * or the seed changes. A buffer pass only.
   */
  static?: boolean;
  /** Volume passes only: the fields of meta.json's `volume` this one writes, in output order. */
  into?: string[];
  /** Volume passes only: fields it reads the average of, with paMean(). */
  mean?: string[];
  /** Volume passes only: solve laplacian(p) = output, and leave p in the field. */
  solve?: boolean;
  /**
   * Drawn for the picture, when something it reads has changed, instead of on
   * every step: a field that is a function of time and the parameters (021's
   * sea). It holds no state, so a piece with no other passes can stand on any
   * frame at once, and answers a slider while it is paused. Buffer and volume
   * passes. A buffer one is square. With `substeps` it may read itself: it is
   * seeded (uInit) and run through all of them each time it is redrawn, for a
   * function that has to be worked out step by step (022's field lines).
   */
  view?: boolean;
}

/**
 * One mesh pass: `<shader>.vert` and `<shader>.frag`, drawn at the output's
 * resolution before the image pass and read there as `uMesh` (gl/mesh.ts).
 */
export interface MeshConfig {
  id: string;
  /** Shared stem of the two files, e.g. "mesh-skin". */
  shader: string;
  /** Cells across uv.x and uv.y. */
  grid: [number, number];
  /** Instances; 1 when left out. */
  count?: number;
}

/**
 * The display transform, by name. The resolve pass takes the index.
 *
 * One place maps names to numbers, on purpose: the name is what a person types
 * into meta.json and the number is what the shader branches on, and the only
 * way those cannot drift is for exactly one table to exist.
 */
export const PA_TONEMAP = ['none', 'aces', 'reinhard', 'tanh', 'luma'] as const;
export type TonemapName = (typeof PA_TONEMAP)[number];

export interface BloomConfig {
  /** How much halo to add, in linear light. 0 disables the pass entirely. */
  strength?: number;
  /** Luminance above which a pixel contributes. */
  threshold?: number;
  /**
   * Texels on the short side of the halo buffer — ABSOLUTE, like a simulation
   * grid, which is what keeps a tiled export byte-identical and the halo the
   * same shape at every output size.
   */
  size?: number;
  /** Blur iterations; the stride doubles each one, so reach grows as 2^n. */
  iterations?: number;
}

export interface DisplayConfig {
  /** Default in stops, adjustable afterwards like any parameter. */
  exposure?: number;
  tonemap?: TonemapName;
  bloom?: BloomConfig;
}

/** Structural bloom settings, with the defaults applied. */
export interface BloomSetup {
  size: number;
  iterations: number;
}

export function bloomSetup(d: DisplayConfig | undefined): BloomSetup {
  return { size: d?.bloom?.size ?? 256, iterations: d?.bloom?.iterations ?? 4 };
}

export interface PieceMeta {
  id: string;
  title: string;
  display?: DisplayConfig;
  slug?: string;
  date?: string;
  tags?: string[];
  notes?: string;
  presets?: Preset[];
  /**
   * Which of `presets` the headless renderers use when no `--preset` is passed.
   * tools/lib/ref.ts ignores it: a reference pins the declared defaults, so that
   * capturing a look again does not mean approving every reference again.
   */
  preset?: string;
  /**
   * The moment the piece is shown at. `poster.webp` beside this file is a picture
   * of it (`npm run poster`), and a live page starts from its seed. `draws` and
   * `spp` are what that picture costs: a volume does not need a field's samples.
   */
  poster?: { frame?: number; seed?: number; draws?: number; spp?: number };
  /** How it runs, wherever it runs (live.ts). */
  run?: RunConfig;
  /** How it hangs on the public page. Without this block it does not (live.ts). */
  site?: SiteConfig;
  passes?: PassConfig[];
  /** The grid and the fields that `volume-*.frag` passes work on (gl/volume.ts). */
  volume?: VolumeConfig;
  meshes?: MeshConfig[];
  /**
   * Run every pass once, in order, then every pass again, instead of all substeps of
   * one before the next starts. For one update split across passes (014 computes a
   * flux in one and reads it in another); the default order suits a pipeline (011).
   * Requires two or more buffer passes with equal substeps.
   */
  lockstep?: boolean;
  /**
   * "float32": the piece's state is wrong, not merely coarser, in half floats,
   * so a device without 32-bit render targets is refused (gl/capability.ts).
   *
   * For state that holds large integers or sums many small increments. 014
   * keeps step numbers, and half floats stop counting at 2048; 015 adds 32768
   * increments of about 3e-5 into one texel, which stall at about 0.06. Leave
   * it out for a piece that only loses smoothness.
   */
  precision?: 'float32';
}

export interface Piece {
  id: string;
  title: string;
  /** Repo-relative directory, e.g. `artwork/003-coalesce`. */
  dir: string;
  shader: ShaderModule;
  meta: PieceMeta;
  passes: PassSpec[];
  meshes: MeshSpec[];
  /** Every buffer the image pass or a mesh reads, by sampler name. */
  buffers: import('./params/schema.ts').BufferBinding[];
  /**
   * Union of the parameters declared across the image pass and every buffer
   * pass. A piece's parameters live wherever they are used — feed and kill
   * belong to the simulation, contrast belongs to the display — and the store
   * applies the whole set to every program, skipping names a program does not
   * have. First declaration wins if a name appears twice.
   */
  params: ParamSpec[];
}

/** `<3 digits>-<lowercase slug>`; the id is the prefix, the slug the rest. */
export const DIR_PATTERN = /^\d{3}-[a-z0-9-]+$/;

/**
 * Turn the piece's `display` block into two ordinary parameters, so exposure and
 * tonemap get a row in the panel, a place in the URL and one in every preset.
 * `schema.ts` reserves both names.
 */
function displayParams(where: string, d: DisplayConfig | undefined): ParamSpec[] {
  const name = d?.tonemap ?? 'aces';
  const index = PA_TONEMAP.indexOf(name);
  if (index < 0) {
    throw new Error(
      `${where}: meta.json display.tonemap is ${JSON.stringify(name)}; ` +
        `expected one of ${PA_TONEMAP.join(', ')}`,
    );
  }
  const exposure = d?.exposure ?? 0;
  if (!Number.isFinite(exposure) || Math.abs(exposure) > 8) {
    throw new Error(`${where}: meta.json display.exposure is ${exposure}; expected -8..8 stops`);
  }
  const bloom = d?.bloom ?? {};
  const strength = bloom.strength ?? 0;
  if (!Number.isFinite(strength) || strength < 0 || strength > 2) {
    throw new Error(`${where}: meta.json display.bloom.strength is ${strength}; expected 0..2`);
  }
  const size = bloom.size ?? 256;
  if (!Number.isInteger(size) || size < 32 || size > 1024) {
    throw new Error(`${where}: meta.json display.bloom.size is ${size}; expected 32..1024 texels`);
  }
  return [
    {
      kind: 'float', name: 'uDisplayExposure', label: 'exposure',
      // +-8: a piece in physical units can sit far from 1 — 015's sky is a
      // hundredth of the solar irradiance per steradian, 4.4 stops up.
      min: -8, max: 8, step: 0.01, def: exposure,
    },
    // Strength and threshold are parameters for the same reason exposure is:
    // they are found by dragging. Size and iterations are NOT — they change how
    // much buffer is allocated, so they are structural, like a pass grid.
    {
      kind: 'float', name: 'uBloomStrength', label: 'bloom',
      min: 0, max: 1.5, step: 0.005, def: strength,
    },
    {
      kind: 'float', name: 'uBloomThreshold', label: 'bloom threshold',
      min: 0, max: 4, step: 0.01, def: bloom.threshold ?? 1,
    },
    {
      kind: 'enum', name: 'uDisplayTonemap', label: 'tonemap',
      options: PA_TONEMAP.map((n, i) => ({ value: i, label: n })),
      def: index,
    },
  ];
}

function mergeParams(mods: ShaderModule[]): ParamSpec[] {
  const out: ParamSpec[] = [];
  const seen = new Set<string>();
  for (const m of mods) {
    for (const spec of m.params) {
      if (seen.has(spec.name)) continue;
      seen.add(spec.name);
      out.push(spec);
    }
  }
  return out;
}

/**
 * Build one piece from a directory, refusing anything ambiguous. The CLI finds a
 * piece by its directory, the page by `meta.id`: where they disagree, the two would
 * quietly look at different artworks.
 */
export function buildPiece(dir: string, rawMeta: unknown, files: Record<string, ShaderModule>): Piece {
  const where = `artwork/${dir}`;
  if (!DIR_PATTERN.test(dir)) {
    throw new Error(`${where}: directory must be named <id>-<slug>, e.g. 004-lattice`);
  }
  const meta = rawMeta as PieceMeta;
  const [dirId, ...slugParts] = dir.split('-');
  const dirSlug = slugParts.join('-');

  if (meta?.id !== dirId) {
    throw new Error(`${where}: meta.json id is ${JSON.stringify(meta?.id)}, expected "${dirId}"`);
  }
  if (meta.slug !== undefined && meta.slug !== dirSlug) {
    throw new Error(`${where}: meta.json slug is ${JSON.stringify(meta.slug)}, expected "${dirSlug}"`);
  }
  if (typeof meta.title !== 'string' || meta.title.length === 0) {
    throw new Error(`${where}: meta.json needs a title`);
  }

  // Presets are looked up by name, in the GUI dropdown and by every CLI, so
  // two carrying the same name means one of them can never be selected again —
  // and the one you lose is whichever you captured second, which is the one you
  // just made. Refusing here is what stops a capture from silently shadowing.
  const names = new Set<string>();
  for (const p of meta.presets ?? []) {
    if (typeof p?.name !== 'string' || p.name.length === 0) {
      throw new Error(`${where}: meta.json has a preset with no name`);
    }
    if (names.has(p.name)) {
      throw new Error(`${where}: meta.json has two presets named ${JSON.stringify(p.name)}`);
    }
    names.add(p.name);
  }
  // A piece naming a preset it does not have would render its defaults from
  // every CLI at once, which looks exactly like a piece that declared nothing.
  if (meta.preset !== undefined && !names.has(meta.preset)) {
    throw new Error(
      `${where}: meta.json preset is ${JSON.stringify(meta.preset)}, ` +
        `which is not one of its presets (${[...names].join(', ') || 'none captured yet'})`,
    );
  }

  const image = files['main.frag'];
  if (!image) throw new Error(`${where}: no main.frag`);
  if (image.kind !== 'image') {
    throw new Error(`${where}: main.frag is a buffer pass; the image pass must be main.frag`);
  }

  const seen = new Set<string>();
  const passes: PassSpec[] = (meta.passes ?? []).map((pc) => {
    const shader = files[pc.shader];
    if (!shader) {
      throw new Error(
        `${where}: pass "${pc.id}" names ${pc.shader}, which is not in the directory ` +
          `(found: ${Object.keys(files).sort().join(', ')})`,
      );
    }
    if (shader.kind !== 'buffer' && shader.kind !== 'points' && shader.kind !== 'volume') {
      throw new Error(
        `${where}: ${pc.shader} is not a pass shader ` +
          '(name it buffer-*.frag to gather, points-*.vert to scatter, or volume-*.frag for a 3D grid)',
      );
    }
    if (seen.has(pc.id)) throw new Error(`${where}: two passes share the id "${pc.id}"`);
    seen.add(pc.id);

    // `count` is the one field a scatter pass cannot default sensibly. A buffer
    // pass covers its target exactly once whatever its size; a point pass draws
    // however many points it is told to and no number is more natural than
    // another, so silently picking one would be inventing the artwork's
    // resolution on its behalf. Requiring it also makes the two pass kinds
    // impossible to confuse in meta.json at a glance.
    const points = shader.kind === 'points';
    if (points && (!Number.isInteger(pc.count) || (pc.count as number) < 1)) {
      throw new Error(
        `${where}: pass "${pc.id}" draws points, so it needs a positive integer ` +
          `"count" (got ${JSON.stringify(pc.count)})`,
      );
    }
    if (!points && pc.count !== undefined) {
      throw new Error(
        `${where}: pass "${pc.id}" is not a point pass, so "count" means nothing ` +
          '(a buffer pass covers its whole target)',
      );
    }
    // Substeps advance state. A scatter pass holds none — it is cleared and
    // redrawn every step — so running it twice is running it once, slower.
    if (points && pc.substeps !== undefined && pc.substeps !== 1) {
      throw new Error(
        `${where}: pass "${pc.id}" draws points, which hold no state between ` +
          'substeps; put the substeps on the buffer pass that feeds it',
      );
    }
    if (pc.static !== undefined && (typeof pc.static !== 'boolean' || (pc.static && points))) {
      throw new Error(`${where}: pass "${pc.id}" "static" must be true or false, and only on a buffer pass`);
    }
    if (pc.view !== undefined && (typeof pc.view !== 'boolean' || (pc.view && shader.kind !== 'volume' && (points || pc.static)))) {
      throw new Error(`${where}: pass "${pc.id}" "view" must be true or false, and only on a buffer or volume pass that is not static`);
    }
    if (shader.kind === 'volume') {
      const { volume } = meta;
      const names = [...(pc.into ?? []), ...(pc.mean ?? []), ...shader.buffers.map((b) => b.pass)];
      const missing = names.filter((n) => !volume?.fields?.[n]);
      if (!volume || !pc.into?.length || missing.length > 0) {
        throw new Error(`${where}: volume pass "${pc.id}" needs "into", and every field it names in meta.json's ` +
          `"volume"${missing.length ? ` (missing: ${missing.join(', ')})` : ''}`);
      }
      return {
        id: pc.id, shader, kind: 'volume', size: volume.grid[0], substeps: pc.substeps ?? 1, static: pc.static ?? false,
        volume: { config: volume, into: pc.into, mean: pc.mean ?? [], solve: pc.solve ?? false, view: pc.view ?? false },
      };
    }
    return {
      id: pc.id,
      shader,
      kind: points ? 'points' : 'buffer',
      count: pc.count,
      size: pc.size ?? 512,
      substeps: pc.substeps ?? 1,
      static: pc.static ?? false,
      view: pc.view ?? false,
    };
  });

  // A view pass is drawn after every step, in order: what it reads must be there by then.
  const config = meta.passes ?? [], isView = (id: string) => passes.some((p) => p.id === id && p.view);
  passes.forEach((p, i) => {
    for (const { pass } of p.shader.buffers) {
      const at = config.findIndex((c) => c.id === pass);
      if (p.view && pass === p.id && p.substeps <= 1) {
        throw new Error(`${where}: view pass "${p.id}" reads itself, which means something only with "substeps"`);
      }
      if (p.view && isView(pass) && at >= i && pass !== p.id) {
        throw new Error(`${where}: view pass "${p.id}" reads "${pass}", which is not drawn before it`);
      }
      if (!p.view && p.kind !== 'volume' && isView(pass)) {
        throw new Error(`${where}: pass "${p.id}" steps, so it cannot read "${pass}", which is drawn only for the picture`);
      }
    }
  });

  if (passes.some((p) => p.kind === 'volume') && passes.some((p) => p.kind !== 'volume')) {
    throw new Error(`${where}: volume passes and ordinary passes in one piece have no defined order`);
  }

  const meshes: MeshSpec[] = (meta.meshes ?? []).map((mc) => {
    const vert = files[`${mc.shader}.vert`], frag = files[`${mc.shader}.frag`];
    if (vert?.kind !== 'mesh-vert' || frag?.kind !== 'mesh-frag') {
      throw new Error(`${where}: mesh "${mc.id}" needs both ${mc.shader}.vert and ${mc.shader}.frag, named mesh-*`);
    }
    if (seen.has(mc.id)) throw new Error(`${where}: two passes share the id "${mc.id}"`);
    seen.add(mc.id);
    const count = mc.count ?? 1;
    if (![count, ...(mc.grid ?? [0, 0])].every((n) => Number.isInteger(n) && n > 0)) {
      throw new Error(`${where}: mesh "${mc.id}" needs a "grid" of two positive integers and a positive "count"`);
    }
    return { id: mc.id, vert, frag, grid: mc.grid, count };
  });

  // The picture and its meshes share one set of texture units, so one name is one buffer.
  const bound = new Map(image.buffers.map((b) => [b.name, b]));
  for (const { vert, frag } of meshes) {
    for (const b of [...(vert as ShaderModule).buffers, ...(frag as ShaderModule).buffers]) {
      if ((bound.get(b.name) ?? b).pass !== b.pass) {
        throw new Error(`${where}: ${b.name} is buffer "${bound.get(b.name)!.pass}" in one shader of the picture and "${b.pass}" in another`);
      }
      if (b.pass !== 'mesh' && !seen.has(b.pass)) throw new Error(`${where}: a mesh reads buffer "${b.pass}", which is no pass`);
      bound.set(b.name, b);
    }
  }

  if (meta.lockstep !== undefined) {
    if (typeof meta.lockstep !== 'boolean') {
      throw new Error(`${where}: "lockstep" is ${JSON.stringify(meta.lockstep)}; expected true or false`);
    }
    if (meta.lockstep) {
      if (passes.length < 2) {
        throw new Error(`${where}: "lockstep" needs two or more passes to interleave (have ${passes.length})`);
      }
      const pts = passes.filter((p) => p.kind === 'points').map((p) => p.id);
      if (pts.length) {
        throw new Error(`${where}: "lockstep" interleaves buffer passes; ${pts.join(', ')} draws points`);
      }
      const subs = [...new Set(passes.map((p) => p.substeps))];
      if (subs.length > 1) {
        throw new Error(
          `${where}: "lockstep" passes must share one substep count ` +
            `(${passes.map((p) => `${p.id} ${p.substeps}`).join(', ')})`,
        );
      }
    }
  }

  if (meta.precision !== undefined) {
    if (meta.precision !== 'float32') {
      throw new Error(`${where}: "precision" is ${JSON.stringify(meta.precision)}; expected "float32"`);
    }
    if (passes.length === 0) {
      throw new Error(`${where}: "precision" is about simulation state, and this piece has no passes`);
    }
  }

  // The artwork's own parameters first, so a piece's controls stay together
  // and the two display rows land at the end of the panel where they belong.
  const params = [
    ...mergeParams([image, ...passes.map((p) => p.shader as ShaderModule),
      ...meshes.flatMap((m) => [m.vert, m.frag] as ShaderModule[])]),
    ...displayParams(where, meta.display),
  ];
  const facts = { params, stateful: passes.some((p) => !p.view), poster: meta.poster };
  if (meta.run) checkRun(where, meta.run, facts);
  if (meta.site) checkSite(where, meta.site, facts);

  return {
    id: meta.id,
    title: meta.title,
    dir: where,
    shader: image,
    meta,
    passes,
    meshes,
    buffers: [...bound.values()],
    params,
  };
}
