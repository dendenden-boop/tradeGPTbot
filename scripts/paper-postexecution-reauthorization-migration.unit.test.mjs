import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202612090001_paper_postexecution_reauthorization';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sql = (directory) =>
  readFileSync(`${root}/${directory}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');

it('adds reauthorization without changing migrations 1 through 80', () => {
  const names = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(names[80]).toBe(name);
  expect(hash(JSON.stringify(names.slice(0, 80).map((entry) => [entry, hash(sql(entry))])))).toBe(
    '5861ceed7819fda1de631f29e1250c5b2ad6fe38d1b6c31ca5dced22d154be4f',
  );
});

it('changes only the private reader and uses the current and historical epochs for separate checks', () => {
  const migration = sql(name);
  expect(migration.match(/^CREATE .* FUNCTION.*$/gmu)).toEqual([
    'CREATE OR REPLACE FUNCTION ctp_paper.postexecution_basis(p jsonb) RETURNS jsonb',
  ]);
  expect(migration).not.toMatch(
    /^\s*(?:GRANT|REVOKE|ALTER|DROP|INSERT\s+INTO|UPDATE\s|DELETE\s+FROM|TRUNCATE)\b/imu,
  );
  expect(migration).not.toContain('SECURITY DEFINER');
  const authorize = migration.indexOf(
    "p||jsonb_build_object('kind','PAPER_POSTEXECUTION_READ'),true)",
  );
  const lock = migration.indexOf(' FOR SHARE;');
  const reconstruct = migration.indexOf("'source',c.document_text::jsonb #> '{source,request}'");
  expect(authorize).toBeGreaterThan(0);
  expect(lock).toBeGreaterThan(authorize);
  expect(reconstruct).toBeGreaterThan(lock);
  expect(migration).toContain(
    `((c.document_text::jsonb #> '{source,request}')-'authorization') IS NOT DISTINCT FROM ((p->'source')-'authorization')`,
  );
});
