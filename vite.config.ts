// The studio: the page for making a piece, and the one every tool drives.
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'vite';
import { glslPlugin } from './visualization/vite-plugin-glsl.ts';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  plugins: [glslPlugin({ root })],
  server: { port: 5173, host: true },
  build: { target: 'es2022' },
});
