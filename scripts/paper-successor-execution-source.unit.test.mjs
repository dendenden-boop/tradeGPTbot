import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const previous = '202612030001_paper_postexecution_start_ambiguity';
const publishedOrigin = '202612080001_paper_postexecution_start_origin';
const sourceMigration = '202612080002_paper_successor_execution_source';
const source = `${root}/${sourceMigration}/migration.sql`;
const stage = 'packages/database/test/fixtures/paper-successor-execution-stage.sql';
const writer = 'packages/database/test/fixtures/paper-successor-execution-writer.sql';
const readSql = (name) =>
  readFileSync(`${root}/${name}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');
const digest = (data) => createHash('sha256').update(data).digest('hex');

it('adds the successor source after the intact 79-migration prefix', () => {
  const entries = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(entries[77]).toBe(previous);
  expect(entries[78]).toBe(publishedOrigin);
  expect(entries[79]).toBe(sourceMigration);
  expect(
    digest(JSON.stringify(entries.slice(0, 79).map((name) => [name, digest(readSql(name))]))),
  ).toBe('65780b6534cef4ddfe6564b89437e18e89d51de3006c638728533297682417b0');
});

it('extends only the read RPC and uses the migrated START provenance without writing it', () => {
  const migration = readFileSync(source, 'utf8').replaceAll('\r\n', '\n');
  const readRpc =
    /^CREATE OR REPLACE FUNCTION ctp_paper\.reconcile_admission\(p jsonb\)[\s\S]+?^END \$\$;/mu;
  const route =
    " IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_SOURCE_READ' THEN RETURN ctp_paper.successor_execution_source(p); END IF;\n";
  expect(readRpc.exec(migration)?.[0]?.replace(route, '')).toBe(
    readRpc.exec(readSql(previous))?.[0],
  );
  expect(migration).toContain(route);
  for (const helper of ['derive_successor_execution_effects', 'successor_execution_source'])
    expect(migration).toContain(
      `REVOKE ALL ON FUNCTION ctp_paper.${helper}(jsonb) FROM PUBLIC,ctp_paper_risk_admission;`,
    );
  expect(migration.match(/^CREATE (?:OR REPLACE )?FUNCTION [^(]+/gmu)).toEqual([
    'CREATE FUNCTION ctp_paper.derive_successor_execution_effects',
    'CREATE FUNCTION ctp_paper.successor_execution_source',
    'CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission',
  ]);
  expect(migration.match(/^(?:BEGIN|COMMIT);$/gmu)).toEqual(['BEGIN;', 'COMMIT;']);
  expect(migration).toContain('FROM ctp_paper.postexecution_start_origin');
  expect(migration).not.toMatch(
    /^\s*(?:CREATE (?:TABLE|(?:CONSTRAINT )?TRIGGER)|ALTER|INSERT INTO|UPDATE|DELETE FROM|TRUNCATE|DROP|GRANT)\b/imu,
  );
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

it('uses the existing accounting writer and keeps the preceding RPC routes intact', () => {
  const fixture = readFileSync(writer, 'utf8').replaceAll('\r\n', '\n');
  const withoutCommit = fixture.replaceAll(
    /^ IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_COMMIT' THEN RETURN ctp_paper\.successor_execution_commit\(p,(?:true|false)\); END IF;\n/gmu,
    '',
  );
  const rpc =
    /^CREATE OR REPLACE FUNCTION ctp_paper\.(?:evaluate_and_reserve|reconcile_admission)\(p jsonb\)[\s\S]+?^END \$\$;/gmu;
  const earlierRoutes = [stage, source].flatMap((path) =>
    readFileSync(path, 'utf8').replaceAll('\r\n', '\n').match(rpc),
  );
  expect(fixture.match(rpc)).toHaveLength(2);
  expect(withoutCommit.match(rpc)).toEqual(earlierRoutes);
  expect(fixture.match(/^\s*INSERT INTO \S+/gmu)?.map((line) => line.trim())).toEqual([
    'INSERT INTO ctp_paper.execution_commit(tenant_id,execution_key,request,authorization_epochs)',
  ]);
  expect(fixture).not.toMatch(/^\s*(?:UPDATE|DELETE FROM|TRUNCATE|GRANT)\b/imu);
  expect(fixture).not.toMatch(
    /^CREATE (?:OR REPLACE )?FUNCTION ctp_paper\.apply_execution_commit\(/mu,
  );
  expect(fixture).toContain(
    'ctp_paper.successor_execution_commit(jsonb,boolean) FROM PUBLIC,ctp_paper_risk_admission;',
  );
});
