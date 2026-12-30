import type { FloatFormat } from './fbo.ts';
import type { PassSpec } from '../graph/chain.ts';
import { volumeGap } from './volume.ts';

/**
 * What a piece needs from the device, checked before anything is compiled.
 *
 * Every one of these failures is SILENT in GL. A missing blend extension makes
 * the point draw an INVALID_OPERATION nobody reads, and the deposit stays
 * black. A half-float target takes every write and rounds it. The picture still
 * comes up, it is just not the piece — so the answer has to be a refusal that
 * says why, on the page, instead of a picture that is wrong.
 */
export interface DeviceCaps {
  format: Pick<FloatFormat, 'name' | 'usable'>;
  /** EXT_float_blend: additive blending into a 32-bit float target. */
  floatBlend: boolean;
  /** What volume passes need and this device lacks, by name, or null. */
  volumeGap?: string | null;
}

export interface DeviceNeeds {
  passes: Pick<PassSpec, 'id' | 'kind'>[];
  meshes?: { id: string }[];
  /** meta.json "precision". See PieceMeta.precision. */
  precision?: 'float32';
}

export function deviceCaps(gl: WebGL2RenderingContext, format: FloatFormat): DeviceCaps {
  return { format, floatBlend: gl.getExtension('EXT_float_blend') !== null, volumeGap: volumeGap(gl) };
}

/** Why this device cannot draw the piece, or null if it can. */
export function whyRefused(needs: DeviceNeeds, caps: DeviceCaps): string | null {
  const { format, floatBlend } = caps;

  // Before the precision rule: with no float target at all, that is the thing
  // to say. State clamped to 0..1 in 256 steps is not a simulation.
  if (needs.meshes?.length && !format.usable) {
    return `this piece adds light in a float render target; this device offers only ${format.name}`;
  }
  if (needs.passes.length > 0 && !format.usable) {
    return `this piece is a simulation and needs a float render target; ` +
      `this device offers only ${format.name} (no EXT_color_buffer_float)`;
  }

  if (needs.precision === 'float32' && format.name !== 'RGBA32F') {
    return `this piece needs 32-bit float state ("precision": "float32"); ` +
      `this device offers only ${format.name}, which would draw a wrong picture ` +
      `rather than a coarser one`;
  }

  if (caps.volumeGap && needs.passes.some((p) => p.kind === 'volume')) {
    return `this piece simulates a volume, which needs ${caps.volumeGap}; this device does not offer it`;
  }

  // Only for 32-bit targets: blending into RGBA16F is part of the half-float
  // extension itself, so a 16F device runs an ordinary scatter piece.
  const points = [...needs.passes.filter((p) => p.kind === 'points'), ...(needs.meshes ?? [])].map((p) => p.id);
  if (points.length > 0 && format.name === 'RGBA32F' && !floatBlend) {
    return `pass ${points.join(', ')} adds light into a 32-bit float target, ` +
      `which needs EXT_float_blend; without it nothing is deposited and the ` +
      `picture is black`;
  }
  return null;
}
