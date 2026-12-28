import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Self-contained pages: they open from disk or any static host. index.html is the game, audience.html the small page for
// phones, which `--mode audience` builds and adds to the same folder.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [viteSingleFile()],
  build: mode === 'audience' ? { rolldownOptions: { input: 'audience.html' }, emptyOutDir: false } : {},
  // Whole games are simulated, which can take many times longer on a small CI machine than here.
  test: { testTimeout: 300_000 },
}));
