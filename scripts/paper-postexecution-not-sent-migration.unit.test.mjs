import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202611300001_paper_postexecution_not_sent';
const prior = '202611290002_paper_postexecution_start';
const sql = (entry) =>
  readFileSync(`${root}/${entry}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const sha = (value) => createHash('sha256').update(value).digest('hex');

it('keeps the exact 75 predecessors and appends the successor NOT_SENT migration', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[75]).toBe(name);
  expect(sha(JSON.stringify(entries.slice(0, 75).map((entry) => [entry, sha(sql(entry))])))).toBe(
    '6b0aadef49cccc034b4631fd63d5342249a8ee63e875c14c735ca2043b8ccb03',
  );
});

it('adds only private stop history and guards the existing START route', () => {
  const source = sql(name);
  expect(source.startsWith('BEGIN;\n')).toBe(true);
  expect(source.endsWith('\nCOMMIT;\n')).toBe(true);
  expect(source.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_not_sent_journal',
  ]);
  expect(source.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.postexecution_not_sent_journal',
  ]);
  expect(source).not.toMatch(/^\s*(?:GRANT|UPDATE\s+\S+\s+SET|DELETE FROM|DROP|TRUNCATE)\b/imu);
  expect(source).toContain(
    'ALTER TABLE ctp_paper.postexecution_not_sent_journal FORCE ROW LEVEL SECURITY;',
  );
  for (const [rpc, route] of [
    ['evaluate_and_reserve', 'PAPER_POSTEXECUTION_NOT_SENT'],
    ['reconcile_admission', 'PAPER_POSTEXECUTION_NOT_SENT_READ'],
  ]) {
    const expression = new RegExp(
      '^CREATE OR REPLACE FUNCTION ctp_paper\\.' + rpc + '\\(p jsonb\\)[\\s\\S]+?^END \\$\\$;',
      'mu',
    );
    const previous = expression.exec(sql(prior))?.[0];
    const after = expression.exec(source)?.[0];
    expect(previous).toBeDefined();
    expect(after).toBeDefined();
    const introduced = (line) => line.includes(`'${route}'`);
    expect(after.split('\n').filter(introduced)).toHaveLength(1);
    expect(
      after
        .split('\n')
        .filter((line) => !introduced(line))
        .join('\n')
        .replace(
          'postexecution_start_after_stop_check(p)',
          'postexecution_start_journal_call(p,false)',
        ),
    ).toBe(previous);
  }
});
