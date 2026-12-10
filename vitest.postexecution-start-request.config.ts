import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: ['packages/database/test/fixtures/paper-postexecution-start-request.diagnostic.ts'],
    testNamePattern: /^phase13 successor (?:START (?:request|ambiguity)|upgrade seed) /u,
  },
});
