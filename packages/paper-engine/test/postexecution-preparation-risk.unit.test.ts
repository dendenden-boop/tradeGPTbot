import { expect, it } from 'vitest';
import { decimalAdd, decimalMultiply, parseDecimal } from '@ctp/exchange-core';
import { stateSchema } from '@ctp/portfolio';
import { calculatePaperPostexecutionPreparationRisk } from '../src/postexecution-preparation-risk.js';
import { calculatePaperRiskBudget } from '../src/risk-budget.js';
import { admissionWire, wireHash, wireNow } from './admission-wire-fixtures.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function fixture(takerFeeRate = '0.001') {
  const { packet: p, expected } = admissionWire(wireNow);
  const after = stateSchema.parse(JSON.parse(p.portfolio.afterText));
  const model = { ...p.budget.model, takerFeeRate };
  const coverage = calculatePaperRiskBudget({ ...p.budget, model }).coverage.debits[0]!;
  const debit = { ...p.debits[0]!, amount: parseDecimal(coverage.amount) };
  const instrument = p.budget.record.instrument;
  const positionQuantity = '0.2';
  const historicalState = stateSchema.parse({
    ...after,
    holds: after.holds.map((hold) => ({ ...hold, amount: debit.amount })),
    balances: [
      ...after.balances,
      {
        asset: instrument.baseAsset,
        total: positionQuantity,
        free: positionQuantity,
        locked: '0',
        available: positionQuantity,
      },
    ],
  });
  const preparedBook = {
    id: p.portfolio.bookId,
    revision: '4',
    stateHash: wireHash(historicalState),
  };
  const [hold] = historicalState.holds;
  const target = {
    ...p.budget.target,
    owner: p.budget.owner,
    command: p.budget.order,
    commandHash: expected.commandHash,
    dbInstrumentId: id(30),
    dbRuleId: id(31),
    createdAt: wireNow - 10,
    status: 'CREATED' as const,
    orderVersion: 0 as const,
  };
  const basis = {
    kind: 'PAPER_POSTEXECUTION_PREPARATION_BASIS' as const,
    target,
    appliedAt: wireNow,
    originalValidUntil: p.receipt.expiresAt,
    reservationExpiresAt: p.receipt.expiresAt,
    hold: hold!,
    watermark: {
      timestamp: wireNow,
      fingerprint: '1'.repeat(64),
      released: false as const,
      unknown: false as const,
    },
    receipt: {
      kind: 'PAPER_POSTEXECUTION_RESERVED' as const,
      key: 'successor-reservation',
      orderId: target.orderId,
      intentId: target.intentId,
      decisionId: p.receipt.decisionId,
      reservationId: p.receipt.reservationId,
      certificateId: p.certificate.id,
      bookId: preparedBook.id,
      revision: preparedBook.revision,
      debits: [debit] satisfies [typeof debit],
    },
    book: {
      ...preparedBook,
      previousRevision: '3',
      previousHash: '2'.repeat(64),
      state: historicalState,
    },
  };
  const now = wireNow + 15;
  const position = {
    id: 'executed-spot-position',
    accountId: target.owner.accountId,
    instrumentId: instrument.id,
    base: instrument.baseAsset,
    priceAsset: instrument.quoteAsset,
    quantity: positionQuantity,
    price: '10',
    at: now,
    fx: {
      from: instrument.quoteAsset,
      to: instrument.quoteAsset,
      rate: '1',
      kind: 'IDENTITY' as const,
      sourceId: 'identity',
      at: now,
    },
  };
  const priceOnly = {
    ...p.budget,
    now,
    model,
    book: {
      ...p.budget.book,
      bids: p.budget.book.bids.map((level) => ({ ...level, quantity: '20' })),
      asks: p.budget.book.asks.map((level) => ({ ...level, quantity: '20' })),
    },
    trade: { ...p.budget.trade, quantity: '20' },
    evidence: { ...p.budget.evidence, asOf: now, positions: [position] },
  };
  const projected = calculatePaperRiskBudget(priceOnly);
  const effect = {
    intentId: target.intentId,
    accountId: target.owner.accountId,
    instrumentId: instrument.id,
    base: instrument.baseAsset,
    quote: instrument.quoteAsset,
    side: 'BUY',
    notional: projected.notional,
  };
  const budget = {
    ...priceOnly,
    evidence: {
      ...priceOnly.evidence,
      orders: [{ ...effect, id: target.orderId, status: 'PENDING' }],
      reservations: [
        {
          ...effect,
          id: basis.receipt.reservationId,
          orderId: target.orderId,
          unknown: false,
          debits: [debit],
        },
      ],
      holds: [
        {
          id: hold!.id,
          accountId: target.owner.accountId,
          asset: hold!.asset,
          amount: hold!.amount,
          unknown: false,
          reflected: false,
        },
      ],
    },
  };
  const evaluation = {
    ...p.policy,
    now,
    snapshot: {
      ...p.policy.snapshot,
      reconciledAt: now,
      instrumentExposure: projected.projected.instrument,
      assetExposure: projected.projected.asset,
      accountExposure: projected.projected.account,
      userExposure: projected.projected.user,
      positionQuantity,
      positionEvidence: {
        ...p.policy.snapshot.positionEvidence,
        quantity: positionQuantity,
        asOf: now,
      },
      concurrentPositions: projected.potentialPositions.projected,
      openOrders: projected.orders.projected,
      ordersInLastMinute: 1,
      instrumentHasPendingEntry: true,
      availableAmount: projected.coverage.debits[0]!.remaining,
      market: {
        ...p.policy.snapshot.market,
        bid: budget.book.bids[0]!.price,
        ask: budget.book.asks[0]!.price,
        liquidityNotional: decimalMultiply(
          parseDecimal(budget.book.bids[0]!.price),
          parseDecimal('10'),
        ),
        fxSourceId: budget.fx.sourceId,
        fxAsOf: budget.fx.asOf,
        maxFeeRate: takerFeeRate,
        executionBoundEnforced: false,
      },
    },
  };
  return {
    now,
    basis,
    current: {
      capturedAt: now,
      validUntil: wireNow + 300,
      target: {
        orderId: target.orderId,
        intentId: target.intentId,
        commandHash: target.commandHash,
        status: 'CREATED',
        orderVersion: 0,
      },
      book: preparedBook,
      metadata: { instrumentId: target.dbInstrumentId, ruleId: target.dbRuleId },
      reservation: {
        id: p.receipt.reservationId,
        decisionId: p.receipt.decisionId,
        status: 'ACTIVE',
        revision: '1',
        expiresAt: p.receipt.expiresAt,
      },
      budget,
      evaluation,
    },
  };
}

it('rechecks the existing Spot BUY and counts its position, order, cash and margin of exposure once', () => {
  const { now, basis, current } = fixture();
  current.budget.platform.maxOpenOrders = current.evaluation.platform.maxOpenOrders = 1;
  current.budget.platform.maxConcurrentPositions =
    current.evaluation.platform.maxConcurrentPositions = 1;
  current.budget.platform.maxOrdersPerMinute = current.evaluation.platform.maxOrdersPerMinute = 1;
  current.budget.platform.maxInstrumentExposure =
    current.evaluation.platform.maxInstrumentExposure =
      current.evaluation.snapshot.instrumentExposure;
  const result = calculatePaperPostexecutionPreparationRisk(basis, current, now);
  expect(result).toMatchObject({
    kind: 'PAPER_POSTEXECUTION_PREPARATION_RISK',
    validUntil: current.validUntil,
    reservationId: basis.receipt.reservationId,
    orderId: basis.target.orderId,
    book: current.book,
    hold: basis.hold,
  });
  expect(Object.isFrozen(result.hold)).toBe(true);
  expect(result).not.toHaveProperty('grant');
  expect(result).not.toHaveProperty('attemptId');
  expect(result).not.toHaveProperty('permit');
});

it.each([
  'lower limit',
  'pause',
  'health',
  'circuit',
  'loss baseline',
  'capability',
  'stale market rule',
  'different book',
  'duplicate hold',
  'UNKNOWN hold',
  'released reservation',
  'extended reservation',
  'different rule id',
  'different order version',
  'older inventory',
  'missing position',
  'exposure mismatch',
  'understated cash',
  'forged liquidity',
])('fails closed for %s', (kind) => {
  const { now, basis, current } = fixture();
  const { budget: b, evaluation: e } = current;
  switch (kind) {
    case 'lower limit':
      b.platform.maxUserExposure = e.platform.maxUserExposure = '1';
      break;
    case 'pause':
      e.snapshot.pauses.global = true;
      break;
    case 'health':
      e.snapshot.health.database = 'UNKNOWN';
      break;
    case 'circuit':
      e.snapshot.circuit = 'OPEN';
      break;
    case 'loss baseline':
      e.snapshot.lossBaselineComplete = false;
      break;
    case 'capability':
      e.capabilities = [];
      break;
    case 'stale market rule':
      b.record.rules.expiresAt = e.record.rules.expiresAt = now;
      break;
    case 'different book':
      current.book = { ...current.book, stateHash: 'a'.repeat(64) };
      break;
    case 'duplicate hold':
      b.evidence.holds.push(b.evidence.holds[0]!);
      break;
    case 'UNKNOWN hold':
      b.evidence.holds[0]!.unknown = true;
      break;
    case 'released reservation':
      current.reservation.status = 'RELEASED';
      break;
    case 'extended reservation':
      current.reservation.expiresAt++;
      break;
    case 'different rule id':
      current.metadata.ruleId = id(9000);
      break;
    case 'different order version':
      current.target.orderVersion++;
      break;
    case 'older inventory':
      b.evidence.asOf = basis.appliedAt - 1;
      break;
    case 'missing position':
      b.evidence.positions = [];
      break;
    case 'exposure mismatch':
      e.snapshot.userExposure = '0';
      break;
    case 'understated cash':
      e.snapshot.availableAmount = decimalAdd(
        parseDecimal(e.snapshot.availableAmount),
        parseDecimal('1'),
      );
      break;
    case 'forged liquidity':
      e.snapshot.market.liquidityNotional = parseDecimal('5000');
      break;
  }
  expect(() => calculatePaperPostexecutionPreparationRisk(basis, current, now)).toThrow(
    /PAPER_POSTEXECUTION_PREPARATION_/u,
  );
});

it('bounds a fresh proof by the original admission deadline', () => {
  const { now, basis, current } = fixture();
  current.validUntil = basis.originalValidUntil + 1;
  expect(calculatePaperPostexecutionPreparationRisk(basis, current, now).validUntil).toBe(
    basis.originalValidUntil,
  );
  expect(() =>
    calculatePaperPostexecutionPreparationRisk(basis, current, basis.originalValidUntil),
  ).toThrow(/PAPER_POSTEXECUTION_PREPARATION_/u);
});

it('keeps the persisted reservation expiry distinct from a shorter historical Risk deadline', () => {
  const { now, basis, current } = fixture();
  const historic = { ...basis, originalValidUntil: now + 5 };
  expect(calculatePaperPostexecutionPreparationRisk(historic, current, now).validUntil).toBe(
    now + 5,
  );
  expect(() => calculatePaperPostexecutionPreparationRisk(historic, current, now + 5)).toThrow(
    'PAPER_POSTEXECUTION_PREPARATION_EXPIRED',
  );
});

it('rejects a minimum cash limit that only fits the unrounded aggregate fee', () => {
  const { now, basis, current } = fixture('0.000000000000000004');
  expect(calculatePaperPostexecutionPreparationRisk(basis, current, now).hold).toEqual(basis.hold);
  current.evaluation.user.minAvailableBalance = current.budget.user.minAvailableBalance =
    decimalAdd(
      parseDecimal(current.evaluation.snapshot.availableAmount),
      parseDecimal('0.000000000000000001'),
    );
  expect(() => calculatePaperPostexecutionPreparationRisk(basis, current, now)).toThrow(
    'PAPER_POSTEXECUTION_PREPARATION_RISK_AVAILABLE_BALANCE',
  );
});
