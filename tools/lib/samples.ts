/**
 * Samples per draw, rounded up to a multiple of the piece's `run.strata`; a set of
 * strata with a hole shows as coloured noise. Every tool that picks a count itself
 * uses this. A count given on the command line is used as given.
 */
export function wholeSamples(meta: { run?: { strata?: number } }, spp: number): number {
  const strata = meta.run?.strata ?? 1;
  return Math.ceil(spp / strata) * strata;
}
