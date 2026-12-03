import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202612030001_paper_postexecution_start_ambiguity';
const prior = '202611300002_paper_postexecution_unknown';
const sql = (entry) =>
  readFileSync(`${root}/${entry}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const sha = (value) => createHash('sha256').update(value).digest('hex');

it('installs START request and ambiguity after the immutable 77-migration prefix', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[77]).toBe(name);
  expect(sha(JSON.stringify(entries.slice(0, 77).map((entry) => [entry, sha(sql(entry))])))).toBe(
    '6a62647be015b1a18c1b231851bf29ff9348f87bdbd92380d1ba4ed0e2b0a581',
  );
});

it('installs the two private journals atomically and extends the existing fixed RPCs', () => {
  const source = sql(name);
  expect(source.match(/^(?:BEGIN|COMMIT);$/gmu)).toEqual(['BEGIN;', 'COMMIT;']);
  expect(source.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_start_request',
    'CREATE TABLE ctp_paper.postexecution_start_ambiguity',
  ]);
  for (const table of ['postexecution_start_request', 'postexecution_start_ambiguity']) {
    expect(source).toContain(`ALTER TABLE ctp_paper.${table} FORCE ROW LEVEL SECURITY;`);
    expect(source).toContain(
      `REVOKE ALL ON ctp_paper.${table} FROM PUBLIC,ctp_paper_risk_admission;`,
    );
  }
  expect(source).not.toMatch(/^\s*(?:GRANT|DELETE FROM|DROP|TRUNCATE)\b/imu);
  expect(
    source.match(/^\s*(?:INSERT INTO|UPDATE) [a-z_]+\.[a-z_]+/gmu)?.map((line) => line.trim()),
  ).toEqual([
    'INSERT INTO ctp_paper.postexecution_start_request',
    'INSERT INTO ctp_paper.postexecution_start_ambiguity',
    'UPDATE ctp_portfolio.hold_watermark',
    'INSERT INTO ctp_portfolio.evidence',
    'INSERT INTO ctp_paper.admission_book_event',
    'INSERT INTO ctp_paper.admission_unknown_event',
    'UPDATE ctp_portfolio.book',
    'UPDATE ctp_paper.admission_book_head',
    'INSERT INTO ctp_portfolio.outbox',
  ]);
  for (const [rpc, suffix] of [
    ['evaluate_and_reserve', ''],
    ['reconcile_admission', '_READ'],
  ]) {
    const definition = new RegExp(
      '^CREATE OR REPLACE FUNCTION ctp_paper\\.' + rpc + '\\(p jsonb\\)[\\s\\S]+?^END \\$\\$;',
      'mu',
    );
    const retained = definition.exec(sql(prior))?.[0];
    const extended = definition.exec(source)?.[0]?.split('\n');
    expect(retained).toBeDefined();
    for (const name of ['REQUEST', 'AMBIGUITY'])
      expect(
        extended?.filter((line) => line.includes(`'PAPER_POSTEXECUTION_START_${name}${suffix}'`)),
      ).toHaveLength(1);
    expect(
      extended
        ?.filter((line) => !/p->>'kind'='PAPER_POSTEXECUTION_START_(REQUEST|AMBIGUITY)/u.test(line))
        .join('\n'),
    ).toBe(retained);
  }
});
