import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

// Uses a disposable database with migration 74 and the diagnostic START SQL.
export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: ['packages/database/test/fixtures/paper-postexecution-start.diagnostic.ts'],
    testNamePattern: /^phase13 successor START /u,
  },
});
