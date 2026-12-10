import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { openPaperAdmissionDatabase } from '../../../paper-engine/src/admission-database.js';
import { reducePaperExecutionAttempt } from '../../../paper-engine/src/execution-attempt.js';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import {
  startFixtureConnection,
  startFixtureEffects,
  startFixturePolicy,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

const options = () => ({ connectionString: startFixtureConnection(), environment: 'test' });

async function stopCall(
  database: Awaited<ReturnType<typeof openPaperAdmissionDatabase>>,
  tenantId: string,
  input: Record<string, unknown>,
  read = false,
) {
  return database.transaction(tenantId, startIo(), async (sql) => {
    const { rows } = await sql.query<{ result: Record<string, unknown> }>(
      read
        ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
        : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
      [
        JSON.stringify({
          ...input,
          kind: read ? 'PAPER_POSTEXECUTION_NOT_SENT_READ' : 'PAPER_POSTEXECUTION_NOT_SENT',
        }),
      ],
    );
    return rows[0]!.result;
  });
}

async function fixture(run: (f: Awaited<ReturnType<typeof prepare>>) => Promise<void>) {
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const database = await openPaperAdmissionDatabase(options());
    try {
      await run(await prepare(port, database));
    } finally {
      await database.close();
    }
  } finally {
    await port.close();
  }
}

async function prepare(
  port: Awaited<ReturnType<typeof createPostgresPaperPostexecutionReservation>>,
  database: Awaited<ReturnType<typeof openPaperAdmissionDatabase>>,
) {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const selector = { key: randomUUID(), source: request.source, target: request.target };
  const selection = { ...selector, preparationKey: randomUUID() };
  const reservation = await port.reserve(selector, startIo());
  const prepared = await port.prepareReservedSuccessor(selection, startIo());
  const stop = { ...selection, stopKey: randomUUID(), reason: 'CONTROL' as const };
  const start = { ...selection, startKey: randomUUID() };
  return { database, port, tenantId, start, stop, prepared, reservation, f };
}

it('phase13 successor stop upgrade seed retains a genuine START on migration 75', () =>
  fixture(async ({ port, start, prepared }) => {
    const { rows } = await startFixtureSql(`SELECT
      EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name='202611290002_paper_postexecution_start'
        AND finished_at IS NOT NULL AND rolled_back_at IS NULL) present,
      to_regclass('ctp_paper.postexecution_not_sent_journal') IS NULL pre_stop`);
    expect(rows).toEqual([{ present: true, pre_stop: true }]);
    expect(await port.startReservedSuccessor(start, startIo())).toMatchObject({
      phase: 'STARTED',
      revision: '2',
      request: prepared.request,
    });
  }));

it('phase13 successor NOT_SENT records an exclusive pre-start barrier and preserves collateral', () =>
  fixture(async ({ database, tenantId, stop, port, prepared, reservation }) => {
    const before = await startFixtureEffects(tenantId);
    expect(await stopCall(database, tenantId, stop, true)).toEqual({
      kind: 'MISSING',
      key: stop.stopKey,
    });
    const recorded = await stopCall(database, tenantId, stop);
    expect(recorded).toMatchObject({
      kind: 'NOT_SENT',
      key: stop.stopKey,
      prepared: { attempt: prepared },
      state: {
        phase: 'NOT_SENT',
        revision: '2',
        startedAt: null,
        request: prepared.request,
        lastEvent: { kind: 'NOT_SENT', reason: 'CONTROL' },
      },
    });
    const { state } = recorded;
    expect(
      reducePaperExecutionAttempt({
        state: prepared,
        event: (state as { lastEvent: unknown }).lastEvent,
      }).state,
    ).toEqual(state);
    const replay = { ...recorded, kind: 'REPLAYED' };
    expect(await stopCall(database, tenantId, stop)).toEqual(replay);
    expect(await stopCall(database, tenantId, stop, true)).toEqual(replay);
    expect(await port.stopReservedSuccessorBeforeStart(stop, startIo())).toEqual(state);
    expect(await port.readReservedSuccessorStop(stop, startIo())).toEqual(state);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
    const { rows } = await startFixtureSql(
      `SELECT
      (SELECT count(*)::int FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=$1 AND reservation_id=$2) stopped,
      (SELECT NOT released AND NOT unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) held,
      (SELECT status='ACTIVE' AND "releasedAt" IS NULL AND "consumedAmount"=0
       FROM public.risk_reservation WHERE "tenantId"=$1 AND id=$2) reserved,
      (SELECT count(*)::int FROM public.submission_attempt WHERE "tenantId"=$1 AND "orderId"=$4) native,
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_not_sent_journal','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') table_access,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_not_sent_call(jsonb,boolean)','EXECUTE') helper_access`,
      [tenantId, reservation.reservationId, reservation.debits[0].holdId, reservation.orderId],
    );
    expect(rows).toEqual([
      {
        stopped: 1,
        held: true,
        reserved: true,
        native: 0,
        table_access: false,
        helper_access: false,
      },
    ]);
  }));

it('phase13 successor NOT_SENT permanently rejects changed keys or reasons and later START', () =>
  fixture(async ({ database, tenantId, start, stop, port }) => {
    const before = await startFixtureEffects(tenantId);
    await port.stopReservedSuccessorBeforeStart(stop, startIo());
    await expect(stopCall(database, tenantId, { ...stop, reason: 'HEALTH' })).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    await expect(stopCall(database, tenantId, { ...stop, stopKey: randomUUID() })).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    await expect(port.startReservedSuccessor(start, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    expect(await port.readReservedSuccessorStart(start, startIo())).toBeNull();
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  }));

it('phase13 successor NOT_SENT requires exact prepared scope and a valid reason', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const selector = { key: randomUUID(), source: request.source, target: request.target };
  const input = {
    ...selector,
    preparationKey: randomUUID(),
    stopKey: randomUUID(),
    reason: 'DEADLINE',
  };
  const port = await createPostgresPaperPostexecutionReservation(options());
  const database = await openPaperAdmissionDatabase(options());
  try {
    await port.reserve(selector, startIo());
    const before = await startFixtureEffects(tenantId);
    await expect(
      stopCall(database, tenantId, { ...input, reason: 'ASSUME_NOT_SENT' }),
    ).rejects.toThrow('PAPER_ADMISSION_INPUT');
    await expect(
      stopCall(database, tenantId, {
        ...input,
        target: { ...input.target, orderId: randomUUID() },
      }),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    await expect(stopCall(database, tenantId, input)).rejects.toThrow('PAPER_ADMISSION_MISSING');
    expect(await stopCall(database, tenantId, input, true)).toEqual({
      kind: 'MISSING',
      key: input.stopKey,
    });
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await database.close();
    await port.close();
  }
});

it('phase13 successor NOT_SENT cannot overwrite an existing START', () =>
  fixture(async ({ database, tenantId, port, start, stop }) => {
    const started = await port.startReservedSuccessor(start, startIo());
    await expect(stopCall(database, tenantId, stop)).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    expect(await port.readReservedSuccessorStart(start, startIo())).toEqual(started);
    expect(await stopCall(database, tenantId, stop, true)).toEqual({
      kind: 'MISSING',
      key: stop.stopKey,
    });
  }));

it('phase13 successor NOT_SENT races START with exactly one durable outcome', () =>
  fixture(async ({ database, tenantId, port, start, stop, reservation }) => {
    const before = await startFixtureEffects(tenantId);
    const results = await Promise.allSettled([
      port.startReservedSuccessor(start, startIo()),
      stopCall(database, tenantId, stop),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { message: 'PAPER_ADMISSION_CONFLICT' },
    });
    const { rows } = await startFixtureSql(
      `SELECT (
      (SELECT count(*) FROM ctp_paper.postexecution_start_journal WHERE tenant_id=$1 AND reservation_id=$2) +
      (SELECT count(*) FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=$1 AND reservation_id=$2)
    )::int terminal_rows`,
      [tenantId, reservation.reservationId],
    );
    expect(rows).toEqual([{ terminal_rows: 1 }]);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  }));

it('phase13 successor NOT_SENT can stop under tightened Risk and reconciles a lost COMMIT under current authorization', () =>
  fixture(async ({ database, tenantId, stop, prepared, f }) => {
    const before = await startFixtureEffects(tenantId);
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
    try {
      const interrupted = await openPaperAdmissionDatabase({
        ...options(),
        connectionString: proxy.connectionString,
      });
      try {
        proxy.arm();
        await expect(stopCall(interrupted, tenantId, stop)).rejects.toThrow(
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
      const replay = await stopCall(database, tenantId, stop, true);
      expect(replay).toMatchObject({
        kind: 'REPLAYED',
        state: { phase: 'NOT_SENT', request: prepared.request },
      });
      expect(await stopCall(database, tenantId, stop)).toEqual(replay);
      expect(await startFixtureEffects(tenantId)).toEqual(before);
      await startFixtureSql(
        'UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1',
        [tenantId],
      );
      await expect(stopCall(database, tenantId, stop, true)).rejects.toThrow(
        'PAPER_ADMISSION_SCOPE',
      );
    } finally {
      await proxy.close();
    }
  }));
