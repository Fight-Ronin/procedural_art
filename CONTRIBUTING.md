# Conventions

Rules marked (tested) fail a suite when broken.

## A piece

```text
artwork/<id>-<slug>/
  main.frag     mainImage(out vec4, in vec2)
  meta.json     everything the shaders cannot say
  poster.webp   generated: npm run poster -- <id>
  ref.png       generated: npm run ref -- <id>
  out/          renders, gitignored
```

1. Make the directory with `main.frag` and a `meta.json` holding `id`, `slug` and
   `title`, which match its name (tested). It is now in the viewer, and a draft on
   the local wall.
2. Add `ref` and `poster` settings, and generate both pictures.
3. Add a `site` block to hang it on the public wall.

Only GLSL, JSON and pictures live here (tested). A piece that seems to need
TypeScript has found something missing from `visualization/`. No engine or page
code names a piece (tested).

### meta.json

```json
"poster":  { "frame": 120, "seed": 0, "draws": 2, "spp": 4 },
"still":   { "width": 4000, "height": 4000, "spp": 16 },
"video":   { "seconds": 20, "fps": 60 },
"ref":     { "size": 192, "draws": 2, "spp": 2, "frame": 0, "seed": 0 },
"display": { "exposure": 0.4, "tonemap": "aces" },
"run":     { "warm": 90, "strata": 5 },
"site":    { "ground": "#07060d", "ink": "#a9f5cf", "about": "One sentence.",
             "knobs": ["uEnergy|Electron energy", "uShear"] }
```

`run` is how the piece runs, wherever it runs:

| Key | Meaning |
| --- | --- |
| warm | steps before there is a picture |
| finishes | done at `poster.frame`, and held there |
| develop | growth ends at this step; light goes on collecting |
| strata | samples come in multiples of this |
| regrow | parameters set the start, so a change begins again |
| fine | `uQuality` changes the picture, not only its noise |
| sorts | `seed % sorts` picks a kind |

`site` is how it hangs. Optional: `lamp`, two angles a drag moves; `carry`, two
offsets of a thing a drag takes along, which goes back by itself; `drag`, what the
hint says either does, when it is not a lamp; `deep`, the deepest zoom; `again`, the
words on the button for another seed. A knob ending in `|release` waits for the hand
to let go. A wrong key or an unknown
parameter is refused by name.

`notes` says what the piece is, how it is computed, and what is set by hand.

## Shaders

**Write in art space.** Start from `artCoord(fragCoord)`; never write a pixel count.

**Return linear radiance.** Exposure, tonemapping, sRGB and dithering happen once,
in the resolve pass. Do not clamp: values above 1 are what the tonemap rolls off.

**Choose the tonemap by subject.** `aces`, `reinhard` and `tanh` work per channel;
`luma` keeps the colour of saturated highlights; `none` is for flat graphics, where
a curve would make ink weight depend on resolution.

**State widths in domain units, through `basics/aa`.** For an exact distance the
footprint is `pxSize()` times the scale. Otherwise use `aaFootprint` of the smooth
quantity, never of `aaRepeat`'s sawtooth.

```glsl
float ink  = aaStep(sdSegment(w, a, b) - halfWidth, pxSize() * uScale);
float line = aaBand(aaRepeat(bands), uInkWidth, aaFootprint(bands));
```

**Expose what was tuned by hand:**

```glsl
uniform float uWarp;     // @param 0 .. 5 = 2.6 step 0.1 "warp amount"
uniform int   uOct;      // @param 1 .. 8 = 4 step 1 "octaves"
uniform vec2  uShift;    // @param -1 .. 1 = 0,0 "shift"
uniform vec3  uHot;      // @color = #fdcc78 "highlight"
uniform bool  uContours; // @toggle = true "contours"
uniform int   uMode;     // @enum 0:soft 1:hard "edge mode"
```

Step and label are optional. `@color` is written in sRGB and arrives linear. Any
shader of the piece may declare a parameter, and shaders that share one declare it
identically. The engine's own uniforms (`uSeed`, `uFrame`, `uQuality`, ...) are not
redeclared.

**Gate cost on `uQuality`** (0 preview, 1 final), never on resolution. It is
constant across an accumulation.

**Randomness comes from hashes and `uSeed`, never from time.** `(seed, frame)` is
the whole identity of a picture.

**Integrate on the sampling loop.** `paRand()` and `paStrat(base)` differ per
sample, so dispersion, soft shadows and depth of field converge with the
antialiasing. Prefer `paStrat`; if the picture needs whole strata, set `run.strata`.

**March a volume in the piece**, with `volStep` from `basics/volume`. Bound the
span, and jitter the start with `paRand()` or the steps show as shells. Emission is
source radiance, not radiance per unit length.

**Bloom needs radiance above 1**, which means a light source in the picture.
Without one it is haze.

```json
"display": { "bloom": { "strength": 0.3, "threshold": 0.7, "size": 256, "iterations": 5 } }
```

**`colLuma` is how bright it looks; `colLumaLinear` is how much light there is.**
Thresholds and energy want the second.

## Passes

A pass is declared in `meta.json` and its kind is its file name. A grid's `size` is
texels on the short side, absolute: the grid is part of the artwork.

| File | Kind | Defines |
| --- | --- | --- |
| `buffer-*.frag` | gathers, one evaluation per texel | `mainImage` |
| `points-*.vert` | scatters `count` additive points | `mainPoint` |
| `volume-*.frag` | steps a 3D grid | `mainVolume(ivec3 cell)` |
| `mesh-*.vert`, `.frag` | bends triangle grids, adds them at output size | `mainVertex`, `mainFragment` |

```json
"passes": [{ "id": "a", "shader": "buffer-a.frag", "size": 384, "substeps": 20 }]
```

**Reading.** `uniform sampler2D uState; // @buffer a`. A pass reading itself or a
later one sees the previous step; an earlier one, the current step.

**Buffers.** Seed under `if (uInit == 1)`. Read neighbours with `paWrap`,
interpolate with `paBilinear`. `static` draws only on seeding. `lockstep`, on the
piece, runs one substep of every pass before the next.

**View.** `"view": true` marks a buffer that is a function of the time and the
parameters: it is drawn for the picture, when something it reads has changed, and
is square whatever the frame. It uses `uTime`, not `uFrame`. A piece with no other
passes is no simulation: it can stand on any frame at once, and a slider moves it
while it is held (tested). With `substeps` it may read itself: seeded, then run
through all of them each time it is drawn.

**Precision.** Set `"precision": "float32"` when half floats would make the state
wrong, not merely coarse: step counts past 2048, or many small increments.

**Points.** An estimator divides by `uPointCount`, so it can be checked against a
closed form.

**Volumes.** A pass writes the fields in `into`, in order.

```json
"volume": { "grid": [96, 96, 120], "fields": {
  "air": { "format": "rgba16f" }, "skin": { "format": "rgba16f", "solid": true } } },
"passes": [
  { "id": "force", "shader": "volume-force.frag", "into": ["air"], "mean": ["air"] },
  { "id": "skin", "shader": "volume-skin.frag", "into": ["skin"], "view": true }]
```

An atlas field holds state (`paCellOf`, `paTrilinear`); a `solid` one is a 3D texture
for the picture to march. `view` marks a pass only the picture needs, `mean` a field
read through `paMean`, `solve` a Poisson solve of the output. Stagger velocities, or
a checkerboard survives the solve. The box wraps, so anything periodic needs a whole
number of periods along each side. A piece has volume passes or ordinary ones, not
both.

**Meshes.** They hold no state and have one sample a pixel, so antialias in the
shape: widen it by `pxSize()` and divide its light by the added area.

```json
"meshes": [{ "id": "combs", "shader": "mesh-comb", "grid": [6, 10], "count": 496 }]
```

The picture reads them with `uniform sampler2D uMesh; // @buffer mesh`. A mesh reads
any pass with `texelFetch`, under the name the picture uses for it.

## basics/

**Pure functions only** (tested): no uniforms, no textures. The one exception is
`sceneSdf`, a prototype the piece defines.

**`#pragma once` in every file. Includes are relative to `basics/`** and stay inside
it (tested).

**Angles are radians, colour is linear sRGB.**

**Say when a field is not a distance.** `opTwist`, `opBend` and `opSmoothUnion`
overestimate; a piece using them passes `rmMarch` a step scale below 1.

**Design NaN out.** Prefer a construction that cannot degenerate to a clamp.

**Prefix by domain** (tested). A new directory is a new row here and in
`test/layers.test.ts`. `hash21` takes a `vec2` and returns a `float`; a trailing `s`
takes a seed.

| prefix | domain | example |
| --- | --- | --- |
| `aa` | resolution-stable edges | `aaStep` |
| `ag` | trail-following agents | `agTurn` |
| `atr` | strange attractors | `atrDeJong` |
| `col` | colour | `colRamp3` |
| `env` | environment lookups | `envStudio` |
| `flow` | integrating a vector field | `flowTrace` |
| `gas` | compressible flow | `gasHllc` |
| `hash` | hashing | `hash21` |
| `mt` | curved-space metrics | `mtDrift` |
| `nz` | noise | `nzFbm21` |
| `op` | combining and bending SDFs | `opSmoothUnion` |
| `opt` | optics | `optBeer` |
| `pde` | finite differences | `pdeLap9` |
| `pf` | phase field | `pfDrive` |
| `rel` | special relativity | `relDoppler` |
| `rm` | raymarching | `rmMarch` |
| `sd` | signed distances | `sdSphere` |
| `sh` | surface shading | `shBrdf` |
| `smp` | sampling | `smpHalton23` |
| `vol` | participating media | `volStep` |
| `vtx` | vortex sheets | `vtxPeriodic` |

## The engine

**`stage.ts` is the only code that runs a piece** (tested). It loads, seeks, steps,
samples and shows. When to step, what a frame may cost and where the visitor looks
belong to the page. A new kind of pass is wired in here, once. Both pages give the
same bytes for the same picture (tested).

**`visualization/` imports nothing from the pages, tools or tests** (tested).

**One clock.** Frame N means N steps since seeding.

**A tiled render equals an untiled one, byte for byte** (tested). Anything that
depends on position uses `gl_FragCoord + uTileOrigin`, and any buffer has an
absolute size. If the test fails, fix the cause, not the comparison.

**Dither matches the depth written:** 1/255 for the canvas, 1/65535 for `--depth 16`.

**TypeScript runs unbuilt under Node.** No parameter properties, and relative
imports end in `.ts`. No backtick or `${` in the GLSL inside `build/preamble.ts`.

## Testing

**Ask eyes what eyes judge.** For a visual question, `npm run sheet`. For whether a
derivative, a distance or a width is right, a probe: wrong ones look plausible.

**A probe answers yes or no.** `tools/lib/probe.ts` runs GLSL through the real
resolver and driver. Read-back is 8-bit, so return 0 or 1, not a number. It stamps
each probe with its source, so a stale shader cannot answer for a new one.

**Read a simulation's state, not its picture.** `__pa.passState(id)` returns it and
`__pa.setPassSize(id, n)` shrinks the grid. Check what it conserves.

**Pin a control.** A comparison that cannot fail is not a test. Prefer an exact
identity to a tolerance.

**References are bit-exact on one renderer**, and skipped on another. A failure
writes a diff to `out/` and says which side changed: `basics/`,
`visualization/build/` or the piece. Regenerate only a change you meant. If a change
to `basics/` would alter an old piece, add a versioned function instead.

## Git

Several sessions may share the tree. Commit before starting and when stopping;
before writing files back, check that `HEAD` and the working tree have not moved,
and rebase if they have. Two lists are still shared by hand: `OVERRIDES` in
`test/render.test.ts` and `SUITES` in `test/run.ts`. `.gitattributes` pins LF because
fingerprints hash bytes.
