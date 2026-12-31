/**
 * The display encode, on the Node side.
 *
 * Whatever averages, downsamples or compares rendered pixels undoes the sRGB
 * encode first. The encode is concave, so encoded values average darker than the
 * light they carry, and fine contrast would read as a change of brightness.
 *
 * It runs in Node and not in the page: the TypeScript loader adds an `__name`
 * helper that a closure passed to page.evaluate cannot see.
 */

/** 8-bit encoded sample (0..255) to linear light (0..1). */
export function srgbToLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear light (0..1) back to the 0..255 scale, unrounded. */
export function linearToSrgb(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return v * 255;
}

/**
 * Box-downsample a square RGBA image to `out` x `out`, averaging in linear light and
 * re-encoding to 0..255.
 *
 * `out` must divide `size`. Otherwise cell (i, j) of two renders covers different
 * regions of the picture, and the misalignment reads as dependence on resolution.
 * Weighting unequal boxes would not fix that, so it is refused.
 */
export function reduceLinear(px: ArrayLike<number>, size: number, out: number): number[] {
  if (size % out !== 0) {
    throw new Error(
      `reduceLinear: ${out} cells do not divide ${size}px, so the cell grid would ` +
        'not line up with the same reduction of another size (see tone.ts)',
    );
  }
  const f = size / out;
  const acc = new Float64Array(out * out * 3);
  for (let y = 0; y < size; y++) {
    const oy = Math.floor(y / f);
    for (let x = 0; x < size; x++) {
      const cell = oy * out + Math.floor(x / f);
      for (let ch = 0; ch < 3; ch++) {
        acc[cell * 3 + ch] += srgbToLinear(px[(y * size + x) * 4 + ch]);
      }
    }
  }
  const per = f * f;
  return Array.from(acc, (v) => linearToSrgb(v / per));
}

/** Mean encoded level and mean linear level of an RGBA buffer, both on 0..255. */
export function levels(px: ArrayLike<number>): { encoded: number; linear: number } {
  let sum = 0;
  let lin = 0;
  for (let i = 0; i < px.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = px[i + c];
      sum += v;
      lin += srgbToLinear(v);
    }
  }
  const n3 = (px.length / 4) * 3;
  return { encoded: sum / n3, linear: (lin / n3) * 255 };
}
