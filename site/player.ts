/**
 * One live piece on one canvas.
 *
 * The picture is addressed as a crop of a larger output, through the same
 * uFullRes / uTileOrigin pair the tiled exporter uses. An open strip is
 * therefore a crop of the full-screen picture, entering a piece changes no
 * pixel, and zooming in renders the piece at that depth instead of enlarging it.
 *
 * How a piece runs is visualization/stage.ts, shared with the exporter. What is
 * here is what a visitor's device can afford, and what the visitor looks at.
 */
import type { Snapshot } from '../visualization/params/store.ts';
import type { Piece } from '../visualization/piece.ts';
import { RefusedError, Stage, type View } from '../visualization/stage.ts';

/**
 * What one displayed frame is allowed to cost, cheapest first; climbed while
 * frames are on time.
 *
 *   scale, spp  resolution and samples of the picture
 *   quality     uQuality: the pieces' own switch for more steps per ray
 *   pace        the part of a simulation step taken per frame at 60 Hz
 *
 * A device that cannot keep up gets a coarser picture, then a slower one, and
 * never a choppy one: nothing here depends on the simulation keeping real time.
 */
interface Rung { scale: number; spp: number; quality: 0 | 1; pace: number }
const TOP: Rung[] = [
  { scale: 1, spp: 1, quality: 1, pace: 1 }, { scale: 1, spp: 2, quality: 1, pace: 1 }, { scale: 1, spp: 4, quality: 1, pace: 1 },
];
const LADDER: Rung[] = [
  { scale: 0.25, spp: 1, quality: 0, pace: 1 }, { scale: 0.35, spp: 1, quality: 0, pace: 1 },
  { scale: 0.5, spp: 1, quality: 0, pace: 1 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 },
  { scale: 1, spp: 1, quality: 0, pace: 1 }, ...TOP,
];
/** For a chain whose step divides: there the simulation is the cost, not the picture. */
const SIM_LADDER: Rung[] = [
  { scale: 0.35, spp: 1, quality: 0, pace: 1 / 6 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 / 6 },
  { scale: 0.7, spp: 1, quality: 0, pace: 1 / 3 }, { scale: 0.7, spp: 1, quality: 0, pace: 1 / 2 },
  { scale: 0.7, spp: 1, quality: 0, pace: 1 }, ...TOP,
];
/**
 * For a simulated volume, whose picture is smooth below a few pixels a cell: at
 * a fifth of a retina screen it has already lost little. These run at 30 a second.
 */
const VOLUME_LADDER: Rung[] = [
  { scale: 0.16, spp: 1, quality: 0, pace: 1 }, { scale: 0.21, spp: 1, quality: 0, pace: 1 },
  { scale: 0.27, spp: 1, quality: 0, pace: 1 }, { scale: 0.35, spp: 1, quality: 0, pace: 1 },
  { scale: 0.45, spp: 1, quality: 0, pace: 1 }, { scale: 0.6, spp: 1, quality: 0, pace: 1 },
  { scale: 0.8, spp: 1, quality: 0, pace: 1 }, { scale: 1, spp: 1, quality: 0, pace: 1 },
];
const START = 3;
const REFINE_TO = 256;
/** For a piece lit by photons: steps before the slow picture starts, samples before it is shown, steps in all. */
const SETTLE = 16, CLEAN = 14, DEVELOP_TO = 400;

export class Player {
  readonly canvas = document.createElement('canvas');
  playing = true;
  /** Zoom, and the offset of the view centre in stage pixels at zoom 1 (y up). */
  view = { z: 1, x: 0, y: 0 };
  stage: [number, number] = [1, 1];
  crop: [number, number] = [1, 1];
  /** Size of the picture relative to the stage, before any zoom by the visitor. */
  scale = 1;
  /** The piece's own `run` block (visualization/live.ts), taken up in load(). */
  warm = 0;
  end = Infinity;
  strata = 1;
  sorts = 1;
  regrow = false;
  fine = false;
  /**
   * For a piece that is lit by its own photons: the step its growth ends at, after
   * which the simulation only adds light. Holding such a piece stops the growth
   * (`uPace` 0) and not the light, so a lamp moved while it is held still answers.
   */
  develop = 0;
  /** Skip that growth: for a visitor who asked for less motion. */
  grownAtOnce = false;

  private run = new Stage(this.canvas);
  private ladder = LADDER;
  private level = START;
  private ceiling = LADDER.length - 1;
  /** Frames on time before a rung that failed is tried again; doubles each time it fails. */
  private patience = 300;
  /** Milliseconds since loading: the first frames are the compiler's, not the piece's. */
  private age = 0;
  private slow = 0;
  private fast = 0;
  private carry = 0;
  private lastSig = '';
  /** Steps taken while playing: how far a piece that develops has grown. */
  private grown = 0;
  /** Chain steps since the picture last changed for any reason but more light. */
  private fresh = 0;
  private framing = '';

  get store() { return this.run.store; }
  get piece() { return this.run.piece; }
  get seed() { return this.run.seed; }
  set seed(n: number) { this.run.seed = n; }
  get frame() { return this.run.frame; }
  get stateful() { return this.run.stateful; }
  get finished() { return this.develop ? this.grown >= this.develop : this.stateful && this.frame >= this.end; }

  async load(piece: Piece, alive: () => boolean): Promise<boolean> {
    const why = this.run.refusal(piece);
    if (why) throw new RefusedError(why);
    await this.run.warm(piece, alive);
    if (!alive()) return false;
    this.run.load(piece);
    const { run = {}, poster } = piece.meta;
    this.warm = run.warm ?? 0; this.develop = run.develop ?? 0;
    this.end = run.finishes ? poster?.frame ?? Infinity : Infinity;
    this.strata = run.strata ?? 1; this.sorts = run.sorts ?? 1;
    this.regrow = run.regrow ?? false; this.fine = run.fine ?? false;
    this.seed = poster?.seed ?? 0;
    const { chain } = this.run;
    this.ladder = chain.solid ? VOLUME_LADDER : chain.parts > 1 ? SIM_LADDER : LADDER;
    this.level = START; this.ceiling = this.ladder.length - 1;
    this.patience = 300; this.age = 0; this.slow = 0; this.fast = 0;
    this.view = { z: 1, x: 0, y: 0 };
    this.restart();
    return true;
  }

  /** Begin again from another seed, and another kind where the piece has several. */
  another(): void {
    const { sorts } = this, kind = sorts > 1 ? (this.seed + 1 + Math.floor(Math.random() * (sorts - 1))) % sorts : 0;
    this.seed = sorts * Math.floor(Math.random() * 1e6 / sorts) + kind;
    this.restart();
  }

  restart(): void {
    this.grown = 0;
    this.fresh = 0;
    this.carry = 0;
    this.lastSig = '';
    this.hold();
    this.run.seek(...this.stage, this.stateful ? 0 : this.piece?.meta.poster?.frame ?? 0);
  }

  /** Stop the growth of a piece that develops, and not its light. */
  private hold(): void {
    this.run.held = {};
    if (this.develop && !this.playing) this.run.held.uPace = 0;
    if (this.develop && this.grownAtOnce) this.run.held.uLife = 0;
  }

  private ready(): void {
    if (this.run.fit(...this.stage)) this.restart();
    this.hold();
  }

  /** Whole steps. */
  advance(n: number): void {
    if (this.stateful) {
      this.ready();
      n = Math.max(0, Math.min(n, this.end - this.frame));
      this.grown += n;
    }
    this.run.advance(n);
  }

  /**
   * The time that passed, as work. A stateless piece simply jumps to its new
   * frame. A simulation is never asked for more than one 60 Hz frame's worth:
   * making up for a late frame is what makes the next one later still.
   */
  private work(ms: number): void {
    if (!this.stateful) {
      this.carry += Math.min(ms, 100) * 0.06;
      const n = Math.floor(this.carry);
      this.carry -= n;
      this.advance(n);
      return;
    }
    this.ready();
    const { chain } = this.run, { parts } = chain;
    // A volume steps 30 times a second, or once a frame where frames come slower than
    // 45: at 40 it would otherwise skip one in four, which shows more than the speed does.
    if (chain.solid) {
      this.carry += ms * 0.03;
      if (this.carry < 0.66) return;
      this.carry = 1;
    } else this.carry += Math.min(ms, 17.5) * 0.06 * parts * this.ladder[this.level].pace * (this.develop && this.level < 2 ? 0.5 : 1);
    // In pairs where a step divides: the pieces that do split their axes, one
    // substep each, and a picture is only taken between whole pairs.
    let n = parts > 1 ? 2 * Math.floor(this.carry / 2) : Math.floor(this.carry);
    this.carry -= n;
    while (n > 0 && (this.develop || !this.finished)) {
      const before = chain.partial;
      const done = this.run.step(n);
      n -= parts > 1 ? (done ? parts : chain.partial) - before : 1;
      if (done && this.playing) this.grown++;
    }
  }

  load_(v: Snapshot): void { this.store.reset(); this.store.load(v); }

  /** Climb when frames are on time, drop when they are late, remember where it broke. */
  private govern(ms: number): void {
    this.age += ms;
    if (this.age < 600) return;
    const [late, early] = this.run.chain.solid ? [40, 29] : [27, 19];
    if (ms > late) { this.slow++; this.fast = 0; } else if (ms < early) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    if (this.slow > (ms > 80 ? 2 : 8) && this.level > 0) {
      this.ceiling = Math.max(0, this.level - 1); this.level = ms > 80 ? Math.max(0, this.level - 2) : this.level - 1;
      this.slow = 0; this.fast = 0; this.patience = Math.min(this.patience * 2, 1e5);
    } else if (this.fast > 40 && this.level < this.ceiling) { this.level++; this.fast = 0; this.slow = 0; }
    else if (this.fast > this.patience && this.ceiling < this.ladder.length - 1) this.ceiling++;
  }

  draw(ms: number, busy: boolean): void {
    if (!this.piece) return;
    const moving = this.playing && !this.finished;
    // Grown or held, a piece lit by photons still collects them, and one picture
    // gathers samples across those steps. It is shown once it is cleaner than the
    // moving one it replaces, so nothing on screen turns to grain in between.
    const developing = this.develop > 0 && !moving;
    const framing = [this.store.revision, this.crop, this.stage, this.scale, Object.values(this.view)].join();
    if (framing !== this.framing) { this.framing = framing; this.fresh = 0; }
    if (moving) {
      this.fresh = 0;
      this.govern(ms);
      this.work(ms);
    } else if (developing) {
      if (busy) { this.govern(ms); this.fresh = 0; }
      if (this.fresh < DEVELOP_TO) { this.work(ms); this.fresh++; }
    } else if (this.stateful && this.run.chain.needsInit) this.restart();

    const dpr = Math.min(devicePixelRatio || 1, 2);
    const still = !moving && !busy && (!developing || this.fresh > SETTLE), rung = this.ladder[this.level];
    const s = dpr * (still ? 1 : rung.scale);
    const w = Math.max(2, Math.round(this.crop[0] * s)), h = Math.max(2, Math.round(this.crop[1] * s));
    const { x, y } = this.view, z = this.view.z * this.scale;
    const W = Math.round(this.stage[0] * s * z), H = Math.round(this.stage[1] * s * z);
    const even = (v: number) => 2 * Math.round(v / 2);

    const v: View = {
      full: [W, H], size: [w, h], shape: this.stage,
      origin: [even(W / 2 + x * s * z - w / 2), even(H / 2 + y * s * z - h / 2)],
      spp: this.strata * (still ? 1 : rung.spp),
      quality: still || this.fine ? 1 : this.develop ? 0 : rung.quality,
      // The halo is the whole picture drawn again, small. At one sample it is still
      // blurred over thousands of them; at four it cost more than a coarse picture.
      // At rest it is the exporter's, so that the picture is too.
      haloSpp: still ? undefined : rung.scale < 1 ? 1 : 2,
    };

    const { run } = this;
    const sig = [w, h, W, v.origin, still && developing ? '' : this.frame, run.chain.partial, this.seed, this.store.revision, v.spp, v.quality].join();
    if (sig !== this.lastSig) { run.reset(); this.lastSig = sig; }
    else if (run.samples >= (run.chain.solid ? 32 : REFINE_TO)) return;

    run.sample(v);
    if (still && developing && run.samples < CLEAN && this.canvas.width > 2) return;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    if (still && developing) v.haloKey = `grown ${run.samples >> 5}`;
    run.show(v);
  }
}
