/**
 * Mesh passes: grids of triangles that the piece's vertex stage bends into place,
 * added into one float target the size of the OUTPUT.
 *
 * Buffers and points land on a grid of absolute size, which caps how sharp they
 * print. A mesh is evaluated at the output's resolution, and a triangle crossing a
 * tile's edge is drawn on both sides, where a point sprite is dropped whole when
 * its centre leaves (see EPILOGUE_POINT).
 *
 * It holds no state, so a piece of meshes alone seeks to any frame in O(1). The
 * layer is drawn once per pixel with no jitter: a shape softens its own edges.
 */
import { Single, type FloatFormat } from './fbo.ts';
import { createMeshProgram, Uniforms, type ShaderModule } from './program.ts';
import type { RenderParams } from './renderer.ts';

export interface MeshSpec {
  id: string;
  vert: ShaderModule;
  frag: ShaderModule;
  /** Cells across uv.x and uv.y of one instance. */
  grid: [number, number];
  /** Instances. */
  count: number;
}

interface LiveMesh extends MeshSpec { program: WebGLProgram; uniforms: Uniforms }

/** Above every unit the chain can reach: a piece binds a handful of buffers. */
export const MESH_UNIT = 15;

/**
 * The viewport overhangs the target by at least this many pixels a side, and its
 * side is a power of two, so that tiles match the whole frame byte for byte. A
 * triangle clipped by the viewport gets new interpolants, where the target's edge
 * only masks; and dividing positions on the 1/256 px grid by a power of two is
 * exact.
 */
const GUARD = 256;

export class MeshLayer {
  private gl: WebGL2RenderingContext;
  private meshes: LiveMesh[] = [];
  private target: Single;
  /** The bloom source is drawn at its own size in the middle of a refinement. */
  private side: Single;

  constructor(gl: WebGL2RenderingContext, format: FloatFormat) {
    this.gl = gl;
    this.target = new Single(gl, format);
    this.side = new Single(gl, format);
  }

  get length(): number { return this.meshes.length; }

  setMeshes(specs: MeshSpec[]): void {
    const next = specs.map((s) => {
      const program = createMeshProgram(this.gl, s.vert, s.frag);
      return { ...s, program, uniforms: new Uniforms(this.gl, program) };
    });
    for (const m of this.meshes) this.gl.deleteProgram(m.program);
    this.meshes = next;
  }

  /** True when the main target was reallocated, so its contents are gone. */
  resize(w: number, h: number): boolean {
    return this.meshes.length > 0 && this.target.resize(w, h);
  }

  /** Draw every mesh for this viewport; returns the texture that holds them. */
  draw(p: RenderParams, applyExtra?: (u: Uniforms) => void, side = false): WebGLTexture | null {
    if (this.meshes.length === 0) return null;
    const { gl } = this;
    const [w, h] = p.viewport;
    const t = side ? this.side : this.target;
    t.resize(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.write.fbo);
    const max = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
    const long = Math.max(w, h);
    let square = 2 ** Math.ceil(Math.log2(long + 2 * GUARD));
    if (square > Math.min(max[0], max[1])) square = Math.max(long, 2 ** Math.floor(Math.log2(Math.min(max[0], max[1]))));
    const guard = Math.floor((square - long) / 2);
    gl.viewport(-guard, -guard, square, square);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const m of this.meshes) {
      gl.useProgram(m.program);
      const u = m.uniforms;
      u.vec2('uFullRes', p.fullRes[0], p.fullRes[1]);
      u.vec2('uTileOrigin', p.tileOrigin[0], p.tileOrigin[1]);
      u.float('uViewport', square);
      u.float('uGuard', guard);
      u.vec2('uMeshGrid', m.grid[0], m.grid[1]);
      u.float('uTime', p.time);
      u.int('uFrame', p.frame);
      u.int('uSeed', p.seed);
      u.int('uQuality', p.quality);
      u.vec4('uMouse', p.mouse[0], p.mouse[1], p.mouse[2], p.mouse[3]);
      if (applyExtra) applyExtra(u);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.grid[0] * m.grid[1] * 6, m.count);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return t.read.tex;
  }

  /** Hand the drawn layer to the image pass, which declares `uMesh`. */
  bind(u: Uniforms, side = false): void {
    if (this.meshes.length === 0) return;
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + MESH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, (side ? this.side : this.target).read.tex);
    gl.activeTexture(gl.TEXTURE0);
    u.int('uMesh', MESH_UNIT);
  }
}
