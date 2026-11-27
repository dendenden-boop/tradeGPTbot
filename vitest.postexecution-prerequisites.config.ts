import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

// Diagnostic for a disposable migration-73 cluster with the candidate SQL loaded by its owner.
export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: [
      'packages/database/test/fixtures/paper-postexecution-preparation-facts.diagnostic.ts',
    ],
    testNamePattern: /^phase13 successor prerequisites /u,
  },
});
