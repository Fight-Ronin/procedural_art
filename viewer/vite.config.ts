import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import { glslPlugin } from '../visualization/vite-plugin-glsl.ts';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The page for making a piece, and the one every tool drives. Never deployed: it
// writes presets into meta.json through its own dev server.
export default defineConfig({
  root: path.join(root, 'viewer'),
  plugins: [glslPlugin({ root })],
  server: { port: 5173, host: true, fs: { allow: [root] } },
});
