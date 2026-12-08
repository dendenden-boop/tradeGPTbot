import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202612080001_paper_postexecution_start_origin';
const sql = () => readFileSync(`${root}/${name}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');

it('installs START transaction provenance as migration 79', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[77]).toBe('202612030001_paper_postexecution_start_ambiguity');
  expect(entries[78]).toBe(name);
});

it('records only the actual transaction of a new START with tenant fencing', () => {
  const migration = sql();
  expect(migration.match(/^(?:BEGIN|COMMIT);$/gmu)).toEqual(['BEGIN;', 'COMMIT;']);
  expect(migration.match(/^CREATE TABLE \S+/gmu)).toEqual([
    'CREATE TABLE ctp_paper.postexecution_start_origin',
  ]);
  expect(migration.match(/^CREATE FUNCTION \S+/gmu)).toEqual([
    'CREATE FUNCTION ctp_paper.record_postexecution_start_origin()',
  ]);
  expect(migration).toContain('FORCE ROW LEVEL SECURITY');
  expect(migration).toContain(
    'REFERENCES ctp_paper.postexecution_start_journal(tenant_id,event_id)',
  );
  expect(migration).toContain(
    'CREATE TRIGGER record_postexecution_start_origin AFTER INSERT ON ctp_paper.postexecution_start_journal',
  );
  expect(migration).toContain('VALUES(NEW.tenant_id,NEW.event_id,pg_current_xact_id());');
  expect(migration.match(/^[ \t]*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.postexecution_start_origin(tenant_id,event_id,transaction_id)',
  ]);
  expect(migration).not.toMatch(
    /^[ \t]*(?:CREATE OR REPLACE|GRANT|UPDATE|DELETE FROM|DROP|TRUNCATE)\b/imu,
  );
  expect(migration).not.toContain('SECURITY DEFINER');
});
