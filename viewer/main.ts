/**
 * The viewer: a piece on a full window with every parameter exposed, and
 * the hook the headless tools drive. How a piece runs is stage.ts; what is here
 * is when it runs, the panel, the keys and the URL.
 */
import { ShaderCompileError } from '../visualization/gl/program.ts';
import type { PaHook } from './hook.ts';
import { glTileOrigin } from '../visualization/render/tile.ts';
import { Gui } from './gui.ts';
import type { Preset } from '../visualization/params/store.ts';
import { PIECES, pickPiece, type Piece } from '../visualization/pieces.ts';
import { RefusedError, Stage, type View } from '../visualization/stage.ts';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const overlay = document.getElementById('error') as HTMLPreElement;

const stage = new Stage(canvas);
const { store } = stage;

/**
 * A paused frame keeps refining until this many samples. The cap exists so an
 * abandoned tab stops doing work, not because more would hurt.
 */
const MAX_SAMPLES = 4096;

/** Most frames a stateful piece will catch up in one animation frame. */
const MAX_CATCHUP = 4;

let piece = pickPiece(location.search);
store.adopt(piece.params);

const presets: Preset[] = piece.meta.presets ?? [];
const builtins = {
  get seed() { return stage.seed; },
  set seed(n: number) { stage.seed = n; },
  spp: 1, quality: 0, paused: false,
};

store.fromHash(location.hash);
document.title = `${piece.id} ${piece.title}`;

function syncHash(): void {
  const h = store.toHash();
  history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
}

const gui = new Gui(store, {
  builtins,
  presets,
  pieces: PIECES.map((p) => ({ id: p.id, title: p.title })),
  currentPiece: piece.id,
  hasSim: piece.passes.length > 0,
  onResetSim() {
    stage.seek(canvas.width, canvas.height, stage.frame);
  },
  onPiece(id) {
    // A different piece has a different parameter set, so start clean rather
    // than carrying a hash that means nothing here.
    location.href = `${location.pathname}?p=${id}`;
  },
  onChange: syncHash,
  onBuiltin: () => {},
  onLoadPreset(name) {
    const p = presets.find((x) => x.name === name);
    if (p) {
      store.load(p.values as never);
      syncHash();
    }
  },
  async onCapture(name) {
    const values = store.snapshot();
    try {
      const res = await fetch('/__pa/preset', {
        method: 'POST',
        body: JSON.stringify({ entry: piece.shader.entry, name, values }),
      });
      const json = (await res.json()) as { ok: boolean; path?: string; error?: string };
      if (!json.ok) return `capture failed: ${json.error}`;
      const at = presets.findIndex((p) => p.name === name);
      if (at >= 0) presets[at] = { name, values };
      else presets.push({ name, values });
      gui.rebuild(store);
      return `saved "${name}" to ${json.path}`;
    } catch {
      await navigator.clipboard.writeText(JSON.stringify({ name, values }, null, 2));
      return 'dev server unreachable — preset copied to clipboard';
    }
  },
  async onCopyUrl() {
    await navigator.clipboard.writeText(location.href);
    return 'url copied';
  },
  onReset() {
    store.reset();
    syncHash();
  },
});

function load(next: Piece): void {
  try {
    stage.load(next, true);
    piece = next;
    gui.rebuild(store);
    syncHash();
    overlay.hidden = true;
    overlay.textContent = '';
  } catch (e) {
    if (e instanceof RefusedError) {
      // The same overlay a compile error uses, so every headless tool that reads
      // `error` stops on this too. The loop stops with it: there is no shader to
      // draw, and a retry on the same device can only fail the same way.
      looping = false;
      overlay.hidden = false;
      overlay.textContent = `${next.id} ${next.title} cannot run on this device\n\n${e.message}`;
      console.error(overlay.textContent);
      return;
    }
    if (e instanceof ShaderCompileError) {
      // The whole point of the source map: this reads as basics/<file>:<line>.
      overlay.hidden = false;
      overlay.textContent = `${e.entry}\n\n${e.message}`;
      console.error(e.message);
      return;
    }
    throw e;
  }
}

function resize(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

/** The whole canvas as one picture, or one tile of a larger one. */
function view(w: number, h: number): View {
  return { full: [w, h], size: [w, h], spp: builtins.spp, quality: builtins.quality };
}

/**
 * Everything that invalidates accumulated samples. Rendering more samples of a
 * different image is worse than starting over, so this is compared every frame
 * and a change resets the accumulator.
 */
function signature(): string {
  return [
    piece.id, canvas.width, canvas.height, stage.frame,
    builtins.seed, builtins.quality, builtins.spp, store.revision,
  ].join('|');
}
let lastSignature = '';

/**
 * Bring the simulation in line with the canvas and the settings.
 *
 * It is reset far less eagerly than the accumulator. Changing feed or kill
 * mid-run and watching the pattern respond is the point of a live
 * reaction-diffusion; only a genuinely new initial condition justifies throwing
 * the state away, and Stage.fit() is what knows one. A state that is void is
 * grown again to the frame the clock already shows.
 */
function syncSim(): void {
  if (stage.fit(canvas.width, canvas.height)) stage.seek(canvas.width, canvas.height, stage.frame);
}

function draw(): void {
  resize();
  syncSim();

  const sig = signature();
  if (sig !== lastSignature) {
    stage.reset();
    lastSignature = sig;
  }
  // While playing, every frame is a new image, so each gets one batch. While
  // paused, batches pile up and the picture refines — which is what makes a
  // noisy piece like 002 usable, and keeps each draw short enough that the
  // driver's watchdog never sees a long one.
  const v = view(canvas.width, canvas.height);
  if (stage.samples === 0 || (builtins.paused && stage.samples < MAX_SAMPLES)) stage.sample(v);
  stage.show(v);
  gui.setStatus(
    `${stage.samples} spp · ${stage.renderer.format.name}` +
      (builtins.paused ? (stage.samples >= MAX_SAMPLES ? ' · converged' : ' · refining') : ''),
  );
}

// Play at real-world speed while keeping every rendered frame an exact,
// reproducible export frame: accumulate elapsed time, advance whole frames.
let carry = 0;
let last = performance.now();
let looping = true;

function tick(now: number): void {
  if (!looping) return;
  try {
    frameBody(now);
  } catch (e) {
    // Stop cleanly and say so. Re-throwing here would kill the loop silently
    // and leave a frozen canvas with no explanation; retrying would print the
    // same error sixty times a second.
    looping = false;
    const msg = e instanceof Error ? e.message : String(e);
    console.error('render loop stopped:', e);
    gui.setStatus(`stopped: ${msg}`);
    return;
  }
  requestAnimationFrame(tick);
}

function frameBody(now: number): void {
  const dt = Math.min((now - last) / 1000, 0.25);
  last = now;
  // Size and seed before stepping, see Stage.fit().
  resize();
  syncSim();
  if (!builtins.paused) {
    carry += dt * stage.clock.fps;
    let steps = Math.floor(carry);
    carry -= steps;
    // The clock and the simulation move together or not at all: letting the
    // clock outrun the stepping would make the preview show a frame the
    // exporter would never produce. On a machine too slow to keep up, playback
    // slows down rather than desynchronising — and the cap stops a slow frame
    // from asking for even more work on the next one.
    if (stage.stateful && steps > MAX_CATCHUP) {
      steps = MAX_CATCHUP;
      carry = 0;
    }
    stage.advance(steps);
  }
  draw();
}

const { mouse } = stage;
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  const dpr = canvas.width / r.width;
  mouse[0] = (e.clientX - r.left) * dpr;
  mouse[1] = (r.bottom - e.clientY) * dpr;
});
canvas.addEventListener('pointerdown', () => {
  mouse[2] = mouse[0];
  mouse[3] = mouse[1];
});

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.key === ' ') {
    builtins.paused = !builtins.paused;
    e.preventDefault();
  } else if (e.key === 'h') {
    gui.toggle();
  } else if (e.key === 'r') {
    builtins.seed = Math.floor(Math.random() * 1e6);
    gui.rebuild(store);
  } else if (e.key === 'ArrowRight') {
    // Same ordering rule as the animation loop: nothing steps before syncSim.
    resize();
    syncSim();
    stage.advance(1);
  } else if (e.key === 'ArrowLeft') {
    // Stepping back means re-deriving the state: a simulation has no reverse.
    stage.seek(canvas.width, canvas.height, Math.max(0, stage.frame - 1));
  } else if (e.key === '0') {
    stage.seek(canvas.width, canvas.height, 0);
  }
});

load(piece);
requestAnimationFrame(tick);

/**
 * Put the piece at an exact buffer size and an exact frame, ready to draw.
 *
 * Every headless entry point that takes a `frame` goes through here, so `frame`
 * means one thing everywhere: the simulation has been stepped exactly that many
 * times since seeding. The seek is unconditional rather than memoised — a cache
 * here would have to be invalidated by the seed, the piece, every parameter and
 * the grid size, and getting that wrong is silent (a render of the wrong
 * moment, which looks like a plausible image). The one caller that cannot
 * afford it, renderTile, says so and seeks once for the whole tile plan.
 */
function place(w: number, h: number, frame: number): void {
  builtins.paused = true;
  canvas.width = w;
  canvas.height = h;
  stage.seek(w, h, frame);
}

/**
 * N draws of one tile, left in the accumulator.
 *
 * The one road that does NOT seek: seeking per tile would repeat an O(frame)
 * simulation once per tile, and a 16-tile print would run it 16 times over. The
 * caller seeks once, and the check makes the omission loud: an unseeded or
 * misplaced simulation fails here rather than quietly producing a beautiful
 * picture of the wrong moment.
 */
function sampleTile(
  name: string, fullW: number, fullH: number,
  tile: { x: number; y: number; w: number; h: number }, frame: number, draws: number, spp: number,
): View {
  if (stage.stateful && stage.frame !== frame) {
    throw new Error(
      `${name}(frame ${frame}) but the simulation is at step ${stage.frame}; ` +
        'call seekTo() before the tile loop',
    );
  }
  builtins.paused = true;
  builtins.spp = spp;
  builtins.quality = draws * spp > 1 ? 1 : 0;
  if (!stage.stateful) stage.clock.seek(frame);
  canvas.width = tile.w;
  canvas.height = tile.h;
  // Tiles are top-left down; gl_FragCoord counts from the bottom.
  const v: View = { ...view(fullW, fullH), size: [tile.w, tile.h], origin: glTileOrigin(tile, fullH) };
  stage.reset();
  for (let i = 0; i < draws; i++) stage.sample(v);
  return v;
}

// Headless driving hook. `satisfies PaHook` is what makes removing or renaming
// a method here a compile error in the tools that call it, rather than a
// run-time surprise.
const hook = {
    store,
    get piece() {
      return piece.id;
    },
    /** Render at an exact buffer size, bypassing DPR. For verification. */
    renderAt(w: number, h: number, frame: number, spp = 1) {
      builtins.spp = spp;
      builtins.quality = spp > 1 ? 1 : 0;
      place(w, h, frame);
      const v = view(w, h);
      stage.reset();
      stage.sample(v);
      stage.show(v);
      return Array.from(stage.renderer.readPixels(w, h));
    },
    /**
     * N draws of `spp` samples each, accumulated. Must match one draw of N*spp.
     * Quality follows the TOTAL sample count, not the per-draw spp: uQuality
     * changes the image (001 gates its octave count on it), and it has to be
     * constant across an accumulation run or samples from two different images
     * get averaged together.
     */
    accumulateAt(w: number, h: number, frame: number, draws: number, spp = 1) {
      builtins.spp = spp;
      builtins.quality = draws * spp > 1 ? 1 : 0;
      place(w, h, frame);
      stage.reset();
      const v = view(w, h);
      for (let i = 0; i < draws; i++) stage.sample(v);
      stage.show(v);
      return Array.from(stage.renderer.readPixels(w, h));
    },
    /**
     * Put the piece at `frame`, for an output of this size.
     *
     * For a stateful piece this re-derives the state by seeding and stepping
     * `frame` times, which is O(frame) and unavoidable — a simulation has no
     * reverse. It is also done ONCE, before any tile: the state is a
     * whole-frame object, so stepping inside the tile loop would put every tile
     * at a different moment.
     */
    seekTo(fullW: number, fullH: number, frame: number) {
      builtins.paused = true;
      stage.seek(fullW, fullH, frame);
    },
    /** One frame on: the clock and the simulation together, never apart. */
    advanceFrame(n = 1) {
      stage.advance(n);
      stage.reset();
    },
    /**
     * Render one tile of a larger output. `uFullRes` stays the full size and
     * `uTileOrigin` carries the offset, so nothing the artwork can see changes
     * with the tiling — which is why the result is bit-identical to an untiled
     * render, not merely close.
     */
    renderTile(
      fullW: number,
      fullH: number,
      tile: { x: number; y: number; w: number; h: number },
      frame: number,
      draws: number,
      spp: number,
    ) {
      stage.show(sampleTile('renderTile', fullW, fullH, tile, frame, draws, spp));
      return Array.from(stage.renderer.readPixels(tile.w, tile.h));
    },
    /** The same tile at 16 bits. Shares every step but the final quantisation. */
    renderTile16(
      fullW: number,
      fullH: number,
      tile: { x: number; y: number; w: number; h: number },
      frame: number,
      draws: number,
      spp: number,
    ) {
      return Array.from(stage.deep(sampleTile('renderTile16', fullW, fullH, tile, frame, draws, spp)));
    },
    get samples() {
      return stage.samples;
    },
    get frame() {
      return stage.frame;
    },
    get paused() {
      return builtins.paused;
    },
    setPaused(v: boolean) {
      builtins.paused = v;
    },
    setSeed(n: number) {
      builtins.seed = n;
    },
    /**
     * Renderer identity. A golden reference image is only bit-valid for the
     * renderer that produced it — transcendentals differ between drivers — so
     * the comparison has to know what it is looking at rather than assume.
     */
    glInfo() {
      const { gl, format } = stage.renderer;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        renderer: String(gl.getParameter(gl.RENDERER)),
        vendor: String(gl.getParameter(gl.VENDOR)),
        version: String(gl.getParameter(gl.VERSION)),
        unmasked: dbg
          ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
          : null,
        format: format.name,
      };
    },
    get pieces() {
      return PIECES.map((p) => p.id);
    },
    get passes() {
      return stage.chain.ids;
    },
    resetSim() {
      stage.seek(canvas.width, canvas.height, stage.frame);
    },
    get simStep() {
      return stage.stateful ? stage.frame : 0;
    },
    /** Tests drive rendering explicitly; the RAF loop would race with them. */
    stopLoop() {
      looping = false;
    },
    get format() {
      return stage.renderer.format.name;
    },
    setParam(name: string, value: number | number[] | boolean) {
      store.set(name, value);
    },
    passState(id: string) {
      const st = stage.chain.readState(id);
      return { width: st.width, height: st.height, data: Array.from(st.data) };
    },
    setPassSize(id: string, size: number | null) {
      stage.chain.setSize(id, size);
    },
    snapshot() {
      return store.snapshot();
    },
    loadValues(values: Record<string, unknown>) {
      const known = new Set(store.specs.map((s) => s.name));
      const unknown = Object.keys(values).filter((n) => !known.has(n));
      store.load(values as never);

      // The round trip is the test. `snapshot()` is the exact form a preset was
      // captured in, so a value that reproduces comes back identical to the one
      // asked for; anything clamped, rounded or dropped through an enum comes
      // back different. Comparing this way covers all three without the caller
      // needing to know the coercion rules for each parameter kind.
      const after = store.snapshot();
      const same = (a: unknown, b: unknown) =>
        typeof a === 'string' && typeof b === 'string'
          ? a.toLowerCase() === b.toLowerCase() // hex colours, either case
          : JSON.stringify(a) === JSON.stringify(b);
      const changed = Object.keys(values).filter(
        (n) => known.has(n) && !same(after[n], values[n]),
      );
      return { unknown, changed };
    },
    dataURL() {
      return canvas.toDataURL('image/png');
    },
    get ok() {
      return stage.renderer.ready && overlay.hidden;
    },
    get error() {
      return overlay.textContent;
    },
} satisfies PaHook as unknown as PaHook;

Object.assign(window as unknown as Record<string, unknown>, { __pa: hook });

if (import.meta.hot) {
  import.meta.hot.accept('./pieces.ts', (m) => {
    if (!m) return;
    const mod = m as unknown as { pickPiece(s: string): Piece };
    load(mod.pickPiece(location.search));
  });
}
