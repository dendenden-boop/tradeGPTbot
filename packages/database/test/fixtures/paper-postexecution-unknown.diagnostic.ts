import { randomUUID } from 'node:crypto';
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
  const { f, request } = await currentOrderTargetReady();
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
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
  const prepared = await prepare();
  try {
    const database = await openPaperAdmissionDatabase(options());
    try {
      await run({ ...prepared, database });
    } finally {
      await database.close();
    }
  } finally {
    await prepared.port.close();
  }
}

it('phase13 successor AFTER_START records exact UNKNOWN with no collateral or monetary changes', () =>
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
    const state = recorded.state as { lastEvent: unknown };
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
      (SELECT NOT released AND NOT unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) held,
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
        native: 0,
        table_access: false,
        helper_access: false,
      },
    ]);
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
