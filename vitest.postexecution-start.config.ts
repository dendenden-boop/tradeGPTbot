import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

// Successor START uses migration 75. The explicit upgrade seed uses 74.
export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: ['packages/database/test/fixtures/paper-postexecution-start.diagnostic.ts'],
    testNamePattern: /^phase13 successor START /u,
  },
});
