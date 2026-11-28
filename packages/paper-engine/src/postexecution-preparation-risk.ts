import { createHash } from 'node:crypto';
import {
  decimalCompare,
  immutable,
  parseDecimal,
  sameMarketScope,
  timestampSchema,
} from '@ctp/exchange-core';
import { canonical } from '@ctp/portfolio';
import {
  evaluateRiskPolicy,
  intersectRiskLimits,
  riskEvaluationInputSchema,
} from '@ctp/risk-engine';
import { z } from 'zod';
import {
  calculatePaperCurrentLiquidity,
  validatePaperCurrentRiskJson,
} from './postgres-current-risk.js';
import type { PaperPostexecutionPreparationBasis } from './postgres-postexecution-reservation.js';
import { calculatePaperRiskBudget, paperRiskBudgetInputSchema } from './risk-budget.js';

const currentSchema = z.strictObject({
  capturedAt: timestampSchema,
  validUntil: timestampSchema,
  target: z.strictObject({
    orderId: z.uuid(),
    intentId: z.uuid(),
    commandHash: z.string().regex(/^[a-f0-9]{64}$/u),
    status: z.literal('CREATED'),
    orderVersion: z.literal(0),
  }),
  book: z.strictObject({
    id: z.uuid(),
    revision: z.string().regex(/^[1-9][0-9]{0,15}$/u),
    stateHash: z.string().regex(/^[a-f0-9]{64}$/u),
  }),
  metadata: z.strictObject({ instrumentId: z.uuid(), ruleId: z.uuid() }),
  reservation: z.strictObject({
    id: z.uuid(),
    decisionId: z.uuid(),
    status: z.literal('ACTIVE'),
    revision: z.literal('1'),
    expiresAt: timestampSchema,
  }),
  budget: paperRiskBudgetInputSchema,
  evaluation: riskEvaluationInputSchema,
});
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const compare = (a: string, b: string) => decimalCompare(parseDecimal(a), parseDecimal(b));
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

function fail(code = 'EVIDENCE'): never {
  throw Error('PAPER_POSTEXECUTION_PREPARATION_' + code);
}

/** Internal calculation for the exact reserved successor. The future SQL
 * source must read and authenticate both inputs under the admission locks.
 * This function creates no attempt, grant, reservation, permit or write. */
export function calculatePaperPostexecutionPreparationRisk(
  basis: PaperPostexecutionPreparationBasis,
  raw: unknown,
  clock: number,
) {
  try {
    validatePaperCurrentRiskJson(raw);
    const now = timestampSchema.parse(clock);
    const current = currentSchema.parse(raw);
    const { target, receipt, hold } = basis;
    const { budget, evaluation, reservation, book } = current;
    const { evidence, record, owner } = budget;
    const { binding, snapshot } = evaluation;
    const { instrument } = record;
    const { market } = snapshot;
    const bookState = basis.book.state;
    const originalLease = basis.originalValidUntil;
    if (now >= originalLease || now >= current.validUntil) fail('EXPIRED');
    if (
      now !== budget.now ||
      now !== evaluation.now ||
      current.capturedAt > now ||
      evidence.asOf > current.capturedAt ||
      snapshot.reconciledAt > current.capturedAt ||
      evidence.asOf < basis.appliedAt ||
      snapshot.reconciledAt < basis.appliedAt ||
      target.createdAt > basis.appliedAt ||
      receipt.reservationId !== reservation.id ||
      receipt.decisionId !== reservation.decisionId ||
      reservation.expiresAt !== basis.reservationExpiresAt ||
      originalLease > reservation.expiresAt ||
      book.id !== basis.book.id ||
      book.revision !== basis.book.revision ||
      book.stateHash !== basis.book.stateHash ||
      book.stateHash !== createHash('sha256').update(canonical(bookState)).digest('hex') ||
      receipt.bookId !== book.id ||
      receipt.revision !== book.revision ||
      receipt.orderId !== target.orderId ||
      receipt.intentId !== target.intentId ||
      current.target.orderId !== target.orderId ||
      current.target.intentId !== target.intentId ||
      current.target.commandHash !== target.commandHash ||
      current.target.orderVersion !== target.orderVersion ||
      current.target.status !== target.status ||
      current.metadata.instrumentId !== target.dbInstrumentId ||
      current.metadata.ruleId !== target.dbRuleId ||
      !same(owner, target.owner) ||
      binding.tenantId !== owner.tenantId ||
      binding.accountId !== owner.accountId ||
      binding.mode !== owner.mode ||
      bookState.binding.tenantId !== owner.tenantId ||
      bookState.binding.accountId !== owner.accountId ||
      bookState.binding.mode !== owner.mode ||
      bookState.binding.connectionId !== null ||
      bookState.status !== 'RECONCILED' ||
      !sameMarketScope(binding.profile, bookState.binding.scope) ||
      target.orderId !== budget.target.orderId ||
      target.intentId !== budget.target.intentId ||
      !same(target.command, evaluation.order) ||
      !same(target.command, budget.order) ||
      target.command.side !== 'BUY' ||
      target.command.reduceOnly ||
      !same(evaluation.record, record) ||
      !same(evaluation.platform, budget.platform) ||
      !same(evaluation.user, budget.user) ||
      binding.profile.profileVersion !== budget.model.version
    )
      fail();

    const orders = evidence.orders.filter(
      (item) => item.id === target.orderId || item.intentId === target.intentId,
    );
    const reservations = evidence.reservations.filter(
      (item) =>
        item.id === reservation.id ||
        item.orderId === target.orderId ||
        item.intentId === target.intentId,
    );
    const holdings = evidence.holds.filter((item) => item.accountId === owner.accountId);
    const [order] = orders;
    const [reserved] = reservations;
    const debit = receipt.debits[0];
    for (const effect of [order, reserved]) {
      if (
        !effect ||
        effect.accountId !== owner.accountId ||
        effect.intentId !== target.intentId ||
        effect.instrumentId !== instrument.id ||
        effect.base !== instrument.baseAsset ||
        effect.quote !== instrument.quoteAsset ||
        effect.side !== 'BUY'
      )
        fail();
    }
    const cash = bookState.balances.find((item) => item.asset === instrument.quoteAsset);
    const currentCash = evidence.balances.filter(
      (item) => item.accountId === owner.accountId && item.asset === instrument.quoteAsset,
    );
    const base =
      bookState.balances.find((item) => item.asset === instrument.baseAsset)?.total ?? '0';
    const positions = evidence.positions.filter(
      (item) => item.accountId === owner.accountId && item.instrumentId === instrument.id,
    );
    if (
      orders.length !== 1 ||
      reservations.length !== 1 ||
      !order ||
      !reserved ||
      order.id !== target.orderId ||
      order.status !== 'PENDING' ||
      reserved.id !== reservation.id ||
      reserved.orderId !== target.orderId ||
      !same(reserved.debits, receipt.debits) ||
      hold.id !== debit.holdId ||
      hold.asset !== debit.asset ||
      hold.amount !== debit.amount ||
      hold.status !== 'RESERVED' ||
      hold.reflected ||
      !bookState.holds.some((item) => same(item, hold)) ||
      !same(
        holdings
          .map(({ id, asset, amount, unknown, reflected }) => ({
            id,
            asset,
            amount,
            status: unknown ? 'UNKNOWN' : 'RESERVED',
            reflected,
          }))
          .sort(byId),
        [...bookState.holds].sort(byId),
      ) ||
      evidence.orders.some((item) => item.status === 'UNKNOWN') ||
      evidence.reservations.some((item) => item.unknown) ||
      evidence.holds.some((item) => item.unknown || item.reflected) ||
      currentCash.length !== 1 ||
      cash?.available == null ||
      currentCash[0]!.available !== cash.available ||
      positions.length !== (base === '0' ? 0 : 1) ||
      (positions[0]?.quantity ?? '0') !== base ||
      snapshot.positionQuantity !== base ||
      !snapshot.instrumentHasPendingEntry
    )
      fail();

    // Reconstruct the arithmetic without the exact target, then require the
    // projected result to equal the captured state that already contains it.
    const otherReservations = evidence.reservations.filter((item) => item.id !== reserved.id);
    const counted = calculatePaperRiskBudget({
      ...budget,
      evidence: {
        ...evidence,
        orders: evidence.orders.filter((item) => item.id !== order.id),
        reservations: otherReservations,
        holds: evidence.holds.filter((item) => item.id !== hold.id),
      },
    });
    const [coverage] = counted.coverage.debits;
    const { projected } = counted;
    const [bid] = budget.book.bids;
    const [ask] = budget.book.asks;
    if (
      !coverage ||
      !bid ||
      !ask ||
      coverage.amount !== debit.amount ||
      coverage.asset !== debit.asset ||
      counted.notional !== order.notional ||
      counted.notional !== reserved.notional ||
      snapshot.instrumentExposure !== projected.instrument ||
      snapshot.assetExposure !== projected.asset ||
      snapshot.accountExposure !== projected.account ||
      snapshot.userExposure !== projected.user ||
      snapshot.openOrders !== counted.orders.projected ||
      snapshot.concurrentPositions !== counted.potentialPositions.projected ||
      snapshot.availableAsset !== coverage.asset ||
      snapshot.availableAmount !== coverage.remaining ||
      market.bid !== bid.price ||
      market.ask !== ask.price ||
      market.liquidityNotional !==
        calculatePaperCurrentLiquidity(
          bid,
          ask,
          budget.trade.quantity,
          record.rules.stepSize,
          budget.model.participationRate,
        ) ||
      market.fxAsOf !== budget.fx.asOf ||
      market.fxSourceId !== budget.fx.sourceId ||
      budget.fx.kind !== 'IDENTITY' ||
      market.fxKind !== budget.fx.kind ||
      market.quoteToValuation !== budget.fx.rate ||
      market.fxFromAsset !== budget.fx.from ||
      market.fxToAsset !== budget.fx.to ||
      market.feeAsset !== coverage.asset ||
      market.maxFeeRate !== budget.model.takerFeeRate ||
      (target.createdAt >= snapshot.reconciledAt - 60_000 && snapshot.ordersInLastMinute < 1)
    )
      fail();

    const limits = intersectRiskLimits(evaluation.platform, evaluation.user);
    if (compare(coverage.remaining, limits.minAvailableBalance) < 0) fail('RISK_AVAILABLE_BALANCE');

    const envelope = counted.coverage.envelope.executionPrice;
    const risk = evaluateRiskPolicy({
      ...evaluation,
      snapshot: {
        ...snapshot,
        instrumentExposure: counted.current.instrument,
        assetExposure: counted.current.asset,
        accountExposure: counted.current.account,
        userExposure: counted.current.user,
        openOrders: counted.orders.current,
        concurrentPositions: counted.potentialPositions.current,
        instrumentHasPendingEntry: otherReservations.some(
          (item) => item.accountId === owner.accountId && item.instrumentId === instrument.id,
        ),
        // The common admission evaluator adds one. Preparation leaves the
        // captured frequency unchanged, including when the intent aged out.
        ordersInLastMinute: Math.max(0, snapshot.ordersInLastMinute - 1),
        availableAmount: coverage.available,
        market: {
          ...market,
          lowerExecutionPrice: envelope.minimum,
          upperExecutionPrice: envelope.maximum,
          executionBoundEnforced: true,
        },
      },
    });
    if (risk.kind === 'REJECTED') fail(risk.reasons[0] ?? 'EVIDENCE');
    if (
      risk.effect !== 'INCREASE' ||
      risk.notional !== counted.notional ||
      risk.proposal.asset !== debit.asset ||
      compare(risk.proposal.amount, debit.amount) > 0
    )
      fail();

    const age = Math.min(limits.maxEvidenceAgeMs, budget.model.maxEvidenceAgeMs);
    const feature = target.command.type === 'LIMIT' ? 'LIMIT_ORDER' : 'MARKET_ORDER';
    const validUntil = Math.min(
      originalLease,
      current.validUntil,
      counted.validUntil,
      record.rules.expiresAt,
      snapshot.utcDayStart + 86_400_000,
      ...[
        snapshot.sourceAt,
        snapshot.reconciledAt,
        snapshot.positionEvidence.asOf,
        market.asOf,
        market.fxAsOf,
      ].map((at) => at + age + 1),
      ...evaluation.capabilities
        .filter((item) => item.feature === feature)
        .map((item) => item.expiresAt),
    );
    if (now >= validUntil) fail('EXPIRED');
    return immutable({
      kind: 'PAPER_POSTEXECUTION_PREPARATION_RISK' as const,
      checkedAt: now,
      validUntil,
      orderId: target.orderId,
      intentId: target.intentId,
      commandHash: target.commandHash,
      reservationId: reservation.id,
      decisionId: reservation.decisionId,
      book,
      hold: { ...hold },
    });
  } catch (error) {
    if (error instanceof Error && /^PAPER_BUDGET_MAX_[A-Z_]+$/u.test(error.message)) fail('LIMIT');
    if (error instanceof Error && error.message === 'PAPER_BUDGET_STALE') fail('EXPIRED');
    // eslint-disable-next-line preserve-caught-error -- Never expose caller or stored financial evidence.
    throw Error(
      error instanceof Error && /^PAPER_POSTEXECUTION_PREPARATION_[A-Z_]+$/u.test(error.message)
        ? error.message
        : 'PAPER_POSTEXECUTION_PREPARATION_EVIDENCE',
    );
  }
}
