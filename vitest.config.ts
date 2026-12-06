import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Source tests only: tsc -b also emits compiled copies into dist/.
    include: ['packages/*/src/**/*.test.ts'],
  },
});
