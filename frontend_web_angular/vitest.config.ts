import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The first test of a heavy component also pays for its compilation: with a
    // cold cache (fresh clone, CI) the default 5 s is not enough.
    testTimeout: 20000,
  },
});
