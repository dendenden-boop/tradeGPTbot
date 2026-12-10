import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  verifySuccessorJournalStorage,
  verifySuccessorJournalUpgrade,
} from './paper-postexecution-prepared-upgrade.mjs';

const migration = readFileSync(
  new URL(
    '../packages/database/prisma/migrations/202612030001_paper_postexecution_start_ambiguity/migration.sql',
    import.meta.url,
  ),
  'utf8',
).replaceAll('\r\n', '\n');
const replaced = [
  'apply_postexecution_unknown(ctp_paper.postexecution_commitment,ctp_paper.postexecution_unknown_journal,text)',
  'derive_postexecution_unknown(ctp_paper.postexecution_commitment,ctp_paper.postexecution_unknown_journal,text)',
  'postexecution_start_after_stop_check(jsonb)',
  'validate_postexecution_commitment(ctp_paper.execution_commit,ctp_paper.postexecution_commitment)',
  'validate_postexecution_unknown(ctp_paper.postexecution_commitment,text)',
];
const replacementBodies = Object.fromEntries(
  replaced.map((signature) => {
    const name = signature.split('(')[0];
    const body = new RegExp(
      `^CREATE OR REPLACE FUNCTION ctp_paper\\.${name}\\([\\s\\S]*? AS \\$\\$([\\s\\S]*?)\\$\\$;`,
      'mu',
    ).exec(migration)?.[1];
    assert(body, signature);
    return [`ctp_paper.${signature}`, body.trim()];
  }),
);

const request = {
  table: 'postexecution_start_request',
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_start_request',
  triggerPrefix: 'postexecution_start_request',
  helpers: ['guard_postexecution_start_request', 'postexecution_start_request_call'],
};
const ambiguity = {
  table: 'postexecution_start_ambiguity',
  additionalTables: [request.table],
  emptyQuery: 'SELECT count(*)::int AS count FROM ctp_paper.postexecution_start_ambiguity',
  predecessor: 'postexecution_unknown_journal',
  triggerPrefix: 'postexecution_start_ambiguity',
  extraTriggers: [
    {
      tgname: 'postexecution_start_ambiguity_cause',
      tgtype: 5,
      tgenabled: 'O',
      routine: 'ctp_paper.check_postexecution_unknown_cause()',
    },
  ],
  helpers: [
    ...request.helpers,
    'apply_successor_unknown_collateral',
    'check_successor_unknown_collateral',
    'derive_postexecution_start_ambiguity',
    'derive_successor_unknown_collateral',
    'guard_postexecution_start_ambiguity',
    'postexecution_start_ambiguity_call',
    'start_ambiguity_state',
  ],
  replacementBodies,
  routes: {
    evaluate_and_reserve: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_START_AMBIGUITY' THEN RETURN ctp_paper.postexecution_start_ambiguity_call(p,false); END IF;",
      " IF p->>'kind'='PAPER_POSTEXECUTION_START_REQUEST' THEN RETURN ctp_paper.postexecution_start_request_call(p,false); END IF;",
    ],
    reconcile_admission: [
      " IF p->>'kind'='PAPER_POSTEXECUTION_START_AMBIGUITY_READ' THEN RETURN ctp_paper.postexecution_start_ambiguity_call(p,true); END IF;",
      " IF p->>'kind'='PAPER_POSTEXECUTION_START_REQUEST_READ' THEN RETURN ctp_paper.postexecution_start_request_call(p,true); END IF;",
    ],
  },
};

async function verifyFences(db) {
  const { rows } = await db.query(`SELECT tgname,tgtype,tgenabled,tgdeferrable,tginitdeferred,
    tgrelid::regclass::text relation FROM pg_trigger WHERE (tgrelid,tgname) IN (
      ('ctp_paper.postexecution_start_ambiguity'::regclass,'postexecution_start_ambiguity_cause'),
      ('ctp_paper.postexecution_start_journal'::regclass,'postexecution_start_excludes_ambiguity'),
      ('ctp_paper.postexecution_start_journal'::regclass,'postexecution_start_matches_request'),
      ('ctp_paper.postexecution_not_sent_journal'::regclass,'postexecution_not_sent_excludes_request'),
      ('ctp_paper.postexecution_unknown_journal'::regclass,'postexecution_unknown_excludes_ambiguity')
    ) ORDER BY tgname`);
  assert.deepEqual(
    rows.map(({ tgname, relation, tgtype, tgenabled, tgdeferrable, tginitdeferred }) => [
      tgname,
      relation,
      tgtype,
      tgenabled,
      tgdeferrable,
      tginitdeferred,
    ]),
    [
      [
        'postexecution_not_sent_excludes_request',
        'ctp_paper.postexecution_not_sent_journal',
        7,
        'O',
        false,
        false,
      ],
      [
        'postexecution_start_ambiguity_cause',
        'ctp_paper.postexecution_start_ambiguity',
        5,
        'O',
        true,
        true,
      ],
      [
        'postexecution_start_excludes_ambiguity',
        'ctp_paper.postexecution_start_journal',
        7,
        'O',
        false,
        false,
      ],
      [
        'postexecution_start_matches_request',
        'ctp_paper.postexecution_start_journal',
        7,
        'O',
        false,
        false,
      ],
      [
        'postexecution_unknown_excludes_ambiguity',
        'ctp_paper.postexecution_unknown_journal',
        7,
        'O',
        false,
        false,
      ],
    ],
  );
}

export async function verifyPaperPostexecutionStartAmbiguityStorage(
  db,
  nonBypass,
  { requestTriggers = [], ambiguityTriggers = [] } = {},
) {
  await verifySuccessorJournalStorage(
    db,
    { ...request, extraTriggers: requestTriggers },
    nonBypass,
  );
  await verifySuccessorJournalStorage(
    db,
    { ...ambiguity, extraTriggers: [...ambiguity.extraTriggers, ...ambiguityTriggers] },
    nonBypass,
  );
  await verifyFences(db);
}

export async function verifyPaperPostexecutionStartAmbiguityUpgrade(db, before) {
  await verifySuccessorJournalUpgrade(db, before, ambiguity);
  await verifySuccessorJournalStorage(db, request, true);
  await verifyFences(db);
}

/** Reopen the compiled port against all four populated predecessor outcomes. */
export async function verifyCompiledPaperPostexecutionStartAmbiguityUpgrade(db, env) {
  const { createPostgresPaperPostexecutionReservation } =
    await import('../packages/paper-engine/dist/postgres-postexecution-reservation.js');
  const { rows } = await db.query(`SELECT DISTINCT ON (phase) p.request,p.state,
    a.state started,a.start_key,n.state stopped,n.stop_key,n.request->>'reason' reason,
    j.state quarantined,j.unknown_key,
    COALESCE(j.state->>'phase',a.state->>'phase',n.state->>'phase',p.state->>'phase') phase,
    jsonb_build_object('userSessionEpoch',u."sessionEpoch"::text,'permissionEpoch',account."permissionEpoch"::text) authorization
    FROM ctp_paper.postexecution_preparation_journal p
    JOIN ctp_paper.postexecution_commitment s ON s.tenant_id=p.tenant_id AND s.reservation_id=p.reservation_id
    JOIN public."user" u ON u.id=p.tenant_id
    JOIN public.exchange_account account ON account."tenantId"=s.tenant_id AND account.id=s.account_id
    LEFT JOIN ctp_paper.postexecution_start_journal a ON a.tenant_id=p.tenant_id AND a.attempt_id=p.attempt_id
    LEFT JOIN ctp_paper.postexecution_not_sent_journal n ON n.tenant_id=p.tenant_id AND n.attempt_id=p.attempt_id
    LEFT JOIN ctp_paper.postexecution_unknown_journal j ON j.tenant_id=p.tenant_id AND j.attempt_id=p.attempt_id
    ORDER BY phase,p.attempt_id`);
  assert.deepEqual(
    rows.map((row) => row.phase),
    ['NOT_SENT', 'PREPARED', 'STARTED', 'UNKNOWN'],
  );
  const options = { connectionString: env.DATABASE_PAPER_ADMISSION_URL, environment: 'test' };
  const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2500 });
  for (let pass = 0; pass < 2; pass++) {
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
        assert.deepEqual(
          await port.readReservedSuccessorUnknown(
            {
              ...start,
              unknownKey: row.unknown_key ?? randomUUID(),
            },
            io(),
          ),
          row.quarantined,
        );
        if (row.phase === 'PREPARED') {
          assert.equal(await port.readReservedSuccessorStartRequest(start, io()), null);
          assert.equal(
            await port.readReservedSuccessorUnknownWithoutStart(
              { ...start, unknownKey: randomUUID() },
              io(),
            ),
            null,
          );
        }
      }
    } finally {
      await port.close();
    }
  }
  await verifyPaperPostexecutionStartAmbiguityStorage(db, true);
  return { status: 'PASS', retainedStates: rows.map((row) => row.phase), restart: true };
}
