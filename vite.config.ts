import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained index.html: opens from disk or any static host.
export default defineConfig({ base: './', plugins: [viteSingleFile()] });
