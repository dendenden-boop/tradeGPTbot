import assert from 'node:assert/strict';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';

const helpers = ['derive_successor_execution_effects', 'successor_execution_source'];
const route =
  " IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_SOURCE_READ' THEN RETURN ctp_paper.successor_execution_source(p); END IF;\n";

export async function verifyPaperSuccessorExecutionSourceStorage(db, nonBypass, readOnly = true) {
  const { rows: routines } = await db.query(
    `SELECT p.proname,p.proowner::text owner,p.prosecdef,p.provolatile,p.proconfig,
     NOT (r.rolsuper OR r.rolbypassrls) AS non_bypass,
     has_function_privilege('ctp_paper_risk_admission',p.oid,'EXECUTE') AS runtime_execute,
     EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
       WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     JOIN pg_roles r ON r.oid=p.proowner
     WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[]) ORDER BY p.proname`,
    [[...helpers, 'evaluate_and_reserve', 'reconcile_admission']],
  );
  assert.deepEqual(
    routines.map((routine) => routine.proname),
    [
      'derive_successor_execution_effects',
      'evaluate_and_reserve',
      'reconcile_admission',
      'successor_execution_source',
    ],
  );
  for (const routine of routines) {
    const privateHelper = helpers.includes(routine.proname);
    assert.equal(routine.owner, routines[0].owner);
    assert.equal(routine.prosecdef, !privateHelper);
    assert.equal(routine.runtime_execute, !privateHelper);
    assert.equal(routine.public_execute, false);
    assert(routine.proconfig.includes('search_path=pg_catalog'));
    if (nonBypass) assert.equal(routine.non_bypass, true);
  }
  assert.equal(routines[0].provolatile, 'i');
  if (!readOnly) return;
  const { rows } = await db.query(`SELECT
    to_regclass('ctp_paper.successor_execution_stage') IS NULL AS stage_absent,
    to_regprocedure('ctp_paper.stage_successor_execution(jsonb)') IS NULL AS stage_helper_absent,
    to_regprocedure('ctp_paper.successor_execution_commit(jsonb,boolean)') IS NULL AS writer_absent`);
  assert.deepEqual(rows, [{ stage_absent: true, stage_helper_absent: true, writer_absent: true }]);
}

export async function verifyPaperSuccessorExecutionSourceUpgrade(db, before) {
  const after = await capturePaperExecutionStartUpgrade(db);
  assert.deepEqual(after.retained.rows, before.retained.rows);
  assert.deepEqual(
    after.security.filter((entry) => !helpers.includes(entry.proname)),
    before.security,
  );
  const replaced = [];
  for (const entry of after.retained.functions) {
    if (helpers.some((name) => entry.signature === `ctp_paper.${name}(jsonb)`)) continue;
    if (entry.signature !== 'ctp_paper.reconcile_admission(jsonb)') {
      replaced.push(entry);
      continue;
    }
    assert.equal(entry.definition.split(route).length, 2);
    replaced.push({ ...entry, definition: entry.definition.replace(route, '') });
  }
  assert.deepEqual(replaced, before.retained.functions);
  await verifyPaperSuccessorExecutionSourceStorage(db, true);
}
