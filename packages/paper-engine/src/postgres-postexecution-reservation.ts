import { createHash } from 'node:crypto';
import {
  decimalAdd,
  decimalMultiply,
  decimalSubtract,
  immutable,
  nonNegativeAmountSchema,
  parseDecimal,
  positiveAmountSchema,
  positiveDecimalSchema,
  sameMarketScope,
  timestampSchema,
  tradingRulesSchema,
} from '@ctp/exchange-core';
import {
  marketSnapshotPublicationSchema,
  marketSnapshotReceiptSchema,
  marketTradePublicationSchema,
} from '@ctp/market-data';
import { canonical, eventSchema, holdSchema, reducePortfolio, stateSchema } from '@ctp/portfolio';
import { intersectRiskLimits, policyHeadSchema, riskEvaluationInputSchema } from '@ctp/risk-engine';
import { z } from 'zod';
import { openPaperAdmissionDatabase } from './admission-database.js';
import { projectPaperCurrentLoss } from './current-loss-domain.js';
import {
  paperNotSentReasonSchema,
  preparePaperExecutionAttempt,
  reducePaperExecutionAttempt,
} from './execution-attempt.js';
import type { PaperFundingIo } from './funding-domain.js';
import { preparePaperFrame, type PaperModel } from './model.js';
import { evaluatePaperPreparationFacts } from './postexecution-preparation-facts.js';
import {
  decodePaperCurrentOrderRiskEvidence,
  lookupPaperCurrentOrderRiskRequest,
  type PaperCurrentOrderRiskRequest,
  type PaperCurrentOrderRiskSource,
} from './postgres-current-order-risk.js';
import { validatePaperCurrentRiskJson } from './postgres-current-risk.js';
import { decodePaperRuntimeSource, paperRuntimeDependencies } from './runtime-domain.js';

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u);
const uuid = z.uuid().refine((id) => id === id.toLowerCase());
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const debitSchema = z.strictObject({
  asset: holdSchema.shape.asset,
  amount: positiveAmountSchema,
  holdId: uuid,
});
const bookReference = z.strictObject({
  id: uuid,
  revision: z.string().regex(/^[1-9][0-9]{0,15}$/u),
  stateHash: digest,
});
const receiptSchema = z.strictObject({
  kind: z.literal('PAPER_POSTEXECUTION_RESERVED'),
  key,
  orderId: uuid,
  intentId: uuid,
  decisionId: uuid,
  reservationId: uuid,
  certificateId: uuid,
  bookId: uuid,
  revision: bookReference.shape.revision,
  debits: z.tuple([debitSchema]),
});
const missing = z.strictObject({ kind: z.literal('MISSING'), key });
const proof = {
  receipt: receiptSchema,
  evidence: z.strictObject({
    result: z.unknown(),
    cashProof: z.unknown(),
    budgetProof: z.unknown(),
    policyProof: z.unknown(),
    operationalProof: z.unknown(),
    orderProof: z.unknown(),
    commitmentProof: z.unknown(),
  }),
  event: z.strictObject({
    id: uuid,
    type: z.literal('COMMITMENT'),
    timestamp: timestampSchema,
    hold: holdSchema,
  }),
  eventHash: digest,
  book: z.strictObject({
    previousHash: digest,
    state: z.string().max(1048576),
    stateHash: digest,
  }),
  watermark: z.strictObject({
    timestamp: timestampSchema,
    fingerprint: digest,
    released: z.literal(false),
    unknown: z.literal(false),
  }),
  ledger: z.null(),
};
const written = z.strictObject({ kind: z.literal('WRITTEN'), ...proof });
const replySchema = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), receipt: receiptSchema }),
  written,
]);
const historical = z.strictObject({ kind: z.literal('PAPER_POSTEXECUTION_BASIS'), ...proof });
const basisSchema = z.discriminatedUnion('kind', [missing, historical]);
const publication = z.strictObject({
  id: uuid,
  revision: marketSnapshotReceiptSchema.shape.revision,
  hash: digest,
  text: z.string().min(1).max(1048576),
});
const preparationMarket = z.strictObject({
  snapshot: publication,
  trade: publication,
  latestTickerAt: timestampSchema,
});
const preparationLoss = z.strictObject({
  predecessor: z.unknown(),
  input: z.unknown(),
  projection: z.unknown(),
});
const preparationInventory = z.strictObject({
  accounts: z
    .array(z.strictObject({ accountId: uuid, available: nonNegativeAmountSchema }))
    .min(1)
    .max(100),
  notional: positiveDecimalSchema,
  ordersInLastMinute: z.number().int().nonnegative().max(1000),
});
const preparationCapability = z.strictObject({
  adapterVersion: z.literal('paper-spot-l2-taker-v1'),
  features: riskEvaluationInputSchema.shape.capabilities,
});
const preparationProof = z.strictObject({
  kind: z.literal('PAPER_POSTEXECUTION_PREPARATION_PROOF'),
  capturedAt: timestampSchema,
  validUntil: timestampSchema,
  orderId: uuid,
  intentId: uuid,
  reservationId: uuid,
  decisionId: uuid,
  commandHash: digest,
  book: bookReference,
  debit: debitSchema,
  notional: positiveDecimalSchema,
  snapshotHash: digest,
  tradeHash: digest,
  lossHash: digest,
  policiesHash: digest,
  runtimeHash: digest,
});
const preparationCheck = z.union([
  missing,
  z.strictObject({ facts: z.unknown(), proof: preparationProof }),
]);
const preparedContent = { key, attempt: z.unknown(), proof: preparationProof };
const preparedReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...preparedContent }),
  z.strictObject({ kind: z.literal('WRITTEN'), ...preparedContent, facts: z.unknown() }),
]);
const startContent = { key, prepared: z.unknown(), state: z.unknown(), proof: preparationProof };
const startReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...startContent }),
  z.strictObject({ kind: z.literal('STARTED'), ...startContent, facts: z.unknown() }),
]);
const startEvent = z.strictObject({
  id: uuid,
  kind: z.literal('START'),
  expectedRevision: z.literal('1'),
  at: timestampSchema,
});
const stopContent = { key, prepared: z.unknown(), state: z.unknown() };
const stopReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...stopContent }),
  z.strictObject({ kind: z.literal('NOT_SENT'), ...stopContent }),
]);
const stopEvent = startEvent.extend({
  kind: z.literal('NOT_SENT'),
  reason: paperNotSentReasonSchema,
});
const unknownContent = { key, started: z.unknown(), state: z.unknown() };
const unknownReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...unknownContent }),
  z.strictObject({ kind: z.literal('UNKNOWN'), ...unknownContent }),
]);
const unknownEvent = startEvent.extend({
  kind: z.literal('UNKNOWN'),
  expectedRevision: z.literal('2'),
  reason: z.literal('AFTER_START'),
});
const startRequestContent = { key, requestedAt: timestampSchema, prepared: z.unknown() };
const startRequestWriteReply = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('RECORDED'), ...startRequestContent }),
  z.strictObject({ kind: z.literal('REPLAYED'), ...startRequestContent }),
]);
const startRequestReadReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...startRequestContent, start: z.unknown() }),
]);
const ambiguityContent = { key, request: z.unknown(), state: z.unknown() };
const ambiguityReply = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({ kind: z.literal('REPLAYED'), ...ambiguityContent }),
  z.strictObject({ kind: z.literal('UNKNOWN'), ...ambiguityContent }),
]);
const ambiguousStartEvent = startEvent.extend({
  kind: z.literal('UNKNOWN'),
  reason: z.literal('AMBIGUOUS_START_COMMIT'),
});
const prerequisitesSchema = z.discriminatedUnion('kind', [
  missing,
  z.strictObject({
    kind: z.literal('PAPER_POSTEXECUTION_PREPARATION_FACTS'),
    basis: historical,
    capturedAt: timestampSchema,
    order: z.strictObject({
      orderId: uuid,
      intentId: uuid,
      commandHash: digest,
      status: z.literal('CREATED'),
      orderVersion: z.literal(0),
    }),
    book: bookReference,
    reservation: z.strictObject({
      id: uuid,
      decisionId: uuid,
      status: z.literal('ACTIVE'),
      revision: z.literal('1'),
      expiresAt: timestampSchema,
    }),
    policies: z.tuple([policyHeadSchema, policyHeadSchema]),
    rule: tradingRulesSchema,
    runtime: z.unknown(),
    market: preparationMarket,
    loss: preparationLoss,
    inventory: preparationInventory,
    capability: preparationCapability,
  }),
]);
type Request = Omit<PaperCurrentOrderRiskRequest, 'kind'> & { readonly key: string };
type PreparationRequest = Request & { readonly preparationKey: string };
type StartRequest = PreparationRequest & { readonly startKey: string };
type UnknownRequest = StartRequest & { readonly unknownKey: string };
type StartSelection = Pick<StartRequest, 'key' | 'preparationKey' | 'startKey'>;
type RecoveryRpc =
  | 'PAPER_POSTEXECUTION_START_REQUEST'
  | 'PAPER_POSTEXECUTION_START_REQUEST_READ'
  | 'PAPER_POSTEXECUTION_START_AMBIGUITY'
  | 'PAPER_POSTEXECUTION_START_AMBIGUITY_READ';
type StopRequest = PreparationRequest & {
  readonly stopKey: string;
  readonly reason: z.infer<typeof paperNotSentReasonSchema>;
};
type Receipt = z.infer<typeof receiptSchema>;
type Proof = Omit<z.infer<typeof written>, 'kind'>;
const hash = (content: string) => createHash('sha256').update(content).digest('hex');
const requestSchema = z.strictObject({ key, source: z.unknown(), target: z.unknown() });
const releaseRequestSchema = requestSchema.extend({ releaseKey: key });
const releaseReply = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('MISSING'), selector: z.unknown() }),
  z.strictObject({
    kind: z.literal('RELEASED'),
    selector: z.unknown(),
    receipt: z.strictObject({
      reason: z.enum(['RISK_EXPIRED', 'NOT_SENT', 'UNKNOWN_NO_COMMIT']),
      causeEventId: uuid.nullable(),
      eventId: uuid,
      reservationId: uuid,
      holdId: uuid,
      bookId: uuid,
      orderId: uuid,
      intentId: uuid,
      releasedAt: timestampSchema,
      revision: bookReference.shape.revision,
      bookHash: digest,
    }),
    portfolio: z.strictObject({
      before: stateSchema,
      event: eventSchema,
      afterText: z.string().min(1).max(1048576),
      revision: bookReference.shape.revision,
      previousHash: digest,
      previousWatermark: proof.watermark.extend({ unknown: z.boolean() }),
    }),
  }),
]);
const journalRequestSchema = requestSchema.extend({ preparationKey: key });
const startRequestSchema = journalRequestSchema.extend({ startKey: key });
const unknownRequestSchema = startRequestSchema.extend({ unknownKey: key });
const stopRequestSchema = journalRequestSchema.extend({
  stopKey: key,
  reason: paperNotSentReasonSchema,
});

function fail(): never {
  throw Error('PAPER_ADMISSION_EVIDENCE');
}

function verifyCommitment(packet: Proof, request: PaperCurrentOrderRiskRequest, now: number) {
  const source = decodePaperCurrentOrderRiskEvidence(packet.evidence, request, 'CAPTURE', now);
  if (source.kind !== 'CAPTURED') fail();
  const { commitmentBasis: basis, certificate } = source.value;
  const { receipt, event, book } = packet;
  const [debit] = receipt.debits;
  const account = certificate.inventory.accounts.find(
    (a) => a.accountId === source.value.target.owner.accountId,
  );
  if (
    !basis ||
    !account ||
    now >= basis.certificate.validUntil ||
    event.timestamp < certificate.createdAt ||
    event.timestamp > now ||
    receipt.certificateId !== basis.certificate.id ||
    receipt.bookId !== basis.book.id ||
    receipt.revision !== basis.book.nextRevision ||
    book.previousHash !== basis.book.stateHash ||
    debit.asset !== basis.hold.asset ||
    debit.amount !== basis.hold.amount ||
    canonical(event.hold) !== canonical({ ...basis.hold, id: debit.holdId }) ||
    packet.eventHash !== hash(canonical(event))
  )
    fail();
  const reduction = reducePortfolio(account.state, event, { now: () => now, holdWatermark: null });
  if (
    reduction.ignored ||
    reduction.postings.length !== 0 ||
    canonical(reduction.holdWatermark) !== canonical(packet.watermark) ||
    canonical(reduction.state) !== book.state ||
    hash(book.state) !== book.stateHash
  )
    fail();
  return {
    target: source.value.target,
    previousRevision: basis.book.revision,
    originalValidUntil: basis.certificate.validUntil,
    reservationExpiresAt: certificate.expiresAt,
    certificate,
    state: reduction.state,
  };
}

function lookup(raw: unknown) {
  try {
    validatePaperCurrentRiskJson(raw);
    const parsed = requestSchema.parse(raw);
    const request = lookupPaperCurrentOrderRiskRequest({
      kind: 'PAPER_CURRENT_ORDER_RISK_CAPTURE',
      source: parsed.source,
      target: parsed.target,
    });
    return { request, key: parsed.key };
  } catch {
    throw Error('PAPER_ADMISSION_INPUT');
  }
}

function requireReceipt(receipt: Receipt, key: string, { target }: PaperCurrentOrderRiskRequest) {
  if (
    receipt.key !== key ||
    receipt.orderId !== target.orderId ||
    receipt.intentId !== target.intentId ||
    BigInt(receipt.revision) > BigInt(Number.MAX_SAFE_INTEGER)
  )
    fail();
}

function decodeTerminalRelease(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  key: string,
  releaseKey: string,
  read: boolean,
) {
  const packet = releaseReply.parse(raw);
  const { authorization: _authorization, ...source } = request.source;
  void _authorization;
  if (canonical(packet.selector) !== canonical({ key, releaseKey, source, target: request.target }))
    fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  const { receipt, portfolio: p } = packet;
  const { event, previousWatermark, before } = p;
  const owner = request.source.admission.binding;
  const resolved = receipt.reason === 'UNKNOWN_NO_COMMIT';
  const old = before.holds.find((entry) => entry.id === receipt.holdId);
  const now = Date.now();
  if (
    receipt.orderId !== request.target.orderId ||
    receipt.intentId !== request.target.intentId ||
    (receipt.reason === 'RISK_EXPIRED') !== (receipt.causeEventId === null) ||
    before.binding.tenantId !== owner.tenantId ||
    before.binding.accountId !== owner.accountId ||
    before.binding.mode !== 'PAPER' ||
    before.binding.connectionId !== null ||
    before.binding.externalAccountId !== owner.externalAccountId ||
    before.binding.walletId !== 'paper-initial:' + receipt.bookId ||
    !sameMarketScope(before.binding.scope, owner.profile) ||
    BigInt(p.revision) + 1n !== BigInt(receipt.revision) ||
    BigInt(receipt.revision) > BigInt(Number.MAX_SAFE_INTEGER) ||
    hash(canonical(before)) !== p.previousHash ||
    event.type !== 'RELEASE' ||
    event.id !== receipt.eventId ||
    event.resolved !== resolved ||
    event.holdId !== receipt.holdId ||
    event.timestamp !== receipt.releasedAt ||
    event.timestamp > now ||
    event.timestamp <= previousWatermark.timestamp ||
    previousWatermark.unknown !== resolved ||
    !old ||
    old.reflected ||
    old.status !== (resolved ? 'UNKNOWN' : 'RESERVED') ||
    previousWatermark.fingerprint !== hash(canonical({ type: 'COMMITMENT', hold: old }))
  )
    fail();
  const after = reducePortfolio(before, event, {
    now: () => now,
    holdWatermark: previousWatermark,
  });
  if (
    after.ignored ||
    after.postings.length ||
    !after.holdWatermark?.released ||
    after.holdWatermark.unknown ||
    canonical(after.state) !== p.afterText ||
    hash(p.afterText) !== receipt.bookHash
  )
    fail();
  return immutable(receipt);
}

function decodeBasis(
  packet: z.infer<typeof historical>,
  key: string,
  request: PaperCurrentOrderRiskRequest,
  now: number,
) {
  requireReceipt(packet.receipt, key, request);
  const appliedAt = packet.event.timestamp;
  if (appliedAt > now) fail();
  const proof = z.object({ request: z.unknown() }).parse(packet.evidence.result);
  const historicalRequest = lookupPaperCurrentOrderRiskRequest(proof.request);
  // PostgreSQL authorizes today's caller. The immutable certificate keeps
  // its original epochs and is verified at the original commitment clock.
  if (
    canonical({
      ...historicalRequest,
      source: { ...historicalRequest.source, authorization: request.source.authorization },
    }) !== canonical(request)
  )
    fail();
  const verified = verifyCommitment(packet, historicalRequest, appliedAt);
  const basis = immutable({
    kind: 'PAPER_POSTEXECUTION_PREPARATION_BASIS' as const,
    receipt: packet.receipt,
    target: verified.target,
    appliedAt,
    originalValidUntil: verified.originalValidUntil,
    reservationExpiresAt: verified.reservationExpiresAt,
    hold: packet.event.hold,
    watermark: packet.watermark,
    book: {
      id: packet.receipt.bookId,
      revision: packet.receipt.revision,
      previousRevision: verified.previousRevision,
      previousHash: packet.book.previousHash,
      stateHash: packet.book.stateHash,
      state: verified.state,
    },
  });
  return { basis, certificate: verified.certificate };
}

export type PaperPostexecutionPreparationBasis = ReturnType<typeof decodeBasis>['basis'];

function decodePreparationMarket(
  wire: z.infer<typeof preparationMarket>,
  target: PaperCurrentOrderRiskSource['target'],
  rule: z.infer<typeof tradingRulesSchema>,
  model: PaperModel,
  valuationAsset: string,
  capturedAt: number,
  age: number,
) {
  const { snapshot: snapshotRef, trade: tradeRef, latestTickerAt } = wire;
  if (hash(snapshotRef.text) !== snapshotRef.hash || hash(tradeRef.text) !== tradeRef.hash) fail();
  const snapshot = marketSnapshotPublicationSchema.parse(JSON.parse(snapshotRef.text));
  const trade = marketTradePublicationSchema.parse(JSON.parse(tradeRef.text));
  if (
    snapshot.kind !== 'SNAPSHOT' ||
    trade.kind !== 'TRADE' ||
    snapshot.id !== snapshotRef.id ||
    trade.id !== tradeRef.id ||
    BigInt(snapshot.expectedRevision) + 1n !== BigInt(snapshotRef.revision) ||
    BigInt(trade.expectedRevision) + 1n !== BigInt(tradeRef.revision) ||
    snapshot.key.dbInstrumentId !== target.dbInstrumentId ||
    snapshot.key.dbRuleId !== target.dbRuleId ||
    snapshot.key.instrumentId !== target.command.instrumentId ||
    canonical(snapshot.key) !== canonical(trade.key) ||
    canonical(snapshot.record) !== canonical(trade.record) ||
    canonical(snapshot.record.rules) !== canonical(rule) ||
    snapshot.record.instrument.quoteAsset !== valuationAsset ||
    snapshot.ticker.last.state !== 'AVAILABLE' ||
    snapshot.ticker.exchangeTime === null ||
    latestTickerAt < snapshot.ticker.exchangeTime ||
    latestTickerAt > capturedAt
  )
    fail();

  const clocks = [
    snapshot.timestamp,
    snapshot.ticker.exchangeTime,
    snapshot.ticker.receivedAt,
    snapshot.book.receivedAt,
    trade.timestamp,
    trade.trade.exchangeTime,
    trade.trade.receivedAt,
  ];
  if (snapshot.book.exchangeTime !== null) clocks.push(snapshot.book.exchangeTime);
  if (
    clocks.some((at) => at > capturedAt) ||
    trade.trade.exchangeTime > trade.timestamp ||
    trade.trade.receivedAt > trade.timestamp
  )
    fail();
  const sourceAt = Math.min(...clocks);
  const validUntil = sourceAt + age + 1;
  if (capturedAt >= validUntil) throw Error('PAPER_ADMISSION_EXPIRED');
  preparePaperFrame({
    now: capturedAt,
    model,
    record: snapshot.record,
    book: snapshot.book,
    trade: trade.trade,
  });
  return {
    snapshot: {
      id: snapshotRef.id,
      hash: snapshotRef.hash,
      revision: snapshotRef.revision,
      publication: snapshot,
    },
    trade: {
      id: tradeRef.id,
      hash: tradeRef.hash,
      revision: tradeRef.revision,
      publication: trade,
    },
    latestTickerAt,
    sourceAt,
    referencePrice: snapshot.ticker.last.value,
    validUntil,
  };
}

function decodePreparationLoss(
  wire: z.infer<typeof preparationLoss>,
  captured: ReturnType<typeof decodeBasis>,
  market: ReturnType<typeof decodePreparationMarket>,
  capturedAt: number,
  age: number,
) {
  const { basis, certificate } = captured;
  const { reference, ...previous } = certificate.loss;
  const input = z
    .object({
      capturedAt: timestampSchema,
      maxEvidenceAgeMs: z.literal(age),
      previous: z.unknown(),
      points: z.array(z.unknown()).max(128),
      current: z.object({ id: uuid, sourceHash: digest, sourceAt: timestampSchema }),
      coverage: z.object({ id: uuid, sourceHash: digest }),
    })
    .parse(wire.input);
  const bookHash = basis.book.stateHash;
  const sourceHash = hash(
    canonical({
      bookHash,
      snapshotHash: market.snapshot.hash,
      tradeHash: market.trade.hash,
      checkpointHash: reference.hash,
    }),
  );
  if (
    canonical(reference) !== canonical(wire.predecessor) ||
    canonical(previous) !== canonical(input.previous) ||
    !previous.complete ||
    input.capturedAt !== capturedAt ||
    input.current.id !== market.snapshot.id ||
    input.current.sourceHash !== bookHash ||
    input.current.sourceAt !== market.sourceAt ||
    input.coverage.id !== market.snapshot.id ||
    input.coverage.sourceHash !== sourceHash
  )
    fail();

  const loss = projectPaperCurrentLoss(wire.input, capturedAt);
  const { positionQuantity, market: originalMarket } = certificate.snapshot;
  const change = decimalSubtract(
    parseDecimal(market.referencePrice),
    parseDecimal(originalMarket.referencePrice),
  );
  const equity = decimalAdd(
    parseDecimal(previous.actualEquity),
    decimalMultiply(parseDecimal(positionQuantity), parseDecimal(change)),
  );
  if (
    canonical(loss) !== canonical(wire.projection) ||
    !loss.complete ||
    loss.asOf !== capturedAt ||
    loss.coveredThrough !== capturedAt ||
    loss.actualEquity !== equity ||
    loss.flowHistoryHash !== previous.flowHistoryHash ||
    loss.realizedHistoryHash !== previous.realizedHistoryHash ||
    loss.validUntil > market.validUntil ||
    loss.validUntil > basis.reservationExpiresAt
  )
    fail();
  return loss;
}

function decodePrerequisites(
  raw: unknown,
  key: string,
  request: PaperCurrentOrderRiskRequest,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = prerequisitesSchema.parse(raw);
  if (packet.kind === 'MISSING') {
    if (packet.key !== key) fail();
    return null;
  }
  const { order, book, reservation, rule, capturedAt } = packet;
  const captured = decodeBasis(packet.basis, key, request, now);
  const { basis, certificate } = captured;
  const { receipt, target } = basis;
  const { profile, externalAccountId } = request.source.admission.binding;
  if (
    capturedAt > now ||
    capturedAt < basis.appliedAt ||
    order.orderId !== target.orderId ||
    order.intentId !== target.intentId ||
    order.commandHash !== target.commandHash ||
    book.id !== receipt.bookId ||
    book.revision !== receipt.revision ||
    book.stateHash !== basis.book.stateHash ||
    reservation.id !== receipt.reservationId ||
    reservation.decisionId !== receipt.decisionId ||
    reservation.expiresAt !== basis.reservationExpiresAt ||
    !sameMarketScope(rule.scope, profile) ||
    rule.instrumentId !== target.command.instrumentId ||
    rule.version !== target.command.ruleVersion ||
    rule.effectiveAt > capturedAt
  )
    fail();
  const [platform, user] = packet.policies;
  if (
    platform.scope.kind !== 'PLATFORM' ||
    platform.mode !== 'PAPER' ||
    user.scope.kind !== 'USER' ||
    user.mode !== 'PAPER' ||
    user.scope.tenantId !== target.owner.tenantId
  )
    fail();
  const effective = intersectRiskLimits(platform.limits, user.limits);
  const runtime = decodePaperRuntimeSource(packet.runtime, target.owner, now);
  const { permissionEpoch, userSessionEpoch } = request.source.authorization;
  if (
    runtime.asOf > capturedAt ||
    runtime.current.permissionEpoch !== permissionEpoch ||
    runtime.current.userSessionEpoch !== userSessionEpoch ||
    runtime.current.externalAccountId !== externalAccountId ||
    canonical(runtime.configuration) !== canonical(certificate.runtime.configuration) ||
    !sameMarketScope(runtime.configuration.configuration.source, profile) ||
    effective.valuationAsset !== runtime.configuration.configuration.valuationAsset
  )
    fail();
  if (runtime.blockedBy.length > 0) throw Error('PAPER_ADMISSION_LIMIT');

  const { model } = runtime.configuration.configuration;
  const age = Math.min(effective.maxEvidenceAgeMs, model.maxEvidenceAgeMs);
  const market = decodePreparationMarket(
    packet.market,
    target,
    rule,
    model,
    effective.valuationAsset,
    capturedAt,
    age,
  );
  const loss = decodePreparationLoss(packet.loss, captured, market, capturedAt, age);
  const originalBudget = z
    .object({ notional: positiveDecimalSchema })
    .parse(packet.basis.evidence.budgetProof);
  const inventory = packet.inventory;
  const expectedCash = certificate.inventory.accounts.map(({ accountId, state }) => {
    const bookState = accountId === target.owner.accountId ? basis.book.state : state;
    const balance = bookState.balances.find(({ asset }) => asset === effective.valuationAsset);
    return { accountId, available: balance?.available };
  });
  if (
    canonical(inventory.accounts) !== canonical(expectedCash) ||
    inventory.notional !== originalBudget.notional ||
    canonical(packet.capability) !== canonical(certificate.capabilities)
  )
    fail();
  const validUntil = Math.min(
    basis.originalValidUntil,
    reservation.expiresAt,
    rule.expiresAt,
    runtime.validUntil,
    market.validUntil,
    loss.validUntil,
    ...packet.capability.features.map((feature) => feature.expiresAt),
    ...paperRuntimeDependencies.map((name) => runtime.health[name].asOf + age + 1),
  );
  if (Date.now() >= validUntil) throw Error('PAPER_ADMISSION_EXPIRED');
  const facts = immutable({
    kind: 'PAPER_POSTEXECUTION_PREPARATION_PREREQUISITES' as const,
    capturedAt,
    validUntil,
    basis,
    order,
    book,
    reservation,
    rule,
    policies: { platform, user, effective },
    runtime,
    market,
    loss,
    inventory,
    capability: packet.capability,
  });
  return { facts, certificate, originalIntentId: request.source.admission.intentId };
}

// Internal composition input. The server port verifies it inside the SQL transaction.
export type PaperPostexecutionPreparationFacts = NonNullable<
  ReturnType<typeof decodePrerequisites>
>;

function decodePreparationCheck(
  raw: unknown,
  key: string,
  request: PaperCurrentOrderRiskRequest,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = preparationCheck.parse(raw);
  if ('kind' in packet) {
    if (packet.key !== key) fail();
    return null;
  }
  const decoded = decodePrerequisites(packet.facts, key, request, now);
  if (!decoded) fail();
  const { facts } = decoded;
  const { receipt } = facts.basis;
  const { proof } = packet;
  if (
    proof.capturedAt !== facts.capturedAt ||
    proof.validUntil > facts.validUntil ||
    proof.orderId !== receipt.orderId ||
    proof.intentId !== receipt.intentId ||
    proof.reservationId !== receipt.reservationId ||
    proof.decisionId !== receipt.decisionId ||
    proof.commandHash !== facts.order.commandHash ||
    canonical(proof.book) !== canonical(facts.book) ||
    canonical(proof.debit) !== canonical(receipt.debits[0]) ||
    proof.notional !== facts.inventory.notional ||
    proof.snapshotHash !== facts.market.snapshot.hash ||
    proof.tradeHash !== facts.market.trade.hash ||
    proof.lossHash !== facts.loss.hash ||
    proof.policiesHash !== hash(canonical([facts.policies.platform, facts.policies.user])) ||
    proof.runtimeHash !== facts.runtime.reference.hash
  )
    fail();
  if (now >= proof.validUntil) throw Error('PAPER_ADMISSION_EXPIRED');
  const result = evaluatePaperPreparationFacts(decoded, now);
  return {
    facts,
    certificate: decoded.certificate,
    eligibility: immutable({
      ...result,
      validUntil: Math.min(result.validUntil, proof.validUntil),
    }),
  };
}

function decodePreparedAttempt(
  raw: unknown,
  key: string,
  preparationKey: string,
  request: PaperCurrentOrderRiskRequest,
  read: boolean,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = preparedReply.parse(raw);
  if (packet.key !== preparationKey) fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  const state = z.object({ request: z.unknown() }).parse(packet.attempt);
  const attempt = preparePaperExecutionAttempt(state.request);
  const { admission, preparedAt } = attempt.request;
  const { proof } = packet;
  const { orderId, intentId, commandHash } = request.target;
  if (
    canonical(attempt) !== canonical(packet.attempt) ||
    orderId !== admission.orderId ||
    orderId !== proof.orderId ||
    intentId !== admission.intentId ||
    intentId !== proof.intentId ||
    commandHash !== admission.commandHash ||
    commandHash !== proof.commandHash ||
    canonical(admission.binding) !== canonical(request.source.admission.binding) ||
    admission.reservationId !== proof.reservationId ||
    admission.decisionId !== proof.decisionId ||
    proof.capturedAt > preparedAt ||
    preparedAt > now ||
    preparedAt >= proof.validUntil ||
    proof.validUntil > admission.expiresAt
  )
    fail();
  if (packet.kind === 'REPLAYED') return { attempt, freshUntil: null };
  if (read) fail();
  const check = decodePreparationCheck({ facts: packet.facts, proof }, key, request, now);
  if (!check) fail();
  const { basis } = check.facts;
  if (
    admission.dbInstrumentId !== basis.target.dbInstrumentId ||
    admission.dbRuleId !== basis.target.dbRuleId ||
    admission.admissionSequence !== check.certificate.revision ||
    admission.admittedAt !== basis.appliedAt ||
    admission.expiresAt !== basis.reservationExpiresAt
  )
    fail();
  return { attempt, freshUntil: check.eligibility.validUntil };
}

function preparationError(error: unknown): never {
  if (error instanceof Error) {
    if (['PAPER_ADMISSION_EXPIRED', 'PAPER_ADMISSION_LIMIT'].includes(error.message)) throw error;
    if (
      [
        'PAPER_RUNTIME_STALE',
        'PAPER_CURRENT_LOSS_EXPIRED',
        'PAPER_POSTEXECUTION_PREPARATION_EXPIRED',
      ].includes(error.message)
    )
      throw Error('PAPER_ADMISSION_EXPIRED', { cause: error });
    if (/^PAPER_POSTEXECUTION_PREPARATION_(LIMIT|RISK_[A-Z_]+)$/u.test(error.message))
      throw Error('PAPER_ADMISSION_LIMIT', { cause: error });
  }
  fail();
}

function decodeStartedAttempt(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  selection: StartSelection,
  read: boolean,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = startReply.parse(raw);
  if (packet.key !== selection.startKey) fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  const prepared = preparedReply.parse(packet.prepared);
  if (prepared.kind !== 'REPLAYED') fail();
  const original = decodePreparedAttempt(
    prepared,
    selection.key,
    selection.preparationKey,
    request,
    true,
    now,
  );
  if (!original) fail();
  const { attempt } = original;
  const { preparedAt, admission } = attempt.request;
  const { proof } = packet;
  const event = z.object({ lastEvent: startEvent }).parse(packet.state).lastEvent;
  const expiry = Math.min(prepared.proof.validUntil, proof.validUntil, admission.expiresAt);
  if (
    proof.capturedAt < preparedAt ||
    proof.capturedAt > event.at ||
    event.at > now ||
    event.at >= expiry ||
    proof.validUntil > admission.expiresAt ||
    proof.orderId !== admission.orderId ||
    proof.intentId !== admission.intentId ||
    proof.commandHash !== admission.commandHash ||
    proof.reservationId !== admission.reservationId ||
    proof.decisionId !== admission.decisionId ||
    proof.notional !== prepared.proof.notional ||
    canonical(proof.book) !== canonical(prepared.proof.book) ||
    canonical(proof.debit) !== canonical(prepared.proof.debit)
  )
    fail();
  const next = reducePaperExecutionAttempt({ state: attempt, event }).state;
  if (canonical(next) !== canonical(packet.state)) fail();
  if (packet.kind === 'STARTED') {
    if (read) fail();
    const checked = decodePreparationCheck(
      { facts: packet.facts, proof },
      selection.key,
      request,
      now,
    );
    if (!checked) fail();
    if (Date.now() >= Math.min(expiry, checked.eligibility.validUntil))
      throw Error('PAPER_ADMISSION_EXPIRED');
  }
  return next;
}

function decodeStoppedAttempt(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  selection: Pick<StopRequest, 'key' | 'preparationKey' | 'stopKey' | 'reason'>,
  read: boolean,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = stopReply.parse(raw);
  if (packet.key !== selection.stopKey) fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  if (read && packet.kind !== 'REPLAYED') fail();
  const prepared = preparedReply.parse(packet.prepared);
  if (prepared.kind !== 'REPLAYED') fail();
  const original = decodePreparedAttempt(
    prepared,
    selection.key,
    selection.preparationKey,
    request,
    true,
    now,
  );
  if (!original) fail();
  const event = z.object({ lastEvent: stopEvent }).parse(packet.state).lastEvent;
  if (event.at > now || event.reason !== selection.reason) fail();
  const next = reducePaperExecutionAttempt({ state: original.attempt, event }).state;
  if (canonical(next) !== canonical(packet.state)) fail();
  return next;
}

function decodeUnknownAttempt(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  selection: Pick<UnknownRequest, 'key' | 'preparationKey' | 'startKey' | 'unknownKey'>,
  read: boolean,
  now: number,
) {
  validatePaperCurrentRiskJson(raw);
  const packet = unknownReply.parse(raw);
  if (packet.key !== selection.unknownKey) fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  if (read && packet.kind !== 'REPLAYED') fail();
  const started = decodeStartedAttempt(packet.started, request, selection, true, now);
  if (started?.phase !== 'STARTED') fail();
  const event = z.object({ lastEvent: unknownEvent }).parse(packet.state).lastEvent;
  if (event.at > now) fail();
  const next = reducePaperExecutionAttempt({ state: started, event }).state;
  if (canonical(next) !== canonical(packet.state)) fail();
  return next;
}

function decodeStartRequestEvidence(
  packet: z.infer<typeof startRequestWriteReply>,
  request: PaperCurrentOrderRiskRequest,
  selection: StartSelection,
  now: number,
) {
  if (packet.key !== selection.startKey) fail();
  const prepared = preparedReply.parse(packet.prepared);
  if (prepared.kind !== 'REPLAYED') fail();
  const original = decodePreparedAttempt(
    prepared,
    selection.key,
    selection.preparationKey,
    request,
    true,
    now,
  );
  if (!original) fail();
  const { attempt } = original;
  if (
    packet.requestedAt < attempt.request.preparedAt ||
    packet.requestedAt > now ||
    packet.requestedAt >= Math.min(prepared.proof.validUntil, attempt.request.admission.expiresAt)
  )
    fail();
  return immutable({ startKey: packet.key, requestedAt: packet.requestedAt, prepared: attempt });
}

function decodeStartRequestRead(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  selection: StartSelection,
  now: number,
) {
  const packet = startRequestReadReply.parse(raw);
  if (packet.key !== selection.startKey) fail();
  if (packet.kind === 'MISSING') return null;
  const evidence = decodeStartRequestEvidence(packet, request, selection, now);
  const start = startReply.parse(packet.start);
  if (start.kind === 'REPLAYED' && canonical(start.prepared) !== canonical(packet.prepared)) fail();
  const started = decodeStartedAttempt(start, request, selection, true, now);
  if (started && (started.startedAt === null || started.startedAt < evidence.requestedAt)) fail();
  return immutable({ ...evidence, started });
}

function decodeStartAmbiguity(
  raw: unknown,
  request: PaperCurrentOrderRiskRequest,
  selection: StartSelection & { unknownKey: string },
  read: boolean,
  now: number,
) {
  const packet = ambiguityReply.parse(raw);
  if (packet.key !== selection.unknownKey) fail();
  if (packet.kind === 'MISSING') {
    if (!read) fail();
    return null;
  }
  if (read && packet.kind !== 'REPLAYED') fail();
  const evidence = decodeStartRequestRead(packet.request, request, selection, now);
  if (!evidence || evidence.started !== null) fail();
  const event = z.object({ lastEvent: ambiguousStartEvent }).parse(packet.state).lastEvent;
  if (event.at < evidence.requestedAt || event.at > now) fail();
  const next = reducePaperExecutionAttempt({ state: evidence.prepared, event }).state;
  if (canonical(next) !== canonical(packet.state)) fail();
  return next;
}

/** Private server port. The receipt carries no execution authority. */
export async function createPostgresPaperPostexecutionReservation(options: unknown) {
  const database = await openPaperAdmissionDatabase(options);
  async function operate(raw: Request, io: PaperFundingIo, read: boolean) {
    const { request, key: operationKey } = lookup(raw);
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const rows = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [
          canonical({
            kind: read ? 'PAPER_POSTEXECUTION_READ' : 'PAPER_POSTEXECUTION_RESERVE',
            key: operationKey,
            source: request.source,
            target: request.target,
          }),
        ],
      );
      try {
        if (rows.rows.length !== 1) fail();
        const packet = replySchema.parse(rows.rows[0]!.result);
        if (packet.kind === 'MISSING') {
          if (!read || packet.key !== operationKey) fail();
          return null;
        }
        const { receipt } = packet;
        requireReceipt(receipt, operationKey, request);
        if (packet.kind === 'WRITTEN') {
          if (read) fail();
          const verified = verifyCommitment(packet, request, Date.now());
          if (Date.now() >= verified.originalValidUntil) fail();
        }
        return immutable(receipt);
      } catch {
        fail();
      }
    });
  }

  async function preparation<T extends { readonly validUntil: number }>(
    raw: Request,
    io: PaperFundingIo,
    kind: 'PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' | 'PAPER_POSTEXECUTION_PREPARATION_CHECK',
    resolve: (
      packet: unknown,
      key: string,
      request: PaperCurrentOrderRiskRequest,
      now: number,
    ) => T | null,
  ) {
    const { request, key } = lookup(raw);
    const result = await database.transaction(
      request.source.admission.binding.tenantId,
      io,
      async (sql) => {
        const rows = await sql.query<{ result: unknown }>(
          'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result',
          [
            canonical({
              kind,
              key,
              source: request.source,
              target: request.target,
            }),
          ],
        );
        try {
          if (rows.rows.length !== 1) fail();
          return resolve(rows.rows[0]!.result, key, request, Date.now());
        } catch (error) {
          preparationError(error);
        }
      },
    );
    if (result && Date.now() >= result.validUntil) throw Error('PAPER_ADMISSION_EXPIRED');
    return result;
  }

  async function journal(raw: PreparationRequest, io: PaperFundingIo, read: boolean) {
    try {
      validatePaperCurrentRiskJson(raw);
    } catch {
      throw Error('PAPER_ADMISSION_INPUT');
    }
    const parsed = journalRequestSchema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { preparationKey, ...selection } = parsed.data;
    const { request, key } = lookup(selection);
    const result = await database.transaction(
      request.source.admission.binding.tenantId,
      io,
      async (sql) => {
        const rows = await sql.query<{ result: unknown }>(
          read
            ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
            : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
          [
            canonical({
              kind: read ? 'PAPER_POSTEXECUTION_PREPARED_READ' : 'PAPER_POSTEXECUTION_PREPARE',
              key,
              preparationKey,
              source: request.source,
              target: request.target,
            }),
          ],
        );
        try {
          if (rows.rows.length !== 1) fail();
          return decodePreparedAttempt(
            rows.rows[0]!.result,
            key,
            preparationKey,
            request,
            read,
            Date.now(),
          );
        } catch (error) {
          preparationError(error);
        }
      },
    );
    if (result?.freshUntil != null && Date.now() >= result.freshUntil)
      throw Error('PAPER_ADMISSION_EXPIRED');
    return result?.attempt ?? null;
  }

  async function startJournal(raw: StartRequest, io: PaperFundingIo, read: boolean) {
    try {
      validatePaperCurrentRiskJson(raw);
    } catch {
      throw Error('PAPER_ADMISSION_INPUT');
    }
    const parsed = startRequestSchema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { startKey, preparationKey, ...selector } = parsed.data;
    const { key, request } = lookup(selector);
    const selection = { key, preparationKey, startKey };
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const rows = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [
          canonical({
            kind: read ? 'PAPER_POSTEXECUTION_STARTED_READ' : 'PAPER_POSTEXECUTION_START',
            ...selection,
            source: request.source,
            target: request.target,
          }),
        ],
      );
      try {
        if (rows.rows.length !== 1) fail();
        return decodeStartedAttempt(rows.rows[0]!.result, request, selection, read, Date.now());
      } catch (error) {
        preparationError(error);
      }
    });
  }

  async function stopJournal(raw: StopRequest, io: PaperFundingIo, read: boolean) {
    try {
      validatePaperCurrentRiskJson(raw);
    } catch {
      throw Error('PAPER_ADMISSION_INPUT');
    }
    const parsed = stopRequestSchema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { stopKey, reason, preparationKey, ...selector } = parsed.data;
    const { key, request } = lookup(selector);
    const selection = { key, preparationKey, stopKey, reason };
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const rows = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [
          canonical({
            kind: read ? 'PAPER_POSTEXECUTION_NOT_SENT_READ' : 'PAPER_POSTEXECUTION_NOT_SENT',
            ...selection,
            source: request.source,
            target: request.target,
          }),
        ],
      );
      try {
        if (rows.rows.length !== 1) fail();
        return decodeStoppedAttempt(rows.rows[0]!.result, request, selection, read, Date.now());
      } catch {
        fail();
      }
    });
  }

  async function unknownJournal(raw: UnknownRequest, io: PaperFundingIo, read: boolean) {
    try {
      validatePaperCurrentRiskJson(raw);
    } catch {
      throw Error('PAPER_ADMISSION_INPUT');
    }
    const parsed = unknownRequestSchema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { preparationKey, startKey, unknownKey, ...selector } = parsed.data;
    const { key, request } = lookup(selector);
    const selection = { key, preparationKey, startKey, unknownKey };
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const rows = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [
          canonical({
            kind: read ? 'PAPER_POSTEXECUTION_UNKNOWN_READ' : 'PAPER_POSTEXECUTION_UNKNOWN',
            ...selection,
            source: request.source,
            target: request.target,
          }),
        ],
      );
      try {
        if (rows.rows.length !== 1) fail();
        return decodeUnknownAttempt(rows.rows[0]!.result, request, selection, read, Date.now());
      } catch {
        fail();
      }
    });
  }

  async function recoveryJournal<Selector extends z.infer<typeof startRequestSchema>, Result>(
    raw: unknown,
    io: PaperFundingIo,
    schema: z.ZodType<Selector>,
    kind: RecoveryRpc,
    decode: (
      packet: unknown,
      request: PaperCurrentOrderRiskRequest,
      selection: Omit<Selector, 'source' | 'target'>,
      now: number,
    ) => Result,
  ) {
    try {
      validatePaperCurrentRiskJson(raw);
    } catch {
      throw Error('PAPER_ADMISSION_INPUT');
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { source, target, ...selection } = parsed.data;
    const { request } = lookup({ key: selection.key, source, target });
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const rows = await sql.query<{ result: unknown }>(
        kind.endsWith('_READ')
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [canonical({ kind, ...selection, source: request.source, target: request.target })],
      );
      try {
        if (rows.rows.length !== 1) fail();
        const packet = rows.rows[0]!.result;
        validatePaperCurrentRiskJson(packet);
        return decode(packet, request, selection, Date.now());
      } catch {
        fail();
      }
    });
  }

  async function terminalRelease(
    raw: Request & { readonly releaseKey: string },
    io: PaperFundingIo,
    read: boolean,
  ) {
    const parsed = releaseRequestSchema.safeParse(raw);
    if (!parsed.success) throw Error('PAPER_ADMISSION_INPUT');
    const { releaseKey, ...selector } = parsed.data;
    const { key, request } = lookup(selector);
    return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
      const { rows } = await sql.query<{ result: unknown }>(
        read
          ? 'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result'
          : 'SELECT ctp_paper.evaluate_and_reserve($1::jsonb) AS result',
        [
          canonical({
            kind: 'PAPER_SUCCESSOR_EXECUTION_RELEASE',
            key,
            releaseKey,
            source: request.source,
            target: request.target,
          }),
        ],
      );
      try {
        if (rows.length !== 1) fail();
        validatePaperCurrentRiskJson(rows[0]!.result);
        return decodeTerminalRelease(rows[0]!.result, request, key, releaseKey, read);
      } catch {
        fail();
      }
    });
  }

  return Object.freeze({
    async reserve(request: Request, io: PaperFundingIo): Promise<Readonly<Receipt>> {
      return (await operate(request, io, false)) ?? fail();
    },
    read(request: Request, io: PaperFundingIo) {
      return operate(request, io, true);
    },
    async releaseUnexecutedSuccessor(
      raw: Request & { readonly releaseKey: string },
      io: PaperFundingIo,
    ) {
      return (await terminalRelease(raw, io, false)) ?? fail();
    },
    readSuccessorRelease(raw: Request & { readonly releaseKey: string }, io: PaperFundingIo) {
      return terminalRelease(raw, io, true);
    },
    /** Historical preparation input only. Current eligibility is checked separately. */
    async readPreparationBasis(raw: Request, io: PaperFundingIo) {
      const { request, key } = lookup(raw);
      return database.transaction(request.source.admission.binding.tenantId, io, async (sql) => {
        const rows = await sql.query<{ result: unknown }>(
          'SELECT ctp_paper.reconcile_admission($1::jsonb) AS result',
          [
            canonical({
              kind: 'PAPER_POSTEXECUTION_BASIS_READ',
              key,
              source: request.source,
              target: request.target,
            }),
          ],
        );
        try {
          if (rows.rows.length !== 1) fail();
          const packet = basisSchema.parse(rows.rows[0]!.result);
          if (packet.kind === 'MISSING') {
            if (packet.key !== key) fail();
            return null;
          }
          return decodeBasis(packet, key, request, Date.now()).basis;
        } catch {
          fail();
        }
      });
    },
    /** Private preflight for fresh Risk. PREPARED persistence is separate. */
    readPreparationPrerequisites(raw: Request, io: PaperFundingIo) {
      return preparation(
        raw,
        io,
        'PAPER_POSTEXECUTION_PREPARATION_FACTS_READ',
        (packet, key, request, now) =>
          decodePrerequisites(packet, key, request, now)?.facts ?? null,
      );
    },
    /** Rechecks the existing debit and current Risk without creating PREPARED. */
    checkPreparationRisk(raw: Request, io: PaperFundingIo) {
      return preparation(
        raw,
        io,
        'PAPER_POSTEXECUTION_PREPARATION_CHECK',
        (packet, key, request, now) =>
          decodePreparationCheck(packet, key, request, now)?.eligibility ?? null,
      );
    },
    async prepareReservedSuccessor(raw: PreparationRequest, io: PaperFundingIo) {
      return (await journal(raw, io, false)) ?? fail();
    },
    readReservedSuccessorPreparation(raw: PreparationRequest, io: PaperFundingIo) {
      return journal(raw, io, true);
    },
    /** Journals the successor's server clock. The recorded state conveys no permit. */
    async startReservedSuccessor(raw: StartRequest, io: PaperFundingIo) {
      return (await startJournal(raw, io, false)) ?? fail();
    },
    readReservedSuccessorStart(raw: StartRequest, io: PaperFundingIo) {
      return startJournal(raw, io, true);
    },
    /** Commits the exact request before a separate START operation. */
    recordReservedSuccessorStartRequest(raw: StartRequest, io: PaperFundingIo) {
      return recoveryJournal(
        raw,
        io,
        startRequestSchema,
        'PAPER_POSTEXECUTION_START_REQUEST',
        (packet, request, selection, now) =>
          decodeStartRequestEvidence(startRequestWriteReply.parse(packet), request, selection, now),
      );
    },
    /** Pairs the request with its durable START in one reconciliation read. */
    readReservedSuccessorStartRequest(raw: StartRequest, io: PaperFundingIo) {
      return recoveryJournal(
        raw,
        io,
        startRequestSchema,
        'PAPER_POSTEXECUTION_START_REQUEST_READ',
        decodeStartRequestRead,
      );
    },
    /** Records an exclusive stop for the prepared successor and retains its collateral. */
    async stopReservedSuccessorBeforeStart(raw: StopRequest, io: PaperFundingIo) {
      return (await stopJournal(raw, io, false)) ?? fail();
    },
    readReservedSuccessorStop(raw: StopRequest, io: PaperFundingIo) {
      return stopJournal(raw, io, true);
    },
    /** Records AFTER_START UNKNOWN and retains the full collateral in the same transaction. */
    async markReservedSuccessorUnknownAfterStart(raw: UnknownRequest, io: PaperFundingIo) {
      return (await unknownJournal(raw, io, false)) ?? fail();
    },
    readReservedSuccessorUnknown(raw: UnknownRequest, io: PaperFundingIo) {
      return unknownJournal(raw, io, true);
    },
    /** Fences an ambiguous missing START while retaining the entire reservation. */
    async markReservedSuccessorUnknownWithoutStart(raw: UnknownRequest, io: PaperFundingIo) {
      return (
        (await recoveryJournal(
          raw,
          io,
          unknownRequestSchema,
          'PAPER_POSTEXECUTION_START_AMBIGUITY',
          (packet, request, selection, now) =>
            decodeStartAmbiguity(packet, request, selection, false, now),
        )) ?? fail()
      );
    },
    readReservedSuccessorUnknownWithoutStart(raw: UnknownRequest, io: PaperFundingIo) {
      return recoveryJournal(
        raw,
        io,
        unknownRequestSchema,
        'PAPER_POSTEXECUTION_START_AMBIGUITY_READ',
        (packet, request, selection, now) =>
          decodeStartAmbiguity(packet, request, selection, true, now),
      );
    },
    close: database.close,
  });
}
