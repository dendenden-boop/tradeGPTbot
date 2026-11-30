import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  verifySuccessorJournalStorage,
  verifySuccessorJournalUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';

const startJournal = {
  table: 'postexecution_start_journal',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_start_journal',
  predecessor: 'postexecution_preparation_journal',
  triggerPrefix: 'postexecution_start',
  helpers: ['postexecution_start_journal_call'],
  routes: {
    evaluate_and_reserve: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_journal_call(p,false); END IF;",
    ],
    reconcile_admission: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_STARTED_READ' THEN RETURN ctp_paper.postexecution_start_journal_call(p,true); END IF;",
    ],
  },
};

export const verifyPaperPostexecutionStartStorage = (db, nonBypass, guarded = false) =>
  verifySuccessorJournalStorage(
    db,
    guarded
      ? {
          ...startJournal,
          extraTriggers: [
            {
              tgname: 'postexecution_start_excludes_not_sent',
              tgtype: 7,
              tgenabled: 'O',
              routine: 'ctp_paper.guard_postexecution_start_or_stop()',
            },
          ],
        }
      : startJournal,
    nonBypass,
  );

export const verifyPaperPostexecutionStartUpgrade = (db, before) =>
  verifySuccessorJournalUpgrade(db, before, startJournal);

/** Check the real pre-upgrade PREPARED state and the absence of inferred START. */
export async function verifyCompiledPaperPostexecutionStartUpgrade(db, env) {
  const { createPostgresPaperPostexecutionReservation } =
    await import('../packages/paper-engine/dist/postgres-postexecution-reservation.js');
  const { rows } = await db.query(`SELECT p.request,p.state,x.authorization_epochs
    FROM ctp_paper.postexecution_preparation_journal p
    JOIN ctp_paper.postexecution_commitment s ON s.tenant_id=p.tenant_id AND s.reservation_id=p.reservation_id
    JOIN ctp_paper.execution_commit x ON x.tenant_id=s.tenant_id AND x.execution_id=s.execution_id`);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.state.phase, 'PREPARED');
  const request = {
    ...row.request,
    source: { ...row.request.source, authorization: row.authorization_epochs },
  };
  const selection = { ...request, startKey: randomUUID() };
  const options = { connectionString: env.DATABASE_PAPER_ADMISSION_URL, environment: 'test' };
  const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  const read = async () => {
    const port = await createPostgresPaperPostexecutionReservation(options);
    try {
      assert.deepEqual(await port.readReservedSuccessorPreparation(request, io()), row.state);
      assert.equal(await port.readReservedSuccessorStart(selection, io()), null);
    } finally {
      await port.close();
    }
  };
  await read();
  await read();
  await verifyPaperPostexecutionStartStorage(db, true);
  return { status: 'PASS', historicalPreparation: true, restart: true, noImplicitStart: true };
}
