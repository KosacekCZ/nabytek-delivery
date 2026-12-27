import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html: opens from disk or any static host.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  // Whole games are simulated, which can take many times longer on a small CI machine than here.
  test: { testTimeout: 300_000 },
});
