import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = 'packages/database/prisma/migrations';
const name = '202612100001_paper_successor_terminal_release';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const sql = (directory) =>
  readFileSync(`${root}/${directory}/migration.sql`, 'utf8').replaceAll('\r\n', '\n');

it('adds terminal release without editing migrations 1 through 82', () => {
  const names = readdirSync(root)
    .filter((entry) => /^\d/u.test(entry))
    .sort();
  expect(names[82]).toBe(name);
  expect(hash(JSON.stringify(names.slice(0, 82).map((entry) => [entry, hash(sql(entry))])))).toBe(
    '2e205371de9d5b4048fcc513ba5bfa1bd0cbcd12e0fd3434ffdc3e59c4a5dd03',
  );
});

it('derives absence by reservation, installs a forward fence and changes only collateral on release', () => {
  const migration = sql(name);
  expect(migration).toContain(
    'ALTER TABLE ctp_paper.successor_terminal_release FORCE ROW LEVEL SECURITY;',
  );
  expect(migration).toContain(
    'REVOKE ALL ON ctp_paper.successor_terminal_release FROM PUBLIC,ctp_paper_risk_admission;',
  );
  expect(
    migration.match(
      /BEFORE INSERT ON ctp_paper\.(?:postexecution_\w+|successor_execution_stage)/gu,
    ),
  ).toHaveLength(7);
  expect(migration).toContain(
    'FROM ctp_paper.execution_commit WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id',
  );
  expect(migration).toContain(
    'DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ctp_paper.check_successor_terminal_cause()',
  );
  const release = migration
    .split('CREATE FUNCTION ctp_paper.release_unexecuted_successor(')[1]
    .split('\nEND $$;')[0];
  expect(
    release.match(/^\s*(?:INSERT INTO|UPDATE|DELETE FROM) [^\s(]+/gmu)?.map((line) => line.trim()),
  ).toEqual([
    'INSERT INTO ctp_paper.successor_terminal_release',
    'UPDATE ctp_portfolio.hold_watermark',
    'INSERT INTO ctp_portfolio.evidence',
    'INSERT INTO ctp_portfolio.outbox',
    'INSERT INTO ctp_paper.admission_book_event',
    'UPDATE ctp_portfolio.book',
    'UPDATE ctp_paper.admission_book_head',
  ]);
  expect(migration).not.toMatch(/^\s*GRANT\s/imu);
});
