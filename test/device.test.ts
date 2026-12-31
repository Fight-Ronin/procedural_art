/**
 * What happens on a device that cannot draw a piece: it says so.
 *
 * GL reports none of these failures. Without EXT_float_blend a scatter pass
 * draws an INVALID_OPERATION and deposits nothing; on half-float targets 014
 * stops counting steps and 015 under-reads its cross-section, and both still
 * produce a picture. The guard in visualization/gl/capability.ts turns that
 * into a refusal, and what is held here is the rule AND that the page obeys it.
 *
 * The machine running the tests has every extension, so the page half hides
 * them: an init script makes getExtension return null for whatever the URL
 * names. That tests the refusal, not the driver behaviour it protects against.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { whyRefused, type DeviceCaps } from '../visualization/gl/capability.ts';
import { pieceRefs } from '../tools/lib/ref.ts';
import { launch, ROOT, served } from '../tools/lib/session.ts';
import { check, section } from './harness.ts';

section('device');

const FULL: DeviceCaps = { format: { name: 'RGBA32F', usable: true }, floatBlend: true };
const NO_BLEND: DeviceCaps = { ...FULL, floatBlend: false };
const HALF: DeviceCaps = { format: { name: 'RGBA16F', usable: true }, floatBlend: false };
const BYTES: DeviceCaps = { format: { name: 'RGBA8', usable: false }, floatBlend: false };

// --- the rule, over every committed piece -------------------------------------
//
// Discovered from meta.json, not listed: a new scatter piece is covered the day
// it exists. The expected answers are stated from what each piece declares, so
// this fails if the guard stops reading either declaration.
{
  const pieces = pieceRefs().map((p) => {
    const meta = JSON.parse(readFileSync(path.join(ROOT, p.dir, 'meta.json'), 'utf8')) as {
      precision?: 'float32';
      passes?: { id: string; shader: string }[];
      meshes?: { id: string }[];
    };
    const passes = (meta.passes ?? []).map((q) => ({
      id: q.id,
      kind: q.shader.endsWith('.vert') ? ('points' as const) : ('buffer' as const),
    }));
    return { id: p.id, passes, meshes: meta.meshes ?? [], precision: meta.precision };
  });
  const refused = (caps: DeviceCaps) =>
    pieces.filter((p) => whyRefused(p, caps) !== null).map((p) => p.id).join(' ');
  const having = (f: (p: (typeof pieces)[number]) => boolean) =>
    pieces.filter(f).map((p) => p.id).join(' ');

  check('a full device draws every piece', refused(FULL) === '', refused(FULL));
  const scatter = having((p) => p.meshes.length > 0 || p.passes.some((q) => q.kind === 'points'));
  check('without EXT_float_blend, exactly the pieces that add light into a float target are refused',
    scatter !== '' && refused(NO_BLEND) === scatter, `${refused(NO_BLEND)} vs ${scatter}`);
  const strict = having((p) => p.precision === 'float32');
  check('on half floats, exactly the pieces that declare float32 are refused',
    refused(HALF) === strict, `${refused(HALF)} vs ${strict}`);
  check('014 and 015 declare it', strict.includes('014') && strict.includes('015'), strict);
  const sims = having((p) => p.passes.length > 0 || p.meshes.length > 0);
  check('with no float target, every simulation and every mesh piece is refused and nothing else',
    refused(BYTES) === sims, `${refused(BYTES)} vs ${sims}`);
}

// --- the page obeys it ----------------------------------------------------------
const s = await launch(5255);
try {
  await s.page.addInitScript(() => {
    const hide = (new URLSearchParams(location.search).get('hide') ?? '').split(',');
    const real = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return hide.includes(name) ? null : real.call(this, name);
    } as typeof real;
  });

  const state = () => s.page.evaluate(async () => {
    const before = window.__pa.frame;
    await new Promise((r) => setTimeout(r, 400));
    return {
      ok: window.__pa.ok,
      error: window.__pa.error ?? '',
      shown: !(document.getElementById('error') as HTMLElement).hidden,
      moved: window.__pa.frame - before,
      format: window.__pa.format,
    };
  });

  for (const [id, hide, says] of [
    ['013', 'EXT_float_blend', 'EXT_float_blend'],
    ['014', 'EXT_color_buffer_float', '32-bit float state'],
    ['015', 'EXT_color_buffer_float', '32-bit float state'],
    ['003', 'EXT_color_buffer_float,EXT_color_buffer_half_float', 'float render target'],
  ] as const) {
    await s.openLive(`?p=${id}&hide=${hide}`);
    const r = await state();
    check(`${id} without ${hide} is refused, on the page, with the reason`,
      !r.ok && r.shown && r.error.includes(says), `${r.format}: ${r.error.split('\n').pop()}`);
    check(`${id} and its loop has stopped`, r.moved === 0, `${r.moved} frames in 0.4 s`);
    // The public page has a loop of its own, and once had no guard.
    const site = await s.page.evaluate(async ([PLAYER, PIECES_URL]) => {
      const { Player } = await import(PLAYER) as typeof import('../site/player.ts');
      const { PIECES } = await import(PIECES_URL) as typeof import('../visualization/pieces.ts');
      const want = new URLSearchParams(location.search).get('p');
      return new Player().load(PIECES.find((p) => p.id === want)!, () => true)
        .then(() => 'loaded', (e: Error) => `${e.name}: ${e.message}`);
    }, [served('site/player.ts'), served('visualization/pieces.ts')] as const);
    check(`${id} is refused by the public page too`,
      site.startsWith('RefusedError') && site.includes(says), site);
  }
  const refusals = s.consoleErrors.splice(0);
  check('each refusal is also a console error', refusals.length === 4, `${refusals.length}`);

  // The control: the guard must not refuse a piece the device can draw.
  await s.openLive('?p=001&hide=EXT_float_blend,EXT_color_buffer_float');
  const fine = await state();
  check('001, which has no passes, still runs on half floats', fine.ok && !fine.shown,
    `${fine.format}: ${fine.error}`);
  await s.openLive('?p=003&hide=EXT_float_blend,EXT_color_buffer_float');
  const half = await state();
  check('003, which only loses smoothness, still runs on half floats', half.ok && half.format === 'RGBA16F',
    `${half.format}: ${half.error}`);
  check('no console errors from the pieces that run', s.consoleErrors.length === 0,
    s.consoleErrors.join('\n'));
} finally {
  await s.close();
}
