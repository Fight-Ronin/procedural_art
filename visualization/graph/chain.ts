import { PingPong, Single } from '../gl/fbo.ts';
import { createPointProgram, createProgram, Uniforms, type ShaderModule } from '../gl/program.ts';
import { VolumeChain, type VolumePass } from '../gl/volume.ts';
import type { BufferBinding } from '../params/schema.ts';

export interface PassSpec {
  id: string;
  shader: ShaderModule & { buffers: BufferBinding[]; kind?: string };
  /**
   * 'buffer' gathers — a fullscreen triangle, one evaluation per texel.
   * 'points' scatters — `count` point primitives, additively blended, each one
   * deciding for itself where it lands. See EPILOGUE_POINT in preamble.ts.
   * 'volume' steps a three-dimensional grid; the chain hands it to gl/volume.ts.
   */
  kind?: 'buffer' | 'points' | 'volume';
  /** Points drawn per step. Ignored by a buffer pass. */
  count?: number;
  /**
   * Simulation grid size in texels along the SHORT side. Absolute, not a
   * fraction of the display: the pattern scale is set by the grid, so tying it
   * to the window would mean resizing the window changes the artwork. The long
   * side follows the aspect ratio, since aspect genuinely is composition.
   */
  size: number;
  /** Simulation steps per displayed frame. */
  substeps: number;
  /** Drawn only on seeding (see PassConfig.static in piece.ts). */
  static?: boolean;
  /** Drawn for the picture instead of on a step (see PassConfig.view in piece.ts). */
  view?: boolean;
  volume?: VolumePass;
}

interface LivePass extends PassSpec {
  program: WebGLProgram;
  uniforms: Uniforms;
  target: PingPong | Single;
}

interface ViewPass extends LivePass {
  inputs: Inputs;
  /** The inputs it was last drawn from, and how many times it has been drawn. */
  drawn: string;
  version: number;
}

/** Writes down the parameters a program reads, instead of setting them. */
class Inputs extends Uniforms {
  seen = '';
  private note(name: string, ...v: number[]) { if (this.has(name)) this.seen += `${name} ${v} `; }
  override int(name: string, v: number) { this.note(name, v); }
  override float(name: string, v: number) { this.note(name, v); }
  override vec2(name: string, ...v: [number, number]) { this.note(name, ...v); }
  override vec3(name: string, ...v: [number, number, number]) { this.note(name, ...v); }
  override vec4(name: string, ...v: [number, number, number, number]) { this.note(name, ...v); }
}

export interface StepParams {
  time: number;
  frame: number;
  seed: number;
  quality: number;
  mouse: [number, number, number, number];
}

/**
 * The stateful half of the renderer: simulation passes, each with its own float
 * target, run in declared order before the image pass.
 *
 *   - a pass reading ITSELF sees its previous step
 *   - a pass reading an EARLIER pass sees that pass's current step
 *   - a `view` pass holds no state: settle() redraws it when its inputs change,
 *     from its seed and through all its substeps if it has any
 *
 * A target has its own absolute size, because the grid sets the scale of the
 * pattern: a larger one is a different picture, not a sharper one.
 */
export class PassChain {
  private gl: WebGL2RenderingContext;
  private passes: LivePass[] = [];
  private views: ViewPass[] = [];
  private volume: VolumeChain;
  private volumeIds: string[] = [];
  private pendingInit = true;
  /** See PieceMeta.lockstep. */
  private lockstep = false;
  /** Substeps of the current step already taken, when step() was given a budget. */
  private at = 0;
  /** Sizes as meta.json declared them, so an override can be undone. */
  private declared = new Map<string, number>();

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.volume = new VolumeChain(gl);
  }

  /** True for a piece whose simulation is a volume (gl/volume.ts). */
  get solid(): boolean {
    return this.volume.active;
  }

  get ids(): string[] {
    return [...this.volumeIds, ...this.passes.map((p) => p.id), ...this.views.map((p) => p.id)];
  }

  get length(): number {
    return this.volumeIds.length + this.passes.length;
  }

  /** True when the chain holds simulation state that advances with time. */
  get stateful(): boolean {
    return this.length > 0;
  }

  setPasses(specs: PassSpec[], lockstep = false): void {
    this.dispose();
    // buildPiece lets a piece be one kind or the other, so these never interleave.
    const solid = specs.filter((s) => s.kind === 'volume');
    specs = specs.filter((s) => s.kind !== 'volume');
    this.volume.setPasses(solid);
    this.volumeIds = solid.map((s) => s.id);
    this.lockstep = lockstep;
    this.at = 0;
    this.declared = new Map(specs.map((spec) => [spec.id, spec.size]));
    const live = specs.map((spec): LivePass => {
      const points = spec.kind === 'points';
      const program = points
        ? createPointProgram(this.gl, spec.shader)
        : createProgram(this.gl, spec.shader);
      return {
        ...spec,
        program,
        uniforms: new Uniforms(this.gl, program),
        // A scatter pass is rebuilt from scratch every step, so it has no
        // previous state to read and needs only one target. See Single.
        target: points || (spec.view && spec.substeps <= 1) ? new Single(this.gl) : new PingPong(this.gl),
      };
    });
    this.passes = live.filter((p) => !p.view);
    this.views = live.filter((p) => p.view)
      .map((p) => ({ ...p, inputs: new Inputs(this.gl, p.program), drawn: '', version: 0 }));
    this.pendingInit = true;
  }

  /** Returns true if any target was reallocated, which voids the simulation. */
  resize(displayW: number, displayH: number): boolean {
    let changed = false;
    const short = Math.max(1, Math.min(displayW, displayH));
    for (const p of this.passes) {
      const w = Math.max(1, Math.round((p.size * displayW) / short));
      const h = Math.max(1, Math.round((p.size * displayH) / short));
      if (p.target.resize(w, h)) changed = true;
    }
    if (changed) this.pendingInit = true;
    return changed;
  }

  /**
   * Run one pass on a different grid, or restore its declared size with null. For
   * probes only: the grid is part of the piece, but its invariants hold at every size
   * and are cheaper to check on a small one. Takes effect at the next resize(), and
   * voids the state.
   */
  setSize(id: string, size: number | null): void {
    // The passes of a volume share one grid, so any of them stands for it.
    if (this.volumeIds.includes(id)) {
      this.volume.setGrid(size);
      this.pendingInit = true;
      return;
    }
    const pass = this.find(id);
    if (!pass) throw new Error(`no pass "${id}" (have: ${this.ids.join(', ')})`);
    pass.size = size ?? this.declared.get(id) ?? pass.size;
    pass.target.dispose();
    this.pendingInit = true;
  }

  /**
   * The raw float state of a pass, row-major from the BOTTOM row (GL order),
   * four channels per texel. What the probes read instead of a picture of it.
   */
  readState(id: string): { width: number; height: number; data: Float32Array } {
    if (this.volume.has(id)) return this.volume.read(id);
    const pass = this.find(id);
    if (!pass) throw new Error(`no pass "${id}" (have: ${this.ids.join(', ')})`);
    const { gl } = this;
    const { width, height } = pass.target;
    const data = new Float32Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pass.target.read.fbo);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, data);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { width, height, data };
  }

  /** Seed the state on the next step. */
  reset(): void {
    this.pendingInit = true;
  }

  get needsInit(): boolean {
    return this.pendingInit;
  }

  /**
   * Run only the seeding step, leaving the state at its initial condition.
   *
   * Separate from step() so that "frame 0" can mean zero update steps. Folding
   * the seed into the first step would make frame 0 already one step old, and
   * then a sequence and a standalone render of the same frame would disagree
   * about what N steps means.
   */
  seed(p: StepParams, applyParams?: (u: Uniforms) => void): void {
    if (this.volume.active) this.volume.seed(p, applyParams);
    for (const pass of this.passes) this.draw(pass, p, applyParams, 0, 1);
    this.pendingInit = false;
    this.at = 0;
  }

  /**
   * Draw what the picture reads and the next step does not. A no-op for a chain
   * without such passes, and when nothing they depend on has changed: `key` is
   * the parameters' revision. `p.frame` is the frame about to be drawn.
   */
  settle(p: Pick<StepParams, 'time' | 'frame' | 'seed' | 'quality'>, key: string | number, applyParams?: (u: Uniforms) => void): void {
    this.volume.settle(p, String(key), applyParams);
    for (const v of this.views) {
      const { inputs } = v;
      inputs.seen = '';
      applyParams?.(inputs);
      const reads = v.shader.buffers.filter((b) => b.pass !== v.id)
        .map((b) => this.views.find((o) => o.id === b.pass)?.version ?? `at ${p.frame}`);
      const want = [inputs.seen, p.seed, inputs.has('uTime') ? p.time : '', ...reads].join('|');
      // Square whatever the frame: a map of something, not a picture of it.
      if (!v.target.resize(v.size, v.size) && want === v.drawn) continue;
      const at = { ...p, quality: 1, mouse: [0, 0, 0, 0] as StepParams['mouse'] };
      if (v.target instanceof PingPong) {
        this.draw(v, at, applyParams, 0, 1);
        for (let s = 0; s < v.substeps; s++) this.draw(v, at, applyParams, s, 0);
        v.target.trim();
      } else this.draw(v, at, applyParams, 0, 0);
      v.drawn = want;
      v.version++;
    }
  }

  /** Substeps in one step when they can be taken in parts, else 1. */
  get parts(): number {
    return this.lockstep ? Math.max(1, this.passes[0]?.substeps ?? 1) : 1;
  }

  /** How far into the current step a budgeted step() has got. */
  get partial(): number {
    return this.at;
  }

  /**
   * Advance every pass by its substeps (preceded by an init step if pending).
   *
   * `budget` lets a live page spread one step of a lockstep chain over several
   * displayed frames: at most that many substeps are taken, and the call returns
   * false until the step is complete. Call it again with the SAME `p`. The
   * substeps are the ones an undivided step takes, in the same order, so the
   * state at the end of the step is the same bits.
   */
  step(p: StepParams, applyParams?: (u: Uniforms) => void, budget = Infinity): boolean {
    if (this.length === 0) return true;
    const init = this.pendingInit;
    if (this.volume.active) {
      if (init) this.volume.seed(p, applyParams);
      this.volume.step(p, applyParams);
    }
    if (this.lockstep) {
      // One substep of every pass, then the next. buildPiece has already
      // refused a lockstep chain whose passes disagree on the count.
      if (init) {
        for (const pass of this.passes) this.draw(pass, p, applyParams, 0, 1);
        this.at = 0;
      }
      this.pendingInit = false;
      const n = this.parts, stop = Math.min(n, this.at + budget);
      for (; this.at < stop; this.at++) {
        for (const pass of this.passes) this.draw(pass, p, applyParams, this.at, 0);
      }
      if (this.at < n) return false;
      this.at = 0;
      return true;
    }
    for (const pass of this.passes) {
      if (init) this.draw(pass, p, applyParams, 0, 1);
      if (pass.static) continue;
      for (let s = 0; s < Math.max(1, pass.substeps); s++) {
        this.draw(pass, p, applyParams, s, 0);
      }
    }
    this.pendingInit = false;
    return true;
  }

  private find(id: string): LivePass | undefined {
    return this.passes.find((p) => p.id === id) ?? this.views.find((p) => p.id === id);
  }

  private draw(
    pass: LivePass,
    p: StepParams,
    applyParams: ((u: Uniforms) => void) | undefined,
    substep: number,
    init: number,
  ): void {
    const { gl } = this;
    const w = pass.target.width;
    const h = pass.target.height;

    gl.bindFramebuffer(gl.FRAMEBUFFER, pass.target.write.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(pass.program);

    const u = pass.uniforms;
    // A buffer pass's "full resolution" is its own target, so artCoord(),
    // pxSize() and paUv() all mean what they say inside a simulation.
    u.vec2('uFullRes', w, h);
    u.vec2('uTileOrigin', 0, 0);
    u.float('uTime', p.time);
    u.int('uFrame', p.frame);
    u.int('uSeed', p.seed);
    u.int('uQuality', p.quality);
    u.int('uSpp', 1);
    u.int('uSampleBase', 0);
    u.int('uAccumEnable', 0);
    u.int('uInit', init);
    u.int('uSubstep', substep);
    u.int('uSubsteps', Math.max(1, pass.substeps));
    u.int('uPointCount', pass.kind === 'points' ? Math.max(0, pass.count ?? 0) : 0);
    u.vec4('uMouse', p.mouse[0], p.mouse[1], p.mouse[2], p.mouse[3]);
    this.bind(u, pass.shader.buffers, 1, pass.id);
    if (applyParams) applyParams(u);

    if (pass.kind === 'points') {
      // Cleared first, because the deposit is what this step's points put
      // there and nothing else. Persistence across steps is a downstream
      // buffer pass's job, where it is visible in the chain rather than an
      // implicit property of a target nobody clears.
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // ONE, ONE on all four channels: points that land on the same texel sum.
      // Deterministic despite the float addition, because GL blends primitives
      // in submission order and the submission order is gl_VertexID — which is
      // what lets a scatter pass keep the repo's bit-identity guarantees.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArrays(gl.POINTS, 0, Math.max(0, pass.count ?? 0));
      gl.disable(gl.BLEND);
    } else {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    pass.target.swap();
  }

  /**
   * Bind each declared buffer sampler to its pass's current texture, starting
   * at `unit`. Returns the next free unit.
   *
   * `selfId` is the pass doing the reading, if any: reading yourself has to
   * mean the previous step, which is what `read` holds while `write` is bound
   * as the target.
   */
  bind(u: Uniforms, bindings: BufferBinding[], unit: number, selfId?: string): number {
    const { gl } = this;
    let next = unit;
    for (const b of bindings) {
      if (this.volume.has(b.pass)) { this.volume.bind(u, b.name, b.pass, next++); continue; }
      const pass = this.find(b.pass);
      if (!pass) continue;
      gl.activeTexture(gl.TEXTURE0 + next);
      gl.bindTexture(gl.TEXTURE_2D, pass.target.read.tex);
      u.int(b.name, next);
      next++;
      void selfId; // read/write split already gives the right frame either way
    }
    gl.activeTexture(gl.TEXTURE0);
    return next;
  }

  dispose(): void {
    this.volume.dispose();
    this.volumeIds = [];
    for (const p of [...this.passes, ...this.views]) {
      this.gl.deleteProgram(p.program);
      p.target.dispose();
    }
    this.passes = [];
    this.views = [];
  }
}
