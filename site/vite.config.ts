import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import { glslPlugin } from '../visualization/vite-plugin-glsl.ts';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Relative base: the same build serves from a GitHub Pages subpath and from any other folder.
export default defineConfig({
  root: path.join(root, 'site'),
  base: './',
  plugins: [glslPlugin({ root })],
  server: { fs: { allow: [root] } },
  build: { target: 'es2022', outDir: path.join(root, 'dist-site'), emptyOutDir: true, assetsInlineLimit: 0 },
});
