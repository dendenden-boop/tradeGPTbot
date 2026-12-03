import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { openPaperAdmissionDatabase } from '../../../paper-engine/src/admission-database.js';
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
