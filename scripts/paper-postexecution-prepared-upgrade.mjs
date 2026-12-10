import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { capturePaperExecutionStartUpgrade } from './paper-execution-start-upgrade.mjs';

const rpcs = ['evaluate_and_reserve', 'reconcile_admission'];
const preparedJournal = {
  table: 'postexecution_preparation_journal',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_preparation_journal',
  predecessor: 'postexecution_commitment',
  triggerPrefix: 'postexecution_preparation',
  helpers: [
    'postexecution_preparation_check',
    'postexecution_preparation_facts',
    'postexecution_preparation_inventory',
    'postexecution_preparation_journal_call',
    'postexecution_preparation_loss',
    'postexecution_preparation_proof',
    'postexecution_prepared_state',
  ],
  routes: {
    evaluate_and_reserve: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;",
    ],
    reconcile_admission: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' THEN RETURN ctp_paper.postexecution_preparation_facts(p); END IF;",
      " IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_CHECK' THEN RETURN ctp_paper.postexecution_preparation_check(p); END IF;",
      " IF p->>'kind'='PAPER_POSTEXECUTION_PREPARED_READ' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,true); END IF;",
    ],
  },
};

export async function verifySuccessorJournalStorage(db, journal, nonBypass) {
  const table = 'ctp_paper.' + journal.table;
  const {
    rows: [relation],
  } = await db.query(
    `SELECT c.relowner::text owner,relrowsecurity AND relforcerowsecurity fenced,
     NOT (r.rolsuper OR r.rolbypassrls) non_bypass,
     has_table_privilege('ctp_paper_risk_admission',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') runtime_access,
     EXISTS (SELECT 1 FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) public_access,
     (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid=c.oid AND p.polcmd='*'
       AND pg_get_expr(p.polqual,p.polrelid)=pg_get_expr(p.polwithcheck,p.polrelid)
       AND pg_get_expr(p.polqual,p.polrelid) LIKE '%tenant_id%current_setting%app.tenant_id%') AS tenant_policies
     FROM pg_class c JOIN pg_roles r ON r.oid=c.relowner WHERE c.oid=$1::regclass`,
    [table],
  );
  assert.equal(relation.fenced, true);
  assert.equal(relation.tenant_policies, 1);
  assert.equal(relation.runtime_access, false);
  assert.equal(relation.public_access, false);
  if (nonBypass) assert.equal(relation.non_bypass, true);
  const { rows: triggers } = await db.query(
    `SELECT tgname,tgtype,tgenabled,tgfoid::regprocedure::text routine FROM pg_trigger
     WHERE tgrelid=$1::regclass AND NOT tgisinternal ORDER BY tgname`,
    [table],
  );
  const expectedTriggers = [
    ...(journal.extraTriggers ?? []),
    {
      tgname: journal.triggerPrefix + '_immutable',
      tgtype: 27,
      tgenabled: 'O',
      routine: 'ctp_immutable_row()',
    },
    {
      tgname: journal.triggerPrefix + '_no_truncate',
      tgtype: 34,
      tgenabled: 'O',
      routine: 'ctp_immutable_row()',
    },
  ].sort((a, b) => (a.tgname < b.tgname ? -1 : Number(a.tgname > b.tgname)));
  assert.deepEqual(triggers, expectedTriggers);
  const { rows: functions } = await db.query(
    `SELECT p.proname,p.proowner::text owner,p.prosecdef,p.proconfig,
     has_function_privilege('ctp_paper_risk_admission',p.oid,'EXECUTE') runtime_access,
     EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
       WHERE a.grantee=0 AND a.privilege_type='EXECUTE') public_access
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='ctp_paper'
     AND p.proname=ANY($1::text[]) ORDER BY p.proname`,
    [[...rpcs, ...journal.helpers]],
  );
  assert.deepEqual(
    functions.map((fn) => fn.proname),
    [...rpcs, ...journal.helpers].sort(),
  );
  for (const fn of functions) {
    assert.equal(fn.owner, relation.owner);
    assert.equal(fn.runtime_access, rpcs.includes(fn.proname));
    assert.equal(
      fn.prosecdef,
      rpcs.includes(fn.proname) || (journal.definerHelpers ?? []).includes(fn.proname),
    );
    assert.equal(fn.public_access, false);
    assert(fn.proconfig.includes('search_path=pg_catalog'));
  }
  assert.deepEqual((await db.query(journal.emptyQuery)).rows, [{ count: 0 }]);
}

export async function verifySuccessorJournalUpgrade(db, before, journal) {
  const { helpers, routes } = journal;
  const addedTables = [journal.table, ...(journal.additionalTables ?? [])].map(
    (table) => '"ctp_paper"."' + table + '"',
  );
  assert(
    before.retained.rows.some(
      (entry) =>
        entry.name === '"ctp_paper"."' + journal.predecessor + '"' && entry.rows.length > 0,
    ),
  );
  const after = await capturePaperExecutionStartUpgrade(db);
  assert.deepEqual(
    after.retained.rows.filter((entry) => !addedTables.includes(entry.name)),
    before.retained.rows,
  );
  assert.equal(after.retained.functions.length, before.retained.functions.length + helpers.length);
  assert.deepEqual(
    after.security.filter((fn) => !helpers.includes(fn.proname)),
    before.security,
  );
  for (const fn of before.retained.functions) {
    const rpc = rpcs.find((name) => fn.signature === `ctp_paper.${name}(jsonb)`);
    const current = after.retained.functions.find((item) => item.signature === fn.signature);
    assert(current);
    if (!rpc) {
      const replacement = journal.replacementBodies?.[fn.signature];
      if (replacement !== undefined) {
        const storedBody = /\$function\$([\s\S]*?)\$function\$/u;
        assert.equal(storedBody.exec(current.definition)?.[1].trim(), replacement);
        assert.equal(
          current.definition.replace(storedBody, ''),
          fn.definition.replace(storedBody, ''),
        );
        continue;
      }
      assert.deepEqual(current, fn);
      continue;
    }
    const lines = current.definition.split('\n');
    for (const route of routes[rpc]) assert.equal(lines.filter((line) => line === route).length, 1);
    const replacements = journal.replacedRoutes?.[rpc] ?? {};
    for (const line of Object.keys(replacements))
      assert.equal(lines.filter((item) => item === line).length, 1);
    const retained = lines
      .filter((line) => !routes[rpc].includes(line))
      .map((line) => replacements[line] ?? line);
    assert.equal(retained.join('\n'), fn.definition);
  }
  await verifySuccessorJournalStorage(db, journal, true);
}

export const verifyPaperPostexecutionPreparedStorage = (db, nonBypass, extraTriggers = []) =>
  verifySuccessorJournalStorage(db, { ...preparedJournal, extraTriggers }, nonBypass);

export const verifyPaperPostexecutionPreparedUpgrade = (db, before) =>
  verifySuccessorJournalUpgrade(db, before, preparedJournal);

/** Existing reservations retain historical identity across the upgrade. */
export async function verifyCompiledPaperPostexecutionPreparedUpgrade(db, env) {
  const { createPostgresPaperPostexecutionReservation } =
    await import('../packages/paper-engine/dist/postgres-postexecution-reservation.js');
  const { rows } = await db.query(`SELECT x.request,x.authorization_epochs,s.idempotency_key,
    s.reservation_id,i.order_id,i.intent_id,i.request->>'commandHash' command_hash
    FROM ctp_paper.postexecution_commitment s JOIN ctp_paper.execution_commit x USING(tenant_id,execution_id)
    JOIN ctp_paper.admission_issuance i ON i.tenant_id=s.tenant_id AND i.intent_id=s.intent_id`);
  assert.equal(rows.length, 1);
  const [row] = rows;
  const request = {
    key: row.idempotency_key,
    source: {
      ...row.request,
      authorization: row.authorization_epochs,
      kind: 'PAPER_CURRENT_RISK_CERTIFY',
    },
    target: { intentId: row.intent_id, orderId: row.order_id, commandHash: row.command_hash },
  };
  const selection = { ...request, preparationKey: randomUUID() };
  const options = { connectionString: env.DATABASE_PAPER_ADMISSION_URL, environment: 'test' };
  const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  const read = async () => {
    const port = await createPostgresPaperPostexecutionReservation(options);
    try {
      const basis = await port.readPreparationBasis(request, io());
      assert.equal(basis?.receipt.reservationId, row.reservation_id);
      assert.equal(await port.readReservedSuccessorPreparation(selection, io()), null);
      return basis;
    } finally {
      await port.close();
    }
  };
  const basis = await read();
  assert.deepEqual(await read(), basis);
  await verifyPaperPostexecutionPreparedStorage(db, true);
  return {
    status: 'PASS',
    historicalReservation: true,
    restart: true,
    noImplicitPreparation: true,
  };
}
