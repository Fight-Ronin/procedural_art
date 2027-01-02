/**
 * The two blocks of meta.json a page needs and the shaders cannot say.
 *
 *   run    how the piece runs, wherever it runs; the tools read it too
 *   site   how it hangs on the public page: colours, one sentence, three knobs
 *
 * A wrong key or an unknown parameter is refused by name.
 */
import type { ParamSpec } from './params/schema.ts';

export interface RunConfig {
  /** Steps before there is a picture worth showing. A live page waits for them. */
  warm?: number;
  /** The picture is finished at `poster.frame`, and a live page holds it there. */
  finishes?: boolean;
  /**
   * Growth ends at this step and the simulation goes on, adding only light. The
   * piece declares `uPace` (0 stops the growth) and `uLife` (0 skips it).
   */
  develop?: number;
  /** Samples per pixel come in multiples of this: a shader that calls paStrat(5) for wavelength says 5. */
  strata?: number;
  /** Parameters shape the START of the simulation, so a change begins it again. */
  regrow?: boolean;
  /** uQuality changes the picture itself and not only its noise, so a live page never lowers it. */
  fine?: boolean;
  /** `seed % sorts` picks a kind, so the next seed is taken from another one. */
  sorts?: number;
}

export interface SiteConfig {
  /** Colour behind the picture, taken from its own edge, and of the words on it. */
  ground: string;
  ink: string;
  about: string;
  /**
   * Parameters worth handing to a stranger; `uName|Label` shortens a label that would
   * wrap. `uName|Label|release` waits for the hand to let go: for one whose change is
   * worked out in tenths of a second, which would stall the picture on every step.
   */
  knobs: string[];
  /** Dragging the picture moves this lamp: its azimuth and height, in degrees. */
  lamp?: [string, string];
  /**
   * Dragging the picture takes this thing along with the hand: its offset across and up,
   * in art units. Let go, it goes back after a while. `drag` says what it is.
   */
  carry?: [string, string];
  /** What the hint says a drag does, when it does not move a lamp. */
  drag?: string;
  /** Deepest zoom, when it is not the default (64, or 12 for a simulation, whose grid ends). */
  deep?: number;
  /** What the button for another seed says. A piece without a simulation has the button only if this is set. */
  again?: string;
}

const RUN = ['warm', 'finishes', 'develop', 'strata', 'regrow', 'fine', 'sorts'];
const SITE = ['ground', 'ink', 'about', 'knobs', 'lamp', 'carry', 'drag', 'deep', 'again'];

interface Facts { params: ParamSpec[]; stateful: boolean; poster?: { frame?: number } }

function known(where: string, block: string, value: object, names: string[]): void {
  const odd = Object.keys(value).filter((k) => !names.includes(k));
  if (odd.length) throw new Error(`${where}: meta.json ${block} has no "${odd.join('", "')}" (it has ${names.join(', ')})`);
}

export function checkRun(where: string, run: RunConfig, { params, stateful, poster }: Facts): void {
  known(where, 'run', run, RUN);
  for (const [key, least] of [['warm', 1], ['develop', 1], ['strata', 2], ['sorts', 2]] as const) {
    const v = run[key];
    if (v !== undefined && (!Number.isInteger(v) || v < least)) {
      throw new Error(`${where}: meta.json run.${key} is ${JSON.stringify(v)}; expected a whole number from ${least}`);
    }
  }
  for (const key of ['finishes', 'regrow', 'fine'] as const) {
    if (run[key] !== undefined && typeof run[key] !== 'boolean') {
      throw new Error(`${where}: meta.json run.${key} is ${JSON.stringify(run[key])}; expected true or false`);
    }
  }
  const steps = (['warm', 'finishes', 'develop', 'regrow', 'sorts'] as const).filter((k) => run[k] !== undefined);
  if (!stateful && steps.length) {
    throw new Error(`${where}: meta.json run.${steps[0]} is about a simulation, and this piece has none`);
  }
  if (run.finishes && !poster?.frame) {
    throw new Error(`${where}: meta.json run.finishes needs a poster.frame to finish at`);
  }
  const missing = run.develop ? ['uPace', 'uLife'].filter((n) => !params.some((s) => s.name === n)) : [];
  if (missing.length) throw new Error(`${where}: meta.json run.develop needs the piece to declare ${missing.join(' and ')}`);
}

export function checkSite(where: string, site: SiteConfig, { params }: Facts): void {
  known(where, 'site', site, SITE);
  for (const key of ['ground', 'ink'] as const) {
    if (!/^#[0-9a-f]{6}$/i.test(site[key] ?? '')) {
      throw new Error(`${where}: meta.json site.${key} is ${JSON.stringify(site[key])}; expected a colour like "#0d1820"`);
    }
  }
  if (typeof site.about !== 'string' || !site.about.trim()) throw new Error(`${where}: meta.json site.about needs a sentence`);
  if (!Array.isArray(site.knobs) || site.knobs.length === 0) throw new Error(`${where}: meta.json site.knobs needs a parameter`);
  const slides = (name: string, kinds: string[]) => params.some((s) => s.name === name && kinds.includes(s.kind));
  for (const knob of site.knobs) {
    const [name, , when] = knob.split('|');
    if (!slides(name, ['float', 'int'])) {
      throw new Error(`${where}: meta.json site.knobs names ${name}, which is not a number this piece declares`);
    }
    if (when !== undefined && when !== 'release') {
      throw new Error(`${where}: meta.json site.knobs says "${when}" of ${name}; expected "release" or nothing`);
    }
  }
  if (site.lamp !== undefined && !(site.lamp.length === 2 && site.lamp.every((n) => slides(n, ['float'])))) {
    throw new Error(`${where}: meta.json site.lamp needs two float parameters, azimuth and height`);
  }
  if (site.carry !== undefined) {
    if (site.lamp) throw new Error(`${where}: meta.json site has a lamp and a carry, and one hand`);
    if (!(site.carry.length === 2 && site.carry.every((n) => slides(n, ['float'])) && site.drag)) {
      throw new Error(`${where}: meta.json site.carry needs two float parameters, across and up, and a site.drag that says what they move`);
    }
  }
  if (site.drag !== undefined && !((site.lamp || site.carry) && typeof site.drag === 'string' && site.drag.trim())) {
    throw new Error(`${where}: meta.json site.drag says what moving site.lamp or site.carry does; it needs words, and one of them`);
  }
  if (site.deep !== undefined && !(site.deep >= 1)) throw new Error(`${where}: meta.json site.deep is ${site.deep}; expected 1 or more`);
}
