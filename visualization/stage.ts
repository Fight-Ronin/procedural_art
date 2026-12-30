/**
 * One piece, running. The only place that knows how.
 *
 * The viewer, the exporter behind it and the public page show the same pieces,
 * and each page used to carry its own copy of this: compile the passes, seed,
 * step, accumulate, build the halo, present. Copies drift without a sound. The
 * device guard was wired into one and not the other, so a phone without
 * EXT_float_blend got black pictures from the page no test opened; mesh passes
 * and volumes had to be plugged in twice. A new kind of pass is now plugged in
 * here, once.
 *
 *   load            compile a piece, or refuse with the reason
 *   seek            stand on frame N: seeded, then stepped N times
 *   step, advance   go on from there
 *   sample, show    add samples of one view, and put them on the canvas
 *
 * WHAT IT DOES NOT DO IS DECIDE. When to step, what a frame may cost, where the
 * visitor is looking, when a picture is out of date: those belong to the caller,
 * because there the two pages really are different. A policy that moves in here
 * is how this file would become a second main.ts.
 */
import bloomShader from 'virtual:pa-bloom';
import resolveShader from 'virtual:pa-resolve';
import { POINT_FRAGMENT } from './build/preamble.ts';
import { Bloom } from './gl/bloom.ts';
import { deviceCaps, whyRefused } from './gl/capability.ts';
import { VERT, type Uniforms } from './gl/program.ts';
import { Renderer, defaultParams, type RenderParams } from './gl/renderer.ts';
import { PassChain } from './graph/chain.ts';
import { ParamStore } from './params/store.ts';
import { bloomSetup, type Piece } from './piece.ts';
import { Clock } from './time/clock.ts';

/** This device cannot draw the piece. Not a bug in it, so not a compile error. */
export class RefusedError extends Error {
  override name = 'RefusedError';
}

/** What to draw: `size` pixels of a picture that is `full` pixels in all. */
export interface View {
  full: [number, number];
  size: [number, number];
  /** Of `size` inside `full`, from the bottom left. Even, or derivatives move. */
  origin?: [number, number];
  spp: number;
  /** Constant across one accumulation: it changes the image. */
  quality: number;
  /**
   * The frame whose aspect the halo takes, when `full` is a zoom of it and its
   * rounding would make the halo's own grid flicker between two sizes.
   */
  shape?: [number, number];
  /** Samples of the halo's small source picture. */
  haloSpp?: number;
  /** Rebuild the halo when this changes instead of on every frame. */
  haloKey?: string | number;
}

export class Stage {
  readonly renderer: Renderer;
  readonly chain: PassChain;
  readonly clock = new Clock(60);
  /** One store for the stage's whole life, so a panel can hold on to it. */
  readonly store = new ParamStore([]);
  piece: Piece | null = null;
  seed = 0;
  mouse: [number, number, number, number] = [0, 0, 0, 0];
  /**
   * Values the simulation passes see in place of the store's. For a page that
   * holds back one part of a simulation while the rest goes on; the visitor's
   * own setting stays in the store untouched.
   */
  held: Record<string, number> = {};

  private bloom: Bloom;
  private haloAt = '';
  private seeded = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.renderer.setResolve(resolveShader);
    this.chain = new PassChain(this.renderer.gl);
    this.bloom = new Bloom(this.renderer.gl, this.renderer.quadVao);
    this.bloom.setShader(bloomShader);
  }

  /** Frame N of a simulation means N steps since seeding: there is no second counter. */
  get frame(): number { return this.clock.frame; }
  get stateful(): boolean { return this.chain.stateful; }
  get samples(): number { return this.renderer.samples; }

  /* ---------- load ---------- */

  /** Why this device cannot draw the piece, or null. */
  refusal(piece: Piece): string | null {
    return whyRefused(
      { passes: piece.passes, meshes: piece.meshes, precision: piece.meta.precision },
      deviceCaps(this.renderer.gl, this.renderer.format),
    );
  }

  /**
   * Let the driver compile off-thread where it can; load() then hits its cache.
   * Optional: without the extension, or without this call, load() just blocks.
   */
  async warm(piece: Piece, alive: () => boolean): Promise<void> {
    const gl = this.renderer.gl;
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    if (!ext) return;
    const sources: [string, string][] = [
      [VERT, piece.shader.code],
      ...piece.passes.map((p): [string, string] =>
        (p.kind === 'points' ? [p.shader.code, POINT_FRAGMENT] : [VERT, p.shader.code])),
      ...piece.meshes.map((m): [string, string] => [m.vert.code, m.frag.code]),
    ];
    const programs = sources.map(([vs, fs]) => {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const sh = gl.createShader(type)!;
        gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(p, sh); gl.deleteShader(sh);
      }
      gl.linkProgram(p);
      return p;
    });
    while (alive() && programs.some((p) => !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
      await new Promise((f) => setTimeout(f, 30));
    }
    programs.forEach((p) => gl.deleteProgram(p));
  }

  /**
   * Throws RefusedError, or ShaderCompileError with the artwork's own file and
   * line. `keep` carries over the values that still fit, for a hot reload.
   * Leaves the simulation unseeded: the next fit() says so.
   */
  load(piece: Piece, keep = false): void {
    const why = this.refusal(piece);
    if (why) throw new RefusedError(why);
    this.renderer.setShader(piece.shader);
    this.renderer.meshes.setMeshes(piece.meshes);
    this.chain.setPasses(piece.passes, piece.meta.lockstep === true);
    // Structural, so not in the store: they decide how much buffer is allocated,
    // which is a different kind of decision from how much halo to add.
    const halo = bloomSetup(piece.meta.display);
    this.bloom.size = halo.size;
    this.bloom.iterations = halo.iterations;
    this.haloAt = '';
    if (keep) this.store.adopt(piece.params);
    else { this.store.specs = piece.params; this.store.reset(); }
    this.held = {};
    this.piece = piece;
  }

  /* ---------- time ---------- */

  /**
   * Allocate the simulation's grids for a frame of this shape. True when the
   * state is void: never seeded, on a grid that was reallocated, or grown from
   * another seed. The caller then seeks, to wherever it wants to be.
   *
   * Must run before anything steps, not merely before anything draws: stepping
   * writes into targets that only exist once this has allocated them.
   */
  fit(w: number, h: number): boolean {
    if (!this.stateful) return false;
    // resize() allocates, so it is called every time, never short-circuited.
    const reallocated = this.chain.resize(w, h);
    return reallocated || this.chain.needsInit || this.seeded !== this.seed;
  }

  /** O(frame) for a simulation, which has no other way to get there. */
  seek(w: number, h: number, frame: number): void {
    this.renderer.reset();
    if (!this.stateful) { this.clock.seek(frame); return; }
    this.clock.seek(0);
    this.chain.resize(w, h);
    this.chain.reset();
    this.chain.seed(this.now(), this.feed);
    this.seeded = this.seed;
    this.advance(Math.max(0, Math.floor(frame)));
  }

  /**
   * One frame on: the clock and the simulation together, or neither. With a
   * budget, at most that many substeps of a chain that divides (see
   * PassChain.step); false until the step is whole.
   */
  step(budget = Infinity): boolean {
    const done = !this.stateful || this.chain.step(this.now(), this.feed, budget);
    if (done) this.clock.advance(1);
    return done;
  }

  advance(n: number): void {
    if (!this.stateful) { this.clock.advance(n); return; }
    for (let i = 0; i < n; i++) this.step();
  }

  /**
   * A buffer pass gets the step counter as its uFrame, not the wall clock. Its
   * quality is always the final one: the state is part of the piece, so a
   * preview may draw it coarsely but may not grow a different one.
   */
  private now() {
    return { time: this.clock.time, frame: this.clock.frame, seed: this.seed, quality: 1, mouse: this.mouse };
  }

  private feed = (u: Uniforms): void => {
    this.store.apply(u);
    for (const name in this.held) u.float(name, this.held[name]);
  };

  /* ---------- picture ---------- */

  /** Forget the samples so far. Whoever changes the picture calls this. */
  reset(): void { this.renderer.reset(); }

  /** Add `spp` samples of this view to the accumulator. Touches no canvas. */
  sample(v: View): void {
    const p = this.params(v);
    // What the picture reads of a volume, if the state, the lamp or a knob has
    // moved since. Free for every other kind of chain.
    this.chain.settle(p, this.store.revision, this.feed);
    this.renderer.accumulate(p, this.dress);
  }

  /** Resolve the accumulator to the canvas, which the caller has sized to `size`. */
  show(v: View): void {
    this.halo(v);
    this.renderer.present(v.size[0], v.size[1], v.origin);
  }

  /** The same view at 16 bits, read back instead of shown. */
  deep(v: View): Uint16Array {
    this.halo(v);
    return this.renderer.readDeep(v.size[0], v.size[1], v.origin);
  }

  private params(v: View): RenderParams {
    const p = defaultParams(v.size[0], v.size[1]);
    p.fullRes = v.full;
    p.tileOrigin = v.origin ?? [0, 0];
    p.time = this.clock.time;
    p.frame = this.clock.frame;
    p.seed = this.seed;
    p.spp = v.spp;
    p.quality = v.quality;
    p.mouse = this.mouse;
    return p;
  }

  /** Parameters plus buffer textures: everything a program needs beyond builtins. */
  private dress = (u: Uniforms): void => {
    this.store.apply(u);
    // Texture unit 0 is the accumulator; buffers start at 1.
    this.chain.bind(u, this.piece?.shader.buffers ?? [], 1);
  };

  /**
   * Set the display transform, and build the halo if the piece asks for one.
   *
   * The transform lives in the store like any parameter, so panels, URLs and
   * presets carry it, but the resolve pass consumes it and that does not go
   * through dress(). Doing it here, on the one road to a resolved picture, is
   * what keeps a preview and an export from having different transforms.
   *
   * The halo is a whole-frame object: every tile of one frame wants the same
   * texture, which is why a tiled export stays byte-identical. So it is keyed on
   * everything that can change it, and `size` and `origin` are deliberately not
   * in the key.
   */
  private halo(v: View): void {
    const r = this.renderer, value = (name: string, or: number) => (this.store.get(name) as number) ?? or;
    r.displayExposure = value('uDisplayExposure', 0);
    r.displayTonemap = value('uDisplayTonemap', 1);
    r.bloomStrength = value('uBloomStrength', 0);
    r.outputRes = v.full;
    r.bloomTex = null;
    if (r.bloomStrength <= 0 || !this.bloom.ready) return;
    const shape = v.shape ?? v.full;
    this.bloom.resize(shape[0], shape[1]);
    this.bloom.spp = v.haloSpp ?? 8;
    const key = [shape, v.haloKey ?? this.frame, this.chain.partial, this.seed, v.quality,
      this.store.revision, this.bloom.spp].join('|');
    if (key !== this.haloAt) {
      this.haloAt = key;
      const p = this.params(v);
      this.bloom.build((w, h, fbo, spp) => r.drawFrameInto(fbo, w, h, p, spp, this.dress), value('uBloomThreshold', 1));
    }
    r.bloomTex = this.bloom.texture;
  }
}
