# procedural art

Reproducible artwork in WebGL2 and GLSL. Every picture is computed; nothing is
drawn or sampled from an image.

**See it live: <https://fight-ronin.github.io/procedural_art/>**

## Start

```bash
npm install
npm run dev     # the viewer: one piece, every parameter exposed
npm run site    # the wall, as the public sees it, plus drafts
```

Viewer keys: `space` pause, arrows step, `r` reseed, `0` rewind, `h` panel.

## Layout

```text
artwork/<id>-<slug>/   one piece: shaders, meta.json, poster, reference
basics/                the GLSL library they include
visualization/         the engine; stage.ts runs a piece
    |-- viewer/        the page for making a piece, which every tool drives
    |-- site/          the public wall
tools/                 one file, one command; tools/lib/ is what they share
test/                  shader, runtime, render and architecture checks
```

A piece is a directory. Nothing registers it, and everything about it is in it.

## Commands

| Command | What it does |
| --- | --- |
| `npm run render -- 001 --width 2000 --height 2500` | render a still; `--depth 16` for editing |
| `npm run video -- 003` | render and encode a video; `--resume` continues one |
| `npm run poster -- 003` | render the picture the wall shows; `--force` to redo it |
| `npm run ref -- 003` | replace the golden reference, after an intended change |
| `npm run sheet -- 007 uScale=6,9,13 uEmpty=0.1,0.3` | compare parameter values side by side |
| `npm run capture -- 005 ribs uFoldScale=-2.6` | save a look as a preset |
| `npm run audit -- 007` | what each parameter does to the picture |
| `npm run ladder -- 001` | brightness across output sizes |
| `npm run motion -- 001` | how the picture moves between frames |
| `npm run verify` | typecheck and run every test |
| `npm test -- render 003` | one suite, one piece |

The tools and tests drive a headless Chromium; `PA_CHROMIUM` says where it is.
Every push to `main` builds the site and deploys it.

Conventions, metadata and passes are in [CONTRIBUTING.md](./CONTRIBUTING.md).
