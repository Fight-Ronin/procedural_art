import { createProgram, Uniforms, type ShaderModule } from './program.ts';
import type { BufferBinding } from '../params/schema.ts';
import { VOLUME_HEAD } from '../build/preamble.ts';

/**
 * Volume passes: a simulation on a three-dimensional grid.
 *
 * WebGL2 can sample a 3D texture but only draw into one slice of it at a time,
 * and a pass that changes framebuffer a hundred times costs more than its
 * arithmetic. So a field lives in one of two places:
 *
 *   atlas   a 2D texture with one tile per z slice, each tile inside a border
 *           of one wrapped texel. A step writes the whole grid in one draw, and
 *           the hardware still filters x and y. For anything the solver updates.
 *   solid   a real 3D texture, written slice by slice. One fetch per trilinear
 *           read, so it is what the picture marches through.
 *
 * The passes and fields are the piece's (meta.json); the one operation built in
 * is the Poisson solve that makes a velocity field divergence-free, because it
 * is a recursion over grids and not a shader.
 */
export type VolumeFormat = 'rgba16f' | 'r16f' | 'rg16f' | 'r32f' | 'r8';
type Grid = [number, number, number];

export interface VolumeFieldConfig {
  format: VolumeFormat;
  solid?: boolean;
  /** Cells per cell of the volume's grid along each axis; 1 when left out. */
  scale?: number;
  /** A grid of its own, for a field that is not a view of the simulation. */
  grid?: Grid;
}
export interface VolumeConfig {
  grid: Grid;
  fields: Record<string, VolumeFieldConfig>;
}
export interface VolumePass {
  config: VolumeConfig;
  into: string[];
  /** Fields whose average over the grid this pass reads through paMean(). */
  mean: string[];
  /** After the draw, treat the one output as a right-hand side and solve for it. */
  solve: boolean;
  /** Needed by the picture and not by the next step, so drawn once per picture. */
  view: boolean;
}
export interface VolumePassSpec {
  id: string;
  shader: ShaderModule & { buffers: BufferBinding[] };
  substeps: number;
  static?: boolean;
  volume?: VolumePass;
}
export interface VolumeStep { time: number; frame: number; seed: number; quality: number }

interface Atlas { n: Grid; cols: number; w: number; h: number }
interface Field { name: string; config: VolumeFieldConfig; at: Atlas; tex: WebGLTexture; other: WebGLTexture | null }
interface Live extends VolumePassSpec { volume: VolumePass; program: WebGLProgram; uniforms: Uniforms }

/** Texture formats these passes render into and filter; checked by gl/capability.ts. */
export function volumeGap(gl: WebGL2RenderingContext): string | null {
  if (!gl.getExtension('EXT_color_buffer_float')) return 'EXT_color_buffer_float';
  if (!gl.getExtension('OES_texture_float_linear')) return 'OES_texture_float_linear';
  if ((gl.getParameter(gl.MAX_DRAW_BUFFERS) as number) < 7) return 'seven outputs in one pass';
  return null;
}

function atlasOf(n: Grid): Atlas {
  const cols = Math.ceil(Math.sqrt((n[2] * (n[1] + 2)) / (n[0] + 2)));
  return { n, cols, w: cols * (n[0] + 2), h: Math.ceil(n[2] / cols) * (n[1] + 2) };
}

export class VolumeChain {
  private gl: WebGL2RenderingContext;
  private passes: Live[] = [];
  private fields = new Map<string, Field>();
  private config: VolumeConfig | null = null;
  private grid: Grid | null = null;
  private poisson: Poisson | null = null;
  private framebuffers = new Map<string, WebGLFramebuffer>();
  private names = new WeakMap<WebGLTexture, number>();
  private count = 0;
  /** What the view passes were last drawn for. */
  private shown = '';
  /** Steps since anything waited for the GPU. */
  private queued = 0;

  constructor(gl: WebGL2RenderingContext) { this.gl = gl; }

  get active(): boolean { return this.passes.length > 0; }
  has(name: string): boolean { return this.fields.has(name); }

  setPasses(specs: VolumePassSpec[]): void {
    this.dispose();
    this.config = specs[0]?.volume?.config ?? null;
    this.grid = this.config?.grid ?? null;
    this.passes = specs.map((s) => {
      const program = createProgram(this.gl, s.shader);
      return { ...s, volume: s.volume as VolumePass, program, uniforms: new Uniforms(this.gl, program) };
    });
  }

  /** Another grid of the same shape, or the declared one with null. For probes only (PassChain.setSize). */
  setGrid(short: number | null): void {
    const g = this.config?.grid;
    if (!g) return;
    this.grid = short === null ? g : (g.map((v) => Math.round((v * short) / g[0])) as Grid);
    this.free();
  }

  private allocate(): void {
    if (this.fields.size > 0 || !this.config || !this.grid) return;
    const { grid } = this;
    // A pass that reads what it writes needs the previous contents beside the new ones.
    const twice = new Set(this.passes.flatMap((p) =>
      p.volume.into.filter((f) => p.shader.buffers.some((b) => b.pass === f))));
    for (const [name, config] of Object.entries(this.config.fields)) {
      const n = config.grid ?? (grid.map((v) => Math.round(v * (config.scale ?? 1))) as Grid);
      const at = atlasOf(n);
      const mips = !config.solid && this.passes.some((p) => p.volume.mean.includes(name));
      const make = () => (config.solid ? this.solid(config.format, n) : this.flat(config.format, at.w, at.h, mips));
      this.fields.set(name, { name, config, at, tex: make(), other: twice.has(name) ? make() : null });
    }
    if (this.passes.some((p) => p.volume.solve)) this.poisson = new Poisson(this.gl, atlasOf(grid));
  }

  private flat(format: VolumeFormat, w: number, h: number, mips: boolean): WebGLTexture {
    return flat(this.gl, format, w, h, mips);
  }

  private solid(format: VolumeFormat, n: Grid): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    if (!t) throw new Error('createTexture failed');
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 1, internal(gl, format), n[0], n[1], n[2]);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_3D, null);
    return t;
  }

  private target(outs: WebGLTexture[], layer: number): WebGLFramebuffer {
    const { gl } = this;
    const key = `${outs.map((t) => {
      if (!this.names.has(t)) this.names.set(t, ++this.count);
      return this.names.get(t);
    }).join()}:${layer}`;
    let fbo = this.framebuffers.get(key);
    if (fbo) return fbo;
    fbo = gl.createFramebuffer() as WebGLFramebuffer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    outs.forEach((t, i) => {
      if (layer < 0) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, t, 0, layer);
    });
    gl.drawBuffers(outs.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`volume framebuffer incomplete: 0x${status.toString(16)}`);
    this.framebuffers.set(key, fbo);
    return fbo;
  }

  /** Empty every field, then draw the passes that define the start. */
  seed(p: VolumeStep, apply?: (u: Uniforms) => void): void {
    const { gl } = this;
    this.allocate();
    gl.clearColor(0, 0, 0, 0);
    for (const f of this.fields.values()) {
      for (const t of [f.tex, f.other]) {
        if (!t) continue;
        for (let z = f.config.solid ? 0 : -1; z < (f.config.solid ? f.at.n[2] : 0); z++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.target([t], z));
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.poisson?.clear();
    for (const pass of this.passes) if (pass.static) this.draw(pass, p, apply);
    this.shown = '';
  }

  step(p: VolumeStep, apply?: (u: Uniforms) => void): void {
    for (const pass of this.passes) if (!pass.static && !pass.volume.view) this.draw(pass, p, apply);
    this.shown = '';
    // Seeking to a late frame asks for hundreds of steps at once, each dozens of
    // draws. Queued without a pause they outrun the driver: SwiftShader stopped
    // answering at 160 steps. Reading one texel waits for what is there.
    const state = [...this.fields.values()].find((f) => !f.config.solid);
    if (++this.queued >= 8 && state) {
      const { gl } = this;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target([state.tex], -1));
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.queued = 0;
    }
  }

  /** Bring the view fields up to the state. `key` is whatever else they depend on. */
  settle(p: VolumeStep, key: string, apply?: (u: Uniforms) => void): void {
    const want = [key, p.frame, p.seed, p.quality].join();
    if (!this.active || this.fields.size === 0 || want === this.shown) return;
    for (const pass of this.passes) if (!pass.static && pass.volume.view) this.draw(pass, p, apply);
    this.shown = want;
    this.queued = 0;
  }

  /** Bind a field on `unit`. */
  bind(u: Uniforms, name: string, field: string, unit: number): void {
    const { gl } = this;
    const f = this.fields.get(field);
    if (!f) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(f.config.solid ? gl.TEXTURE_3D : gl.TEXTURE_2D, f.tex);
    u.int(name, unit);
  }

  private draw(pass: Live, p: VolumeStep, apply?: (u: Uniforms) => void): void {
    const { gl } = this;
    const u = pass.uniforms;
    const outs = pass.volume.into.map((n) => this.fields.get(n) as Field);
    const { at, config } = outs[0];
    for (const name of pass.volume.mean) {
      gl.bindTexture(gl.TEXTURE_2D, (this.fields.get(name) as Field).tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.useProgram(pass.program);
    u.float('uTime', p.time);
    u.int('uFrame', p.frame);
    u.int('uSeed', p.seed);
    u.int('uQuality', p.quality);
    u.int('uSubsteps', pass.substeps);
    u.vec3('uVol', at.n[0], at.n[1], at.n[2]);
    u.int('uVolCols', at.cols);
    if (apply) apply(u);
    for (let s = 0; s < pass.substeps; s++) {
      u.int('uSubstep', s);
      // Unit 0 is the accumulator's, by the convention the other passes follow.
      pass.shader.buffers.forEach((b, i) => this.bind(u, b.name, b.pass, i + 1));
      const write = outs.map((f) => f.other ?? f.tex);
      if (config.solid) {
        gl.viewport(0, 0, at.n[0], at.n[1]);
        for (let z = 0; z < at.n[2]; z++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.target(write, z));
          u.int('uVolLayer', z);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      } else {
        gl.viewport(0, 0, at.w, at.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.target(write, -1));
        u.int('uVolLayer', -1);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      for (const f of outs) if (f.other) [f.tex, f.other] = [f.other, f.tex];
    }
    if (pass.volume.solve) outs[0].tex = this.poisson!.solve(outs[0].tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** An atlas field as grid-ordered RGBA floats, x fastest, then y, then z. */
  read(name: string): { width: number; height: number; data: Float32Array } {
    const { gl } = this;
    const f = this.fields.get(name);
    if (!f || f.config.solid) throw new Error(`no readable volume field "${name}"`);
    const { n: [X, Y, Z], cols, w, h } = f.at;
    const raw = new Float32Array(w * h * 4), data = new Float32Array(X * Y * Z * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target([f.tex], -1));
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, raw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) {
      const from = ((Math.floor(z / cols) * (Y + 2) + 1 + y) * w + (z % cols) * (X + 2) + 1) * 4;
      data.set(raw.subarray(from, from + X * 4), (z * Y + y) * X * 4);
    }
    return { width: X, height: Y * Z, data };
  }

  private free(): void {
    const { gl } = this;
    for (const f of this.framebuffers.values()) gl.deleteFramebuffer(f);
    this.framebuffers.clear();
    for (const f of this.fields.values()) { gl.deleteTexture(f.tex); if (f.other) gl.deleteTexture(f.other); }
    this.fields.clear();
    this.poisson?.dispose();
    this.poisson = null;
  }

  dispose(): void {
    this.free();
    for (const p of this.passes) this.gl.deleteProgram(p.program);
    this.passes = [];
    this.config = null;
  }
}

function internal(gl: WebGL2RenderingContext, f: VolumeFormat): number {
  return { rgba16f: gl.RGBA16F, r16f: gl.R16F, rg16f: gl.RG16F, r32f: gl.R32F, r8: gl.R8 }[f];
}

function flat(gl: WebGL2RenderingContext, format: VolumeFormat, w: number, h: number, mips: boolean): WebGLTexture {
  const t = gl.createTexture();
  if (!t) throw new Error('createTexture failed');
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, internal(gl, format), w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

/**
 * laplacian(p) = d on the periodic grid, by one multigrid V-cycle a step.
 *
 * Weighted Jacobi (6/7, the optimum for the seven-point stencil), eight-cell
 * averages down and trilinear up. The previous step's pressure is the first
 * guess, which is why one cycle is enough: O(N) a step, where an FFT is
 * O(N log N) and cannot be written as a fragment shader worth having.
 */
class Poisson {
  private gl: WebGL2RenderingContext;
  private levels: { at: Atlas; p: WebGLTexture; next: WebGLTexture; d: WebGLTexture; r: WebGLTexture }[] = [];
  private programs: Record<string, { program: WebGLProgram; u: Uniforms }> = {};
  private fbos = new Map<WebGLTexture, WebGLFramebuffer>();

  constructor(gl: WebGL2RenderingContext, top: Atlas) {
    this.gl = gl;
    for (let at = top; ; at = atlasOf(at.n.map((v) => v >> 1) as Grid)) {
      const make = () => flat(gl, 'r32f', at.w, at.h, false);
      this.levels.push({ at, p: make(), next: make(), d: make(), r: make() });
      if (at.n.some((v) => v % 2 === 1) || at.n[0] <= 8) break;
    }
    const around = 'float around(sampler2D p, ivec3 c) { ivec2 e = ivec2(1, 0); return paCellOf(p, c + e.xyy).x + paCellOf(p, c - e.xyy).x + ' +
      'paCellOf(p, c + e.yxy).x + paCellOf(p, c - e.yxy).x + paCellOf(p, c + e.yyx).x + paCellOf(p, c - e.yyx).x; }';
    const make = (name: string, body: string) => {
      const code = `#version 300 es\nprecision highp float;\nprecision highp int;\n${VOLUME_HEAD}\n` +
        `uniform sampler2D uA, uB; uniform float uH2; uniform vec3 uFrom; uniform int uFromCols; out vec4 o;\n${around}\n` +
        `void main() { ivec3 c = paVoxel(); ${body} }`;
      const program = createProgram(gl, { code, map: [], entry: `<poisson ${name}>` });
      this.programs[name] = { program, u: new Uniforms(gl, program) };
    };
    make('smooth', 'o = vec4(mix(paCellOf(uA, c).x, (around(uA, c) - uH2 * paCellOf(uB, c).x) / 6.0, 0.857));');
    // The same sweep from zero, which needs no first guess to read.
    make('first', 'o = vec4(-uH2 * paCellOf(uB, c).x / 6.0 * 0.857);');
    make('residual', 'o = vec4(paCellOf(uB, c).x - (around(uA, c) - 6.0 * paCellOf(uA, c).x) / uH2);');
    make('down', 'o = vec4(paTrilinearOf(uA, vec3(c) * 2.0 + 0.5, uFrom, uFromCols).x);');
    make('up', 'o = vec4(paCellOf(uA, c).x + paTrilinearOf(uB, vec3(c) * 0.5 - 0.25, uFrom, uFromCols).x);');
  }

  private target(t: WebGLTexture): WebGLFramebuffer {
    const { gl } = this;
    let f = this.fbos.get(t);
    if (!f) {
      f = gl.createFramebuffer() as WebGLFramebuffer;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.fbos.set(t, f);
    }
    return f;
  }

  private run(name: string, l: number, out: WebGLTexture, a: WebGLTexture | null, b: WebGLTexture | null, from?: Atlas): void {
    const { gl } = this;
    const { program, u } = this.programs[name], { at } = this.levels[l];
    gl.useProgram(program);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target(out));
    gl.viewport(0, 0, at.w, at.h);
    [a, b].forEach((t, i) => {
      if (!t) return;
      gl.activeTexture(gl.TEXTURE1 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      u.int(i ? 'uB' : 'uA', 1 + i);
    });
    u.vec3('uVol', at.n[0], at.n[1], at.n[2]);
    u.int('uVolCols', at.cols);
    u.int('uVolLayer', -1);
    u.float('uH2', 4 ** l);
    if (from) { u.vec3('uFrom', from.n[0], from.n[1], from.n[2]); u.int('uFromCols', from.cols); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private smooth(l: number, times: number): void {
    const v = this.levels[l];
    for (let i = 0; i < times; i++) { this.run('smooth', l, v.next, v.p, v.d); [v.p, v.next] = [v.next, v.p]; }
  }

  private cycle(l: number): void {
    const v = this.levels[l], below = this.levels[l + 1];
    if (l > 0) this.run('first', l, v.p, null, v.d);
    if (!below) { this.smooth(l, 14); return; }
    this.smooth(l, l ? 1 : 2);
    this.run('residual', l, v.r, v.p, v.d);
    this.run('down', l + 1, below.d, v.r, null, v.at);
    this.cycle(l + 1);
    this.run('up', l, v.next, v.p, below.p, below.at);
    [v.p, v.next] = [v.next, v.p];
    this.smooth(l, 2);
  }

  /** Takes the right-hand side's texture and gives back the solution's in exchange. */
  solve(rhs: WebGLTexture): WebGLTexture {
    const top = this.levels[0];
    const spare = top.d;
    top.d = rhs;
    this.cycle(0);
    // The caller's field now shows the solution; its storage is copied, not shared,
    // so the next right-hand side does not overwrite the next first guess.
    const { gl } = this;
    // Both looked up first: making a target binds it for reading too.
    const from = this.target(top.p), to = this.target(spare);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(0, 0, top.at.w, top.at.h, 0, 0, top.at.w, top.at.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    return spare;
  }

  clear(): void {
    const { gl } = this;
    for (const v of this.levels) for (const t of [v.p, v.next, v.d, v.r]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.target(t));
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    const { gl } = this;
    for (const f of this.fbos.values()) gl.deleteFramebuffer(f);
    for (const v of this.levels) for (const t of [v.p, v.next, v.d, v.r]) gl.deleteTexture(t);
    for (const p of Object.values(this.programs)) gl.deleteProgram(p.program);
  }
}
