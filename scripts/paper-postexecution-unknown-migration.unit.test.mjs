import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202611300002_paper_postexecution_unknown';
const prior = '202611300001_paper_postexecution_not_sent';
const sql = (entry) =>
  readFileSync(`${root}/${entry}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const sha = (value) => createHash('sha256').update(value).digest('hex');

it('appends successor UNKNOWN after the exact 76-migration prefix', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[76]).toBe(name);
  expect(sha(JSON.stringify(entries.slice(0, 76).map((entry) => [entry, sha(sql(entry))])))).toBe(
    '6a6578867cc48aea4293fd956390c709641b213604fc5e841d2ad59c59e42874',
  );
});

it('limits writes to the coupled UNKNOWN causal graph and preserves the previous RPC routes', () => {
  const source = sql(name);
  expect(source.startsWith('BEGIN;\n')).toBe(true);
  expect(source.endsWith('\nCOMMIT;\n')).toBe(true);
  expect(source.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_unknown_journal',
  ]);
  expect(
    source.match(/^\s*(?:INSERT INTO|UPDATE) [a-z_]+\.[a-z_]+/gmu)?.map((line) => line.trim()),
  ).toEqual([
    'UPDATE ctp_portfolio.hold_watermark',
    'INSERT INTO ctp_portfolio.evidence',
    'INSERT INTO ctp_paper.admission_book_event',
    'INSERT INTO ctp_paper.admission_unknown_event',
    'UPDATE ctp_portfolio.book',
    'UPDATE ctp_paper.admission_book_head',
    'INSERT INTO ctp_portfolio.outbox',
    'INSERT INTO ctp_paper.postexecution_unknown_journal',
  ]);
  expect(source).not.toMatch(/^\s*(?:GRANT|DELETE FROM|DROP|TRUNCATE)\b/imu);
  expect(source).toContain(
    "append_reservation_state(s.tenant_id,s.reservation_id,j.event_id,1,'UNKNOWN',j.observed_ms)",
  );
  expect(source).toContain(
    'ALTER TABLE ctp_paper.postexecution_unknown_journal FORCE ROW LEVEL SECURITY;',
  );
  for (const [rpc, route] of [
    ['evaluate_and_reserve', 'PAPER_POSTEXECUTION_UNKNOWN'],
    ['reconcile_admission', 'PAPER_POSTEXECUTION_UNKNOWN_READ'],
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
        .join('\n'),
    ).toBe(previous);
  }
});
