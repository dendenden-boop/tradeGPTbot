import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from 'pg';
import { beforeAll, describe, expect, it } from 'vitest';
import { openPaperAdmissionDatabase } from '../../../paper-engine/src/admission-database.js';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { createPostgresPaperSuccessorExecutionCommitter } from '../../../paper-engine/src/postgres-successor-execution-commit.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import { startFixtureConnection, startFixtureSql, startIo } from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

const open = (connectionString = startFixtureConnection()) =>
  createPostgresPaperPostexecutionReservation({
    connectionString,
    environment: 'test',
  });

async function seed(
  cause:
    'NOT_SENT' | 'RISK_EXPIRED' | 'UNKNOWN_AFTER_START' | 'UNKNOWN_WITHOUT_START' | 'UNRESOLVED',
) {
  const port = await open();
  try {
    const { f, request } = await currentOrderTargetReady();
    const selector = { key: randomUUID(), source: request.source, target: request.target };
    const prepared = { ...selector, preparationKey: randomUUID() };
    const reserved = await port.reserve(selector, startIo());
    const fixture = { selector, reserved, tenantId: f.c.owner.tenantId };
    if (cause === 'RISK_EXPIRED') return { ...fixture, causeEventId: null };
    if (cause === 'NOT_SENT') {
      await port.prepareReservedSuccessor(prepared, startIo());
      const stop = await port.stopReservedSuccessorBeforeStart(
        { ...prepared, reason: 'CANCELLED', stopKey: randomUUID() },
        startIo(),
      );
      expect(stop.phase).toBe('NOT_SENT');
      return { ...fixture, causeEventId: stop.lastEvent.id };
    }
    const start = { ...prepared, startKey: randomUUID() };
    const setup = await openPaperAdmissionDatabase({
      connectionString: startFixtureConnection(),
      environment: 'test',
    });
    try {
      // Commit the handoff before START while keeping fixture setup within the Risk lease.
      await setup.transaction(fixture.tenantId, startIo(), async (sql) => {
        const call = async (p: Record<string, unknown>, kind: string) =>
          (
            await sql.query<{ result: unknown }>(
              'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
              [JSON.stringify({ ...p, kind })],
            )
          ).rows[0]!.result;
        expect(await call(prepared, 'PAPER_POSTEXECUTION_PREPARE')).toMatchObject({
          kind: 'WRITTEN',
        });
        await call(start, 'PAPER_POSTEXECUTION_START_REQUEST');
      });
    } finally {
      await setup.close();
    }
    if (cause === 'UNRESOLVED') return { ...fixture, causeEventId: null };
    const unknown = { ...start, unknownKey: randomUUID() };
    if (cause === 'UNKNOWN_AFTER_START') await port.startReservedSuccessor(start, startIo());
    const state =
      cause === 'UNKNOWN_AFTER_START'
        ? await port.markReservedSuccessorUnknownAfterStart(unknown, startIo())
        : await port.markReservedSuccessorUnknownWithoutStart(unknown, startIo());
    expect(state.phase).toBe('UNKNOWN');
    return { ...fixture, causeEventId: state.lastEvent.id };
  } finally {
    await port.close();
  }
}

async function release(tenantId: string, selector: object, write: boolean) {
  const db = new Client({ connectionString: startFixtureConnection(), statement_timeout: 2000 });
  await db.connect();
  try {
    await db.query('BEGIN');
    const rpc = write ? 'evaluate_and_reserve' : 'reconcile_admission';
    const { rows } = await db.query<{ result: unknown }>(
      `WITH scope AS MATERIALIZED (SELECT set_config('app.tenant_id',$1,true))
       SELECT ctp_paper.${rpc}($2::jsonb) AS result FROM scope`,
      [tenantId, JSON.stringify({ ...selector, kind: 'PAPER_SUCCESSOR_EXECUTION_RELEASE' })],
    );
    await db.query('COMMIT');
    return rows[0]?.result;
  } finally {
    await db.end();
  }
}

const state = async (tenantId: string, bookId: string, holdId: string) =>
  (
    await startFixtureSql<{ revision: string }>(
      `SELECT b.revision::text,b.state::jsonb->'balances' AS balances,w.released,w.unknown,
    EXISTS(SELECT 1 FROM jsonb_array_elements(b.state::jsonb->'holds') h WHERE h->>'id'=$3) AS held,
    (SELECT count(*)::int FROM public.ledger_transaction WHERE "tenantId"=$1) AS ledgers,
    (SELECT count(*)::int FROM public.fill WHERE "tenantId"=$1) AS fills,
    (SELECT count(*)::int FROM public.fee WHERE "tenantId"=$1) AS fees,
    (SELECT count(*)::int FROM ctp_paper.successor_execution_stage WHERE tenant_id=$1) AS claims
    FROM ctp_portfolio.book b JOIN ctp_portfolio.hold_watermark w ON w."tenantId"=b."tenantId" AND w.book=b.id
    WHERE b."tenantId"=$1 AND b.id=$2 AND w."holdId"=$3`,
      [tenantId, bookId, holdId],
    )
  ).rows[0];

describe.each([
  'NOT_SENT',
  'RISK_EXPIRED',
  'UNKNOWN_AFTER_START',
  'UNKNOWN_WITHOUT_START',
] as const)('phase13 successor terminal %s', (cause) => {
  let fixture: Awaited<ReturnType<typeof seed>>;
  beforeAll(async () => {
    fixture = await seed(cause);
  });

  it('releases exactly once without money effects and excludes further execution', async () => {
    const { selector, reserved, tenantId, causeEventId } = fixture;
    const request = { ...selector, releaseKey: randomUUID() };
    const snapshot = () => state(tenantId, reserved.bookId, reserved.debits[0].holdId);
    const prior = await snapshot();
    expect(prior).toMatchObject({
      released: false,
      unknown: cause.startsWith('UNKNOWN'),
      claims: 0,
      held: true,
    });
    if (cause === 'RISK_EXPIRED') {
      const {
        rows: [clock],
      } = await startFixtureSql<{ remaining: number }>(
        `SELECT greatest(0,ceil(extract(epoch FROM ("expiresAt"-clock_timestamp()))*1000))::int AS remaining
           FROM public.risk_reservation WHERE "tenantId"=$1 AND id=$2`,
        [tenantId, reserved.reservationId],
      );
      expect(clock!.remaining).toBeLessThanOrEqual(5000);
      await delay(clock!.remaining + 25);
    }
    const port = await open();
    const writer = await createPostgresPaperSuccessorExecutionCommitter({
      connectionString: startFixtureConnection(),
      environment: 'test',
    });
    const proxy =
      cause === 'UNKNOWN_WITHOUT_START'
        ? await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION')
        : undefined;
    const lossy = proxy ? await open(proxy.connectionString) : undefined;
    try {
      if (proxy && lossy) {
        proxy.arm();
        await expect(lossy.releaseUnexecutedSuccessor(request, startIo())).rejects.toThrow(
          'PAPER_ADMISSION_UNCERTAIN',
        );
        expect(proxy.dropped()).toBe(1);
      }
      const receipt = lossy
        ? await port.readSuccessorRelease(request, startIo())
        : await port.releaseUnexecutedSuccessor(request, startIo());
      expect(receipt).toMatchObject({
        reservationId: reserved.reservationId,
        holdId: reserved.debits[0].holdId,
        reason: cause.startsWith('UNKNOWN') ? 'UNKNOWN_NO_COMMIT' : cause,
        causeEventId,
      });
      expect(await snapshot()).toEqual({
        ...prior,
        revision: (BigInt(prior!.revision) + 1n).toString(),
        released: true,
        unknown: false,
        held: false,
      });
      expect(await port.readSuccessorRelease(request, startIo())).toEqual(receipt);
      expect(await release(tenantId, request, true)).toMatchObject({ kind: 'RELEASED', receipt });
      await expect(
        release(tenantId, { ...request, releaseKey: randomUUID() }, true),
      ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
      await expect(
        port.prepareReservedSuccessor({ ...selector, preparationKey: randomUUID() }, startIo()),
      ).rejects.toThrow(/PAPER_ADMISSION_(CONFLICT|EVIDENCE)/u);
      await expect(
        writer.execute(
          {
            ...selector,
            kind: 'PAPER_SUCCESSOR_EXECUTION_COMMIT',
            executionKey: randomUUID(),
            preparationKey: randomUUID(),
            startKey: randomUUID(),
          },
          startIo(),
        ),
      ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
      expect(await port.read(selector, startIo())).toEqual(reserved);
    } finally {
      await Promise.all([port.close(), writer.close(), lossy?.close(), proxy?.close()]);
    }
  });
});

it('phase13 terminal seed retains NOT_SENT on the previous schema', async () => {
  const { reserved, tenantId } = await seed('NOT_SENT');
  expect(await state(tenantId, reserved.bookId, reserved.debits[0].holdId)).toMatchObject({
    held: true,
    released: false,
    claims: 0,
  });
});

describe('phase13 successor terminal unresolved handoff', () => {
  let fixture: Awaited<ReturnType<typeof seed>>;
  beforeAll(async () => {
    fixture = await seed('UNRESOLVED');
  });

  it('keeps the hold when a missing execution receipt does not establish no commit', async () => {
    const { selector, reserved, tenantId } = fixture;
    const request = { ...selector, releaseKey: randomUUID() };
    const prior = await state(tenantId, reserved.bookId, reserved.debits[0].holdId);
    await expect(release(tenantId, request, true)).rejects.toThrow('PAPER_ADMISSION_UNSUPPORTED');
    expect(await release(tenantId, request, false)).toMatchObject({ kind: 'MISSING' });
    expect(await state(tenantId, reserved.bookId, reserved.debits[0].holdId)).toEqual(prior);
  });
});
