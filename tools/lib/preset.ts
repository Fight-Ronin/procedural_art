/**
 * Named looks, resolved for the headless renderers; every CLI refuses alike.
 *
 * A preset reproduces exactly or nothing renders. ParamStore ignores unknown names
 * and clamps values out of range, which is right for a URL and wrong here: a
 * renamed uniform would silently turn a print into another picture.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { ROOT } from './session.ts';

export interface Preset {
  name: string;
  values: Record<string, unknown>;
}

interface PresetMeta {
  /**
   * The look every headless renderer uses unless `--preset` overrides it.
   *
   * One field rather than one per output block. A person who has just found a
   * good look should not have to remember to name it in `still`, `poster`
   * and `video` separately — the overwhelmingly common case is that a
   * piece has one canonical appearance, and the CLI flag covers the rest.
   */
  preset?: string;
  presets?: Preset[];
  run?: { strata?: number };
}

/** The literal `--preset` value meaning "the shader's declared defaults". */
export const PRESET_NONE = 'none';

export function readMeta(dir: string): PresetMeta {
  return JSON.parse(readFileSync(path.join(ROOT, dir, 'meta.json'), 'utf8')) as PresetMeta;
}

/**
 * Which preset a run should use: the flag if given, else the piece's own
 * declaration, else none.
 *
 * `--preset none` is spelled out rather than left to "pass nothing", because
 * "nothing" already means "whatever meta.json says" — and overriding a piece
 * that declares a preset back to bare defaults is a thing you genuinely want
 * when comparing a look against the shader's baseline.
 */
export function chosenPreset(meta: PresetMeta, flag: string | undefined): string | null {
  const name = flag ?? meta.preset;
  if (!name || name === PRESET_NONE) return null;
  return name;
}

/**
 * Look up a preset by name, or explain what is actually on offer.
 *
 * The listing in the error matters more than the refusal does. A typo and a
 * preset that was never captured produce the same message from the renderer's
 * point of view, and the difference — "you meant `dusk`" versus "this piece has
 * none yet" — is exactly what the available list shows at a glance.
 */
export function resolvePreset(meta: PresetMeta, name: string, where: string): Preset {
  const presets = meta.presets ?? [];
  const found = presets.find((p) => p.name === name);
  if (found) return found;

  const available = presets.map((p) => p.name);
  throw new Error(
    `${where}: no preset named ${JSON.stringify(name)}\n` +
      (available.length
        ? `  available: ${available.join(', ')}`
        : '  this piece has no presets yet — capture one in the viewer') +
      `\n  (--preset ${PRESET_NONE} renders the shader's declared defaults)`,
  );
}

/**
 * Apply a preset to a loaded page, refusing anything that did not land exactly.
 *
 *   unknown      the preset names a parameter the piece no longer declares
 *   changed      the value was clamped, rounded or fell through an enum
 *   unspecified  the piece declares a parameter the preset does not name, so the
 *                preset now means whatever the new default makes it mean
 *
 * All are reported by parameter name. The fix is to capture the preset again
 * (tools/capture.ts) or to put the range back.
 */
export async function applyPreset(page: Page, preset: Preset, where: string): Promise<void> {
  const miss = await page.evaluate(
    (values: Record<string, unknown>) => window.__pa.loadValues(values),
    preset.values,
  );

  const declared = await page.evaluate(
    () => window.__pa.store.specs.map((s: { name: string }) => s.name),
  ) as string[];
  const unspecified = declared.filter((n) => !(n in preset.values));

  const problems: string[] = [];
  if (miss.unknown.length) {
    problems.push(`  names the piece does not declare: ${miss.unknown.join(', ')}`);
  }
  if (miss.changed.length) {
    problems.push(`  values that did not survive the parameter's range: ${miss.changed.join(', ')}`);
  }
  if (unspecified.length) {
    problems.push(
      `  parameters the piece declares that this preset does not name: ${unspecified.join(', ')}\n` +
      '    (they fall back to the shader defaults, so the preset no longer pins one picture)');
  }
  if (problems.length) {
    throw new Error(
      `${where}: preset ${JSON.stringify(preset.name)} does not fit this piece\n` +
        `${problems.join('\n')}\n` +
        `  the preset is stale — re-capture it:  npm run capture -- <id> ${preset.name}`,
    );
  }
}

/**
 * The whole flow, since all four CLIs want exactly the same six lines: pick the
 * name, resolve it, apply it, and say on stdout which look is being rendered.
 *
 * Returns the preset name for the caller's own logging, or null for defaults.
 */
export async function usePreset(
  page: Page,
  meta: PresetMeta,
  flag: string | undefined,
  where: string,
): Promise<string | null> {
  const name = chosenPreset(meta, flag);
  if (!name) return null;
  await applyPreset(page, resolvePreset(meta, name, where), where);
  return name;
}
