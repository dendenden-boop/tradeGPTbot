import { immutable, nonNegativeAmountSchema } from '@ctp/exchange-core';
import { canonical } from '@ctp/portfolio';
import { z } from 'zod';
import { openPaperAdmissionDatabase } from './admission-database.js';
import type { PaperExecutionAttempt } from './execution-attempt.js';
import type { PaperFundingIo } from './funding-domain.js';
import {
  lookupPaperCurrentOrderRiskRequest,
  type PaperCurrentOrderRiskRequest,
} from './postgres-current-order-risk.js';
import { validatePaperCurrentRiskJson } from './postgres-current-risk.js';
import { calculatePaperSuccessorStartedTransition } from './started-transition.js';

const kind = 'PAPER_SUCCESSOR_EXECUTION_COMMIT';
const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);
const uuid = z.uuid().refine((id) => id === id.toLowerCase());
const keys = z.strictObject({
  kind: z.literal(kind),
  key,
  preparationKey: key,
  startKey: key,
  executionKey: key,
  source: z.unknown(),
  target: z.unknown(),
});

export type PaperSuccessorExecutionRequest = Omit<z.infer<typeof keys>, 'source' | 'target'> &
  Pick<PaperCurrentOrderRiskRequest, 'source' | 'target'>;

const receiptSchema = z.strictObject({
  kind: z.literal('PAPER_EXECUTION_COMMIT_RECEIPT'),
  version: z.literal('paper-direct-successor-execution-v1'),
  executionKey: key,
  executionId: uuid,
  attemptId: uuid,
  orderId: uuid,
  intentId: uuid,
  reservationId: uuid,
  order: z.strictObject({
    status: z.enum(['FILLED', 'PARTIALLY_FILLED', 'EXPIRED']),
    executedQuantity: nonNegativeAmountSchema,
    remainingQuantity: nonNegativeAmountSchema,
  }),
  reservation: z.strictObject({ status: z.enum(['ACTIVE', 'RELEASED']), revision: z.literal('2') }),
  fillIds: z.array(uuid).max(1000),
  ledgerTransactionIds: z.array(uuid).max(1000),
});
const packetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('WAITING'), selector: z.unknown() }),
  z.strictObject({ kind: z.literal('MISSING'), selector: z.unknown() }),
  z.strictObject({
    kind: z.literal('COMMITTED'),
    selector: z.unknown(),
    input: z.unknown(),
    effects: z.unknown(),
    receipt: receiptSchema,
  }),
]);
type CommittedPacket = Extract<z.infer<typeof packetSchema>, { kind: 'COMMITTED' }>;

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
function fail(): never {
  throw Error('PAPER_ADMISSION_EVIDENCE');
}

function lookup(raw: unknown): PaperSuccessorExecutionRequest {
  try {
    validatePaperCurrentRiskJson(raw);
    const { source, target, ...selection } = keys.parse(raw);
    const scoped = lookupPaperCurrentOrderRiskRequest({
      kind: 'PAPER_CURRENT_ORDER_RISK_CAPTURE',
      source,
      target,
    });
    return immutable({ ...selection, source: scoped.source, target: scoped.target });
  } catch {
    throw Error('PAPER_ADMISSION_INPUT');
  }
}

function verifyCommit(packet: CommittedPacket, request: PaperSuccessorExecutionRequest) {
  const calculated = calculatePaperSuccessorStartedTransition(packet.input);
  // The calculation has already decoded both START attempts and checked their
  // shared book, command and instrument scope. Bind both to this RPC selector.
  const input = packet.input as {
    now: number;
    attempt: PaperExecutionAttempt;
    predecessor: { attempt: PaperExecutionAttempt };
  };
  const origin = input.predecessor.attempt.request.admission;
  const target = input.attempt.request.admission;
  const { binding, orderId, intentId, commandHash } = request.source.admission;
  if (
    input.now > Date.now() ||
    !same(origin.binding, binding) ||
    origin.orderId !== orderId ||
    origin.intentId !== intentId ||
    origin.commandHash !== commandHash ||
    !same(
      { orderId: target.orderId, intentId: target.intentId, commandHash: target.commandHash },
      request.target,
    )
  )
    fail();

  const { calculation, attemptId } = calculated.execution;
  const { status, reason, eligibleAfter, triggeredAt, quantity, fills } =
    calculation.ledger.execution.executions[0]!;
  if (status === 'WAITING') fail();
  const effects = {
    order: calculated.order,
    reservation: calculated.reservation,
    state: calculated.state,
    holdChanges: calculated.holdChanges,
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
  };
  const r = packet.receipt;
  if (
    !same(packet.effects, effects) ||
    r.executionKey !== request.executionKey ||
    r.attemptId !== attemptId ||
    r.orderId !== target.orderId ||
    r.intentId !== target.intentId ||
    r.reservationId !== target.reservationId ||
    !same(r.order, {
      status: calculated.order.status,
      executedQuantity: calculated.order.executedQuantity,
      remainingQuantity: calculated.order.remainingQuantity,
    }) ||
    !same(r.reservation, {
      status: calculated.reservation.status,
      revision: calculated.reservation.revision,
    }) ||
    r.fillIds.length !== calculation.fills.length ||
    r.ledgerTransactionIds.length !== r.fillIds.length ||
    new Set([r.executionId, ...r.fillIds, ...r.ledgerTransactionIds]).size !==
      r.fillIds.length * 2 + 1
  )
    fail();
  return immutable({ kind: 'COMMITTED' as const, receipt: r });
}

/** Private server entrypoint for the gated successor writer. PostgreSQL
 * grants and consumes the claim in the accounting transaction. Recovery after
 * an uncertain COMMIT uses an explicit read without consuming a new claim. */
export async function createPostgresPaperSuccessorExecutionCommitter(options: unknown) {
  const database = await openPaperAdmissionDatabase(options);
  async function run(raw: PaperSuccessorExecutionRequest, io: PaperFundingIo, read: boolean) {
    const request = lookup(raw);
    const encoded = canonical(request);
    if (Buffer.byteLength(encoded) > 24576) throw Error('PAPER_ADMISSION_INPUT');
    const { kind: _kind, source, ...selection } = request;
    const { authorization: _authorization, ...historicalScope } = source;
    void _kind;
    void _authorization;
    const selector = { ...selection, source: historicalScope };
    return database.transaction(source.admission.binding.tenantId, io, async (sql) => {
      const { rows } = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [encoded],
      );
      try {
        if (rows.length !== 1) fail();
        const raw = rows[0]!.result;
        validatePaperCurrentRiskJson(raw);
        const packet = packetSchema.parse(raw);
        if (!same(packet.selector, selector)) fail();
        if (packet.kind === 'COMMITTED') return verifyCommit(packet, request);
        if (read && packet.kind === 'MISSING') return immutable({ kind: 'MISSING' as const });
        if (!read && packet.kind === 'WAITING') return immutable({ kind: 'WAITING' as const });
        fail();
      } catch {
        fail();
      }
    });
  }
  return Object.freeze({
    async execute(request: PaperSuccessorExecutionRequest, io: PaperFundingIo) {
      const result = await run(request, io, false);
      if (result.kind === 'MISSING') fail();
      return result;
    },
    async read(request: PaperSuccessorExecutionRequest, io: PaperFundingIo) {
      const result = await run(request, io, true);
      if (result.kind === 'WAITING') fail();
      return result;
    },
    close: database.close,
  });
}
