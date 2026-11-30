import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { expect, it } from 'vitest';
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

async function directStart(tenantId: string, input: unknown) {
  const client = new Client({
    connectionString: startFixtureConnection(),
    statement_timeout: 2000,
  });
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
    const { rows } = await client.query<{ result: unknown }>(
      'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
      [JSON.stringify(input)],
    );
    await client.query('COMMIT');
    return rows[0]?.result;
  } finally {
    await client.end();
  }
}

async function prepareSuccessor() {
  const { f, request } = await currentOrderTargetReady();
  const reserve = { key: randomUUID(), source: request.source, target: request.target };
  const selected = { ...reserve, preparationKey: randomUUID() };
  const input = { ...selected, startKey: randomUUID() };
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const reservation = await port.reserve(reserve, startIo());
    const prepared = await port.prepareReservedSuccessor(selected, startIo());
    return { f, port, input, prepared, reservation };
  } catch (error) {
    await port.close();
    throw error;
  }
}

it('phase13 successor upgrade seed retains a real PREPARED attempt on migration 74', async () => {
  const { rows } = await startFixtureSql(`SELECT
    EXISTS (SELECT 1 FROM _prisma_migrations WHERE migration_name='202611290001_paper_postexecution_prepared'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL) present,
    to_regclass('ctp_paper.postexecution_start_journal') IS NULL pre_start`);
  expect(rows).toEqual([{ present: true, pre_start: true }]);
  const { port, input, prepared, reservation } = await prepareSuccessor();
  try {
    const { key, preparationKey, source, target } = input;
    expect(prepared).toMatchObject({
      phase: 'PREPARED',
      request: { admission: { reservationId: reservation.reservationId } },
    });
    expect(
      await port.readReservedSuccessorPreparation(
        { key, preparationKey, source, target },
        startIo(),
      ),
    ).toEqual(prepared);
  } finally {
    await port.close();
  }
});

it('phase13 successor START records a genuine PREPARED transition through the restricted database role', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const selected = { key: randomUUID(), source: request.source, target: request.target };
  const preparationKey = randomUUID();
  const startKey = randomUUID();
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    const reservation = await port.reserve(selected, startIo());
    const prepared = await port.prepareReservedSuccessor(
      { ...selected, preparationKey },
      startIo(),
    );
    const effects = await startFixtureEffects(tenantId);
    await expect(
      directStart(tenantId, {
        ...selected,
        preparationKey,
        startKey,
        kind: 'PAPER_POSTEXECUTION_START',
      }),
    ).resolves.toMatchObject({
      kind: 'STARTED',
      key: startKey,
      prepared: { attempt: prepared },
      state: {
        phase: 'STARTED',
        revision: '2',
        request: {
          attemptId: prepared.request.attemptId,
          admission: { reservationId: reservation.reservationId },
        },
      },
    });
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await port.close();
  }
});

it('phase13 successor START serializes exact replay and keeps the hold and financial rows intact', async () => {
  const { f, port, input, prepared, reservation } = await prepareSuccessor();
  const { tenantId } = f.c.owner;
  const concurrent = await createPostgresPaperPostexecutionReservation(options());
  try {
    const before = await startFixtureEffects(tenantId);
    const [first, replay] = await Promise.all([
      port.startReservedSuccessor(input, startIo()),
      concurrent.startReservedSuccessor(input, startIo()),
    ]);
    expect(replay).toEqual(first);
    expect(first).toMatchObject({ phase: 'STARTED', revision: '2', request: prepared.request });
    expect(first.startedAt).toBeGreaterThanOrEqual(prepared.request.preparedAt);
    expect(first).not.toHaveProperty('permit');
    await expect(
      port.readReservedSuccessorStart({ ...input, startKey: randomUUID() }, startIo()),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    await expect(
      port.startReservedSuccessor({ ...input, preparationKey: randomUUID() }, startIo()),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
    const { rows } = await startFixtureSql(
      `SELECT
      (SELECT count(*)::int FROM ctp_paper.postexecution_start_journal WHERE tenant_id=$1 AND reservation_id=$2) started,
      (SELECT count(*)::int FROM ctp_paper.attempt_start WHERE tenant_id=$1 AND reservation_id=$2) pristine,
      (SELECT count(*)::int FROM public.submission_attempt WHERE "tenantId"=$1 AND "orderId"=$3) native,
      (SELECT NOT released AND NOT unknown FROM ctp_portfolio.hold_watermark WHERE "tenantId"=$1 AND "holdId"=$4) held,
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_start_journal','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') table_access,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_start_journal_call(jsonb,boolean)','EXECUTE') helper_access`,
      [tenantId, reservation.reservationId, reservation.orderId, reservation.debits[0].holdId],
    );
    expect(rows).toEqual([
      { started: 1, pristine: 0, native: 0, held: true, table_access: false, helper_access: false },
    ]);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await concurrent.close();
    await port.close();
  }
});

it('phase13 successor START rejects a tightened Risk policy in the database without recording a transition', async () => {
  const { f, port, input, prepared } = await prepareSuccessor();
  const { tenantId } = f.c.owner;
  try {
    const before = await startFixtureEffects(tenantId);
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    await expect(
      directStart(tenantId, { ...input, kind: 'PAPER_POSTEXECUTION_START' }),
    ).rejects.toThrow('PAPER_ADMISSION_LIMIT');
    expect(await port.readReservedSuccessorStart(input, startIo())).toBeNull();
    const { key, preparationKey, source, target } = input;
    expect(
      await port.readReservedSuccessorPreparation(
        { key, preparationKey, source, target },
        startIo(),
      ),
    ).toEqual(prepared);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
  } finally {
    await port.close();
  }
});

it('phase13 successor START requires a separate durable PREPARED record', async () => {
  const { f, request } = await currentOrderTargetReady();
  const reserve = { key: randomUUID(), source: request.source, target: request.target };
  const input = { ...reserve, preparationKey: randomUUID(), startKey: randomUUID() };
  const port = await createPostgresPaperPostexecutionReservation(options());
  try {
    await port.reserve(reserve, startIo());
    const before = await startFixtureEffects(f.c.owner.tenantId);
    expect(await port.readReservedSuccessorStart(input, startIo())).toBeNull();
    await expect(port.startReservedSuccessor(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_MISSING',
    );
    expect(await startFixtureEffects(f.c.owner.tenantId)).toEqual(before);
  } finally {
    await port.close();
  }
});

it('phase13 successor START reconciles a lost COMMIT after reconnect and rule retirement', async () => {
  const { f, port, input, prepared } = await prepareSuccessor();
  const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
  const client = await createPostgresPaperPostexecutionReservation({
    ...options(),
    connectionString: proxy.connectionString,
  });
  const { tenantId } = f.c.owner;
  try {
    const before = await startFixtureEffects(tenantId);
    proxy.arm();
    await expect(client.startReservedSuccessor(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_UNCERTAIN',
    );
    expect(proxy.dropped()).toBe(1);
    await client.close();
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=false WHERE id=$1',
      [f.f.s.key.dbRuleId],
    );
    const state = await port.readReservedSuccessorStart(input, startIo());
    expect(state).toMatchObject({ phase: 'STARTED', request: prepared.request });
    expect(await port.startReservedSuccessor(input, startIo())).toEqual(state);
    expect(await startFixtureEffects(tenantId)).toEqual(before);
    await startFixtureSql('UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1', [
      tenantId,
    ]);
    await expect(port.readReservedSuccessorStart(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_SCOPE',
    );
  } finally {
    await client.close();
    await proxy.close();
    await port.close();
  }
});
