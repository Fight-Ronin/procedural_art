/**
 * One live piece on one canvas.
 *
 * The picture is addressed as a crop of a larger output, through the same
 * uFullRes / uTileOrigin pair the tiled exporter uses. An open strip is
 * therefore a crop of the full-screen picture, entering a piece changes no
 * pixel, and zooming in renders the piece at that depth instead of enlarging it.
 */
import bloomShader from 'virtual:pa-bloom';
import resolveShader from 'virtual:pa-resolve';
import { Bloom } from '../visualization/gl/bloom.ts';
import { deviceCaps, whyRefused } from '../visualization/gl/capability.ts';
import { VERT, type ShaderModule } from '../visualization/gl/program.ts';
import { Renderer, defaultParams, type RenderParams } from '../visualization/gl/renderer.ts';
import { POINT_FRAGMENT } from '../visualization/build/preamble.ts';
import { PassChain } from '../visualization/graph/chain.ts';
import { ParamStore, type Snapshot } from '../visualization/params/store.ts';
import { bloomSetup, type Piece } from '../visualization/piece.ts';
import { Clock } from '../visualization/time/clock.ts';

/**
 * What one displayed frame is allowed to cost, cheapest first; climbed while
 * frames are on time.
 *
 *   scale, spp  resolution and samples of the picture
 *   quality     uQuality: the pieces' own switch for more steps per ray
 *   pace        the part of a simulation step taken per frame at 60 Hz
 *
 * A device that cannot keep up gets a coarser picture, then a slower one, and
 * never a choppy one: nothing here depends on the simulation keeping real time.
 */
interface Rung { scale: number; spp: number; quality: 0 | 1; pace: number }
const TOP: Rung[] = [
  { scale: 1, spp: 1, quality: 1, pace: 1 }, { scale: 1, spp: 2, quality: 1, pace: 1 }, { scale: 1, spp: 4, quality: 1, pace: 1 },
];
const LADDER: Rung[] = [
  { scale: 0.25, spp: 1, quality: 0, pace: 1 }, { scale: 0.35, spp: 1, quality: 0, pace: 1 },
  { scale: 0.5, spp: 1, quality: 0, pace: 1 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 },
  { scale: 1, spp: 1, quality: 0, pace: 1 }, ...TOP,
];
/** For a chain whose step divides: there the simulation is the cost, not the picture. */
const SIM_LADDER: Rung[] = [
  { scale: 0.35, spp: 1, quality: 0, pace: 1 / 6 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 / 6 },
  { scale: 0.7, spp: 1, quality: 0, pace: 1 / 3 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 / 2 },
  { scale: 0.7, spp: 1, quality: 0, pace: 1 }, ...TOP,
];
/**
 * For a simulated volume, whose picture is smooth below a few pixels a cell: at
 * a fifth of a retina screen it has already lost little. These run at 30 a second.
 */
const VOLUME_LADDER: Rung[] = [
  { scale: 0.16, spp: 1, quality: 0, pace: 1 }, { scale: 0.21, spp: 1, quality: 0, pace: 1 },
  { scale: 0.27, spp: 1, quality: 0, pace: 1 }, { scale: 0.35, spp: 1, quality: 0, pace: 1 },
  { scale: 0.45, spp: 1, quality: 0, pace: 1 }, { scale: 0.6, spp: 1, quality: 0, pace: 1 },
  { scale: 0.8, spp: 1, quality: 0, pace: 1 }, { scale: 1, spp: 1, quality: 0, pace: 1 },
];
const START = 3;
const REFINE_TO = 256;
/** For a piece lit by photons: steps before the slow picture starts, samples before it is shown, steps in all. */
const SETTLE = 16, CLEAN = 14, DEVELOP_TO = 400;
const poster = (p: Piece | null) => (p?.meta as { poster?: { frame?: number; seed?: number } } | undefined)?.poster;

export class Player {
  readonly canvas = document.createElement('canvas');
  store = new ParamStore([]);
  piece: Piece | null = null;
  seed = 0;
  playing = true;
  /** Zoom, and the offset of the view centre in stage pixels at zoom 1 (y up). */
  view = { z: 1, x: 0, y: 0 };
  stage: [number, number] = [1, 1];
  crop: [number, number] = [1, 1];
  /** Size of the picture relative to the stage, before any zoom by the visitor. */
  scale = 1;
  end = Infinity;
  strata = 1;
  fine = false;
  /**
   * For a piece that is lit by its own photons: the step its growth ends at, after
   * which the simulation only adds light. Holding such a piece stops the growth
   * (`uPace` 0) and not the light, so a lamp moved while it is held still answers.
   */
  develop = 0;
  /** Skip that growth: for a visitor who asked for less motion. */
  grownAtOnce = false;

  private r = new Renderer(this.canvas);
  private chain = new PassChain(this.r.gl);
  private bloom = new Bloom(this.r.gl, this.r.quadVao);
  private clock = new Clock(60);
  private ladder = LADDER;
  private level = START;
  private ceiling = LADDER.length - 1;
  /** Frames on time before a rung that failed is tried again; doubles each time it fails. */
  private patience = 300;
  /** Milliseconds since loading: the first frames are the compiler's, not the piece's. */
  private age = 0;
  private slow = 0;
  private fast = 0;
  private carry = 0;
  private lastSig = '';
  private bloomKey = '';
  private step = 0;
  /** Steps taken while playing: how far a piece that develops has grown. */
  private grown = 0;
  /** Chain steps since the picture last changed for any reason but more light. */
  private fresh = 0;
  private framing = '';

  constructor() {
    this.r.setResolve(resolveShader);
    this.bloom.setShader(bloomShader);
  }

  get frame() { return this.clock.frame; }
  get stateful() { return this.chain.length > 0; }
  get finished() { return this.develop ? this.grown >= this.develop : this.step >= this.end; }

  /** Let the driver compile off-thread where it can; the real link then hits its cache. */
  private async warmUp(piece: Piece, alive: () => boolean): Promise<void> {
    const gl = this.r.gl;
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    if (!ext) return;
    const make = (vs: string, fs: string) => {
      const p = gl.createProgram()!;
      for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
        const sh = gl.createShader(t)!;
        gl.shaderSource(sh, s); gl.compileShader(sh); gl.attachShader(p, sh); gl.deleteShader(sh);
      }
      gl.linkProgram(p);
      return p;
    };
    const mods: [ShaderModule, boolean][] = [[piece.shader, false],
      ...piece.passes.map((p) => [p.shader, p.kind === 'points'] as [ShaderModule, boolean])];
    const programs = mods.map(([m, pts]) => (pts ? make(m.code, POINT_FRAGMENT) : make(VERT, m.code)));
    programs.push(...piece.meshes.map((m) => make(m.vert.code, m.frag.code)));
    while (alive() && programs.some((p) => !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
      await new Promise((f) => setTimeout(f, 30));
    }
    programs.forEach((p) => gl.deleteProgram(p));
  }

  async load(piece: Piece, alive: () => boolean): Promise<boolean> {
    const refusal = whyRefused({ passes: piece.passes, meshes: piece.meshes, precision: piece.meta.precision },
      deviceCaps(this.r.gl, this.r.format));
    if (refusal) throw new Error(refusal);
    await this.warmUp(piece, alive);
    if (!alive()) return false;
    this.r.setShader(piece.shader);
    this.r.meshes.setMeshes(piece.meshes);
    this.chain.setPasses(piece.passes, piece.meta.lockstep === true);
    this.store = new ParamStore(piece.params);
    const cfg = bloomSetup(piece.meta.display);
    this.bloom.size = cfg.size;
    this.bloom.iterations = cfg.iterations;
    this.piece = piece;
    this.seed = poster(piece)?.seed ?? 0;
    this.ladder = this.chain.solid ? VOLUME_LADDER : this.chain.parts > 1 ? SIM_LADDER : LADDER;
    this.level = START; this.ceiling = this.ladder.length - 1;
    this.patience = 300; this.age = 0; this.slow = 0; this.fast = 0;
    this.view = { z: 1, x: 0, y: 0 };
    this.restart();
    return true;
  }

  restart(): void {
    this.step = 0;
    this.grown = 0;
    this.fresh = 0;
    this.carry = 0;
    this.lastSig = '';
    if (!this.stateful) { this.clock.seek(poster(this.piece)?.frame ?? 0); return; }
    this.clock.seek(0);
    this.chain.resize(...this.stage);
    this.chain.reset();
    this.chain.seed(this.sim(), this.feed);
  }

  private sim() {
    return { time: this.step / 60, frame: this.step, seed: this.seed, quality: 1,
      mouse: [0, 0, 0, 0] as [number, number, number, number] };
  }

  private feed = (u: import('../visualization/gl/program.ts').Uniforms) => {
    this.store.apply(u);
    if (this.develop && !this.playing) u.float('uPace', 0);
    if (this.develop && this.grownAtOnce) u.float('uLife', 0);
  };

  private ready(): void {
    if (this.chain.resize(...this.stage) || this.chain.needsInit) this.restart();
  }

  /** Whole steps. */
  advance(n: number): void {
    if (this.stateful) {
      this.ready();
      n = Math.min(n, this.end - this.step);
      for (let i = 0; i < n; i++) { this.chain.step(this.sim(), this.feed); this.step++; this.grown++; }
    }
    if (n > 0) this.clock.advance(n);
  }

  /**
   * The time that passed, as work. A stateless piece simply jumps to its new
   * frame. A simulation is never asked for more than one 60 Hz frame's worth:
   * making up for a late frame is what makes the next one later still.
   */
  private run(ms: number): void {
    if (!this.stateful) {
      this.carry += Math.min(ms, 100) * 0.06;
      const n = Math.floor(this.carry);
      this.carry -= n;
      this.advance(n);
      return;
    }
    this.ready();
    const parts = this.chain.parts;
    // A volume steps 30 times a second, or once a frame where frames come slower than
    // 45: at 40 it would otherwise skip one in four, which shows more than the speed does.
    if (this.chain.solid) {
      this.carry += ms * 0.03;
      if (this.carry < 0.66) return;
      this.carry = 1;
    } else this.carry += Math.min(ms, 17.5) * 0.06 * parts * this.ladder[this.level].pace * (this.develop && this.level < 2 ? 0.5 : 1);
    // In pairs where a step divides: the pieces that do split their axes, one
    // substep each, and a picture is only taken between whole pairs.
    let n = parts > 1 ? 2 * Math.floor(this.carry / 2) : Math.floor(this.carry);
    this.carry -= n;
    while (n > 0 && (this.develop || !this.finished)) {
      const before = this.chain.partial;
      const done = this.chain.step(this.sim(), this.feed, n);
      n -= parts > 1 ? (done ? parts : this.chain.partial) - before : 1;
      if (done) { this.step++; if (this.playing) this.grown++; this.clock.advance(1); }
    }
  }

  load_(v: Snapshot): void { this.store.reset(); this.store.load(v); }

  /** Climb when frames are on time, drop when they are late, remember where it broke. */
  private govern(ms: number): void {
    this.age += ms;
    if (this.age < 600) return;
    const [late, early] = this.chain.solid ? [40, 29] : [27, 19];
    if (ms > late) { this.slow++; this.fast = 0; } else if (ms < early) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    if (this.slow > (ms > 80 ? 2 : 8) && this.level > 0) {
      this.ceiling = Math.max(0, this.level - 1); this.level = ms > 80 ? Math.max(0, this.level - 2) : this.level - 1;
      this.slow = 0; this.fast = 0; this.patience = Math.min(this.patience * 2, 1e5);
    } else if (this.fast > 40 && this.level < this.ceiling) { this.level++; this.fast = 0; this.slow = 0; }
    else if (this.fast > this.patience && this.ceiling < this.ladder.length - 1) this.ceiling++;
  }

  draw(ms: number, busy: boolean): void {
    if (!this.piece) return;
    const moving = this.playing && !this.finished;
    // Grown or held, a piece lit by photons still collects them, and one picture
    // gathers samples across those steps. It is shown once it is cleaner than the
    // moving one it replaces, so nothing on screen turns to grain in between.
    const developing = this.develop > 0 && !moving;
    const framing = [this.store.revision, this.crop, this.stage, this.scale, Object.values(this.view)].join();
    if (framing !== this.framing) { this.framing = framing; this.fresh = 0; }
    if (moving) {
      this.fresh = 0;
      this.govern(ms);
      this.run(ms);
    } else if (developing) {
      if (busy) { this.govern(ms); this.fresh = 0; }
      if (this.fresh < DEVELOP_TO) { this.run(ms); this.fresh++; }
    } else if (this.stateful && this.chain.needsInit) this.restart();

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const still = !moving && !busy && (!developing || this.fresh > SETTLE), rung = this.ladder[this.level];
    const s = dpr * (still ? 1 : rung.scale);
    const w = Math.max(2, Math.round(this.crop[0] * s)), h = Math.max(2, Math.round(this.crop[1] * s));
    const { x, y } = this.view, z = this.view.z * this.scale;
    const W = Math.round(this.stage[0] * s * z), H = Math.round(this.stage[1] * s * z);
    const even = (v: number) => 2 * Math.round(v / 2);

    const p: RenderParams = defaultParams(w, h);
    p.fullRes = [W, H];
    p.tileOrigin = [even(W / 2 + x * s * z - w / 2), even(H / 2 + y * s * z - h / 2)];
    p.time = this.clock.time; p.frame = this.clock.frame; p.seed = this.seed; p.quality = still || this.fine ? 1 : this.develop ? 0 : rung.quality;
    p.spp = this.strata * (still ? 1 : rung.spp);

    const sig = [w, h, W, p.tileOrigin, still && developing ? '' : p.frame, this.chain.partial, this.seed, this.store.revision, p.spp, p.quality].join();
    if (sig !== this.lastSig) { this.r.reset(); this.lastSig = sig; }
    else if (this.r.samples >= (this.chain.solid ? 32 : REFINE_TO)) return;
    // What the picture reads of a volume, if the state, the lamp or a knob has moved since.
    this.chain.settle(p, this.store.revision, this.feed);

    const apply = (u: import('../visualization/gl/program.ts').Uniforms) => {
      this.store.apply(u);
      this.chain.bind(u, this.piece!.shader.buffers, 1);
    };
    this.r.displayExposure = (this.store.get('uDisplayExposure') as number) ?? 0;
    this.r.displayTonemap = (this.store.get('uDisplayTonemap') as number) ?? 1;
    this.r.bloomStrength = (this.store.get('uBloomStrength') as number) ?? 0;
    this.r.outputRes = [W, H];
    this.r.bloomTex = null;
    this.r.accumulate(p, apply);
    if (still && developing && this.r.samples < CLEAN && this.canvas.width > 2) return;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (this.r.bloomStrength > 0) {
      this.bloom.resize(...this.stage);
      // The halo is the whole picture drawn again, small. At one sample it is still
      // blurred over thousands of them; at four it cost more than a coarse picture.
      this.bloom.spp = still ? 4 : rung.scale < 1 ? 1 : 2;
      const key = [this.piece.id, still && developing ? -1 - (this.r.samples >> 5) : p.frame, this.chain.partial, this.seed, this.store.revision, this.stage, p.quality, this.bloom.spp].join();
      if (key !== this.bloomKey) {
        this.bloomKey = key;
        this.bloom.build((bw, bh, fbo, spp) => this.r.drawFrameInto(fbo, bw, bh, p, spp, apply),
          (this.store.get('uBloomThreshold') as number) ?? 1);
      }
      this.r.bloomTex = this.bloom.texture;
    }
    this.r.present(w, h, p.tileOrigin);
  }
}
