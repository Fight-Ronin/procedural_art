/**
 * Splitting a large output into tiles, which bounds memory and keeps each draw
 * under the GPU driver's watchdog.
 *
 * A tiled render is BIT-IDENTICAL to an untiled one (test/export.test.ts), because
 * everything an artwork sees is global: fragCoord carries uTileOrigin, artCoord and
 * pxSize divide by uFullRes, and the RNG is seeded from the global pixel. A seam is
 * a bug in the engine, not a tolerance to widen.
 */

export interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Cover `fullW` x `fullH` with tiles of at most `max` on a side. Two constraints
 * keep the output bit-identical to an untiled render:
 *
 * 1. Tile origins are even. Derivatives are taken across 2x2 quads aligned to the
 *    framebuffer, so an odd origin pairs different pixels. `max` is rounded down
 *    to even.
 * 2. The layout is enumerated bottom-up, in GL space. Top-down, an odd output height
 *    would make every interior origin odd.
 *
 * The last row and column are short and do not overhang.
 */
export function tiles(fullW: number, fullH: number, max: number): Tile[] {
  if (!Number.isInteger(fullW) || !Number.isInteger(fullH) || fullW < 1 || fullH < 1) {
    throw new Error(`bad output size ${fullW}x${fullH}`);
  }
  if (!Number.isInteger(max) || max < 1) {
    throw new Error(`bad tile size ${max}`);
  }
  const step = Math.max(2, max - (max % 2));
  const out: Tile[] = [];
  for (let glY = 0; glY < fullH; glY += step) {
    const h = Math.min(step, fullH - glY);
    for (let x = 0; x < fullW; x += step) {
      out.push({ x, y: fullH - glY - h, w: Math.min(step, fullW - x), h });
    }
  }
  return out;
}

/**
 * `uTileOrigin` for a tile, in GL's pixel space. Tiles are described from the top
 * left and `gl_FragCoord` counts from the bottom, so image rows [y, y+h) sit at GL
 * rows [fullH - y - h, fullH - y). A mistake here is invisible with a single tile.
 */
export function glTileOrigin(tile: Tile, fullH: number): [number, number] {
  return [tile.x, fullH - tile.y - tile.h];
}

/**
 * Copy one tile's RGBA bytes into a full-size RGBA buffer.
 *
 * Both are top-left origin — `Renderer.readPixels` already flips the GL
 * bottom-up result — so this is a straight row-by-row blit.
 */
export function blitTile(
  /**
   * Typed either way: the assembly is index arithmetic on four samples per
   * pixel and does not care whether a sample is a byte or a 16-bit value. One
   * implementation means the deep export cannot develop its own off-by-one.
   */
  dest: Uint8Array | Uint16Array,
  fullW: number,
  fullH: number,
  tile: Tile,
  src: ArrayLike<number>,
): void {
  if (src.length !== tile.w * tile.h * 4) {
    throw new Error(
      `tile ${tile.x},${tile.y} is ${tile.w}x${tile.h} but got ${src.length} bytes ` +
        `(expected ${tile.w * tile.h * 4})`,
    );
  }
  if (tile.x + tile.w > fullW || tile.y + tile.h > fullH) {
    throw new Error(`tile ${tile.x},${tile.y} ${tile.w}x${tile.h} exceeds ${fullW}x${fullH}`);
  }
  const rowBytes = tile.w * 4;
  for (let row = 0; row < tile.h; row++) {
    const from = row * rowBytes;
    const to = ((tile.y + row) * fullW + tile.x) * 4;
    for (let i = 0; i < rowBytes; i++) dest[to + i] = src[from + i];
  }
}

/** Total samples a tile plan will evaluate. Useful for progress and budgeting. */
export function sampleCount(fullW: number, fullH: number, draws: number, spp: number): number {
  return fullW * fullH * draws * spp;
}
