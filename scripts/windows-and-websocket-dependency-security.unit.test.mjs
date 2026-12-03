import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const fromPackage = (directory) =>
  createRequire(new URL(`../packages/${directory}/package.json`, import.meta.url));

it('resolves the patched Windows process dependency through all installed callers', () => {
  const eslint = createRequire(require.resolve('eslint'));
  const argon2 = createRequire(fromPackage('auth').resolve('argon2'));
  // cross-env has an import-only entrypoint. Use the real package directory
  // to resolve its dependency without executing the CLI.
  const crossEnvManifest = argon2.resolve
    .paths('cross-env')
    .map((directory) => join(directory, 'cross-env', 'package.json'))
    .find(existsSync);
  expect(crossEnvManifest).toBeDefined();
  const crossEnv = createRequire(realpathSync(crossEnvManifest));
  const prisma = createRequire(fromPackage('database').resolve('prisma/package.json'));
  const prismaDev = createRequire(prisma.resolve('@prisma/dev'));
  const foreground = createRequire(prismaDev.resolve('foreground-child'));

  expect(
    [eslint, crossEnv, foreground].map((caller) => caller('cross-spawn/package.json').version),
  ).toEqual(['7.1.2', '7.1.2', '7.1.2']);
});

it('resolves the patched WebSocket dependency through the five production packages', () => {
  for (const directory of [
    'exchange-binance',
    'exchange-bybit',
    'exchange-htx',
    'exchange-okx',
    'market-data',
  ]) {
    expect(fromPackage(directory)('ws/package.json').version).toBe('8.23.0');
  }
});
