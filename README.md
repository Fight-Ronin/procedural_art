# procedural art

A small WebGL2 system for building reproducible, fragment-shader-driven artwork.
Each piece lives in its own directory; the shared runtime handles preview,
parameters, progressive sampling, still export, and video.

**See it live: <https://fight-ronin.github.io/procedural_art/>**

## Quick start

```bash
npm install
npm run dev
```

That is the viewer: one piece on a full window, with every parameter exposed.
`npm run site` opens the wall, as the public sees it, with pieces still being
built hanging among the rest.

Viewer controls: `space` pause, `←` / `→` step, `r` reseed, `0` rewind, and
`h` toggle the parameter panel.

## How the repo fits together

```text
artwork/<id>-<slug>/   one piece: shaders, meta.json, poster, reference
basics/                the GLSL library they include
visualization/         the engine; stage.ts is what runs a piece
    |-- viewer/        every parameter exposed, and the page every tool drives
    |-- site/          the public wall
tools/                 one file, one command; tools/lib/ is what they share
test/                  shader, runtime, render and architecture checks
```

Dependencies point one way. `basics/` knows nothing about the engine, the engine
nothing about the pages that stand on it, and artwork directories hold GLSL and
JSON rather than TypeScript, so a new piece needs no registry.

## Common commands

| Command | What it does |
| --- | --- |
| `npm run dev` | start the viewer |
| `npm run site` | open the wall locally, drafts included |
| `npm run site:build` | build it into `dist-site/`; every push to `main` does this and deploys it |
| `npm run verify` | typecheck and run the full test suite |
| `npm test -- render` | run one test suite |
| `npm run render -- 001 --width 2000 --height 2500 --spp 4` | render a still |
| `npm run render -- 001 --depth 16` | render a 16-bit PNG for editing |
| `npm run video -- 003` | render and encode the piece's configured video |
| `npm run video -- 003 --resume` | resume an interrupted sequence |
| `npm run sheet -- 007 uScale=6,9,13 uEmpty=0.12,0.28,0.45` | make a parameter contact sheet |
| `npm run ladder -- 001` | check brightness across output sizes |
| `npm run poster` | render the posters that are missing (`-- 003 --force` to redo one) |
| `npm run ref` | regenerate golden references after an intentional visual change |
| `npm run audit` | what every knob does to the picture, and the tones each piece uses |
| `npm run capture -- 005 ribs uFoldScale=-2.6` | save a look as a preset without opening the viewer |

## Adding a piece

Create a numbered directory:

```text
artwork/021-name/
  main.frag    # defines mainImage(out vec4, in vec2)
  meta.json    # identity, tags, poster, display, video, and how it runs and hangs on the site
  poster.webp  # generated: what hangs on the wall
  ref.png      # golden regression image
```

There is no registry to update. The runtime discovers valid directories and
reports malformed metadata or pass definitions by name.

A few rules carry most of the project:

- Start from `artCoord(fragCoord)` and express widths in art-space units.
- Return linear radiance from `mainImage`; exposure, tonemapping, sRGB encoding,
  and dithering happen in the resolve pass.
- Keep artwork-specific logic in GLSL and metadata. Shared behaviour belongs in
  `visualization/`; reusable mathematics belongs in `basics/`.
- Treat `(seed, frame)` as the complete identity of a moment. Time is derived
  from the frame counter, not wall-clock time.

Shader parameters are declared beside their uniforms:

```glsl
uniform float uWarp;     // @param 0 .. 5 = 2.6 "warp amount"
uniform vec3  uHot;      // @color = #fdcc78 "highlight"
uniform bool  uContours; // @toggle = true "contours"
```

The viewer, URL state, presets, and tools all read the same declarations.

## What the runtime guarantees

- Preview, stills, and video use the same frame-based clock and sample sequence.
- Stills can be exported in tiles without changing the pixels.
- Sampling accumulates in linear light before display transforms are applied.
- Antialiasing and simulation grids stay stable as output resolution changes.
- Golden images catch visual regressions; property tests cover the GLSL maths;
  architecture tests protect the boundaries between the layers.

For naming, shader conventions, stateful passes, colour handling, and testing
rules, see [CONTRIBUTING.md](./CONTRIBUTING.md).
