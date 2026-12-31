/**
 * The public page: what hangs on the wall, and that opening a piece runs it.
 *
 * `stage.test.ts` holds the pictures. This holds the page around them: every
 * piece with a `site` block hangs, in order, with a poster that really decodes;
 * the wall itself costs no shader; a draft is there for whoever is building it
 * and for nobody else.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { preview } from 'vite';
import { launch, ROOT, SITE } from '../tools/lib/session.ts';
import { POSTER, webpSize } from '../tools/lib/webp.ts';
import { check, note, section } from './harness.ts';

section('site');

interface Meta { id: string; title: string; site?: { knobs: string[]; about: string } }
const pieces = readdirSync(path.join(ROOT, 'artwork')).filter((d) => /^\d{3}-/.test(d)).sort().map((dir) => ({
  dir, meta: JSON.parse(readFileSync(path.join(ROOT, 'artwork', dir, 'meta.json'), 'utf8')) as Meta,
}));
const hung = pieces.filter((p) => p.meta.site);

{
  const bad = hung.flatMap(({ dir }) => {
    const file = path.join(ROOT, 'artwork', dir, 'poster.webp');
    if (!existsSync(file)) return [`${dir} has none — run: npm run poster -- ${dir.slice(0, 3)}`];
    const size = webpSize(readFileSync(file));
    return size?.[0] === POSTER && size[1] === POSTER ? [] : [`${dir} is ${size?.join('x') ?? 'not WebP'}`];
  });
  check(`every piece on the wall has a ${POSTER}px square poster`, bad.length === 0, bad.join('; ') || `${hung.length} posters`);
}

const draft = path.join(ROOT, 'artwork', '998-draft');
const dist = mkdtempSync(path.join(tmpdir(), 'pa-site-'));
mkdirSync(draft, { recursive: true });
writeFileSync(path.join(draft, 'meta.json'), JSON.stringify({ id: '998', title: 'Draft' }));
writeFileSync(path.join(draft, 'main.frag'),
  'uniform float uA; // @param 0 .. 1 = 0.5 "a"\nvoid mainImage(out vec4 o, in vec2 p) { o = vec4(vec3(0.2 + 0.3 * fract(uTime) * uA), 1.0); }\n');

const wall = () => Array.from(document.querySelectorAll<HTMLAnchorElement>('a.strip'))
  .map((a) => ({ name: a.textContent ?? '', px: a.querySelector('img')?.naturalWidth ?? 0 }));

const s = await launch(5275, SITE);
try {
  const asked: string[] = [];
  s.page.on('request', (r) => asked.push(r.url()));

  // Without WebGL first: the wall alone, and the page a device without it gets.
  await s.page.addInitScript(() => {
    if (location.search.includes('still')) HTMLCanvasElement.prototype.getContext = () => null;
  });
  await s.page.goto(`${s.origin}/?still`, { waitUntil: 'networkidle' });
  const local = await s.page.evaluate(wall);
  check('the local wall hangs every directory, in order',
    local.map((x) => x.name).join() === [...pieces.map((p) => p.meta.title), 'Draft'].join(), local.map((x) => x.name).join(', '));
  check('every poster decodes', local.slice(0, -1).every((x) => x.px === POSTER), local.map((x) => x.px).join(' '));
  const shaders = asked.filter((u) => /\.(frag|vert)/.test(u));
  check('the wall itself loads no shader', shaders.length === 0, shaders.slice(0, 3).join(' ') || `${asked.length} requests`);

  // A piece, opened by its address.
  const live = async (slug: string) => {
    await s.page.goto(`${s.origin}/#${slug}`);
    await s.page.reload();
    await s.page.waitForSelector('canvas.on', { state: 'attached', timeout: 120000 });
    return s.page.evaluate(() => ({
      title: document.title, about: document.getElementById('about')?.textContent ?? '',
      knobs: document.querySelectorAll('#knobs input').length,
    }));
  };
  const plate = hung.find((p) => p.dir.endsWith('-plate'));
  if (plate) {
    const r = await live('plate');
    check('an address opens its piece, running, with its words and knobs',
      r.title.startsWith(plate.meta.title) && r.about === plate.meta.site?.about && r.knobs === plate.meta.site.knobs.length,
      `${r.title}, ${r.knobs} knobs`);
  }
  const d = await live('draft');
  check('a draft runs on the local wall, and says it is one', d.about.startsWith('A draft'), d.about);
  check('no console errors', s.consoleErrors.length === 0, s.consoleErrors.join('\n'));

  // What the public gets, from the same tree with the draft still in it. Built by
  // the command that deploys it, in a process of its own: the dev server above
  // leaves NODE_ENV at "development" in this one, and Vite would build that.
  const { NODE_ENV: _, ...env } = process.env;
  execFileSync('npm', ['run', 'site:build', '--', '--outDir', dist, '--emptyOutDir'], { cwd: ROOT, env, stdio: 'pipe' });
  const out = await preview({ configFile: SITE, logLevel: 'error', build: { outDir: dist }, preview: { port: 5277 } });
  try {
    await s.page.goto('http://localhost:5277/?still', { waitUntil: 'networkidle' });
    const names = (await s.page.evaluate(wall)).map((x) => x.name).join();
    check('the public wall hangs the pieces with a site block, and not the draft',
      names === hung.map((p) => p.meta.title).join(), names);
  } finally {
    await new Promise((f) => out.httpServer.close(f));
  }
  note(`${hung.length} of ${pieces.length} pieces are public`);
} finally {
  await s.close();
  rmSync(draft, { recursive: true, force: true });
  rmSync(dist, { recursive: true, force: true });
}
