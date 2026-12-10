import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202612090002_paper_successor_execution_commit';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sql = (directory) =>
  readFileSync(`${root}/${directory}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');

it('deploys the closed writer without editing migrations 1 through 81', () => {
  const names = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(names[81]).toBe(name);
  expect(hash(JSON.stringify(names.slice(0, 81).map((entry) => [entry, hash(sql(entry))])))).toBe(
    '0f08283577079dcb0fea0399740012b7bbd5b56e111a0c322852a88b44c5ac35',
  );
});

it('keeps activation owner-only and adopts the private claim in the accounting transaction', () => {
  const migration = sql(name);
  expect(migration).not.toMatch(
    /^\s*(?:GRANT\s|INSERT INTO ctp_paper\.successor_execution_enabled)/imu,
  );
  for (const table of ['successor_execution_enabled', 'successor_execution_stage']) {
    expect(migration).toContain(`ALTER TABLE ctp_paper.${table} FORCE ROW LEVEL SECURITY;`);
    expect(migration).toContain(
      `REVOKE ALL ON ctp_paper.${table} FROM PUBLIC,ctp_paper_risk_admission;`,
    );
  }
  expect(migration).toContain('UNIQUE(tenant_id,attempt_id)');
  expect(migration).toContain('UNIQUE(tenant_id,reservation_id)');
  const rpc =
    /^CREATE OR REPLACE FUNCTION ctp_paper\.evaluate_and_reserve\(p jsonb\)[\s\S]+?^END \$\$;/mu.exec(
      migration,
    )?.[0];
  expect(rpc).toContain("p->>'kind'='PAPER_SUCCESSOR_EXECUTION_COMMIT'");
  expect(rpc).not.toContain('PAPER_SUCCESSOR_EXECUTION_STAGE');

  const commit = migration.slice(
    migration.indexOf('CREATE FUNCTION ctp_paper.successor_execution_commit('),
  );
  expect(commit).toContain('ctp_paper.execution_start_auth(');
  expect(commit).toContain('AND id=existing.account_id');
  expect(commit).toContain("RAISE EXCEPTION 'PAPER_ADMISSION_UNSUPPORTED'");
  const active = commit.indexOf('FROM ctp_paper.successor_execution_enabled');
  const claim = commit.indexOf('claimed:=ctp_paper.stage_successor_execution(');
  const accounting = commit.indexOf('INSERT INTO ctp_paper.execution_commit');
  const settle = commit.indexOf('SET CONSTRAINTS ALL IMMEDIATE;');
  expect(active).toBeGreaterThan(
    commit.indexOf("IF read_only THEN RETURN jsonb_build_object('kind','MISSING'"),
  );
  expect(claim).toBeGreaterThan(active);
  expect(accounting).toBeGreaterThan(claim);
  expect(settle).toBeGreaterThan(accounting);
});
