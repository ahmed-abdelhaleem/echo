import { defineConfig } from 'vitest/config';
import { playLog } from './tools/play-log-plugin';

/** Play recordings land in playlogs/; the dev server must not watch its own writing. */
const watch = { ignored: ['**/playlogs/**'] };

export default defineConfig({
  base: './',
  // Dev-server only: receives recordings from src/review/recorder.ts (see tools/play-log-plugin.ts).
  plugins: [playLog()],
  // ECHO_NO_HMR keeps automated play-tests from being reloaded by an edit.
  server: process.env.ECHO_NO_HMR ? { hmr: false, watch } : { watch },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
