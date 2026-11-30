import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: ['packages/database/test/fixtures/paper-postexecution-unknown.diagnostic.ts'],
    testNamePattern: /^phase13 successor AFTER_START /u,
  },
});
