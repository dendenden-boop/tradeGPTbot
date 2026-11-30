import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const prior = '202611290001_paper_postexecution_prepared';
const name = '202611290002_paper_postexecution_start';
const sql = (entry) =>
  readFileSync(`${root}/${entry}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const sha = (value) => createHash('sha256').update(value).digest('hex');

it('appends only the successor START migration after the unchanged 74-file prefix', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries.slice(74)).toEqual([name]);
  expect(sha(JSON.stringify(entries.slice(0, 74).map((entry) => [entry, sha(sql(entry))])))).toBe(
    'f38f4d4e2bf7796e5e2e24f9364eff78fac7419da00c1bd0b79944e1885b645a',
  );
});

it('adds only private START history and preserves the exact existing admission routes', () => {
  const source = sql(name);
  expect(source.startsWith('BEGIN;\n')).toBe(true);
  expect(source.endsWith('\nCOMMIT;\n')).toBe(true);
  expect(source.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_start_journal',
  ]);
  expect(source.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.postexecution_start_journal',
  ]);
  expect(source).not.toMatch(/^\s*(?:GRANT|UPDATE\s+\S+\s+SET|DELETE FROM|DROP|TRUNCATE)\b/imu);
  expect(source).toContain(
    'ALTER TABLE ctp_paper.postexecution_start_journal FORCE ROW LEVEL SECURITY;',
  );
  expect(source).toContain(
    'REVOKE ALL ON ctp_paper.postexecution_start_journal FROM PUBLIC,ctp_paper_risk_admission;',
  );
  const previous = sql(prior);
  for (const [rpc, route] of [
    ['evaluate_and_reserve', 'PAPER_POSTEXECUTION_START'],
    ['reconcile_admission', 'PAPER_POSTEXECUTION_STARTED_READ'],
  ]) {
    const expression = new RegExp(
      '^CREATE OR REPLACE FUNCTION ctp_paper\\.' + rpc + '\\(p jsonb\\)[\\s\\S]+?^END \\$\\$;',
      'mu',
    );
    const original = expression.exec(previous)?.[0];
    const after = expression.exec(source)?.[0];
    expect(original).toBeDefined();
    expect(after).toBeDefined();
    const lines = after.split('\n');
    const introduced = (line) => line.includes("'" + route + "'");
    expect(lines.filter(introduced)).toHaveLength(1);
    expect(lines.filter((line) => !introduced(line)).join('\n')).toBe(original);
  }
});
