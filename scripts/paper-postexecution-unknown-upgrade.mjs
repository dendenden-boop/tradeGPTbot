import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  verifySuccessorJournalStorage,
  verifySuccessorJournalUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';

const replacements = [
  'validate_postexecution_commitment(ctp_paper.execution_commit,ctp_paper.postexecution_commitment)',
  'validate_committed_execution(uuid,text)',
  'postexecution_basis(jsonb)',
];
const migration = readFileSync(
  new URL(
    '../packages/database/prisma/migrations/202611300002_paper_postexecution_unknown/migration.sql',
    import.meta.url,
  ),
  'utf8',
).replaceAll('\r\n', '\n');
const replacementBodies = Object.fromEntries(
  replacements.map((signature) => {
    const name = signature.split('(')[0];
    const body = new RegExp(
      `^CREATE OR REPLACE FUNCTION ctp_paper\\.${name}\\([\\s\\S]*? AS \\$\\$([\\s\\S]*?)\\$\\$;`,
      'mu',
    ).exec(migration)?.[1];
    assert(body, signature);
    return [`ctp_paper.${signature}`, body.trim()];
  }),
);

const journal = {
  table: 'postexecution_unknown_journal',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_unknown_journal',
  predecessor: 'postexecution_not_sent_journal',
  triggerPrefix: 'postexecution_unknown',
  extraTriggers: [
    {
      tgname: 'postexecution_unknown_cause',
      tgtype: 5,
      tgenabled: 'O',
      routine: 'ctp_paper.check_postexecution_unknown_cause()',
    },
  ],
  helpers: [
    'apply_postexecution_unknown',
    'check_postexecution_unknown_cause',
    'derive_postexecution_unknown',
    'postexecution_unknown_call',
    'validate_postexecution_unknown',
  ],
  definerHelpers: ['check_postexecution_unknown_cause'],
  replacementBodies,
  routes: {
    evaluate_and_reserve: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN' THEN RETURN ctp_paper.postexecution_unknown_call(p,false); END IF;",
    ],
    reconcile_admission: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN_READ' THEN RETURN ctp_paper.postexecution_unknown_call(p,true); END IF;",
    ],
  },
};

async function verifyDeferredCause(db) {
  const { rows } = await db.query(`SELECT tgdeferrable,tginitdeferred FROM pg_trigger
    WHERE tgrelid='ctp_paper.postexecution_unknown_journal'::regclass AND tgname='postexecution_unknown_cause'`);
  assert.deepEqual(rows, [{ tgdeferrable: true, tginitdeferred: true }]);
}

export async function verifyPaperPostexecutionUnknownStorage(db, nonBypass, extraTriggers = []) {
  await verifySuccessorJournalStorage(
    db,
    { ...journal, extraTriggers: [...journal.extraTriggers, ...extraTriggers] },
    nonBypass,
  );
  await verifyDeferredCause(db);
}

export async function verifyPaperPostexecutionUnknownUpgrade(db, before) {
  await verifySuccessorJournalUpgrade(db, before, journal);
  await verifyDeferredCause(db);
}

/** Prove all three prior states survive as exact history with no inferred UNKNOWN. */
export async function verifyCompiledPaperPostexecutionUnknownUpgrade(db, env) {
  const { createPostgresPaperPostexecutionReservation } =
    await import('../packages/paper-engine/dist/postgres-postexecution-reservation.js');
  const { rows } = await db.query(`SELECT DISTINCT ON (phase) p.request,p.state,
    a.state started,a.start_key,n.state stopped,n.stop_key,n.request->>'reason' reason,
    COALESCE(a.state->>'phase',n.state->>'phase',p.state->>'phase') phase,
    jsonb_build_object('userSessionEpoch',u."sessionEpoch"::text,'permissionEpoch',account."permissionEpoch"::text) authorization
    FROM ctp_paper.postexecution_preparation_journal p
    JOIN ctp_paper.postexecution_commitment s ON s.tenant_id=p.tenant_id AND s.reservation_id=p.reservation_id
    JOIN public."user" u ON u.id=p.tenant_id
    JOIN public.exchange_account account ON account."tenantId"=s.tenant_id AND account.id=s.account_id
    LEFT JOIN ctp_paper.postexecution_start_journal a ON a.tenant_id=p.tenant_id AND a.attempt_id=p.attempt_id
    LEFT JOIN ctp_paper.postexecution_not_sent_journal n ON n.tenant_id=p.tenant_id AND n.attempt_id=p.attempt_id
    ORDER BY phase,p.attempt_id`);
  assert.deepEqual(
    rows.map((row) => row.phase),
    ['NOT_SENT', 'PREPARED', 'STARTED'],
  );
  const options = { connectionString: env.DATABASE_PAPER_ADMISSION_URL, environment: 'test' };
  const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  const read = async () => {
    const port = await createPostgresPaperPostexecutionReservation(options);
    try {
      for (const row of rows) {
        const selector = {
          ...row.request,
          source: { ...row.request.source, authorization: row.authorization },
        };
        const start = { ...selector, startKey: row.start_key ?? randomUUID() };
        assert.deepEqual(await port.readReservedSuccessorPreparation(selector, io()), row.state);
        assert.deepEqual(await port.readReservedSuccessorStart(start, io()), row.started);
        assert.deepEqual(
          await port.readReservedSuccessorStop(
            {
              ...selector,
              stopKey: row.stop_key ?? randomUUID(),
              reason: row.reason ?? 'CONTROL',
            },
            io(),
          ),
          row.stopped,
        );
        assert.equal(
          await port.readReservedSuccessorUnknown({ ...start, unknownKey: randomUUID() }, io()),
          null,
        );
      }
    } finally {
      await port.close();
    }
  };
  await read();
  await read();
  await verifyPaperPostexecutionUnknownStorage(db, true);
  return {
    status: 'PASS',
    historicalPreparation: true,
    historicalStart: true,
    historicalStop: true,
    noImplicitUnknown: true,
  };
}
