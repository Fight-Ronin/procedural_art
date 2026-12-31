/**
 * WebP, by the browser that is already open.
 *
 * Node has no encoder and this repo adds no dependency for one, but every tool
 * that makes a picture has Chromium at hand. Reading the size back is a dozen
 * bytes of header, so that half needs no browser and the tests can ask any file.
 */
import type { Page } from 'playwright-core';
import type { Image } from './png.ts';

/** Side of a piece's `poster.webp`, in pixels: about a retina laptop's wall. */
export const POSTER = 1200;

export async function encodeWebp(page: Page, image: Image, quality: number): Promise<Buffer> {
  // In strips, as base64: one evaluate() argument of six million numbers is slow.
  const rows = 64, stride = image.width * 4;
  await page.evaluate(([w, h]) => {
    const c = document.createElement('canvas');
    c.id = 'pa-encode'; c.width = w; c.height = h; c.style.display = 'none';
    document.body.append(c);
  }, [image.width, image.height]);
  for (let y = 0; y < image.height; y += rows) {
    const part = image.data.subarray(y * stride, Math.min(image.height, y + rows) * stride);
    await page.evaluate(([y, w, b64]) => {
      const px = Uint8ClampedArray.from(atob(b64 as string), (ch) => ch.charCodeAt(0));
      (document.getElementById('pa-encode') as HTMLCanvasElement).getContext('2d')!
        .putImageData(new ImageData(px, w as number), 0, y as number);
    }, [y, image.width, Buffer.from(part).toString('base64')]);
  }
  const url = await page.evaluate((q: number) => {
    const c = document.getElementById('pa-encode') as HTMLCanvasElement;
    const out = c.toDataURL('image/webp', q);
    c.remove();
    return out;
  }, quality);
  if (!url.startsWith('data:image/webp')) throw new Error('this browser does not encode WebP');
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** Width and height from the header, or null when it is not a WebP file. */
export function webpSize(b: Buffer): [number, number] | null {
  if (b.length < 30 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') return null;
  switch (b.toString('latin1', 12, 16)) {
    case 'VP8 ': return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    case 'VP8L': { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
    case 'VP8X': return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    default: return null;
  }
}
