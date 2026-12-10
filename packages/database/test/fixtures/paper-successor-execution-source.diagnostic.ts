import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseDecimal } from '@ctp/exchange-core';
import { paperRuntimeDependencies, type PaperRuntimePublication } from '@ctp/paper-engine/runtime';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import {
  createPostgresPaperSuccessorExecutionCommitter,
  type PaperSuccessorExecutionRequest,
} from '../../../paper-engine/src/postgres-successor-execution-commit.js';
import { calculatePaperSuccessorStartedTransition } from '../../../paper-engine/src/started-transition.js';
import { successorStartedFixture } from '../../../paper-engine/test/successor-started-fixture.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import { waitForFixtureClock } from './preview-clock.js';
import {
  startFixtureConnection,
  startFixturePause,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

function enableSuccessorExecution(tenantId: string, accountId: string) {
  return startFixtureSql(
    'INSERT INTO ctp_paper.successor_execution_enabled(tenant_id,account_id) VALUES ($1,$2)',
    [tenantId, accountId],
  );
}

function deriveSuccessor(input: unknown) {
  return startFixtureSql<{ effects: unknown }>(
    'SELECT ctp_paper.derive_successor_execution_effects($1::jsonb) AS effects',
    [JSON.stringify(input)],
  );
}

function expectedDatabaseEffects(
  expected: ReturnType<typeof calculatePaperSuccessorStartedTransition>,
) {
  const { calculation } = expected.execution;
  const { status, reason, eligibleAfter, triggeredAt, quantity, fills } =
    calculation.ledger.execution.executions[0]!;
  return {
    order: expected.order,
    reservation: expected.reservation,
    state: expected.state,
    fills: calculation.fills,
    holdChanges: expected.holdChanges,
    execution: {
      status,
      reason,
      eligibleAfter,
      triggeredAt,
      quantity,
      fills,
      frame: calculation.ledger.execution.frame,
    },
  };
}

it.each([
  'full fill',
  'multiple price levels',
  'partial fill',
  'latency wait',
  'unsequenced book',
] as const)(
  'phase13 successor execution source derives equivalent accounting for %s',
  async (scenario) => {
    const { input } = successorStartedFixture(scenario !== 'unsequenced book');
    if (scenario === 'multiple price levels')
      input.frame.book.asks[0]!.quantity = parseDecimal('0.2');
    if (scenario === 'partial fill') input.frame.trade.quantity = parseDecimal('0.2');
    if (scenario === 'latency wait') {
      input.frame.book.receivedAt--;
      input.frame.trade.receivedAt--;
      input.frame.book.exchangeTime = input.frame.book.receivedAt;
      input.frame.trade.exchangeTime = input.frame.trade.receivedAt;
    }
    const expected = calculatePaperSuccessorStartedTransition(input);
    if (scenario === 'multiple price levels')
      expect(expected.execution.calculation.fills).toHaveLength(2);
    const { rows } = await deriveSuccessor(input);
    expect(rows).toEqual([{ effects: expectedDatabaseEffects(expected) }]);
  },
);

it('phase13 successor execution source rejects altered history and regressed native sequences', async () => {
  const { input } = successorStartedFixture();
  const altered = structuredClone(input);
  altered.portfolio.pending = [];
  await expect(deriveSuccessor(altered)).rejects.toThrow('PAPER_SUCCESSOR_EFFECTS_HISTORY');
  input.frame.book.sourceSequence = '9007199254740995';
  await expect(deriveSuccessor(input)).rejects.toThrow('PAPER_SUCCESSOR_EFFECTS_LIQUIDITY');
});

const actor = (connectionString = startFixtureConnection()) =>
  new Client({ connectionString, statement_timeout: 2000 });

async function call(db: Client, tenantId: string, selector: object, kind: string, write: boolean) {
  const query = write ? 'evaluate_and_reserve' : 'reconcile_admission';
  const { rows } = await db.query<{ result: unknown }>(
    `WITH scope AS MATERIALIZED (SELECT set_config('app.tenant_id',$1,true))
     SELECT ctp_paper.${query}($2::jsonb) AS result FROM scope`,
    [tenantId, JSON.stringify({ ...selector, kind })],
  );
  return rows[0]?.result;
}

async function rpc(db: Client, tenantId: string, selector: object, kind: string, write = false) {
  await db.query('BEGIN');
  const result = await call(db, tenantId, selector, kind, write);
  await db.query('COMMIT');
  return result;
}

function stage(db: Client, tenantId: string, selector: object, executionKey: string) {
  return call(db, tenantId, { ...selector, executionKey }, 'PAPER_SUCCESSOR_EXECUTION_STAGE', true);
}

async function source(tenantId: string, selector: object, write = false) {
  const db = actor();
  try {
    await db.connect();
    return await rpc(db, tenantId, selector, 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ', write);
  } finally {
    await db.end();
  }
}

async function storedEffects(tenantId: string) {
  const { rows } = await startFixtureSql(
    `SELECT
      (SELECT count(*)::int FROM public.fill WHERE "tenantId"=$1) fills,
      (SELECT count(*)::int FROM public.ledger_transaction WHERE "tenantId"=$1) ledger,
      (SELECT count(*)::int FROM public.ledger_entry WHERE "tenantId"=$1) postings,
      (SELECT count(*)::int FROM ctp_portfolio.outbox WHERE "tenantId"=$1) outbox,
      (SELECT jsonb_agg(to_jsonb(o) ORDER BY id) FROM public."order" o WHERE "tenantId"=$1) orders,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM public.risk_reservation r WHERE "tenantId"=$1) reservations,
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM ctp_portfolio.book b WHERE "tenantId"=$1) books,
      (SELECT jsonb_agg(to_jsonb(w) ORDER BY book,"holdId") FROM ctp_portfolio.hold_watermark w WHERE "tenantId"=$1) watermarks,
      (SELECT count(*)::int FROM ctp_paper.execution_liquidity WHERE tenant_id=$1) allocations`,
    [tenantId],
  );
  return rows[0];
}

async function prepare() {
  const port = await createPostgresPaperPostexecutionReservation({
    connectionString: startFixtureConnection(),
    environment: 'test',
  });
  try {
    const { f, request } = await currentOrderTargetReady();
    const reserve = { key: randomUUID(), source: request.source, target: request.target };
    const prepared = { ...reserve, preparationKey: randomUUID() };
    const selector = { ...prepared, startKey: randomUUID() };
    const reservation = await port.reserve(reserve, startIo());
    await port.prepareReservedSuccessor(prepared, startIo());
    return { port, selector, reservation, tenantId: f.c.owner.tenantId };
  } catch (error) {
    await port.close();
    throw error;
  }
}

it('phase13 successor execution source reconstructs current inputs without changing financial rows', async () => {
  const db = actor();
  try {
    await db.connect();
    const { f, request } = await currentOrderTargetReady();
    const tenantId = f.c.owner.tenantId;
    const reserve = { key: randomUUID(), source: request.source, target: request.target };
    const prepared = { ...reserve, preparationKey: randomUUID() };
    const selector = { ...prepared, startKey: randomUUID() };
    const { receipt } = (await rpc(db, tenantId, reserve, 'PAPER_POSTEXECUTION_RESERVE', true)) as {
      receipt: { orderId: string; intentId: string; reservationId: string };
    };
    const pending = await Promise.allSettled([
      storedEffects(tenantId),
      rpc(db, tenantId, prepared, 'PAPER_POSTEXECUTION_PREPARE', true),
    ]);
    if (pending[0].status === 'rejected') throw pending[0].reason;
    if (pending[1].status === 'rejected') throw pending[1].reason;
    const startRequest = (await rpc(
      db,
      tenantId,
      selector,
      'PAPER_POSTEXECUTION_START_REQUEST',
      true,
    )) as {
      requestedAt: number;
    };
    const started = (await rpc(db, tenantId, selector, 'PAPER_POSTEXECUTION_START', true)) as {
      state: unknown;
    };
    const reply = (await rpc(db, tenantId, selector, 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ')) as {
      input: unknown;
      effects: unknown;
    };
    expect(reply).toMatchObject({
      kind: 'PAPER_SUCCESSOR_EXECUTION_SOURCE',
      requestedAt: startRequest.requestedAt,
      input: {
        attempt: started.state,
        reservation: { id: receipt.reservationId, status: 'ACTIVE' },
      },
    });
    const expected = calculatePaperSuccessorStartedTransition(reply.input);
    expect(expected).toMatchObject({
      kind: 'PAPER_SUCCESSOR_STARTED_TRANSITION_CALCULATION',
      order: {
        orderId: receipt.orderId,
        intentId: receipt.intentId,
        status: 'OPEN',
        executedQuantity: '0',
      },
      reservation: { status: 'ACTIVE' },
      holdChanges: [],
    });
    expect(reply.effects).toEqual(expectedDatabaseEffects(expected));
    await db.query('BEGIN');
    expect(await stage(db, tenantId, selector, randomUUID())).toEqual({ kind: 'WAITING' });
    await db.query('COMMIT');
    expect(await storedEffects(tenantId)).toEqual(pending[0].value);
  } finally {
    await db.end();
  }
});

async function captureSuccessorMarketPublication(
  f: Awaited<ReturnType<typeof currentOrderTargetReady>>['f'],
) {
  const trade = structuredClone(f.f.p);
  const snapshot = structuredClone(f.f.s);
  const [context, runtimeHead, tradeHead, snapshotHead] = await Promise.allSettled([
    f.runtime.context(f.c.owner, startIo()),
    f.runtime.head(f.c.owner, startIo()),
    f.trades.read(trade.key, startIo()),
    f.snapshots.read(snapshot.key, startIo()),
  ]);
  if (context.status === 'rejected') throw context.reason;
  if (runtimeHead.status === 'rejected') throw runtimeHead.reason;
  if (tradeHead.status === 'rejected') throw tradeHead.reason;
  if (snapshotHead.status === 'rejected') throw snapshotHead.reason;
  return async () => {
    const now = Date.now();
    const { configurationHash, current } = context.value;
    const publication: PaperRuntimePublication = {
      id: randomUUID(),
      expectedRevision: runtimeHead.value?.revision ?? '0',
      observation: {
        owner: f.c.owner,
        configurationId: f.c.id,
        configurationHash,
        permissionEpoch: current.permissionEpoch,
        userSessionEpoch: current.userSessionEpoch,
        accountVersion: current.accountVersion,
        health: Object.fromEntries(
          paperRuntimeDependencies.map((name) => [
            name,
            { sourceId: `successor-fill-native:${name}`, asOf: now, status: 'HEALTHY' },
          ]),
        ) as PaperRuntimePublication['observation']['health'],
      },
    };
    trade.id = randomUUID();
    trade.expectedRevision = tradeHead.value.revision;
    trade.timestamp = now;
    trade.trade.tradeId = 'successor-fill-' + randomUUID();
    trade.trade.receivedAt = trade.trade.exchangeTime = now;
    if (trade.trade.sourceSequence !== null)
      trade.trade.sourceSequence = (
        BigInt(trade.trade.sourceSequence) +
        BigInt(tradeHead.value.revision) +
        1n
      ).toString();
    snapshot.id = randomUUID();
    snapshot.expectedRevision = snapshotHead.value.revision;
    snapshot.timestamp = now;
    snapshot.ticker.last = { state: 'AVAILABLE', value: parseDecimal('12.05') };
    for (const value of [snapshot.book, snapshot.ticker])
      value.receivedAt = value.exchangeTime = now;
    if (snapshot.book.sourceSequence !== null)
      snapshot.book.sourceSequence = (
        BigInt(snapshot.book.sourceSequence) +
        BigInt(snapshotHead.value.revision) +
        1n
      ).toString();
    const [runtime, tradeResult, snapshotResult] = await Promise.allSettled([
      f.runtime.publish(publication, startIo()),
      f.trades.publish(trade, startIo()),
      f.snapshots.publish(snapshot, startIo()),
    ]);
    if (runtime.status === 'rejected') throw runtime.reason;
    if (tradeResult.status === 'rejected') throw tradeResult.reason;
    if (snapshotResult.status === 'rejected') throw snapshotResult.reason;
    expect(tradeResult.value.status).toBe('APPLIED');
    expect(snapshotResult.value.status).toBe('APPLIED');
  };
}

async function readyToFillSuccessor(
  db: Client,
  captureBefore = false,
  enable?: (tenantId: string, accountId: string) => Promise<unknown>,
) {
  const { f, request } = await currentOrderTargetReady();
  const tenantId = f.c.owner.tenantId;
  const reserve = { key: randomUUID(), source: request.source, target: request.target };
  const prepared = { ...reserve, preparationKey: randomUUID() };
  const selector = { ...prepared, startKey: randomUUID() };
  const [market, reservation, activation] = await Promise.allSettled([
    captureSuccessorMarketPublication(f),
    rpc(db, tenantId, reserve, 'PAPER_POSTEXECUTION_RESERVE', true),
    enable?.(tenantId, f.c.owner.accountId),
  ]);
  if (market.status === 'rejected') throw market.reason;
  if (reservation.status === 'rejected') throw reservation.reason;
  if (activation.status === 'rejected') throw activation.reason;
  const preparation = await Promise.allSettled([
    rpc(db, tenantId, prepared, 'PAPER_POSTEXECUTION_PREPARE', true),
    captureBefore ? storedEffects(tenantId) : undefined,
  ]);
  if (preparation[0].status === 'rejected') throw preparation[0].reason;
  if (preparation[1].status === 'rejected') throw preparation[1].reason;
  await rpc(db, tenantId, selector, 'PAPER_POSTEXECUTION_START_REQUEST', true);
  await db.query('BEGIN');
  const {
    rows: [record],
  } = await db.query<{
    started: { state: { startedAt: number; lastEvent: { id: string } } };
    xid: string;
  }>(
    `WITH scope AS MATERIALIZED (SELECT set_config('app.tenant_id',$1,true)),
      saved AS MATERIALIZED (SELECT ctp_paper.evaluate_and_reserve($2::jsonb) AS started FROM scope)
     SELECT started,pg_current_xact_id_if_assigned()::text AS xid FROM saved`,
    [tenantId, JSON.stringify({ ...selector, kind: 'PAPER_POSTEXECUTION_START' })],
  );
  if (!record?.xid) throw Error('TEST_START_TRANSACTION_MISSING');
  const { started, xid } = record;
  await db.query('COMMIT');
  await waitForFixtureClock(
    started.state.startedAt + f.c.model.latencyMs + f.c.model.latencyJitterMs,
    startIo(),
  );
  await market.value();
  return { tenantId, selector, previous: f.request, before: preparation[1].value, started, xid };
}

it('phase13 START origin upgrade seed commits a real START on migration 78', async () => {
  const db = actor();
  try {
    await db.connect();
    const { rows } = await startFixtureSql(
      "SELECT to_regclass('ctp_paper.postexecution_start_origin') IS NULL AS before_upgrade",
    );
    expect(rows).toEqual([{ before_upgrade: true }]);
    const { started, tenantId, selector } = await readyToFillSuccessor(db);
    expect(started.state).toMatchObject({ phase: 'STARTED' });
    expect(await rpc(db, tenantId, selector, 'PAPER_POSTEXECUTION_STARTED_READ')).toMatchObject({
      kind: 'REPLAYED',
      state: started.state,
    });
  } finally {
    await db.end();
  }
});

async function readStartOrigin(tenantId: string) {
  return (
    await startFixtureSql<{ event_id: string; start_xid: string; request_xid: string }>(
      `SELECT o.event_id::text AS event_id,o.transaction_id::text AS start_xid,
        r.request_xid::text AS request_xid
       FROM ctp_paper.postexecution_start_origin o
       JOIN ctp_paper.postexecution_start_journal s USING (tenant_id,event_id)
       JOIN ctp_paper.postexecution_start_request r USING (tenant_id,start_key)
       WHERE o.tenant_id=$1`,
      [tenantId],
    )
  ).rows;
}

it('phase13 START origin records the committed transaction without successor execution', async () => {
  const db = actor();
  try {
    await db.connect();
    const { started, tenantId, xid } = await readyToFillSuccessor(db);
    const origins = await readStartOrigin(tenantId);
    expect(origins).toHaveLength(1);
    expect(origins[0]).toMatchObject({ event_id: started.state.lastEvent.id, start_xid: xid });
    expect(origins[0]!.request_xid).toMatch(/^\d+$/u);
    expect(origins[0]!.request_xid).not.toBe(xid);
    const { rows } = await startFixtureSql(
      'SELECT count(*)::int AS count FROM ctp_paper.execution_commit WHERE tenant_id=$1',
      [tenantId],
    );
    expect(rows).toEqual([{ count: 1 }]);
  } finally {
    await db.end();
  }
});

it('phase13 migrated successor source reads one eligible execution without enabling the writer', async () => {
  const db = actor();
  try {
    await db.connect();
    const { rows } = await startFixtureSql(`SELECT
      to_regclass('ctp_paper.successor_execution_stage') IS NULL AS stage_absent,
      to_regprocedure('ctp_paper.successor_execution_commit(jsonb,boolean)') IS NULL AS writer_absent`);
    expect(rows).toEqual([{ stage_absent: true, writer_absent: true }]);
    const { selector, tenantId, before } = await readyToFillSuccessor(db, true);
    expect(before).toBeDefined();
    const reply = (await rpc(db, tenantId, selector, 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ')) as {
      input: unknown;
      effects: unknown;
    };
    const calculated = calculatePaperSuccessorStartedTransition(reply.input);
    expect(calculated.order).toMatchObject({ status: 'FILLED', executedQuantity: '0.2' });
    expect(reply.effects).toEqual(expectedDatabaseEffects(calculated));
    await expect(
      rpc(
        db,
        tenantId,
        { ...selector, executionKey: randomUUID() },
        'PAPER_SUCCESSOR_EXECUTION_COMMIT',
        true,
      ),
    ).rejects.toThrow('PAPER_ADMISSION_INPUT');
    await db.query('ROLLBACK');
    expect(await storedEffects(tenantId)).toEqual(before);
  } finally {
    await db.end();
  }
});

it('phase13 migrated successor source keeps a historical START readable without inferring its origin', async () => {
  const db = actor();
  try {
    await db.connect();
    const { rows } = await startFixtureSql<{
      tenant_id: string;
      request: Omit<PaperSuccessorExecutionRequest, 'source' | 'kind' | 'executionKey'> & {
        source: Omit<PaperSuccessorExecutionRequest['source'], 'authorization'>;
      };
      authorization: PaperSuccessorExecutionRequest['source']['authorization'];
      state: unknown;
    }>(`SELECT s.tenant_id::text,s.request,s.state,
      jsonb_build_object('userSessionEpoch',u."sessionEpoch"::text,'permissionEpoch',a."permissionEpoch"::text) authorization
      FROM ctp_paper.postexecution_start_journal s
      JOIN ctp_paper.postexecution_commitment c USING(tenant_id,reservation_id)
      JOIN public."user" u ON u.id=s.tenant_id
      JOIN public.exchange_account a ON a."tenantId"=c.tenant_id AND a.id=c.account_id
      LEFT JOIN ctp_paper.postexecution_start_origin o ON o.tenant_id=s.tenant_id AND o.event_id=s.event_id
      WHERE o.event_id IS NULL`);
    expect(rows).toHaveLength(1);
    const historical = rows[0]!;
    const selector = {
      ...historical.request,
      source: { ...historical.request.source, authorization: historical.authorization },
    };
    expect(
      await rpc(db, historical.tenant_id, selector, 'PAPER_POSTEXECUTION_STARTED_READ'),
    ).toMatchObject({ kind: 'REPLAYED', state: historical.state });
    await expect(
      rpc(db, historical.tenant_id, selector, 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ'),
    ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_START_ORIGIN_REQUIRED');
  } finally {
    await db.end();
  }
});

it('phase13 successor execution source rolls back a liquidity claim without its financial effects', async () => {
  const db = actor();
  try {
    await db.connect();
    const { rows: grants } = await startFixtureSql(`SELECT
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.successor_execution_stage','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') stage_table,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.stage_successor_execution(jsonb)','EXECUTE') stage_helper,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.successor_execution_commit(jsonb,boolean)','EXECUTE') successor_writer`);
    expect(grants).toEqual([{ stage_table: false, stage_helper: false, successor_writer: false }]);
    const { tenantId, selector, before } = await readyToFillSuccessor(db, true);
    expect(before).toBeDefined();
    const executionKey = randomUUID();
    await db.query('BEGIN');
    const claimed = (await stage(db, tenantId, selector, executionKey)) as {
      nativeIdentity: string;
    };
    expect(claimed).toMatchObject({
      kind: 'STAGED',
      executionKey,
      order: { orderId: selector.target.orderId, status: 'FILLED' },
    });
    expect(claimed.nativeIdentity).toMatch(/^[a-f0-9]{64}$/u);
    await db.query('SAVEPOINT alternate_execution_key');
    await expect(stage(db, tenantId, selector, randomUUID())).rejects.toThrow(
      'PAPER_SUCCESSOR_EXECUTION_CONFLICT',
    );
    await db.query('ROLLBACK TO SAVEPOINT alternate_execution_key');
    await expect(db.query('COMMIT')).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_INCOMPLETE');
    const { rows } = await startFixtureSql(
      'SELECT count(*)::int AS count FROM ctp_paper.successor_execution_stage WHERE tenant_id=$1',
      [tenantId],
    );
    expect(rows).toEqual([{ count: 0 }]);
    expect(await storedEffects(tenantId)).toEqual(before);
  } finally {
    await db.end();
  }
});

describe.each(['acknowledged COMMIT', 'lost COMMIT reply'] as const)(
  'phase13 successor execution source commits one eligible fill and recovers it after %s',
  (outcome) => {
    let proxy: Awaited<ReturnType<typeof registryCommitProxy>> | undefined;
    const db = actor();
    const reader = actor();
    const open = (connectionString = startFixtureConnection()) =>
      createPostgresPaperSuccessorExecutionCommitter({ connectionString, environment: 'test' });
    let writer: Awaited<ReturnType<typeof open>>;
    let recovery: Awaited<ReturnType<typeof open>>;
    let seeded: Awaited<ReturnType<typeof readyToFillSuccessor>>;
    let gated = false;
    beforeAll(async () => {
      if (outcome === 'lost COMMIT reply')
        proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
      writer = await open(proxy?.connectionString);
      recovery = await open();
      await db.connect();
      await reader.connect();
      const {
        rows: [support],
      } = await startFixtureSql<{ gated: boolean }>(
        "SELECT to_regclass('ctp_paper.successor_execution_enabled') IS NOT NULL AS gated",
      );
      gated = support?.gated === true;
      seeded = await readyToFillSuccessor(db, false, gated ? enableSuccessorExecution : undefined);
    });
    afterAll(async () => {
      await Promise.all([
        db.end(),
        reader.end(),
        writer?.close(),
        recovery?.close(),
        proxy?.close(),
      ]);
    });
    it('adopts one claim and preserves both receipts', async () => {
      const { tenantId, selector, previous, started, xid } = seeded;
      const request: PaperSuccessorExecutionRequest = {
        ...selector,
        kind: 'PAPER_SUCCESSOR_EXECUTION_COMMIT',
        executionKey: randomUUID(),
      };
      const account = selector.source.admission.binding.accountId;
      proxy?.arm();
      const pending = writer.execute(request, startIo());
      if (proxy) {
        await expect(pending).rejects.toThrow('PAPER_ADMISSION_UNCERTAIN');
        expect(proxy.dropped()).toBe(1);
      } else {
        await expect(pending).resolves.toMatchObject({ kind: 'COMMITTED' });
      }
      if (gated) {
        await expect(
          rpc(
            reader,
            tenantId,
            { ...request, executionKey: randomUUID() },
            'PAPER_SUCCESSOR_EXECUTION_COMMIT',
            true,
          ),
        ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_CONFLICT');
        await reader.query('ROLLBACK');
        await startFixtureSql(
          'DELETE FROM ctp_paper.successor_execution_enabled WHERE tenant_id=$1 AND account_id=$2',
          [tenantId, account],
        );
      }
      const after = await storedEffects(tenantId);
      const recovered = await recovery.read(request, startIo());
      expect(recovered.kind).toBe('COMMITTED');
      if (!proxy) expect(await pending).toEqual(recovered);
      const committed = (await rpc(
        reader,
        tenantId,
        request,
        'PAPER_SUCCESSOR_EXECUTION_COMMIT',
      )) as {
        input: unknown;
        effects: unknown;
        receipt: { executionId: string; fillIds: string[]; ledgerTransactionIds: string[] };
      };
      expect(committed).toMatchObject({
        kind: 'COMMITTED',
        receipt: {
          executionKey: request.executionKey,
          order: { status: 'FILLED', executedQuantity: '0.2' },
          reservation: { status: 'RELEASED' },
        },
      });
      expect(committed.effects).toEqual(
        expectedDatabaseEffects(calculatePaperSuccessorStartedTransition(committed.input)),
      );
      expect(committed.receipt.fillIds).toHaveLength(1);
      expect(committed.receipt.ledgerTransactionIds).toHaveLength(1);
      expect(recovered).toEqual({ kind: 'COMMITTED', receipt: committed.receipt });
      expect(
        await rpc(reader, tenantId, request, 'PAPER_SUCCESSOR_EXECUTION_COMMIT', true),
      ).toEqual(committed);
      expect(await rpc(reader, tenantId, previous, 'PAPER_EXECUTION_COMMIT')).toMatchObject({
        kind: 'COMMITTED',
      });
      await expect(
        rpc(
          reader,
          tenantId,
          { ...request, preparationKey: randomUUID() },
          'PAPER_SUCCESSOR_EXECUTION_COMMIT',
          true,
        ),
      ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_CONFLICT');
      await reader.query('ROLLBACK');
      expect(await storedEffects(tenantId)).toEqual(after);
      const { rows } = await startFixtureSql(
        `SELECT (SELECT count(*)::int FROM ctp_paper.execution_liquidity WHERE tenant_id=$1) allocations,
        (SELECT count(*)::int FROM public.fill WHERE "tenantId"=$1 AND "orderId"=$2) fills,
        (SELECT count(*)::int FROM public.fee f JOIN public.fill x ON x."tenantId"=f."tenantId" AND x.id=f."fillId"
          WHERE f."tenantId"=$1 AND x."orderId"=$2) fees,
        (SELECT count(*)::int FROM ctp_paper.admission_book_event WHERE tenant_id=$1 AND kind='EXECUTE') revisions`,
        [tenantId, selector.target.orderId],
      );
      expect(rows).toEqual([{ allocations: 2, fills: 1, fees: 1, revisions: 2 }]);
      const origins = await readStartOrigin(tenantId);
      expect(origins).toHaveLength(1);
      expect(origins[0]).toMatchObject({ event_id: started.state.lastEvent.id, start_xid: xid });
      expect(origins[0]!.request_xid).toMatch(/^\d+$/u);
      expect(origins[0]!.request_xid).not.toBe(xid);
    });
  },
);

it('phase13 deployed successor writer denies a valid selector while disabled', async () => {
  const db = actor();
  const writer = await createPostgresPaperSuccessorExecutionCommitter({
    connectionString: startFixtureConnection(),
    environment: 'test',
  });
  try {
    await db.connect();
    const { tenantId, selector, before } = await readyToFillSuccessor(db, true);
    const request: PaperSuccessorExecutionRequest = {
      ...selector,
      kind: 'PAPER_SUCCESSOR_EXECUTION_COMMIT',
      executionKey: randomUUID(),
    };
    await expect(writer.execute(request, startIo())).rejects.toThrow('PAPER_ADMISSION_UNSUPPORTED');
    await expect(
      rpc(db, tenantId, request, 'PAPER_SUCCESSOR_EXECUTION_STAGE', true),
    ).rejects.toThrow('PAPER_ADMISSION_INPUT');
    await db.query('ROLLBACK');
    expect(await writer.read(request, startIo())).toEqual({ kind: 'MISSING' });
    expect(await storedEffects(tenantId)).toEqual(before);
  } finally {
    await Promise.all([db.end(), writer.close()]);
  }
});

describe('phase13 deployed successor writer with expired Risk', () => {
  let seed: Awaited<ReturnType<typeof readyToFillSuccessor>>;

  beforeAll(async () => {
    const db = actor();
    try {
      await db.connect();
      seed = await readyToFillSuccessor(db, true, enableSuccessorExecution);
    } finally {
      await db.end();
    }
  });

  it('creates no claim or financial effects and retains the ACTIVE hold', async () => {
    const { tenantId, selector, before } = seed;
    const writer = await createPostgresPaperSuccessorExecutionCommitter({
      connectionString: startFixtureConnection(),
      environment: 'test',
    });
    try {
      const {
        rows: [clock],
      } = await startFixtureSql<{ remaining: number }>(
        `SELECT greatest(0,ceil(extract(epoch FROM(r."expiresAt"-clock_timestamp()))*1000))::int AS remaining
         FROM public.risk_reservation r JOIN ctp_paper.postexecution_start_journal s
         ON s.tenant_id=r."tenantId" AND s.reservation_id=r.id
         WHERE s.tenant_id=$1 AND s.start_key=$2 AND r.status='ACTIVE'`,
        [tenantId, selector.startKey],
      );
      expect(clock).toBeDefined();
      expect(clock!.remaining).toBeLessThanOrEqual(5000);
      await delay(clock!.remaining + 25);
      const request: PaperSuccessorExecutionRequest = {
        ...selector,
        kind: 'PAPER_SUCCESSOR_EXECUTION_COMMIT',
        executionKey: randomUUID(),
      };
      await expect(writer.execute(request, startIo())).rejects.toThrow('PAPER_ADMISSION_EXPIRED');
      expect(await writer.read(request, startIo())).toEqual({ kind: 'MISSING' });
      expect(await storedEffects(tenantId)).toEqual(before);
      const { rows } = await startFixtureSql(
        'SELECT count(*)::int AS claims FROM ctp_paper.successor_execution_stage WHERE tenant_id=$1',
        [tenantId],
      );
      expect(rows).toEqual([{ claims: 0 }]);
    } finally {
      await writer.close();
      await startFixtureSql(
        'DELETE FROM ctp_paper.successor_execution_enabled WHERE tenant_id=$1',
        [tenantId],
      );
    }
  });
});

describe('phase13 deployed successor writer outer rollback', () => {
  const db = actor();
  let seed: Awaited<ReturnType<typeof readyToFillSuccessor>>;

  beforeAll(async () => {
    await db.connect();
    seed = await readyToFillSuccessor(db, true, enableSuccessorExecution);
  });
  afterAll(async () => {
    await db.end();
    if (seed) {
      await startFixtureSql(
        'DELETE FROM ctp_paper.successor_execution_enabled WHERE tenant_id=$1',
        [seed.tenantId],
      );
    }
  });

  it('rolls back the claim, order, Portfolio, fees and ledger together', async () => {
    const { tenantId, selector, before } = seed;
    const request = { ...selector, executionKey: randomUUID() };
    await db.query('BEGIN');
    try {
      expect(
        await call(db, tenantId, request, 'PAPER_SUCCESSOR_EXECUTION_COMMIT', true),
      ).toMatchObject({
        kind: 'COMMITTED',
        receipt: { executionKey: request.executionKey },
      });
    } finally {
      await db.query('ROLLBACK');
    }
    expect(await rpc(db, tenantId, request, 'PAPER_SUCCESSOR_EXECUTION_COMMIT')).toMatchObject({
      kind: 'MISSING',
    });
    expect(await storedEffects(tenantId)).toEqual(before);
    const { rows } = await startFixtureSql(
      `SELECT (SELECT count(*)::int FROM ctp_paper.successor_execution_stage WHERE tenant_id=$1) claims,
        (SELECT count(*)::int FROM public.fee f JOIN public.fill x ON x."tenantId"=f."tenantId" AND x.id=f."fillId"
          WHERE f."tenantId"=$1 AND x."orderId"=$2) fees`,
      [tenantId, selector.target.orderId],
    );
    expect(rows).toEqual([{ claims: 0, fees: 0 }]);
  });
});

it('phase13 deployed successor writer respects the durable NOT_SENT fence', async () => {
  const { port, selector, tenantId } = await prepare();
  const db = actor();
  const account = selector.source.admission.binding.accountId;
  try {
    await db.connect();
    await enableSuccessorExecution(tenantId, account);
    const { startKey: _startKey, ...prepared } = selector;
    void _startKey;
    const stop = { ...prepared, stopKey: randomUUID(), reason: 'DEADLINE' as const };
    const stopped = await port.stopReservedSuccessorBeforeStart(stop, startIo());
    expect(stopped.phase).toBe('NOT_SENT');
    const settled = await storedEffects(tenantId);
    const request = { ...selector, executionKey: randomUUID() };
    await expect(
      rpc(db, tenantId, request, 'PAPER_SUCCESSOR_EXECUTION_COMMIT', true),
    ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_BLOCKED');
    await db.query('ROLLBACK');
    expect(await port.readReservedSuccessorStop(stop, startIo())).toEqual(stopped);
    expect(await storedEffects(tenantId)).toEqual(settled);
  } finally {
    await Promise.all([db.end(), port.close()]);
    await startFixtureSql(
      'DELETE FROM ctp_paper.successor_execution_enabled WHERE tenant_id=$1 AND account_id=$2',
      [tenantId, account],
    );
  }
});

it('phase13 successor execution source requires the independent request and durable START', async () => {
  const { port, selector, tenantId } = await prepare();
  try {
    await port.recordReservedSuccessorStartRequest(selector, startIo());
    await expect(source(tenantId, selector)).rejects.toThrow(
      'PAPER_SUCCESSOR_EXECUTION_START_REQUIRED',
    );
    await port.markReservedSuccessorUnknownWithoutStart(
      { ...selector, unknownKey: randomUUID() },
      startIo(),
    );
    await expect(source(tenantId, selector)).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_BLOCKED');
  } finally {
    await port.close();
  }
});

it('phase13 successor execution source requires START to commit outside its own transaction', async () => {
  const db = actor();
  try {
    await db.connect();
    const { f, request } = await currentOrderTargetReady();
    const tenantId = f.c.owner.tenantId;
    const reserve = { key: randomUUID(), source: request.source, target: request.target };
    const prepared = { ...reserve, preparationKey: randomUUID() };
    const selector = { ...prepared, startKey: randomUUID() };
    await rpc(db, tenantId, reserve, 'PAPER_POSTEXECUTION_RESERVE', true);
    await rpc(db, tenantId, prepared, 'PAPER_POSTEXECUTION_PREPARE', true);
    await rpc(db, tenantId, selector, 'PAPER_POSTEXECUTION_START_REQUEST', true);

    await db.query('BEGIN');
    await db.query('SAVEPOINT start_write');
    expect(await call(db, tenantId, selector, 'PAPER_POSTEXECUTION_START', true)).toMatchObject({
      kind: 'STARTED',
    });
    await db.query('RELEASE SAVEPOINT start_write');
    await expect(
      call(db, tenantId, selector, 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ', false),
    ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_START_UNCOMMITTED');
    await db.query('ROLLBACK');
    expect(
      await rpc(db, tenantId, selector, 'PAPER_POSTEXECUTION_START_REQUEST_READ'),
    ).toMatchObject({ kind: 'REPLAYED', start: { kind: 'MISSING' } });
    const { rows } = await startFixtureSql(
      'SELECT count(*)::int AS origins FROM ctp_paper.postexecution_start_origin WHERE tenant_id=$1',
      [tenantId],
    );
    expect(rows).toEqual([{ origins: 0 }]);
  } finally {
    await db.end();
  }
});

it('phase13 successor execution source rejects an AFTER_START ambiguity despite the exact historical START', async () => {
  const db = actor();
  const port = await createPostgresPaperPostexecutionReservation({
    connectionString: startFixtureConnection(),
    environment: 'test',
  });
  try {
    await db.connect();
    const { selector, tenantId, started } = await readyToFillSuccessor(db);
    expect(started.state).toMatchObject({ phase: 'STARTED' });
    await port.markReservedSuccessorUnknownAfterStart(
      { ...selector, unknownKey: randomUUID() },
      startIo(),
    );
    expect(await port.readReservedSuccessorStart(selector, startIo())).toEqual(started.state);
    await expect(source(tenantId, selector)).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_BLOCKED');
    const {
      rows: [support],
    } = await startFixtureSql<{ gated: boolean }>(
      "SELECT to_regclass('ctp_paper.successor_execution_enabled') IS NOT NULL AS gated",
    );
    if (support?.gated) {
      const account = selector.source.admission.binding.accountId;
      await enableSuccessorExecution(tenantId, account);
      try {
        const settled = await storedEffects(tenantId);
        await expect(
          rpc(
            db,
            tenantId,
            { ...selector, executionKey: randomUUID() },
            'PAPER_SUCCESSOR_EXECUTION_COMMIT',
            true,
          ),
        ).rejects.toThrow('PAPER_SUCCESSOR_EXECUTION_BLOCKED');
        await db.query('ROLLBACK');
        expect(await storedEffects(tenantId)).toEqual(settled);
      } finally {
        await startFixtureSql(
          'DELETE FROM ctp_paper.successor_execution_enabled WHERE tenant_id=$1 AND account_id=$2',
          [tenantId, account],
        );
      }
    }
  } finally {
    await Promise.all([db.end(), port.close()]);
  }
});

it('phase13 successor execution source rejects caller-supplied effects and write routing', async () => {
  const { port, selector, tenantId } = await prepare();
  try {
    await expect(source(tenantId, { ...selector, amount: '0' })).rejects.toThrow(
      'PAPER_ADMISSION_INPUT',
    );
    await expect(source(tenantId, selector, true)).rejects.toThrow('PAPER_ADMISSION_INPUT');
    await expect(source(randomUUID(), selector)).rejects.toThrow('PAPER_ADMISSION_SCOPE');
    const { rows } = await startFixtureSql(`SELECT
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.successor_execution_source(jsonb)','EXECUTE') helper,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.derive_successor_execution_effects(jsonb)','EXECUTE') effects,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.record_postexecution_start_origin()','EXECUTE') origin_writer,
      has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_start_origin','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') origin_table,
      has_function_privilege('ctp_paper_risk_admission','ctp_paper.reconcile_admission(jsonb)','EXECUTE') reconcile`);
    expect(rows).toEqual([
      {
        helper: false,
        effects: false,
        origin_writer: false,
        origin_table: false,
        reconcile: true,
      },
    ]);
  } finally {
    await port.close();
  }
});

it('phase13 successor execution source rechecks a pause installed after START', async () => {
  const db = actor();
  try {
    await db.connect();
    const { selector, tenantId } = await readyToFillSuccessor(db);
    await startFixturePause(tenantId, 'PAUSED');
    await expect(source(tenantId, selector)).rejects.toThrow('PAPER_ADMISSION_LIMIT');
  } finally {
    await db.end();
  }
});
