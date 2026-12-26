import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

/** Talks to the real services. Run it when something stops playing or being found. */
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['tests/live/*.test.ts'], environment: 'node', testTimeout: 45_000 },
});
