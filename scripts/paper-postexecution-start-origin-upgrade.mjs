import assert from 'node:assert/strict';
import { verifyPaperPostexecutionStopStorage } from './paper-postexecution-not-sent-upgrade.mjs';
import {
  verifySuccessorJournalStorage,
  verifySuccessorJournalUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';
import { verifyPaperPostexecutionStartStorage } from './paper-postexecution-start-upgrade.mjs';
import { verifyPaperPostexecutionUnknownStorage } from './paper-postexecution-unknown-upgrade.mjs';

const journal = {
  table: 'postexecution_start_origin',
  predecessor: 'postexecution_start_journal',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_start_origin',
  triggerPrefix: 'postexecution_start_origin',
  helpers: ['record_postexecution_start_origin'],
  routes: { evaluate_and_reserve: [], reconcile_admission: [] },
};

async function verifyOriginLink(db) {
  const { rows } = await db.query(`SELECT t.tgtype,t.tgenabled,t.tgdeferrable,
    t.tgfoid::regprocedure::text AS routine,
    (SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c
     WHERE c.conrelid='ctp_paper.postexecution_start_origin'::regclass AND c.contype='f') AS parent
    FROM pg_trigger t WHERE t.tgrelid='ctp_paper.postexecution_start_journal'::regclass
    AND t.tgname='record_postexecution_start_origin' AND NOT t.tgisinternal`);
  assert.deepEqual(rows, [
    {
      tgtype: 5,
      tgenabled: 'O',
      tgdeferrable: false,
      routine: 'ctp_paper.record_postexecution_start_origin()',
      parent:
        'FOREIGN KEY (tenant_id, event_id) REFERENCES ctp_paper.postexecution_start_journal(tenant_id, event_id)',
    },
  ]);
}

export async function verifyPaperPostexecutionStartOriginStorage(db, nonBypass) {
  await verifySuccessorJournalStorage(db, journal, nonBypass);
  await verifyOriginLink(db);
}

export async function verifyPaperPostexecutionStartOriginUpgrade(db, before) {
  await verifySuccessorJournalUpgrade(db, before, journal);
  await verifyOriginLink(db);
}

export async function verifyPaperPostexecutionStartOriginReset(
  db,
  nonBypass,
  { startTriggers = [], stopTriggers = [], unknownTriggers = [] } = {},
) {
  const guard = (tgname, routine, tgtype = 7) => ({ tgname, tgtype, tgenabled: 'O', routine });
  await verifyPaperPostexecutionStartStorage(db, nonBypass, [
    guard(
      'postexecution_start_excludes_ambiguity',
      'ctp_paper.guard_postexecution_start_ambiguity()',
    ),
    guard('postexecution_start_excludes_not_sent', 'ctp_paper.guard_postexecution_start_or_stop()'),
    guard('postexecution_start_matches_request', 'ctp_paper.guard_postexecution_start_request()'),
    guard('record_postexecution_start_origin', 'ctp_paper.record_postexecution_start_origin()', 5),
    ...startTriggers,
  ]);
  await verifyPaperPostexecutionStopStorage(db, nonBypass, [
    guard(
      'postexecution_not_sent_excludes_request',
      'ctp_paper.guard_postexecution_start_request()',
    ),
    ...stopTriggers,
  ]);
  await verifyPaperPostexecutionUnknownStorage(db, nonBypass, [
    guard(
      'postexecution_unknown_excludes_ambiguity',
      'ctp_paper.guard_postexecution_start_ambiguity()',
    ),
    ...unknownTriggers,
  ]);
  await verifyPaperPostexecutionStartOriginStorage(db, nonBypass);
}
