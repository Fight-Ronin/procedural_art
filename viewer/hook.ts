import type { Tile } from '../visualization/render/tile.ts';

/**
 * The contract between the page and everything that drives it headlessly. main.ts
 * declares its hook `satisfies PaHook`, so a missing method is a compile error.
 */
export interface PaHook {
  readonly ok: boolean;
  readonly error: string | null;
  readonly piece: string;
  readonly samples: number;
  readonly frame: number;
  readonly simStep: number;
  readonly paused: boolean;
  readonly format: string;
  readonly passes: string[];
  /** Every piece the page discovered under artwork/, by id, in display order. */
  readonly pieces: string[];
  readonly store: { specs: { name: string; kind: string; min?: number; max?: number }[] };

  /** Put the piece at `frame`, re-deriving simulation state for that frame. */
  seekTo(fullW: number, fullH: number, frame: number): void;
  /** One frame on: the clock and the simulation together. */
  advanceFrame(n?: number): void;
  resetSim(): void;

  renderAt(w: number, h: number, frame: number, spp?: number): number[];
  accumulateAt(w: number, h: number, frame: number, draws: number, spp?: number): number[];
  renderTile(
    fullW: number,
    fullH: number,
    tile: Tile,
    frame: number,
    draws: number,
    spp: number,
  ): number[];
  /**
   * Same tile, resolved into a float target and returned as 16-bit samples.
   * Values are 0..65535 rather than 0..255; the array is the same length.
   */
  renderTile16(
    fullW: number,
    fullH: number,
    tile: Tile,
    frame: number,
    draws: number,
    spp: number,
  ): number[];

  /**
   * Raw state of a simulation pass: width, height, and RGBA floats row-major
   * from the bottom row. For probes that check what a simulation conserves or
   * converges to — a picture of the state cannot answer either.
   */
  passState(id: string): { width: number; height: number; data: number[] };
  /**
   * Run a pass on another grid (null restores meta.json's). Probes only: the
   * grid is part of the artwork. Call seekTo() afterwards; it voids the state.
   */
  setPassSize(id: string, size: number | null): void;

  setParam(name: string, value: number | number[] | boolean): void;
  /**
   * Apply a whole snapshot, a preset or a URL hash, and report what did not land.
   *
   * `setParam` cannot carry the `"#rrggbb"` a preset stores. The store drops unknown
   * names and clamps, so the misses are reported for the CLI to refuse. `changed` is
   * a round trip: apply, take the snapshot again, compare.
   */
  loadValues(values: Record<string, unknown>): { unknown: string[]; changed: string[] };
  /** Current values in the exact form a captured preset stores them. */
  snapshot(): Record<string, unknown>;
  setPaused(v: boolean): void;
  setSeed(n: number): void;
  stopLoop(): void;
  dataURL(): string;
  glInfo(): {
    renderer: string;
    vendor: string;
    version: string;
    unmasked: string | null;
    format: string;
  };
}

declare global {
  interface Window {
    __pa: PaHook;
  }
}
