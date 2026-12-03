import { randomUUID } from 'node:crypto';
import { eventSchema, reducePortfolio, restorePortfolio } from '@ctp/portfolio';
import { expect, it } from 'vitest';
import { openPaperAdmissionDatabase } from '../../../paper-engine/src/admission-database.js';
import { reducePaperExecutionAttempt } from '../../../paper-engine/src/execution-attempt.js';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import {
  startFixtureConnection,
  startFixtureEffects,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

const options = () => ({ connectionString: startFixtureConnection(), environment: 'test' });

type Database = Awaited<ReturnType<typeof openPaperAdmissionDatabase>>;

function unknownCall(
  database: Database,
  tenantId: string,
  selection: Record<string, unknown>,
  read = false,
) {
  return database.transaction(tenantId, startIo(), async (sql) => {
    const { rows } = await sql.query<{ result: Record<string, unknown> }>(
      read
        ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
        : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
      [
        JSON.stringify({
          ...selection,
          kind: read ? 'PAPER_POSTEXECUTION_UNKNOWN_READ' : 'PAPER_POSTEXECUTION_UNKNOWN',
        }),
      ],
    );
    return rows[0]!.result;
  });
}

async function prepare() {
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { f, request } = await currentOrderTargetReady();
    const reserve = { key: randomUUID(), source: request.source, target: request.target };
    const selection = { ...reserve, preparationKey: randomUUID() };
    const start = { ...selection, startKey: randomUUID() };
    const unknown = { ...start, unknownKey: randomUUID() };
    const stop = { ...selection, stopKey: randomUUID(), reason: 'CONTROL' as const };
    const reservation = await port.reserve(reserve, startIo());
    const prepared = await port.prepareReservedSuccessor(selection, startIo());
    return {
      f,
      tenantId: f.c.owner.tenantId,
      port,
      reservation,
      selection,
      start,
      stop,
      unknown,
      prepared,
    };
  } catch (error) {
    await port.close();
    throw error;
  }
}

async function fixture(
  run: (f: Awaited<ReturnType<typeof prepare>> & { database: Database }) => Promise<void>,
) {
  const database = await openPaperAdmissionDatabase(options());
  try {
    const prepared = await prepare();
    try {
      await run({ ...prepared, database });
    } finally {
      await prepared.port.close();
    }
  } finally {
    await database.close();
  }
}

it('phase13 successor UNKNOWN upgrade seed retains PREPARED on migration 76', () =>
  fixture(async ({ port, prepared, selection }) => {
    const { rows } = await startFixtureSql(`SELECT
      EXISTS(SELECT 1 FROM _prisma_migrations WHERE migration_name='202611300001_paper_postexecution_not_sent'
       AND finished_at IS NOT NULL AND rolled_back_at IS NULL) present,
      to_regclass('ctp_paper.postexecution_unknown_journal') IS NULL pre_unknown`);
    expect(rows).toEqual([{ present: true, pre_unknown: true }]);
    expect(await port.readReservedSuccessorPreparation(selection, startIo())).toEqual(prepared);
  }));

it('phase13 successor UNKNOWN upgrade seed retains START on migration 76', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { f, request } = await currentOrderTargetReady();
    const reserve = { key: randomUUID(), source: request.source, target: request.target };
    const selector = { ...reserve, preparationKey: randomUUID() };
    await port.reserve(reserve, startIo());
    const started = await database.transaction(f.c.owner.tenantId, startIo(), async (sql) => {
      const call = async (input: Record<string, unknown>) => {
        const { rows } = await sql.query<{ result: unknown }>(
          'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
          [JSON.stringify(input)],
        );
        return rows[0]!.result;
      };
      await expect(
        call({ ...selector, kind: 'PAPER_POSTEXECUTION_PREPARE' }),
      ).resolves.toMatchObject({ kind: 'WRITTEN' });
      return call({ ...selector, kind: 'PAPER_POSTEXECUTION_START', startKey: randomUUID() });
    });
    expect(started).toMatchObject({ kind: 'STARTED', state: { phase: 'STARTED', revision: '2' } });
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor AFTER_START atomically records UNKNOWN while retaining all collateral', () =>
  fixture(async ({ database, tenantId, port, start, unknown, stop, reservation }) => {
    const started = await port.startReservedSuccessor(start, startIo());
    const before = await startFixtureEffects(tenantId);
    const recorded = await unknownCall(database, tenantId, unknown);
    expect(recorded).toMatchObject({
      kind: 'UNKNOWN',
      key: unknown.unknownKey,
      started: { kind: 'REPLAYED', state: started },
      state: {
        phase: 'UNKNOWN',
        revision: '3',
        startedAt: started.startedAt,
        request: started.request,
        lastEvent: { kind: 'UNKNOWN', expectedRevision: '2', reason: 'AFTER_START' },
      },
    });
    const state = recorded.state as { lastEvent: { id: string } };
    expect(reducePaperExecutionAttempt({ state: started, event: state.lastEvent }).state).toEqual(
      state,
    );
    expect(await unknownCall(database, tenantId, unknown, true)).toEqual({
      ...recorded,
      kind: 'REPLAYED',
    });
    expect(await unknownCall(database, tenantId, unknown)).toEqual({
      ...recorded,
      kind: 'REPLAYED',
    });
    await expect(port.stopReservedSuccessorBeforeStart(stop, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    expect(await port.readReservedSuccessorStart(start, startIo())).toEqual(started);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
    const { rows } = await startFixtureSql(
      `SELECT
      (SELECT count(*)::int FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=$1 AND reservation_id=$2) quarantined,
      (SELECT status='ACTIVE' AND "consumedAmount"=0 AND "releasedAt" IS NULL FROM public.risk_reservation WHERE "tenantId"=$1 AND id=$2) retained,
      (SELECT NOT released AND unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) held,
      (SELECT count(*)::int FROM ctp_paper.reservation_state_event r
       JOIN ctp_paper.postexecution_unknown_journal j ON j.tenant_id=r.tenant_id AND j.event_id=r.event_id
       WHERE r.tenant_id=$1 AND r.reservation_id=$2 AND r.revision=2 AND r.status='UNKNOWN' AND r.observed_ms=j.observed_ms) unknown_revision,
      (SELECT count(*)::int FROM public.submission_attempt WHERE "tenantId"=$1 AND "orderId"=$4) native,
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_unknown_journal','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') table_access,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_unknown_call(jsonb,boolean)','EXECUTE') helper_access`,
      [tenantId, reservation.reservationId, reservation.debits[0].holdId, reservation.orderId],
    );
    expect(rows).toEqual([
      {
        quarantined: 1,
        retained: true,
        held: true,
        unknown_revision: 1,
        native: 0,
        table_access: false,
        helper_access: false,
      },
    ]);
    const effects = await startFixtureSql<{
      event: unknown;
      before: unknown;
      after: unknown;
      previous_time: string;
      fingerprint: string;
      outbox: number;
    }>(
      `SELECT v.payload::jsonb AS event, previous.state_text::jsonb AS before, b.state::jsonb AS after,
       s.applied_ms::text AS previous_time,
       encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',v.payload::jsonb->'hold'||'{"status":"RESERVED"}'::jsonb)), 'UTF8')), 'hex') AS fingerprint,
       (SELECT count(*)::int FROM ctp_portfolio.outbox q WHERE q."tenantId"=$1 AND q.book=u.book_id AND q."eventId"=j.event_id::text AND q.revision=head.revision AND q.type='COMMITMENT') AS outbox
       FROM ctp_paper.postexecution_unknown_journal j
       JOIN ctp_paper.admission_unknown_event u ON u.tenant_id=j.tenant_id AND u.event_id=j.event_id
       JOIN ctp_paper.postexecution_commitment s ON s.tenant_id=j.tenant_id AND s.reservation_id=j.reservation_id
       JOIN ctp_paper.admission_book_event previous ON previous.tenant_id=s.tenant_id AND previous.book_id=s.book_id AND previous.revision=s.revision
       JOIN ctp_paper.admission_book_head head ON head.tenant_id=s.tenant_id AND head.book_id=s.book_id AND head.revision=previous.revision+1 AND head.state_hash=u.book_hash
       JOIN ctp_portfolio.book b ON b."tenantId"=s.tenant_id AND b.id=s.book_id AND b.revision=head.revision AND b.state_hash=head.state_hash
       JOIN ctp_portfolio.evidence v ON v."tenantId"=s.tenant_id AND v.book=s.book_id AND v.id=j.event_id::text AND v.ledger IS NULL
       WHERE j.tenant_id=$1 AND j.reservation_id=$2`,
      [tenantId, reservation.reservationId],
    );
    expect(effects.rows).toHaveLength(1);
    const book = effects.rows[0]!;
    expect(book.outbox).toBe(1);
    expect(
      reducePortfolio(restorePortfolio(book.before), eventSchema.parse(book.event), {
        now: () => Date.now(),
        holdWatermark: {
          timestamp: Number(book.previous_time),
          fingerprint: book.fingerprint,
          released: false,
          unknown: false,
        },
      }).state,
    ).toEqual(book.after);
  }));

it('phase13 successor AFTER_START preserves historical reserve and fences new preparation', () =>
  fixture(async ({ database, tenantId, port, start, unknown, reservation }) => {
    await port.startReservedSuccessor(start, startIo());
    const { key, source, target } = unknown;
    const selector = { key, source, target };
    const historical = await port.readPreparationBasis(selector, startIo());
    const state = await port.markReservedSuccessorUnknownAfterStart(unknown, startIo());
    expect(await port.read(selector, startIo())).toEqual(reservation);
    expect(await port.readPreparationBasis(selector, startIo())).toEqual(historical);
    await expect(port.checkPreparationRisk(selector, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
    await expect(
      database.transaction(tenantId, startIo(), (sql) =>
        sql.query('SELECT ctp_paper.reconcile_admission($1::jsonb) AS result', [
          JSON.stringify({
            kind: 'PAPER_RESERVATION_UNKNOWN',
            admission: { ...target, operation: 'PLACE', binding: source.admission.binding },
            reservationId: reservation.reservationId,
            eventId: state.lastEvent.id,
            expectedRevision: '1',
          }),
        ]),
      ),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
  }));

it('phase13 successor AFTER_START requires an exact durable START and rejects NOT_SENT', () =>
  fixture(async ({ database, tenantId, port, stop, unknown, prepared, selection }) => {
    expect(await unknownCall(database, tenantId, unknown, true)).toEqual({
      kind: 'MISSING',
      key: unknown.unknownKey,
    });
    await expect(unknownCall(database, tenantId, unknown)).rejects.toThrow(
      'PAPER_ADMISSION_MISSING',
    );
    await expect(
      unknownCall(database, tenantId, { ...unknown, reason: 'AMBIGUOUS_START_COMMIT' }),
    ).rejects.toThrow('PAPER_ADMISSION_INPUT');
    await expect(
      unknownCall(database, tenantId, {
        ...unknown,
        target: { ...unknown.target, orderId: randomUUID() },
      }),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    const stopped = await port.stopReservedSuccessorBeforeStart(stop, startIo());
    await expect(unknownCall(database, tenantId, unknown)).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    expect(await port.readReservedSuccessorStop(stop, startIo())).toEqual(stopped);
    expect(await port.readReservedSuccessorPreparation(selection, startIo())).toEqual(prepared);
  }));

it('phase13 successor AFTER_START serializes competing keys and rejects START substitution', () =>
  fixture(async ({ database, tenantId, port, start, unknown }) => {
    await port.startReservedSuccessor(start, startIo());
    await expect(
      unknownCall(database, tenantId, { ...unknown, startKey: randomUUID() }),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    const rival = { ...unknown, unknownKey: randomUUID() };
    const results = await Promise.allSettled([
      unknownCall(database, tenantId, unknown),
      unknownCall(database, tenantId, rival),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { message: 'PAPER_ADMISSION_CONFLICT' },
    });
    const winner = results[0]?.status === 'fulfilled' ? unknown : rival;
    expect(await unknownCall(database, tenantId, winner, true)).toMatchObject({
      kind: 'REPLAYED',
      key: winner.unknownKey,
      state: { phase: 'UNKNOWN' },
    });
  }));

it('phase13 successor AFTER_START reconciles an uncertain commit and requires current authorization', () =>
  fixture(async ({ database, tenantId, port, start, unknown, f }) => {
    const started = await port.startReservedSuccessor(start, startIo());
    const before = await startFixtureEffects(tenantId);
    const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
    try {
      const interrupted = await openPaperAdmissionDatabase({
        ...options(),
        connectionString: proxy.connectionString,
      });
      try {
        proxy.arm();
        await expect(unknownCall(interrupted, tenantId, unknown)).rejects.toThrow(
          'PAPER_ADMISSION_UNCERTAIN',
        );
        expect(proxy.dropped()).toBe(1);
      } finally {
        await interrupted.close();
      }
      await startFixtureSql(
        'UPDATE public.instrument_rule_version SET "isCurrent"=false WHERE id=$1',
        [f.f.s.key.dbRuleId],
      );
      const replay = await unknownCall(database, tenantId, unknown, true);
      expect(replay).toMatchObject({
        kind: 'REPLAYED',
        started: { state: started },
        state: { phase: 'UNKNOWN', revision: '3' },
      });
      expect(await startFixtureEffects(tenantId)).toEqual(before);
      await startFixtureSql(
        'UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1',
        [tenantId],
      );
      await expect(unknownCall(database, tenantId, unknown, true)).rejects.toThrow(
        'PAPER_ADMISSION_SCOPE',
      );
    } finally {
      await proxy.close();
    }
  }));

it('phase13 successor AFTER_START requires readback of a START whose COMMIT reply was lost', () =>
  fixture(async ({ database, tenantId, port, start, unknown }) => {
    const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
    try {
      const interrupted = await createPostgresPaperPostexecutionReservation({
        ...options(),
        connectionString: proxy.connectionString,
      });
      try {
        proxy.arm();
        await expect(interrupted.startReservedSuccessor(start, startIo())).rejects.toThrow(
          'PAPER_ADMISSION_UNCERTAIN',
        );
        expect(proxy.dropped()).toBe(1);
      } finally {
        await interrupted.close();
      }
      expect(await unknownCall(database, tenantId, unknown, true)).toEqual({
        kind: 'MISSING',
        key: unknown.unknownKey,
      });
      const started = await port.readReservedSuccessorStart(start, startIo());
      expect(started).toMatchObject({ phase: 'STARTED' });
      expect(await unknownCall(database, tenantId, unknown)).toMatchObject({
        kind: 'UNKNOWN',
        started: { state: started },
        state: { phase: 'UNKNOWN' },
      });
    } finally {
      await proxy.close();
    }
  }));

it('phase13 successor AFTER_START cannot use the pristine reservation UNKNOWN path', () =>
  fixture(async ({ database, tenantId, unknown, reservation }) => {
    const before = await startFixtureEffects(tenantId);
    await expect(
      database.transaction(tenantId, startIo(), (sql) =>
        sql.query('SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result', [
          JSON.stringify({
            kind: 'PAPER_RESERVATION_UNKNOWN',
            admission: {
              ...unknown.target,
              operation: 'PLACE',
              binding: unknown.source.admission.binding,
            },
            reservationId: reservation.reservationId,
            eventId: randomUUID(),
            expectedRevision: '1',
          }),
        ]),
      ),
    ).rejects.toThrow(/PAPER_ADMISSION_(EVIDENCE|CONFLICT|UNSUPPORTED)/u);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  }));

it('phase13 successor AFTER_START rolls back all effects when the Portfolio outbox rejects', () =>
  fixture(async ({ database, tenantId, port, start, unknown, reservation }) => {
    await port.startReservedSuccessor(start, startIo());
    const snapshot = async () =>
      (
        await startFixtureSql(
          `SELECT
      (SELECT row_to_json(b) FROM ctp_portfolio.book b WHERE b."tenantId"=$1 AND b.id=$2) book,
      (SELECT row_to_json(h) FROM ctp_paper.admission_book_head h WHERE h.tenant_id=$1 AND h.book_id=$2) head,
      (SELECT row_to_json(w) FROM ctp_portfolio.hold_watermark w WHERE w."tenantId"=$1 AND w.book=$2 AND w."holdId"=$3) watermark,
      (SELECT count(*)::int FROM ctp_paper.reservation_state_event r WHERE r.tenant_id=$1 AND r.reservation_id=$4) reservation_events,
      (SELECT count(*)::int FROM ctp_paper.postexecution_unknown_journal j WHERE j.tenant_id=$1 AND j.reservation_id=$4) unknown_attempts,
      (SELECT count(*)::int FROM ctp_paper.admission_unknown_event c WHERE c.tenant_id=$1 AND c.reservation_id=$4) unknown_causes,
      (SELECT count(*)::int FROM ctp_portfolio.evidence v WHERE v."tenantId"=$1 AND v.book=$2) evidence,
      (SELECT count(*)::int FROM ctp_portfolio.outbox v WHERE v."tenantId"=$1 AND v.book=$2) outbox`,
          [tenantId, reservation.bookId, reservation.debits[0].holdId, reservation.reservationId],
        )
      ).rows;
    const before = await snapshot();
    expect(tenantId).toMatch(/^[0-9a-f-]{36}$/u);
    await startFixtureSql(`CREATE FUNCTION ctp_paper.postexecution_unknown_fixture_abort() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
        RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
      END $$;
      REVOKE ALL ON FUNCTION ctp_paper.postexecution_unknown_fixture_abort() FROM PUBLIC,ctp_paper_risk_admission;
      CREATE TRIGGER postexecution_unknown_fixture_abort BEFORE INSERT ON ctp_portfolio.outbox
      FOR EACH ROW WHEN (NEW."tenantId"='${tenantId}'::uuid)
      EXECUTE FUNCTION ctp_paper.postexecution_unknown_fixture_abort();`);
    try {
      await expect(unknownCall(database, tenantId, unknown)).rejects.toThrow(
        'PAPER_ADMISSION_EVIDENCE',
      );
      expect(await unknownCall(database, tenantId, unknown, true)).toEqual({
        kind: 'MISSING',
        key: unknown.unknownKey,
      });
      expect(await snapshot()).toEqual(before);
    } finally {
      await startFixtureSql(`DROP TRIGGER postexecution_unknown_fixture_abort ON ctp_portfolio.outbox;
        DROP FUNCTION ctp_paper.postexecution_unknown_fixture_abort();`);
    }
    expect(await unknownCall(database, tenantId, unknown)).toMatchObject({
      kind: 'UNKNOWN',
      key: unknown.unknownKey,
    });
  }));
