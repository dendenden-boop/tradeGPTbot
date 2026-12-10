import { decimalSubtract, parseDecimal } from '@ctp/exchange-core';
import { deriveRiskExposure } from '@ctp/risk-engine';
import { calculatePaperPostexecutionPreparationRisk } from './postexecution-preparation-risk.js';
import { calculatePaperCurrentLiquidity } from './postgres-current-risk.js';
import type { PaperPostexecutionPreparationFacts } from './postgres-postexecution-reservation.js';

/** Compose Risk only from the verified facts of the locked server transaction. */
export function evaluatePaperPreparationFacts(
  { facts, certificate, originalIntentId }: PaperPostexecutionPreparationFacts,
  now: number,
) {
  const { basis, market, loss, reservation, order, runtime, policies, inventory, capability } =
    facts;
  const { owner, command, dbInstrumentId, dbRuleId } = basis.target;
  const { record, book } = market.snapshot.publication;
  const { trade } = market.trade.publication;
  const { instrument } = record;
  const { model, valuationAsset: quote } = runtime.configuration.configuration;
  const historical = certificate.inventory.evidence;
  const [debit] = basis.receipt.debits;
  const [bid] = book.bids;
  const [ask] = book.asks;
  const cash = inventory.accounts.find(({ accountId }) => accountId === owner.accountId);
  if (!cash || !bid || !ask || debit.asset !== quote) throw Error('PAPER_ADMISSION_EVIDENCE');

  const fx = {
    from: quote,
    to: quote,
    rate: '1',
    kind: 'IDENTITY',
    sourceId: 'paper-identity-fx',
  } as const;
  const sourceAt = market.sourceAt;
  const positions = historical.positions.map((position) => ({
    ...position,
    price: market.referencePrice,
    at: sourceAt,
    fx: { ...fx, at: sourceAt },
  }));
  const successor = {
    accountId: owner.accountId,
    instrumentId: instrument.id,
    base: instrument.baseAsset,
    notional: inventory.notional,
    reductionQuantity: '0',
  };
  const orders = [
    ...historical.orders,
    { ...successor, id: order.orderId, status: 'PENDING' as const },
  ];
  const reservations = [
    ...historical.reservations,
    { ...successor, ...debit, id: reservation.id, orderId: order.orderId, unknown: false },
  ];
  const holds = basis.book.state.holds.map(({ id, asset, amount, status, reflected }) => ({
    id,
    accountId: owner.accountId,
    asset,
    amount,
    reflected,
    unknown: status === 'UNKNOWN',
  }));
  const { scope, accountIds } = historical;
  const exposure = deriveRiskExposure(
    {
      scope,
      accountIds,
      complete: true,
      now,
      maxEvidenceAgeMs: Math.min(5000, policies.effective.maxEvidenceAgeMs, model.maxEvidenceAgeMs),
      positions,
      orders,
      reservations,
      holds,
    },
    scope,
    owner.accountId,
    instrument.id,
    instrument.baseAsset,
  );
  const quoteHeld = exposure.unreflectedHolds.find(({ asset }) => asset === quote);
  if (!quoteHeld) throw Error('PAPER_ADMISSION_EVIDENCE');
  const availableAmount = decimalSubtract(
    parseDecimal(cash.available),
    parseDecimal(quoteHeld.amount),
  );
  const target = { orderId: order.orderId, intentId: order.intentId };
  const effect = { quote, side: 'BUY' as const };
  const budget = {
    now,
    owner,
    target,
    model,
    record,
    book,
    trade,
    order: command,
    platform: policies.platform.limits,
    user: policies.user.limits,
    fx: { ...fx, asOf: sourceAt },
    evidence: {
      scope,
      accountIds,
      asOf: facts.capturedAt,
      complete: true,
      positions,
      orders: orders.map(({ id, accountId, instrumentId, base, notional, status }) => ({
        id,
        accountId,
        instrumentId,
        base,
        notional,
        status,
        ...effect,
        intentId: id === order.orderId ? order.intentId : originalIntentId,
      })),
      reservations: reservations.map(
        ({
          id,
          orderId,
          accountId,
          instrumentId,
          base,
          notional,
          unknown,
          asset,
          amount,
          holdId,
        }) => ({
          id,
          orderId,
          accountId,
          instrumentId,
          base,
          notional,
          unknown,
          ...effect,
          intentId: orderId === order.orderId ? order.intentId : originalIntentId,
          debits: [{ asset, amount, holdId }],
        }),
      ),
      holds,
      balances: inventory.accounts.map((account) => ({ ...account, asset: quote })),
    },
  };

  const original = certificate.snapshot;
  const position = positions[0];
  const sourceId = 'paper-preparation:' + basis.book.id;
  const health = runtime.health;
  const snapshot = {
    ...original,
    sourceId,
    revision: basis.book.revision,
    sourceAt,
    reconciledAt: facts.capturedAt,
    instrumentExposure: exposure.instrumentExposure,
    assetExposure: exposure.assetExposure,
    accountExposure: exposure.accountExposure,
    userExposure: exposure.userExposure,
    committedReductionQuantity: exposure.committedReductionQuantity,
    openOrders: exposure.openOrders,
    concurrentPositions: Math.max(1, exposure.concurrentPositions),
    instrumentHasPendingEntry: exposure.instrumentHasPendingEntry,
    ordersInLastMinute: inventory.ordersInLastMinute,
    positionQuantity: position?.quantity ?? '0',
    positionEvidence: {
      ...original.positionEvidence,
      sourceId,
      revision: basis.book.revision,
      asOf: sourceAt,
      quantity: position?.quantity ?? '0',
    },
    availableAmount,
    dailyNetRealizedPnl: loss.dailyNetRealizedPnl,
    adjustedOpeningEquity: loss.adjustedOpeningEquity,
    adjustedCurrentEquity: loss.adjustedCurrentEquity,
    adjustedPeakEquity: loss.adjustedPeakEquity,
    utcDayStart: loss.utcDayStart,
    lossBaselineComplete: loss.complete,
    // SQL rejects every non-running current control before supplying facts.
    pauses: { global: false, user: false, connection: false, strategy: false },
    circuit: 'CLOSED',
    health: {
      database: health.database.status,
      limiter: health.limiter.status,
      authentication: health.authentication.status,
      exchangeRest: health.publicMarket.status,
      privateStream: health.executor.status,
      clock: health.clock.status,
      latency: health.latency.status,
      rejectRate: health.rejectRate.status,
      maintenance: health.maintenance.status,
    },
    market: {
      ...original.market,
      sourceId: 'paper-market:' + market.snapshot.id,
      asOf: sourceAt,
      referencePrice: market.referencePrice,
      lowerExecutionPrice: bid.price,
      upperExecutionPrice: ask.price,
      bid: bid.price,
      ask: ask.price,
      liquidityNotional: calculatePaperCurrentLiquidity(
        bid,
        ask,
        trade.quantity,
        record.rules.stepSize,
        model.participationRate,
      ),
      fxAsOf: sourceAt,
    },
  };
  return calculatePaperPostexecutionPreparationRisk(
    basis,
    {
      capturedAt: facts.capturedAt,
      validUntil: facts.validUntil,
      target: order,
      book: facts.book,
      metadata: { instrumentId: dbInstrumentId, ruleId: dbRuleId },
      reservation,
      budget,
      evaluation: {
        now,
        binding: snapshot.binding,
        adapterVersion: capability.adapterVersion,
        platform: budget.platform,
        user: budget.user,
        order: command,
        record,
        capabilities: capability.features,
        snapshot,
      },
    },
    now,
  );
}
