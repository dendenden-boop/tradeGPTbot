import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canonical } from '@ctp/portfolio';
import * as pure from '../src/index.js';
import { createPostgresPaperSuccessorExecutionCommitter } from '../src/postgres-successor-execution-commit.js';
import * as risk from '../src/risk.js';
import { calculatePaperSuccessorStartedTransition } from '../src/started-transition.js';
import { startedPreviewFixture } from './started-preview-fixtures.js';
import { successorStartedFixture } from './successor-started-fixture.js';

const db = vi.hoisted<{
  result: unknown;
  calls: { sql: string; values: readonly unknown[] }[];
  loseCommit: boolean;
}>(() => ({
  result: null,
  calls: [],
  loseCommit: false,
}));
vi.mock('pg', () => ({
  Client: class {
    on() {}
    async connect() {}
    async end() {}
    async query(sql: string, values: readonly unknown[] = []) {
      await Promise.resolve();
      db.calls.push({ sql, values });
      if (sql === 'COMMIT' && db.loseCommit) throw Error('lost COMMIT');
      return {
        rows: sql.includes(' AS safe')
          ? [{ safe: true }]
          : sql.includes(' AS result')
            ? [{ result: db.result }]
            : [],
      };
    }
  },
}));

const options = {
  connectionString: 'postgresql://fixture:private@127.0.0.1/paper',
  environment: 'test',
};
const io = () => ({ signal: new AbortController().signal, deadline: Date.now() + 2000 });
const rpc = () => db.calls.filter(({ sql }) => sql.includes(' AS result'));

function fixture() {
  const { input } = successorStartedFixture();
  const { binding, orderId, intentId, commandHash } = input.predecessor.attempt.request.admission;
  const target = input.attempt.request.admission;
  const selection = {
    key: 'reserve',
    preparationKey: 'prepare',
    startKey: 'start',
    executionKey: 'execute',
    target: { orderId: target.orderId, intentId: target.intentId, commandHash: target.commandHash },
  };
  const origin = {
    ...startedPreviewFixture().request,
    kind: 'PAPER_CURRENT_RISK_CERTIFY' as const,
    executionKey: 'previous',
    admission: { binding, orderId, intentId, commandHash, operation: 'PLACE' as const },
  };
  const { authorization: _authorization, ...storedOrigin } = origin;
  void _authorization;
  const selector = { ...selection, source: storedOrigin };
  const request = {
    ...selection,
    source: origin,
    kind: 'PAPER_SUCCESSOR_EXECUTION_COMMIT' as const,
  };
  const transition = calculatePaperSuccessorStartedTransition(input);
  const { calculation } = transition.execution;
  const { status, reason, eligibleAfter, triggeredAt, quantity, fills } =
    calculation.ledger.execution.executions[0]!;
  const receipt = {
    kind: 'PAPER_EXECUTION_COMMIT_RECEIPT',
    version: 'paper-direct-successor-execution-v1',
    executionKey: request.executionKey,
    executionId: randomUUID(),
    attemptId: transition.execution.attemptId,
    orderId: target.orderId,
    intentId: target.intentId,
    reservationId: target.reservationId,
    order: {
      status: transition.order.status,
      executedQuantity: transition.order.executedQuantity,
      remainingQuantity: transition.order.remainingQuantity,
    },
    reservation: {
      status: transition.reservation.status,
      revision: transition.reservation.revision,
    },
    fillIds: calculation.fills.map(() => randomUUID()),
    ledgerTransactionIds: calculation.fills.map(() => randomUUID()),
  };
  const packet = {
    kind: 'COMMITTED',
    selector,
    input,
    receipt,
    effects: {
      order: transition.order,
      reservation: transition.reservation,
      state: transition.state,
      holdChanges: transition.holdChanges,
      fills: calculation.fills,
      execution: {
        status,
        reason,
        eligibleAfter,
        triggeredAt,
        quantity,
        fills,
        frame: calculation.ledger.execution.frame,
      },
    },
  };
  vi.spyOn(Date, 'now').mockReturnValue(input.now);
  return { packet, request };
}

beforeEach(() => {
  db.calls = [];
  db.result = null;
  db.loseCommit = false;
});
afterEach(() => vi.restoreAllMocks());

it('keeps the successor writer out of the Paper Engine and server Risk entrypoints', () => {
  for (const entry of [pure, risk])
    expect(entry).not.toHaveProperty('createPostgresPaperSuccessorExecutionCommitter');
});

it('uses one fixed write and returns only the verified receipt after COMMIT', async () => {
  const { packet, request } = fixture();
  const port = await createPostgresPaperSuccessorExecutionCommitter(options);
  try {
    db.calls = [];
    db.result = packet;
    const result = await port.execute(request, io());
    expect(result).toEqual({ kind: 'COMMITTED', receipt: packet.receipt });
    expect(result.kind === 'COMMITTED' && Object.isFrozen(result.receipt)).toBe(true);
    expect(rpc()).toEqual([
      {
        sql: 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        values: [canonical(request)],
      },
    ]);
    expect(db.calls.at(-1)?.sql).toBe('COMMIT');
  } finally {
    await port.close();
  }
});

it.each(['selector', 'predecessor', 'target', 'clock', 'effects', 'receipt', 'ledger'] as const)(
  'rolls back when PostgreSQL returns inconsistent %s',
  async (field) => {
    const { packet, request } = fixture();
    const port = await createPostgresPaperSuccessorExecutionCommitter(options);
    try {
      db.calls = [];
      if (field === 'selector') packet.selector = { ...packet.selector, startKey: 'other-start' };
      if (field === 'predecessor') request.source.admission.orderId = randomUUID();
      if (field === 'target') request.target.orderId = randomUUID();
      if (field === 'clock') vi.mocked(Date.now).mockReturnValue(packet.input.now - 1);
      if (field === 'effects') packet.effects.fills = [];
      if (field === 'receipt') packet.receipt.attemptId = randomUUID();
      if (field === 'ledger') packet.receipt.ledgerTransactionIds = [...packet.receipt.fillIds];
      if (field === 'predecessor' || field === 'target') {
        // Keep the SQL echo internally consistent to exercise the attempt checks independently.
        packet.selector.source.admission = { ...request.source.admission };
        packet.selector.target = { ...request.target };
      }
      db.result = packet;
      await expect(port.execute(request, io())).rejects.toThrow('PAPER_ADMISSION_EVIDENCE');
      expect(db.calls.map(({ sql }) => sql)).toContain('ROLLBACK');
      expect(db.calls.map(({ sql }) => sql)).not.toContain('COMMIT');
    } finally {
      await port.close();
    }
  },
);

it('distinguishes waiting from missing and rejects supplied effects before I/O', async () => {
  const { packet, request } = fixture();
  const port = await createPostgresPaperSuccessorExecutionCommitter(options);
  try {
    db.calls = [];
    const injected = { ...request, effects: packet.effects };
    await expect(port.execute(injected, io())).rejects.toThrow('PAPER_ADMISSION_INPUT');
    expect(db.calls).toEqual([]);
    db.result = { kind: 'WAITING', selector: packet.selector };
    expect(await port.execute(request, io())).toEqual({ kind: 'WAITING' });
    await expect(port.read(request, io())).rejects.toThrow('PAPER_ADMISSION_EVIDENCE');
    db.result = { kind: 'MISSING', selector: packet.selector };
    expect(await port.read(request, io())).toEqual({ kind: 'MISSING' });
    await expect(port.execute(request, io())).rejects.toThrow('PAPER_ADMISSION_EVIDENCE');
  } finally {
    await port.close();
  }
});

it('reports a lost COMMIT once and reconciles the original result without current market evidence', async () => {
  const { packet, request } = fixture();
  const port = await createPostgresPaperSuccessorExecutionCommitter(options);
  try {
    db.calls = [];
    db.result = packet;
    db.loseCommit = true;
    await expect(port.execute(request, io())).rejects.toThrow('PAPER_ADMISSION_UNCERTAIN');
    expect(rpc()).toHaveLength(1);
    db.loseCommit = false;
    vi.mocked(Date.now).mockReturnValue(packet.input.now + 10_000);
    expect(await port.read(request, io())).toEqual({ kind: 'COMMITTED', receipt: packet.receipt });
    expect(rpc().map(({ sql }) => sql)).toEqual([
      'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
      'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result',
    ]);
  } finally {
    db.loseCommit = false;
    await port.close();
  }
});
