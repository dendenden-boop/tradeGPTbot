import assert from 'node:assert/strict';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';

const signature = 'ctp_paper.postexecution_basis(jsonb)';

export async function verifyPaperPostexecutionReauthorizationStorage(db, nonBypass) {
  const { rows } = await db.query(`SELECT p.prosecdef,p.proconfig,
    NOT (r.rolsuper OR r.rolbypassrls) AS non_bypass,
    has_function_privilege('ctp_paper_risk_admission',p.oid,'EXECUTE') AS runtime_execute,
    EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
    FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
    WHERE p.oid='ctp_paper.postexecution_basis(jsonb)'::regprocedure`);
  assert.equal(rows.length, 1);
  const [routine] = rows;
  assert.equal(routine.prosecdef, false);
  assert.equal(routine.runtime_execute, false);
  assert.equal(routine.public_execute, false);
  assert(routine.proconfig.includes('search_path=pg_catalog'));
  if (nonBypass) assert.equal(routine.non_bypass, true);
}

export async function verifyPaperPostexecutionReauthorizationUpgrade(db, before) {
  const after = await capturePaperExecutionStartUpgrade(db);
  assert.deepEqual(after.retained.rows, before.retained.rows);
  assert.deepEqual(after.security, before.security);
  const original = before.retained.functions.find((entry) => entry.signature === signature);
  const updated = after.retained.functions.find((entry) => entry.signature === signature);
  assert(original && updated);
  assert.notEqual(updated.definition, original.definition);
  assert.deepEqual(
    after.retained.functions.map((entry) => (entry.signature === signature ? original : entry)),
    before.retained.functions,
  );
  await verifyPaperPostexecutionReauthorizationStorage(db, true);
}
