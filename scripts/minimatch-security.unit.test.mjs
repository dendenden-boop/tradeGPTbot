import { expect, it } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const eslint = createRequire(require.resolve('eslint'));
const configArray = createRequire(eslint.resolve('@eslint/config-array'));
const typescript = createRequire(require.resolve('typescript-eslint'));
const parser = createRequire(typescript.resolve('@typescript-eslint/parser'));
const estree = createRequire(parser.resolve('@typescript-eslint/typescript-estree'));
const consumers = [eslint, configArray, estree];

it('resolves patched minimatch for every actual ESLint and TypeScript parser consumer', () => {
  for (const consumer of consumers) {
    expect(consumer('minimatch/package.json').version).toBe('11.0.8');
  }
});

it('rejects globpart preprocessing that exceeds the requested expansion limit', () => {
  // Six segments bound the pre-fix reproduction to 64 alternatives.
  const pattern = Array(6).fill('**/../a/b').join('/');
  for (const consumer of consumers) {
    const { Minimatch } = consumer('minimatch');
    const compile = () => new Minimatch(pattern, { optimizationLevel: 2, braceExpandMax: 4 });
    expect(compile).toThrow(RangeError);
    expect(compile).toThrow(/too many patterns/u);
  }
});

it('retains ordinary positive, negative, brace and dotfile glob semantics for the actual consumers', () => {
  for (const consumer of consumers) {
    const { minimatch, Minimatch } = consumer('minimatch');
    expect(minimatch('packages/paper-engine/src/risk.ts', '**/*.{ts,mjs}')).toBe(true);
    expect(minimatch('scripts/check-docs.mjs', '**/*.{ts,mjs}')).toBe(true);
    expect(minimatch('docs/phase-13/verification.md', '**/*.{ts,mjs}')).toBe(false);
    expect(minimatch('.github/workflows/ci.yml', '**/*.yml')).toBe(false);
    expect(minimatch('.github/workflows/ci.yml', '**/*.yml', { dot: true })).toBe(true);
    const optimized = new Minimatch('**/../a/b/**/../c/d', { optimizationLevel: 2 });
    expect(optimized.match('../a/b/../c/d')).toBe(true);
    expect(optimized.match('x/a/b/y/c/d')).toBe(true);
  }
});
