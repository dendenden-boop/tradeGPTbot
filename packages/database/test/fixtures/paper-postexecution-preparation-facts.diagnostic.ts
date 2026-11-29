import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { Client } from 'pg';
import { decimalCompare, parseDecimal } from '@ctp/exchange-core';
import type { DurableMarketSnapshot } from '@ctp/market-data';
import { createPostgresPaperPostexecutionReservation } from '../../../paper-engine/src/postgres-postexecution-reservation.js';
import { currentOrderTargetReady } from '../paper-execution-commit.integration.test.js';
import {
  startFixtureConnection,
  startFixtureEffects,
  startFixturePause,
  startFixturePolicy,
  startFixtureSql,
  startIo,
} from './paper-execution-start.js';
import { registryCommitProxy } from './registry-commit-proxy.js';

beforeAll(async () => {
  const { rows } = await startFixtureSql(`SELECT EXISTS (
    SELECT 1 FROM _prisma_migrations WHERE migration_name='202611250001_paper_postexecution_preparation_basis'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) AS deployed,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_facts(jsonb)','EXECUTE') AS helper_access,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_loss(jsonb,jsonb,jsonb,jsonb,bigint,integer)','EXECUTE') AS loss_access,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_inventory(jsonb,jsonb,bigint)','EXECUTE') AS inventory_access,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_proof(jsonb)','EXECUTE') AS proof_access,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_journal_call(jsonb,boolean)','EXECUTE') AS journal_access,
    has_table_privilege('ctp_paper_risk_admission','ctp_paper.postexecution_preparation_journal','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS table_access,
    (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='ctp_paper.postexecution_preparation_journal'::regclass) AS force_rls,
    has_function_privilege('ctp_paper_risk_admission','ctp_paper.reconcile_admission(jsonb)','EXECUTE') AS rpc_access`);
  expect(rows).toEqual([
    {
      deployed: true,
      helper_access: false,
      loss_access: false,
      inventory_access: false,
      proof_access: false,
      journal_access: false,
      table_access: false,
      force_rls: true,
      rpc_access: true,
    },
  ]);
});

const open = (connectionString = startFixtureConnection()) =>
  createPostgresPaperPostexecutionReservation({ connectionString, environment: 'test' });

async function callWithDatabaseRole(tenantId: string, request: unknown, write = false) {
  const pg = new Client({ connectionString: startFixtureConnection(), statement_timeout: 2000 });
  try {
    await pg.connect();
    await pg.query('BEGIN');
    await pg.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
    const rows = await pg.query<{ result: unknown }>(
      write
        ? 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result'
        : 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result',
      [JSON.stringify(request)],
    );
    await pg.query('COMMIT');
    return rows.rows[0]?.result;
  } finally {
    await pg.end();
  }
}

it.each([false, true])(
  'phase13 successor prerequisites applies a fixed database Risk proof (tightened policy %s)',
  async (tightened) => {
    const { f, request } = await currentOrderTargetReady();
    const { tenantId } = f.c.owner;
    const input = { source: request.source, target: request.target, key: 'proof-' + randomUUID() };
    const port = await open();
    try {
      const receipt = await port.reserve(input, startIo());
      if (tightened) await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
      const outcome = callWithDatabaseRole(tenantId, {
        ...input,
        kind: 'PAPER_POSTEXECUTION_PREPARATION_CHECK',
      });
      if (tightened) {
        await expect(outcome).rejects.toThrow('PAPER_ADMISSION_LIMIT');
      } else {
        await expect(outcome).resolves.toMatchObject({
          facts: { kind: 'PAPER_POSTEXECUTION_PREPARATION_FACTS' },
          proof: { reservationId: receipt.reservationId, debit: receipt.debits[0] },
        });
      }
    } finally {
      await port.close();
    }
  },
);

it('phase13 successor prerequisites writes PREPARED once across concurrent exact calls', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const reserve = {
    source: request.source,
    target: request.target,
    key: 'reserve-' + randomUUID(),
  };
  const input = { ...reserve, preparationKey: 'prepare-' + randomUUID() };
  const port = await open();
  const concurrent = await open();
  try {
    const receipt = await port.reserve(reserve, startIo());
    const effects = await startFixtureEffects(tenantId);
    const [first, replay] = await Promise.all([
      port.prepareReservedSuccessor(input, startIo()),
      concurrent.prepareReservedSuccessor(input, startIo()),
    ]);
    expect(first).toEqual(replay);
    expect(first).toMatchObject({
      phase: 'PREPARED',
      revision: '1',
      startedAt: null,
      request: { admission: { orderId: receipt.orderId, reservationId: receipt.reservationId } },
    });
    expect(first).not.toHaveProperty('permit');
    const rows = await startFixtureSql(
      `SELECT
        (SELECT count(*)::int FROM ctp_paper.postexecution_preparation_journal WHERE tenant_id=$1 AND reservation_id=$2) AS prepared,
        (SELECT count(*)::int FROM ctp_paper.attempt_preparation WHERE tenant_id=$1 AND reservation_id=$2) AS pristine,
        (SELECT count(*)::int FROM ctp_paper.attempt_start WHERE tenant_id=$1 AND reservation_id=$2) AS started,
        (SELECT count(*)::int FROM public.submission_attempt WHERE "tenantId"=$1 AND "orderId"=$3) AS native`,
      [tenantId, receipt.reservationId, receipt.orderId],
    );
    expect(rows.rows).toEqual([{ prepared: 1, pristine: 0, started: 0, native: 0 }]);
    await expect(
      startFixtureSql(
        `UPDATE ctp_paper.postexecution_preparation_journal SET record_hash=record_hash
      WHERE tenant_id=$1 AND reservation_id=$2`,
        [tenantId, receipt.reservationId],
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
    await expect(
      port.readReservedSuccessorPreparation({ ...input, preparationKey: randomUUID() }, startIo()),
    ).rejects.toThrow('PAPER_ADMISSION_CONFLICT');
  } finally {
    await port.close();
    await concurrent.close();
  }
});

it('phase13 successor prerequisites direct database writer rejects tightened policy without recording PREPARED', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const reserve = {
    source: request.source,
    target: request.target,
    key: 'reserve-' + randomUUID(),
  };
  const input = { ...reserve, preparationKey: 'prepare-' + randomUUID() };
  const port = await open();
  try {
    await port.reserve(reserve, startIo());
    const effects = await startFixtureEffects(tenantId);
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    await expect(
      callWithDatabaseRole(tenantId, { ...input, kind: 'PAPER_POSTEXECUTION_PREPARE' }, true),
    ).rejects.toThrow('PAPER_ADMISSION_LIMIT');
    expect(await port.readReservedSuccessorPreparation(input, startIo())).toBeNull();
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await port.close();
  }
});

it('phase13 successor prerequisites recovers one lost PREPARED COMMIT after reconnect and rule retirement', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const reserve = {
    source: request.source,
    target: request.target,
    key: 'reserve-' + randomUUID(),
  };
  const input = { ...reserve, preparationKey: 'prepare-' + randomUUID() };
  const port = await open();
  const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_ADMISSION');
  const connection = await open(proxy.connectionString);
  try {
    const receipt = await port.reserve(reserve, startIo());
    const effects = await startFixtureEffects(tenantId);
    proxy.arm();
    await expect(connection.prepareReservedSuccessor(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_UNCERTAIN',
    );
    expect(proxy.dropped()).toBe(1);
    await connection.close();
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=false WHERE id=$1',
      [f.f.s.key.dbRuleId],
    );
    const recovered = await port.readReservedSuccessorPreparation(input, startIo());
    expect(recovered).toMatchObject({
      phase: 'PREPARED',
      request: { admission: { reservationId: receipt.reservationId } },
    });
    expect(await port.prepareReservedSuccessor(input, startIo())).toEqual(recovered);
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
    await startFixtureSql('UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1', [
      tenantId,
    ]);
    await expect(port.readReservedSuccessorPreparation(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_SCOPE',
    );
  } finally {
    await connection.close();
    await port.close();
    await proxy.close();
  }
});

it('phase13 successor prerequisites reads the current policy and the exact durable hold together', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = {
    source: request.source,
    target: request.target,
    key: 'prerequisites-' + randomUUID(),
  };
  const writer = await open();
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    expect(await writer.readPreparationPrerequisites(input, startIo())).toBeNull();
    const receipt = await writer.reserve(input, startIo());
    const effects = await startFixtureEffects(tenantId);
    const historical = await writer.readPreparationBasis(input, startIo());
    await writer.close();
    await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
    reader = await open();
    const facts = await reader.readPreparationPrerequisites(input, startIo());
    expect(facts).toMatchObject({
      kind: 'PAPER_POSTEXECUTION_PREPARATION_PREREQUISITES',
      basis: historical,
      order: { ...request.target, orderVersion: 0 },
      reservation: { id: receipt.reservationId, status: 'ACTIVE' },
      policies: { user: { limits: { maxOrderNotional: '1' } } },
    });
    expect(facts!.validUntil).toBeLessThanOrEqual(historical!.originalValidUntil);
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await reader?.close();
    await writer.close();
  }
});

it.each([false, true])(
  'phase13 successor prerequisites rechecks Risk for the existing debit (tightened policy %s)',
  async (tightened) => {
    const { f, request } = await currentOrderTargetReady();
    const { tenantId } = f.c.owner;
    const input = {
      source: request.source,
      target: request.target,
      key: 'evaluate-' + randomUUID(),
    };
    const port = await open();
    try {
      const receipt = await port.reserve(input, startIo());
      const effects = await startFixtureEffects(tenantId);
      if (tightened) {
        await startFixturePolicy(tenantId, 'USER', { maxOrderNotional: '1' });
        await expect(port.checkPreparationRisk(input, startIo())).rejects.toThrow(
          'PAPER_ADMISSION_LIMIT',
        );
      } else {
        const eligibility = await port.checkPreparationRisk(input, startIo());
        expect(eligibility).toMatchObject({
          kind: 'PAPER_POSTEXECUTION_PREPARATION_RISK',
          orderId: receipt.orderId,
          reservationId: receipt.reservationId,
          hold: { id: receipt.debits[0].holdId },
        });
        expect(eligibility).not.toHaveProperty('permit');
      }
      expect(await startFixtureEffects(tenantId)).toEqual(effects);
    } finally {
      await port.close();
    }
  },
);

it('phase13 successor prerequisites returns uncertainty after lost COMMIT and rejects changed controls, rules or permission', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = {
    source: request.source,
    target: request.target,
    key: 'prerequisites-' + randomUUID(),
  };
  const writer = await open();
  const proxy = await registryCommitProxy(startFixtureConnection(), 'PAPER_EXECUTION_SOURCE');
  let reader: Awaited<ReturnType<typeof open>> | undefined;
  try {
    const receipt = await writer.reserve(input, startIo());
    const effects = await startFixtureEffects(tenantId);
    reader = await open(proxy.connectionString);
    proxy.arm();
    await expect(reader.checkPreparationRisk(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_UNCERTAIN',
    );
    expect(proxy.dropped()).toBe(1);
    expect(await writer.readPreparationPrerequisites(input, startIo())).toMatchObject({
      basis: { receipt },
    });
    await startFixturePause(tenantId, 'PAUSED');
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_LIMIT',
    );
    await startFixturePause(tenantId, 'RUNNING');
    const ruleId = f.f.s.key.dbRuleId;
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=false WHERE id=$1',
      [ruleId],
    );
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
    await startFixtureSql(
      'UPDATE public.instrument_rule_version SET "isCurrent"=true WHERE id=$1',
      [ruleId],
    );
    await startFixtureSql('UPDATE public."user" SET "sessionEpoch"="sessionEpoch"+1 WHERE id=$1', [
      tenantId,
    ]);
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_SCOPE',
    );
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await reader?.close();
    await proxy.close();
    await writer.close();
  }
});

it('phase13 successor prerequisites fails closed when a third durable draft changes the tenant inventory', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = {
    source: request.source,
    target: request.target,
    key: 'inventory-' + randomUUID(),
  };
  const port = await open();
  try {
    await port.reserve(input, startIo());
    await f.orders.create(f.binding, { ...f.draft, key: randomUUID() }, startIo());
    const effects = await startFixtureEffects(f.c.owner.tenantId);
    await expect(port.checkPreparationRisk(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
    expect(await startFixtureEffects(f.c.owner.tenantId)).toEqual(effects);
  } finally {
    await port.close();
  }
});

it('phase13 successor prerequisites reads a newer book and preserves its lease after an equivalent ticker update', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = { source: request.source, target: request.target, key: 'market-' + randomUUID() };
  const writer = await open();
  try {
    await writer.reserve(input, startIo());
    const [effects, head, trade] = await Promise.all([
      startFixtureEffects(tenantId),
      f.snapshots.read(f.f.s.key, startIo()),
      f.trades.read(f.f.p.key, startIo()),
    ]);
    const next = structuredClone(head.publication);
    next.id = randomUUID();
    next.expectedRevision = head.revision;
    next.timestamp = Date.now();
    for (const value of [next.book, next.ticker])
      value.exchangeTime = value.receivedAt = next.timestamp;
    if (next.book.sourceSequence !== null)
      next.book.sourceSequence = (BigInt(next.book.sourceSequence) + 1n).toString();
    expect((await f.snapshots.publish(next, startIo())).status).toBe('APPLIED');
    const facts = await writer.readPreparationPrerequisites(input, startIo());
    expect(facts?.market.snapshot.id).toBe(next.id);
    expect(facts?.market.trade.id).toBe(trade.id);
    expect(facts!.validUntil).toBeLessThanOrEqual(facts!.basis.originalValidUntil);
    const duplicate = structuredClone(next);
    duplicate.id = randomUUID();
    duplicate.expectedRevision = facts!.market.snapshot.revision;
    duplicate.timestamp = Date.now();
    duplicate.ticker.exchangeTime = duplicate.ticker.receivedAt = duplicate.timestamp;
    expect((await f.snapshots.publish(duplicate, startIo())).status).toBe('DUPLICATE');
    const unchanged = await writer.readPreparationPrerequisites(input, startIo());
    expect(unchanged?.market.snapshot).toEqual(facts?.market.snapshot);
    expect(unchanged?.validUntil).toBe(facts?.validUntil);
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await writer.close();
  }
});

it('phase13 successor prerequisites rejects conflicting bid data at the same native time', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = {
    source: request.source,
    target: request.target,
    key: 'ticker-bid-' + randomUUID(),
  };
  const writer = await open();
  try {
    const head = await f.snapshots.read(f.f.s.key, startIo());
    const duplicate = structuredClone(head.publication);
    duplicate.id = randomUUID();
    duplicate.expectedRevision = head.revision;
    duplicate.timestamp = Date.now();
    duplicate.ticker.exchangeTime = duplicate.ticker.receivedAt = duplicate.timestamp;
    expect((await f.snapshots.publish(duplicate, startIo())).status).toBe('DUPLICATE');
    const conflict = structuredClone(duplicate);
    conflict.id = randomUUID();
    // A matching last price alone does not make two ticker observations equal.
    conflict.ticker.bid = { state: 'AVAILABLE', value: parseDecimal('9.9') };
    expect(conflict.ticker.bid).not.toEqual(duplicate.ticker.bid);
    expect((await f.snapshots.publish(conflict, startIo())).status).toBe('DUPLICATE');
    await writer.reserve(input, startIo());
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
  } finally {
    await writer.close();
  }
});

it('phase13 successor prerequisites rejects a durable trade gap without returning the previous trade', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = { source: request.source, target: request.target, key: 'gap-' + randomUUID() };
  const writer = await open();
  try {
    await writer.reserve(input, startIo());
    const { key } = f.f.p;
    const head = await f.trades.read(key, startIo());
    await f.trades.publish(
      {
        kind: 'GAP',
        id: randomUUID(),
        key,
        expectedRevision: head.revision,
        timestamp: Date.now(),
        reason: 'TEST_SOURCE_GAP',
      },
      startIo(),
    );
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
  } finally {
    await writer.close();
  }
});

async function publishLossMark(
  f: Awaited<ReturnType<typeof currentOrderTargetReady>>['f'],
  before: Pick<DurableMarketSnapshot, 'publication' | 'revision'>,
  price: string,
) {
  const publication = structuredClone(before.publication);
  publication.id = randomUUID();
  publication.expectedRevision = before.revision;
  publication.timestamp = Date.now();
  for (const value of [publication.book, publication.ticker])
    value.exchangeTime = value.receivedAt = publication.timestamp;
  if (publication.book.sourceSequence !== null)
    publication.book.sourceSequence = (BigInt(publication.book.sourceSequence) + 1n).toString();
  publication.ticker.last = { state: 'AVAILABLE', value: parseDecimal(price) };
  const outcome = await f.snapshots.publish(publication, startIo());
  expect(outcome.status).toBe('APPLIED');
  return { publication, revision: outcome.revision };
}

const lossRows = async (tenantId: string) =>
  (
    await startFixtureSql(
      `SELECT
    (SELECT count(*)::int FROM ctp_paper.current_loss_baseline WHERE tenant_id=$1) baselines,
    (SELECT count(*)::int FROM ctp_paper.current_loss_checkpoint WHERE tenant_id=$1) checkpoints,
    (SELECT count(*)::int FROM ctp_paper.current_loss_seen WHERE tenant_id=$1) seen,
    (SELECT count(*)::int FROM ctp_paper.current_loss_native_clock WHERE tenant_id=$1) clocks,
    ARRAY(SELECT encode(document_hash,'hex') FROM ctp_paper.current_loss_head WHERE tenant_id=$1
      ORDER BY execution_id,day_start_ms) heads`,
      [tenantId],
    )
  ).rows;

it('phase13 successor prerequisites folds a high and a lower mark without writing a loss checkpoint or a second hold', async () => {
  const { f, request } = await currentOrderTargetReady();
  const { tenantId } = f.c.owner;
  const input = { source: request.source, target: request.target, key: 'loss-' + randomUUID() };
  const writer = await open();
  try {
    const original = await f.snapshots.read(f.f.s.key, startIo());
    const receipt = await writer.reserve(input, startIo());
    const before = await lossRows(tenantId);
    const effects = await startFixtureEffects(tenantId);
    const high = await publishLossMark(f, original, '16.05');
    const low = await publishLossMark(f, high, '10.05');
    const facts = await writer.readPreparationPrerequisites(input, startIo());
    expect(facts).toMatchObject({
      basis: { receipt },
      market: { snapshot: { id: low.publication.id } },
      loss: { complete: true },
    });
    expect(facts!.loss.coveredThrough).toBe(facts!.capturedAt);
    expect(decimalCompare(facts!.loss.adjustedPeakEquity, facts!.loss.adjustedCurrentEquity)).toBe(
      1,
    );
    expect(decimalCompare(facts!.loss.dailyNetRealizedPnl, parseDecimal('0'))).toBe(-1);
    expect(await lossRows(tenantId)).toEqual(before);
    expect(await startFixtureEffects(tenantId)).toEqual(effects);
  } finally {
    await writer.close();
  }
});

it('phase13 successor prerequisites rejects an unconsumed loss gap even after the current book is restored', async () => {
  const { f, request } = await currentOrderTargetReady();
  const input = { source: request.source, target: request.target, key: 'loss-gap-' + randomUUID() };
  const writer = await open();
  try {
    const original = await f.snapshots.read(f.f.s.key, startIo());
    await writer.reserve(input, startIo());
    const gap = await f.snapshots.publish(
      {
        kind: 'GAP',
        id: randomUUID(),
        key: f.f.s.key,
        expectedRevision: original.revision,
        timestamp: Date.now(),
        reason: 'TEST_LOSS_GAP',
      },
      startIo(),
    );
    await publishLossMark(
      f,
      { publication: original.publication, revision: gap.revision },
      '12.05',
    );
    await expect(writer.readPreparationPrerequisites(input, startIo())).rejects.toThrow(
      'PAPER_ADMISSION_EVIDENCE',
    );
  } finally {
    await writer.close();
  }
});
