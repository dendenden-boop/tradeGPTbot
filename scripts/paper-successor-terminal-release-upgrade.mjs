import assert from 'node:assert/strict';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';

const privateHelpers = [
  'check_successor_terminal_cause',
  'derive_successor_terminal_release',
  'guard_successor_terminal_release',
  'release_unexecuted_successor',
  'successor_terminal_cause',
  'validate_successor_terminal_release',
];
const replacements = [
  'admission_book',
  'check_successor_unknown_collateral',
  'evaluate_and_reserve',
  'reconcile_admission',
  'successor_execution_commit',
  'validate_committed_execution',
  'validate_postexecution_commitment',
];

export async function verifyPaperSuccessorTerminalReleaseStorage(db, nonBypass) {
  const {
    rows: [table],
  } = await db.query(`SELECT relrowsecurity,relforcerowsecurity,
    has_table_privilege('ctp_paper_risk_admission',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS runtime_access,
    EXISTS(SELECT 1 FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a WHERE a.grantee=0) AS public_access
    FROM pg_class WHERE oid='ctp_paper.successor_terminal_release'::regclass`);
  assert.deepEqual(table, {
    relrowsecurity: true,
    relforcerowsecurity: true,
    runtime_access: false,
    public_access: false,
  });
  const { rows: helpers } = await db.query(
    `SELECT p.proname,NOT (r.rolsuper OR r.rolbypassrls) AS non_bypass,
    has_function_privilege('ctp_paper_risk_admission',p.oid,'EXECUTE') AS runtime_execute,
    EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) AS public_access
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner
    WHERE n.nspname='ctp_paper' AND p.proname=ANY($1::text[]) ORDER BY p.proname`,
    [privateHelpers],
  );
  assert.deepEqual(
    helpers.map(({ proname }) => proname),
    privateHelpers,
  );
  assert(
    helpers.every(
      (helper) =>
        !helper.runtime_execute && !helper.public_access && (!nonBypass || helper.non_bypass),
    ),
  );
  const {
    rows: [state],
  } = await db.query(`SELECT
    (SELECT count(*)::int FROM ctp_paper.successor_terminal_release) AS releases,
    (SELECT count(*)::int FROM pg_trigger WHERE tgfoid='ctp_paper.guard_successor_terminal_release()'::regprocedure AND tgenabled='O') AS fences,
    (SELECT count(*)::int FROM pg_trigger WHERE tgfoid='ctp_paper.check_successor_terminal_cause()'::regprocedure
     AND tgenabled='O' AND tgdeferrable AND tginitdeferred) AS deferred`);
  assert.deepEqual(state, { releases: 0, fences: 7, deferred: 1 });
}

export async function verifyPaperSuccessorTerminalReleaseUpgrade(db, before) {
  const after = await capturePaperExecutionStartUpgrade(db);
  assert.deepEqual(
    after.retained.rows.filter(({ name }) => name !== '"ctp_paper"."successor_terminal_release"'),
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
  await verifyPaperSuccessorTerminalReleaseStorage(db, true);
}
