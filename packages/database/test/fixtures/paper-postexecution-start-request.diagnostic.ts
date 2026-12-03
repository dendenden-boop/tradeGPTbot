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
import { paperStartCommitRequestProxy } from './paper-start-commit-request-proxy.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

const options = (connectionString = startFixtureConnection()) => ({
  connectionString,
  environment: 'test',
});
type Database = Awaited<ReturnType<typeof openPaperAdmissionDatabase>>;
type Sql = Parameters<Parameters<Database['transaction']>[2]>[0];

async function call(sql: Sql, input: Record<string, unknown>, kind: string, read = false) {
  const { rows } = await sql.query<{ result: Record<string, unknown> }>(
    read
      ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
      : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
    [JSON.stringify({ ...input, kind })],
  );
  return rows[0]!.result;
}

function marker(
  database: Database,
  tenantId: string,
  start: Record<string, unknown>,
  read = false,
) {
  return database.transaction(tenantId, startIo(), (sql) =>
    call(
      sql,
      start,
      read ? 'PAPER_POSTEXECUTION_START_REQUEST_READ' : 'PAPER_POSTEXECUTION_START_REQUEST',
      read,
    ),
  );
}

function quarantine(
  database: Database,
  tenantId: string,
  input: Record<string, unknown>,
  read = false,
) {
  return database.transaction(tenantId, startIo(), (sql) =>
    call(
      sql,
      input,
      read ? 'PAPER_POSTEXECUTION_START_AMBIGUITY_READ' : 'PAPER_POSTEXECUTION_START_AMBIGUITY',
      read,
    ),
  );
}

async function prepare(
  port: Awaited<ReturnType<typeof createPostgresPaperPostexecutionReservation>>,
) {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const reserve = { key: randomUUID(), source: request.source, target: request.target };
  const preparation = { ...reserve, preparationKey: randomUUID() };
  const start = { ...preparation, startKey: randomUUID() };
  const stop = { ...preparation, stopKey: randomUUID(), reason: 'CONTROL' as const };
  const reservation = await port.reserve(reserve, startIo());
  return { tenantId, preparation, start, stop, reservation };
}

it.each(['PREPARED', 'STARTED'] as const)(
  'phase13 successor upgrade seed preserves %s before migration 78',
  async (phase) => {
    const database = await openPaperAdmissionDatabase(options());
    const port = await createPostgresPaperPostexecutionReservation(options());
    try {
      const { rows } = await startFixtureSql(`SELECT
        to_regclass('ctp_paper.postexecution_unknown_journal') IS NOT NULL AS prior,
        to_regclass('ctp_paper.postexecution_start_ambiguity') IS NULL AS before_upgrade`);
      expect(rows).toEqual([{ prior: true, before_upgrade: true }]);
      const { tenantId, preparation, start } = await prepare(port);
      const result = await database.transaction(tenantId, startIo(), async (sql) => {
        const prepared = await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
        if (phase === 'PREPARED') return prepared.attempt;
        return (await call(sql, start, 'PAPER_POSTEXECUTION_START')).state;
      });
      expect(result).toMatchObject({ phase });
    } finally {
      await port.close();
      await database.close();
    }
  },
);

it('phase13 successor START request records historical evidence without START or collateral changes', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start, reservation } = await prepare(port);
    const prepared = await port.prepareReservedSuccessor(preparation, startIo());
    const before = await startFixtureEffects(tenantId);
    const receipt = await marker(database, tenantId, start);
    expect(receipt).toMatchObject({
      kind: 'RECORDED',
      key: start.startKey,
      prepared: { attempt: prepared },
    });
    expect(receipt).not.toHaveProperty('permit');
    expect(receipt.requestedAt).toBeGreaterThanOrEqual(prepared.request.preparedAt);
    expect(await marker(database, tenantId, start, true)).toEqual({
      ...receipt,
      kind: 'REPLAYED',
      start: { kind: 'MISSING', key: start.startKey },
    });
    expect(await port.readReservedSuccessorStart(start, startIo())).toBeNull();
    const { rows } = await startFixtureSql(
      `SELECT
      (SELECT count(*)::int FROM ctp_paper.postexecution_start_request WHERE tenant_id=$1 AND reservation_id=$2) requests,
      (SELECT NOT released AND NOT unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) retained,
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_start_request','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') table_access,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_start_request_call(jsonb,boolean)','EXECUTE') helper_access`,
      [tenantId, reservation.reservationId, reservation.debits[0].holdId],
    );
    expect(rows).toEqual([
      { requests: 1, retained: true, table_access: false, helper_access: false },
    ]);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START request conflicts with a substitute key and NOT_SENT', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start, stop } = await prepare(port);
    await port.prepareReservedSuccessor(preparation, startIo());
    const receipt = await marker(database, tenantId, start);
    expect(await marker(database, tenantId, start)).toEqual({ ...receipt, kind: 'REPLAYED' });
    const substitute = { ...start, startKey: randomUUID() };
    await expect(marker(database, tenantId, substitute)).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    await expect(port.startReservedSuccessor(substitute, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    await expect(port.stopReservedSuccessorBeforeStart(stop, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    expect(await port.readReservedSuccessorStop(stop, startIo())).toBeNull();
    await startFixtureSql('UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1', [
      tenantId,
    ]);
    await expect(marker(database, tenantId, start, true)).rejects.toThrow('PAPER_ADMISSION_SCOPE');
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START request must commit before the START transaction', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start } = await prepare(port);
    await port.prepareReservedSuccessor(preparation, startIo());
    await expect(
      database.transaction(tenantId, startIo(), async (sql) => {
        await expect(call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST')).resolves.toMatchObject({
          kind: 'RECORDED',
        });
        return call(sql, start, 'PAPER_POSTEXECUTION_START');
      }),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    expect(await marker(database, tenantId, start, true)).toEqual({
      kind: 'MISSING',
      key: start.startKey,
    });
    expect(await port.readReservedSuccessorStart(start, startIo())).toBeNull();
  } finally {
    await port.close();
    await database.close();
  }
});

it.each(['BEFORE_COMMIT', 'AFTER_COMMIT'] as const)(
  'phase13 successor START request distinguishes physical COMMIT failure at %s',
  async (boundary) => {
    const database = await openPaperAdmissionDatabase(options());
    const port = await createPostgresPaperPostexecutionReservation(options());
    const proxy =
      boundary === 'BEFORE_COMMIT'
        ? await paperStartCommitRequestProxy(startFixtureConnection())
        : await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
    try {
      const interrupted = await createPostgresPaperPostexecutionReservation(
        options(proxy.connectionString),
      );
      try {
        const { tenantId, preparation, start: selected, stop } = await prepare(port);
        const start = {
          ...selected,
          startKey:
            (boundary === 'BEFORE_COMMIT' ? 'before-commit-' : 'after-commit-') + selected.startKey,
        };
        const receipt = await database.transaction(tenantId, startIo(), async (sql) => {
          await expect(
            call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE'),
          ).resolves.toMatchObject({ kind: 'WRITTEN' });
          return call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
        });
        expect(receipt.kind).toBe('RECORDED');
        proxy.arm();
        await expect(interrupted.startReservedSuccessor(start, startIo())).rejects.toThrow(
          'PAPER_ADMISSION_UNCERTAIN',
        );
        expect(proxy.dropped()).toBe(1);
        const durableStart = await port.readReservedSuccessorStart(start, startIo());
        if (boundary === 'BEFORE_COMMIT') expect(durableStart).toBeNull();
        else expect(durableStart).toMatchObject({ phase: 'STARTED' });
        expect(await marker(database, tenantId, start, true)).toMatchObject({
          ...receipt,
          kind: 'REPLAYED',
          start:
            durableStart === null
              ? { kind: 'MISSING', key: start.startKey }
              : { kind: 'REPLAYED', key: start.startKey, state: durableStart },
        });
        await expect(port.stopReservedSuccessorBeforeStart(stop, startIo())).rejects.toThrow(
          'PAPER_ADMISSION_CONFLICT',
        );
      } finally {
        await interrupted.close();
      }
    } finally {
      await proxy.close();
      await port.close();
      await database.close();
    }
  },
);

it('phase13 successor START ambiguity quarantines missing START once after outbound COMMIT loss', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  const proxy = await paperStartCommitRequestProxy(startFixtureConnection());
  try {
    const interrupted = await createPostgresPaperPostexecutionReservation(
      options(proxy.connectionString),
    );
    try {
      const { tenantId, preparation, start: selected } = await prepare(port);
      const start = { ...selected, startKey: 'ambiguity-lost-' + selected.startKey };
      const input = { ...start, unknownKey: randomUUID() };
      const prepared = await database.transaction(tenantId, startIo(), async (sql) => {
        const result = await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
        expect((await call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST')).kind).toBe('RECORDED');
        return result.attempt;
      });
      proxy.arm();
      await expect(interrupted.startReservedSuccessor(start, startIo())).rejects.toThrow(
        'PAPER_ADMISSION_UNCERTAIN',
      );
      expect(proxy.dropped()).toBe(1);
      expect(await port.readReservedSuccessorStart(start, startIo())).toBeNull();
      const before = await startFixtureEffects(tenantId);

      const recorded = await quarantine(database, tenantId, input);
      expect(recorded).toMatchObject({
        kind: 'UNKNOWN',
        key: input.unknownKey,
        state: {
          phase: 'UNKNOWN',
          revision: '2',
          startedAt: null,
          lastEvent: { kind: 'UNKNOWN', expectedRevision: '1', reason: 'AMBIGUOUS_START_COMMIT' },
        },
      });
      const { lastEvent } = recorded.state as { lastEvent: unknown };
      expect(reducePaperExecutionAttempt({ state: prepared, event: lastEvent }).state).toEqual(
        recorded.state,
      );
      expect(await startFixtureEffects(tenantId)).toEqual(before);
    } finally {
      await interrupted.close();
    }
  } finally {
    await proxy.close();
    await port.close();
    await database.close();
  }
});

it('phase13 successor START ambiguity serializes duplicate recovery and blocks late outcomes', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start, stop, reservation } = await prepare(port);
    const input = { ...start, unknownKey: randomUUID() };
    await database.transaction(tenantId, startIo(), async (sql) => {
      await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
      return call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
    });
    const outcomes = await Promise.all([
      quarantine(database, tenantId, input),
      quarantine(database, tenantId, input),
    ]);
    expect(outcomes.map(({ kind }) => kind).sort()).toEqual(['REPLAYED', 'UNKNOWN']);
    const recorded = outcomes.find(({ kind }) => kind === 'UNKNOWN')!;
    expect(await quarantine(database, tenantId, input, true)).toEqual({
      ...recorded,
      kind: 'REPLAYED',
    });
    await expect(
      quarantine(database, tenantId, { ...input, unknownKey: randomUUID() }),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    await expect(port.startReservedSuccessor(start, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    await expect(port.stopReservedSuccessorBeforeStart(stop, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_CONFLICT',
    );
    expect(await port.readReservedSuccessorStart(start, startIo())).toBeNull();
    const { rows } = await startFixtureSql(
      `SELECT
        (SELECT count(*)::int FROM ctp_paper.reservation_state_event WHERE tenant_id=$1 AND reservation_id=$2 AND revision=2 AND status='UNKNOWN') AS state_events,
        (SELECT status='ACTIVE' AND "consumedAmount"=0 AND "releasedAt" IS NULL FROM public.risk_reservation WHERE "tenantId"=$1 AND id=$2) AS reserved,
        (SELECT NOT released AND unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) AS held,
        (SELECT count(*)::int FROM ctp_portfolio.outbox q JOIN ctp_paper.admission_unknown_event u ON u.tenant_id=q."tenantId" AND u.event_id::text=q."eventId"
          WHERE u.tenant_id=$1 AND u.reservation_id=$2 AND q.type='COMMITMENT') AS outbox`,
      [tenantId, reservation.reservationId, reservation.debits[0].holdId],
    );
    expect(rows).toEqual([{ state_events: 1, reserved: true, held: true, outbox: 1 }]);
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START ambiguity requires a committed request', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start } = await prepare(port);
    const input = { ...start, unknownKey: randomUUID() };
    const errors = await database.transaction(tenantId, startIo(), async (sql) => {
      await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
      async function probe() {
        await sql.query('SAVEPOINT ambiguity_probe');
        try {
          return await call(sql, input, 'PAPER_POSTEXECUTION_START_AMBIGUITY');
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        } finally {
          await sql.query('ROLLBACK TO SAVEPOINT ambiguity_probe');
          await sql.query('RELEASE SAVEPOINT ambiguity_probe');
        }
      }
      const missing = await probe();
      await call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
      return { missing, uncommitted: await probe() };
    });
    expect(errors).toEqual({
      missing: 'PAPER_ADMISSION_MISSING',
      uncommitted: 'PAPER_ADMISSION_CONFLICT',
    });
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START ambiguity refuses a confirmed START', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start } = await prepare(port);
    const input = { ...start, unknownKey: randomUUID() };
    await database.transaction(tenantId, startIo(), async (sql) => {
      await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
      return call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
    });
    const started = await port.startReservedSuccessor(start, startIo());
    const before = await startFixtureEffects(tenantId);
    await expect(quarantine(database, tenantId, input)).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    expect(await port.readReservedSuccessorStart(start, startIo())).toEqual(started);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START ambiguity rolls back on outbox failure', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start, reservation } = await prepare(port);
    const input = { ...start, unknownKey: randomUUID() };
    await database.transaction(tenantId, startIo(), async (sql) => {
      await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
      return call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
    });
    const before = await startFixtureEffects(tenantId);
    expect(tenantId).toMatch(/^[0-9a-f-]{36}$/u);
    await startFixtureSql(`CREATE FUNCTION ctp_paper.reject_ambiguity_fixture_outbox() RETURNS trigger
      LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
        RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
      END $$;
      REVOKE ALL ON FUNCTION ctp_paper.reject_ambiguity_fixture_outbox() FROM PUBLIC,ctp_paper_risk_admission;
      CREATE TRIGGER reject_ambiguity_fixture_outbox BEFORE INSERT ON ctp_portfolio.outbox
      FOR EACH ROW WHEN (NEW."tenantId"='${tenantId}'::uuid)
      EXECUTE FUNCTION ctp_paper.reject_ambiguity_fixture_outbox()`);
    try {
      await expect(quarantine(database, tenantId, input)).rejects.toThrow(
        'PAPER_ADMISSION_EVIDENCE',
      );
    } finally {
      await startFixtureSql(`DROP TRIGGER IF EXISTS reject_ambiguity_fixture_outbox ON ctp_portfolio.outbox;
        DROP FUNCTION ctp_paper.reject_ambiguity_fixture_outbox()`);
    }
    expect(await quarantine(database, tenantId, input, true)).toEqual({
      kind: 'MISSING',
      key: input.unknownKey,
    });
    expect(
      await startFixtureSql(
        `SELECT
      (SELECT count(*)::int FROM ctp_paper.reservation_state_event WHERE tenant_id=$1 AND reservation_id=$2 AND revision=2) AS revisions,
      (SELECT NOT released AND NOT unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$3) AS reserved`,
        [tenantId, reservation.reservationId, reservation.debits[0].holdId],
      ),
    ).toMatchObject({ rows: [{ revisions: 0, reserved: true }] });
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await port.close();
    await database.close();
  }
});

it('phase13 successor START ambiguity reconciles a lost UNKNOWN reply', async () => {
  const database = await openPaperAdmissionDatabase(options());
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const { tenantId, preparation, start } = await prepare(port);
    const input = { ...start, unknownKey: randomUUID() };
    await database.transaction(tenantId, startIo(), async (sql) => {
      await call(sql, preparation, 'PAPER_POSTEXECUTION_PREPARE');
      return call(sql, start, 'PAPER_POSTEXECUTION_START_REQUEST');
    });
    const before = await startFixtureEffects(tenantId);
    const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
    try {
      const interrupted = await openPaperAdmissionDatabase(options(proxy.connectionString));
      try {
        proxy.arm();
        await expect(quarantine(interrupted, tenantId, input)).rejects.toThrow(
          'PAPER_ADMISSION_UNCERTAIN',
        );
        expect(proxy.dropped()).toBe(1);
      } finally {
        await interrupted.close();
      }
    } finally {
      await proxy.close();
    }
    const replay = await quarantine(database, tenantId, input, true);
    expect(replay).toMatchObject({
      kind: 'REPLAYED',
      state: { phase: 'UNKNOWN', startedAt: null },
    });
    expect(await quarantine(database, tenantId, input)).toEqual(replay);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await port.close();
    await database.close();
  }
});
