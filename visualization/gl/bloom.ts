import { PingPong, type FloatFormat } from './fbo.ts';
import { createProgram, Uniforms, type ShaderModule } from './program.ts';

/**
 * The bloom halo: a whole frame rendered small, thresholded and blurred.
 *
 * Its size is absolute, in texels on the short side, and it is built once for the
 * whole frame before any tile. A tile therefore cannot observe the tiling, and the
 * halo has the same shape at every output size. A wide halo loses nothing at 256 px.
 *
 * The source is a plain draw of the artwork outside the accumulator, so it is a
 * function of (seed, frame, aspect, size) only.
 */
export class Bloom {
  private gl: WebGL2RenderingContext;
  private format: FloatFormat;
  /** The low-resolution render of the frame, and the ping-pong for the blur. */
  private src: PingPong;
  private program: WebGLProgram | null = null;
  private uniforms: Uniforms | null = null;
  private vao: WebGLVertexArrayObject | null;
  private built = false;

  /** Texels on the short side. The long side follows the output's aspect. */
  size = 256;
  /** Blur iterations; each doubles the stride, so reach grows as 2^n. */
  iterations = 4;
  /**
   * Samples per pixel for the source render.
   *
   * More than one because thresholding a noisy image keeps whichever samples
   * happened to land above the line, which biases the halo brighter and makes
   * it flicker frame to frame. Cheap here: the source is a couple of hundred
   * pixels on a side.
   */
  spp = 8;

  constructor(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject | null) {
    this.gl = gl;
    this.vao = vao;
    this.src = new PingPong(gl);
    this.format = this.src.format;
  }

  setShader(mod: ShaderModule): void {
    const next = createProgram(this.gl, mod);
    if (this.program) this.gl.deleteProgram(this.program);
    this.program = next;
    this.uniforms = new Uniforms(this.gl, next);
  }

  get ready(): boolean {
    return this.program !== null && this.format.usable;
  }

  /** The blurred halo, or null until `build` has run for this frame. */
  get texture(): WebGLTexture | null {
    return this.built ? this.src.read.tex : null;
  }

  /** Aspect from the OUTPUT, size from `this.size`. Same rule as a pass grid. */
  resize(fullW: number, fullH: number): void {
    const short = Math.max(1, Math.min(fullW, fullH));
    const w = Math.max(4, Math.round((this.size * fullW) / short));
    const h = Math.max(4, Math.round((this.size * fullH) / short));
    if (this.src.resize(w, h)) this.built = false;
  }

  /** Throw away the halo; the next present must not use a stale one. */
  invalidate(): void {
    this.built = false;
  }

  /**
   * Build the halo for the current frame.
   *
   * `drawFrame` renders the artwork once into the framebuffer it is handed, at
   * the size it is handed — the caller owns the artwork program, so the shape
   * of this is "give me the frame" rather than "here is a shader".
   */
  build(
    drawFrame: (w: number, h: number, fbo: WebGLFramebuffer, spp: number) => void,
    threshold: number,
  ): void {
    const { gl } = this;
    if (!this.program || !this.uniforms || this.src.width === 0) return;

    // 1. the frame, small.
    drawFrame(this.src.width, this.src.height, this.src.write.fbo, this.spp);
    this.src.swap();

    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0);
    this.uniforms.int('uSrc', 0);

    const pass = (stepX: number, stepY: number, extract: number) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.src.write.fbo);
      gl.viewport(0, 0, this.src.width, this.src.height);
      gl.bindTexture(gl.TEXTURE_2D, this.src.read.tex);
      this.uniforms!.vec2('uStep', stepX, stepY);
      this.uniforms!.int('uExtract', extract);
      this.uniforms!.float('uThreshold', threshold);
      this.uniforms!.float('uInvSamples', 1 / this.spp);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.src.swap();
    };

    // 2. keep only what is over the threshold, then 3. blur it separably, the
    // stride doubling each iteration so the reach grows geometrically for a
    // linear number of passes.
    pass(0, 0, 1);
    for (let i = 0; i < this.iterations; i++) {
      const stride = 1 << i;
      pass(stride, 0, 0);
      pass(0, stride, 0);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.built = true;
  }

  dispose(): void {
    if (this.program) this.gl.deleteProgram(this.program);
    this.program = null;
    this.uniforms = null;
    this.src.dispose();
  }
}
