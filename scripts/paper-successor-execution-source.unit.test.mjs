import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const previous = '202612030001_paper_postexecution_start_ambiguity';
const source = 'packages/database/test/fixtures/paper-successor-execution-source.sql';
const stage = 'packages/database/test/fixtures/paper-successor-execution-stage.sql';
const readSql = (name) =>
  readFileSync(`${root}/${name}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const digest = (data) => createHash('sha256').update(data).digest('hex');

it('keeps the 78-migration prefix intact while developing the successor execution read', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[77]).toBe(previous);
  expect(
    digest(JSON.stringify(entries.slice(0, 78).map((name) => [name, digest(readSql(name))]))),
  ).toBe('04e76f422051f8d7daa7747f9ef02e51a8aef0f4f37a569eaacc8e01f65ab6f3');
});

it('preserves the existing RPCs and writes only START transaction provenance', () => {
  const migration = readFileSync(source, 'utf8').replaceAll('\r\n', '\n');
  const readRpc =
    /^CREATE OR REPLACE FUNCTION ctp_paper\.reconcile_admission\(p jsonb\)[\s\S]+?^END \$\$;/mu;
  const route =
    " IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_SOURCE_READ' THEN RETURN ctp_paper.successor_execution_source(p); END IF;\n";
  expect(readRpc.exec(migration)?.[0]?.replace(route, '')).toBe(
    readRpc.exec(readSql(previous))?.[0],
  );
  expect(migration).toContain(route);
  expect(migration).toContain(
    'REVOKE ALL ON FUNCTION ctp_paper.successor_execution_source(jsonb) FROM PUBLIC,ctp_paper_risk_admission;',
  );
  expect(migration.match(/^(?:BEGIN|COMMIT);$/gmu)).toEqual(['BEGIN;', 'COMMIT;']);
  expect(migration.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.postexecution_start_origin(tenant_id,event_id,transaction_id)',
  ]);
  expect(migration.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_start_origin',
  ]);
  expect(migration).not.toMatch(/^\s*(?:UPDATE|DELETE FROM|TRUNCATE|DROP|GRANT)\b/imu);
  expect(migration).not.toContain('FUNCTION ctp_paper.evaluate_and_reserve(');
});

it('stages execution privately and keeps the prior write routes byte-for-byte', () => {
  const migration = readFileSync(stage, 'utf8').replaceAll('\r\n', '\n');
  const writeRpc =
    /^CREATE OR REPLACE FUNCTION ctp_paper\.evaluate_and_reserve\(p jsonb\)[\s\S]+?^END \$\$;/mu;
  const route =
    " IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_STAGE' THEN RETURN ctp_paper.stage_successor_execution(p); END IF;\n";
  expect(migration).toContain(route);
  expect(writeRpc.exec(migration)?.[0]?.replace(route, '')).toBe(
    writeRpc.exec(readSql(previous))?.[0],
  );
  expect(migration.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.successor_execution_stage(',
  ]);
  expect(migration).not.toMatch(/^\s*(?:UPDATE|DELETE FROM|TRUNCATE|DROP|GRANT)\b/imu);
  expect(migration).toContain('REVOKE ALL ON ctp_paper.successor_execution_stage');
});
