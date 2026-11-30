import { defineConfig } from 'vitest/config';
import native from './vitest.database.config.js';

export default defineConfig({
  ...native,
  test: {
    ...native.test,
    include: ['packages/database/test/fixtures/paper-postexecution-not-sent.diagnostic.ts'],
    testNamePattern: /^phase13 successor NOT_SENT /u,
  },
});
