import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  verifySuccessorJournalStorage,
  verifySuccessorJournalUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';

const guard = 'ctp_paper.guard_postexecution_start_or_stop()';
const stopJournal = {
  table: 'postexecution_not_sent_journal',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_not_sent_journal',
  predecessor: 'postexecution_start_journal',
  triggerPrefix: 'postexecution_not_sent',
  extraTriggers: [
    { tgname: 'postexecution_not_sent_excludes_start', tgtype: 7, tgenabled: 'O', routine: guard },
  ],
  helpers: [
    'guard_postexecution_start_or_stop',
    'postexecution_not_sent_call',
    'postexecution_start_after_stop_check',
  ],
  routes: {
    evaluate_and_reserve: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT' THEN RETURN ctp_paper.postexecution_not_sent_call(p,false); END IF;",
    ],
    reconcile_admission: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT_READ' THEN RETURN ctp_paper.postexecution_not_sent_call(p,true); END IF;",
    ],
  },
  replacedRoutes: {
    evaluate_and_reserve: {
      " IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_after_stop_check(p); END IF;":
        " IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_journal_call(p,false); END IF;",
    },
  },
};

async function verifyStartGuard(db) {
  const { rows } = await db.query(`SELECT tgtype,tgenabled,tgfoid::regprocedure::text routine
    FROM pg_trigger WHERE tgrelid='ctp_paper.postexecution_start_journal'::regclass
    AND NOT tgisinternal AND tgname='postexecution_start_excludes_not_sent'`);
  assert.deepEqual(rows, [{ tgtype: 7, tgenabled: 'O', routine: guard }]);
}

export async function verifyPaperPostexecutionStopStorage(db, nonBypass, extraTriggers = []) {
  await verifySuccessorJournalStorage(
    db,
    { ...stopJournal, extraTriggers: [...stopJournal.extraTriggers, ...extraTriggers] },
    nonBypass,
  );
  await verifyStartGuard(db);
}

export async function verifyPaperPostexecutionStopUpgrade(db, before) {
  await verifySuccessorJournalUpgrade(db, before, stopJournal);
  await verifyStartGuard(db);
}

/** Confirm both stored predecessors survive migration and neither acquires a stop. */
export async function verifyCompiledPaperPostexecutionStopUpgrade(db, env) {
  const { createPostgresPaperPostexecutionReservation } =
    await import('../packages/paper-engine/dist/postgres-postexecution-reservation.js');
  const { rows } = await db.query(`SELECT p.request,p.state,p.attempt_id,
    j.start_key,j.state AS started,x.authorization_epochs
    FROM ctp_paper.postexecution_preparation_journal p
    JOIN ctp_paper.postexecution_commitment s ON s.tenant_id=p.tenant_id AND s.reservation_id=p.reservation_id
    JOIN ctp_paper.execution_commit x ON x.tenant_id=s.tenant_id AND x.execution_id=s.execution_id
    LEFT JOIN ctp_paper.postexecution_start_journal j ON j.tenant_id=p.tenant_id AND j.attempt_id=p.attempt_id
    ORDER BY p.attempt_id`);
  assert(rows.some((row) => row.started?.phase === 'STARTED'));
  assert(rows.some((row) => row.started === null));
  const options = { connectionString: env.DATABASE_PAPER_ADMISSION_URL, environment: 'test' };
  const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  const read = async () => {
    const port = await createPostgresPaperPostexecutionReservation(options);
    try {
      for (const row of rows) {
        const request = {
          ...row.request,
          source: { ...row.request.source, authorization: row.authorization_epochs },
        };
        assert.deepEqual(await port.readReservedSuccessorPreparation(request, io()), row.state);
        assert.deepEqual(
          await port.readReservedSuccessorStart(
            { ...request, startKey: row.start_key ?? randomUUID() },
            io(),
          ),
          row.started,
        );
        assert.equal(
          await port.readReservedSuccessorStop(
            { ...request, stopKey: randomUUID(), reason: 'CONTROL' },
            io(),
          ),
          null,
        );
      }
    } finally {
      await port.close();
    }
  };
  await read();
  await read();
  await verifyPaperPostexecutionStopStorage(db, true);
  return {
    status: 'PASS',
    historicalPreparation: true,
    historicalStart: true,
    noImplicitStop: true,
  };
}
