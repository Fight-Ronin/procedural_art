/**
 * Samples per draw, rounded up to what the piece can use.
 *
 * A shader that stratifies over five (002 takes one wavelength a sample) shows
 * coloured noise at two samples a pixel and at four, where one stratum in the
 * set has a hole. It says so in meta.json's `run.strata`, and every tool that
 * picks a sample count for itself picks one of these. A count given on the
 * command line is used as given.
 */
export function wholeSamples(meta: { run?: { strata?: number } }, spp: number): number {
  const strata = meta.run?.strata ?? 1;
  return Math.ceil(spp / strata) * strata;
}
