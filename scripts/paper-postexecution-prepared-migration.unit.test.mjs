import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202611290001_paper_postexecution_prepared';
const sql = (entry) =>
  readFileSync(`${root}/${entry}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const sha = (value) => createHash('sha256').update(value).digest('hex');

it('appends only the successor PREPARED migration after the unchanged 73-file prefix', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries.slice(73)).toEqual([name]);
  expect(sha(JSON.stringify(entries.slice(0, 73).map((entry) => [entry, sha(sql(entry))])))).toBe(
    '692eab432164f8cf525ea5b2d63f492ecef688db0a79cff9aa821a4e9c217039',
  );
});

it('adds only a private immutable journal and preserves the existing admission routes', () => {
  const source = sql(name);
  expect(source.startsWith('BEGIN;\n')).toBe(true);
  expect(source.endsWith('\nCOMMIT;\n')).toBe(true);
  expect(source.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_preparation_journal',
  ]);
  expect(source.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.postexecution_preparation_journal',
  ]);
  expect(source).not.toMatch(/^\s*(?:GRANT|UPDATE\s+\S+\s+SET|DELETE FROM|DROP|TRUNCATE)\b/imu);
  expect(source).toContain(
    'ALTER TABLE ctp_paper.postexecution_preparation_journal FORCE ROW LEVEL SECURITY;',
  );
  expect(source).toContain(
    'REVOKE ALL ON ctp_paper.postexecution_preparation_journal FROM PUBLIC,ctp_paper_risk_admission;',
  );
  for (const [rpc, prior, introduced] of [
    [
      'evaluate_and_reserve',
      '202611240001_paper_postexecution_reservation',
      ['PAPER_POSTEXECUTION_PREPARE'],
    ],
    [
      'reconcile_admission',
      '202611250001_paper_postexecution_preparation_basis',
      [
        'PAPER_POSTEXECUTION_PREPARATION_FACTS_READ',
        'PAPER_POSTEXECUTION_PREPARATION_CHECK',
        'PAPER_POSTEXECUTION_PREPARED_READ',
      ],
    ],
  ]) {
    const definition = (text) =>
      new RegExp(
        '^CREATE (?:OR REPLACE )?FUNCTION ctp_paper\\.' +
          rpc +
          '\\(p jsonb\\)[\\s\\S]+?^END \\$\\$;',
        'mu',
      ).exec(text)?.[0];
    const original = definition(sql(prior));
    const after = definition(source);
    expect(original).toBeDefined();
    expect(after).toBeDefined();
    for (const op of introduced) expect(after).toContain(" IF p->>'kind'='" + op + "'");
    const remaining = after
      .split('\n')
      .filter((line) => !introduced.some((op) => line.includes("'" + op + "'")))
      .join('\n');
    expect(remaining.replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION')).toBe(
      original.replace('CREATE OR REPLACE FUNCTION', 'CREATE FUNCTION'),
    );
  }
});
