import assert from 'node:assert/strict';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';
import { verifyPaperSuccessorExecutionSourceStorage } from './paper-successor-execution-source-upgrade.mjs';

const privateHelpers = [
  'check_successor_execution_complete',
  'derive_successor_execution_commit',
  'execution_commit_receipt',
  'stage_successor_execution',
  'successor_execution_commit',
  'validate_execution_effect_rows',
  'validate_successor_execution_record',
];
const replacements = [
  'derive_execution_commit',
  'evaluate_and_reserve',
  'reconcile_admission',
  'validate_committed_execution',
  'validate_postexecution_commitment',
];
const tables = ['successor_execution_enabled', 'successor_execution_stage'];

export async function verifyPaperSuccessorExecutionCommitStorage(db, nonBypass) {
  await verifyPaperSuccessorExecutionSourceStorage(db, nonBypass, false);
  const { rows: privateTables } = await db.query(
    `SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,
       has_table_privilege('ctp_paper_risk_admission',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS runtime_access,
       EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_access
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='ctp_paper' AND c.relname=ANY($1::text[]) ORDER BY c.relname`,
    [tables],
  );
  assert.deepEqual(
    privateTables,
    tables.map((relname) => ({
      relname,
      relrowsecurity: true,
      relforcerowsecurity: true,
      runtime_access: false,
      public_access: false,
    })),
  );
  const { rows: helpers } = await db.query(
    `SELECT p.proname,NOT (r.rolsuper OR r.rolbypassrls) AS non_bypass,
       has_function_privilege('ctp_paper_risk_admission',p.oid,'EXECUTE') AS runtime_execute,
       EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
         WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
     WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[]) ORDER BY p.proname`,
    [privateHelpers],
  );
  assert.deepEqual(
    helpers.map((routine) => routine.proname),
    privateHelpers,
  );
  for (const routine of helpers) {
    assert.equal(routine.runtime_execute, false);
    assert.equal(routine.public_execute, false);
    if (nonBypass) assert.equal(routine.non_bypass, true);
  }
  const {
    rows: [state],
  } = await db.query(`SELECT
    (SELECT count(*)::int FROM ctp_paper.successor_execution_enabled) AS enabled,
    (SELECT count(*)::int FROM ctp_paper.successor_execution_stage) AS staged,
    (SELECT count(*)::int FROM pg_constraint WHERE conrelid='ctp_paper.successor_execution_stage'::regclass
     AND contype='u' AND pg_get_constraintdef(oid) IN ('UNIQUE (tenant_id, attempt_id)', 'UNIQUE (tenant_id, reservation_id)')) AS one_use,
    (SELECT count(*)::int FROM pg_trigger WHERE tgrelid='ctp_paper.successor_execution_stage'::regclass
     AND tgfoid='ctp_paper.check_successor_execution_complete()'::regprocedure
     AND tgenabled='O' AND tgdeferrable AND tginitdeferred) AS deferred`);
  assert.deepEqual(state, { enabled: 0, staged: 0, one_use: 2, deferred: 1 });
}

export async function verifyPaperSuccessorExecutionCommitUpgrade(db, before) {
  const after = await capturePaperExecutionStartUpgrade(db);
  assert.deepEqual(
    after.retained.rows.filter(
      ({ name }) => !tables.some((table) => name === `"ctp_paper"."${table}"`),
    ),
    before.retained.rows,
  );
  assert.deepEqual(
    after.security.filter(({ proname }) => !privateHelpers.includes(proname)),
    before.security,
  );
  const retained = after.retained.functions.filter(
    ({ signature }) => !privateHelpers.some((name) => signature.startsWith(`ctp_paper.${name}(`)),
  );
  assert.deepEqual(
    retained.map(({ signature }) => signature),
    before.retained.functions.map(({ signature }) => signature),
  );
  assert.deepEqual(
    retained
      .filter((entry, index) => entry.definition !== before.retained.functions[index].definition)
      .map(({ signature }) => signature.slice('ctp_paper.'.length).split('(')[0])
      .sort(),
    replacements,
  );
  await verifyPaperSuccessorExecutionCommitStorage(db, true);
}
