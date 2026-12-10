import assert from 'node:assert/strict';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';
import { verifyPaperPostexecutionPreparedStorage } from './paper-postexecution-prepared-upgrade.mjs';
import { verifyPaperPostexecutionStartAmbiguityStorage } from './paper-postexecution-start-ambiguity-upgrade.mjs';
import { verifyPaperPostexecutionStartOriginReset } from './paper-postexecution-start-origin-upgrade.mjs';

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
const terminalFences = {
  postexecution_preparation_journal: 'successor_terminal_preparation',
  postexecution_start_request: 'successor_terminal_request',
  postexecution_start_journal: 'successor_terminal_start',
  postexecution_not_sent_journal: 'successor_terminal_stop',
  postexecution_unknown_journal: 'successor_terminal_unknown',
  postexecution_start_ambiguity: 'successor_terminal_ambiguity',
  successor_execution_stage: 'successor_terminal_claim',
};
const terminalGuard = 'ctp_paper.guard_successor_terminal_release()';

function terminalTrigger(table) {
  return { tgname: terminalFences[table], tgtype: 7, tgenabled: 'O', routine: terminalGuard };
}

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
    (SELECT count(*)::int FROM pg_trigger WHERE tgfoid='ctp_paper.check_successor_terminal_cause()'::regprocedure
     AND tgenabled='O' AND tgdeferrable AND tginitdeferred) AS deferred`);
  assert.deepEqual(state, { releases: 0, deferred: 1 });
  const { rows: fences } = await db.query(
    `SELECT n.nspname AS schema,c.relname AS "table",t.tgname,t.tgtype,t.tgenabled,
      t.tgdeferrable,t.tginitdeferred,t.tgfoid::regprocedure::text AS routine
      FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid
      JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE t.tgfoid=$1::regprocedure ORDER BY t.tgname`,
    [terminalGuard],
  );
  assert.deepEqual(
    fences,
    Object.keys(terminalFences)
      .sort((a, b) => terminalFences[a].localeCompare(terminalFences[b]))
      .map((table) => ({
        schema: 'ctp_paper',
        table,
        ...terminalTrigger(table),
        tgdeferrable: false,
        tginitdeferred: false,
      })),
  );
}

export async function verifyPaperSuccessorTerminalReleaseReset(db, nonBypass) {
  await verifyPaperPostexecutionPreparedStorage(db, nonBypass, [
    terminalTrigger('postexecution_preparation_journal'),
  ]);
  await verifyPaperPostexecutionStartAmbiguityStorage(db, nonBypass, {
    requestTriggers: [terminalTrigger('postexecution_start_request')],
    ambiguityTriggers: [terminalTrigger('postexecution_start_ambiguity')],
  });
  await verifyPaperPostexecutionStartOriginReset(db, nonBypass, {
    startTriggers: [terminalTrigger('postexecution_start_journal')],
    stopTriggers: [terminalTrigger('postexecution_not_sent_journal')],
    unknownTriggers: [terminalTrigger('postexecution_unknown_journal')],
  });
  await verifyPaperSuccessorTerminalReleaseStorage(db, nonBypass);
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
