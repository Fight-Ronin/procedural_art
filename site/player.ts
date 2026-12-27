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

/** Resolution and samples together: one ladder, climbed while frames are on time. */
const LADDER = [
  { scale: 0.25, spp: 1 }, { scale: 0.35, spp: 1 }, { scale: 0.5, spp: 1 }, { scale: 0.7, spp: 1 },
  { scale: 1, spp: 1 }, { scale: 1, spp: 2 }, { scale: 1, spp: 4 },
];
const REFINE_TO = 256;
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

  private r = new Renderer(this.canvas);
  private chain = new PassChain(this.r.gl);
  private bloom = new Bloom(this.r.gl, this.r.quadVao);
  private clock = new Clock(60);
  private level = 3;
  private ceiling = LADDER.length - 1;
  private slow = 0;
  private fast = 0;
  private carry = 0;
  private lastSig = '';
  private bloomKey = '';
  private step = 0;

  constructor() {
    this.r.setResolve(resolveShader);
    this.bloom.setShader(bloomShader);
    this.bloom.spp = 4;
  }

  get frame() { return this.clock.frame; }
  get stateful() { return this.chain.length > 0; }
  get finished() { return this.step >= this.end; }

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
    while (alive() && programs.some((p) => !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) {
      await new Promise((f) => setTimeout(f, 30));
    }
    programs.forEach((p) => gl.deleteProgram(p));
  }

  async load(piece: Piece, alive: () => boolean): Promise<boolean> {
    const refusal = whyRefused({ passes: piece.passes, precision: piece.meta.precision },
      deviceCaps(this.r.gl, this.r.format));
    if (refusal) throw new Error(refusal);
    await this.warmUp(piece, alive);
    if (!alive()) return false;
    this.r.setShader(piece.shader);
    this.chain.setPasses(piece.passes, piece.meta.lockstep === true);
    this.store = new ParamStore(piece.params);
    const cfg = bloomSetup(piece.meta.display);
    this.bloom.size = cfg.size;
    this.bloom.iterations = cfg.iterations;
    this.piece = piece;
    this.seed = poster(piece)?.seed ?? 0;
    this.level = 3; this.ceiling = LADDER.length - 1;
    this.view = { z: 1, x: 0, y: 0 };
    this.restart();
    return true;
  }

  restart(): void {
    this.step = 0;
    this.carry = 0;
    this.lastSig = '';
    if (!this.stateful) { this.clock.seek(poster(this.piece)?.frame ?? 0); return; }
    this.clock.seek(0);
    this.chain.resize(...this.stage);
    this.chain.reset();
    this.chain.seed(this.sim(), (u) => this.store.apply(u));
  }

  private sim() {
    return { time: this.step / 60, frame: this.step, seed: this.seed, quality: 1,
      mouse: [0, 0, 0, 0] as [number, number, number, number] };
  }

  advance(n: number): void {
    if (this.stateful) {
      if (this.chain.resize(...this.stage) || this.chain.needsInit) this.restart();
      n = Math.min(n, 3, this.end - this.step);
      for (let i = 0; i < n; i++) { this.chain.step(this.sim(), (u) => this.store.apply(u)); this.step++; }
    }
    if (n > 0) this.clock.advance(n);
  }

  load_(v: Snapshot): void { this.store.reset(); this.store.load(v); }

  /** Climb when frames are on time, drop when they are late, remember where it broke. */
  private govern(ms: number): void {
    if (ms > 27) { this.slow++; this.fast = 0; } else if (ms < 19) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    if (this.slow > (ms > 80 ? 2 : 8) && this.level > 0) {
      this.ceiling = Math.max(0, this.level - 1); this.level = ms > 80 ? Math.max(0, this.level - 2) : this.level - 1;
      this.slow = 0; this.fast = 0;
    } else if (this.fast > 40 && this.level < this.ceiling) { this.level++; this.fast = 0; this.slow = 0; }
  }

  draw(ms: number, busy: boolean): void {
    if (!this.piece) return;
    const moving = this.playing && !this.finished;
    if (moving) {
      this.govern(ms);
      this.carry += Math.min(ms, 100) * 0.06;
      const n = Math.floor(this.carry);
      this.carry -= n;
      this.advance(n);
    } else if (this.stateful && this.chain.needsInit) this.restart();

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const still = !moving && !busy;
    const s = dpr * (still ? 1 : LADDER[this.level].scale);
    const w = Math.max(2, Math.round(this.crop[0] * s)), h = Math.max(2, Math.round(this.crop[1] * s));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const { x, y } = this.view, z = this.view.z * this.scale;
    const W = Math.round(this.stage[0] * s * z), H = Math.round(this.stage[1] * s * z);
    const even = (v: number) => 2 * Math.round(v / 2);

    const p: RenderParams = defaultParams(w, h);
    p.fullRes = [W, H];
    p.tileOrigin = [even(W / 2 + x * s * z - w / 2), even(H / 2 + y * s * z - h / 2)];
    p.time = this.clock.time; p.frame = this.clock.frame; p.seed = this.seed; p.quality = 1;
    p.spp = this.strata * (still ? 1 : LADDER[this.level].spp);

    const sig = [w, h, W, p.tileOrigin, p.frame, this.seed, this.store.revision, p.spp].join();
    if (sig !== this.lastSig) { this.r.reset(); this.lastSig = sig; }
    else if (this.r.samples >= REFINE_TO) return;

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
    if (this.r.bloomStrength > 0) {
      this.bloom.resize(...this.stage);
      const key = [this.piece.id, p.frame, this.seed, this.store.revision, this.stage].join();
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
