import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { parseDecimal } from '@ctp/exchange-core';
import type { PortfolioState } from '@ctp/portfolio';
import { calculatePaperStartedTransition } from '../src/started-transition.js';
import {
  preparePaperExecutionAttempt,
  reducePaperExecutionAttempt,
} from '../src/execution-attempt.js';
import { preparePaperFrame } from '../src/model.js';
import { calculatePaperReservationProgress } from '../src/reservation-progress.js';
import { admissionWire, wireHash } from './admission-wire-fixtures.js';
import { startedExecutionFixture } from './started-execution-fixtures.js';

export function successorStartedFixture(sequenced = true) {
  const first = startedExecutionFixture();
  const a = first.attempt.request.admission;
  const { model, record, book, trade } = admissionWire(a.admittedAt).packet.budget;
  function reserve(admission: typeof a, holdId: string, amount: string) {
    const hold: PortfolioState['holds'][number] = {
      id: holdId,
      asset: 'USDT',
      amount: parseDecimal(amount),
      status: 'RESERVED',
      reflected: false,
    };
    return {
      hold,
      reservation: {
        id: admission.reservationId,
        decisionId: admission.decisionId,
        orderId: admission.orderId,
        intentId: admission.intentId,
        revision: '1',
        status: 'ACTIVE',
        debits: [{ asset: hold.asset, amount: hold.amount, holdId }],
        watermarks: [
          {
            holdId,
            timestamp: admission.admittedAt,
            fingerprint: wireHash({ type: 'COMMITMENT', hold }),
            released: false,
            unknown: false,
          },
        ],
      },
    };
  }
  const firstHold = first.portfolio.holds[0]!;
  const predecessor = {
    ...first,
    frame: {
      ...first.frame,
      book: { ...first.frame.book, sourceSequence: sequenced ? '9007199254740995' : null },
      trade: {
        ...first.frame.trade,
        sourceSequence: sequenced ? first.frame.trade.sourceSequence : null,
      },
    },
    original: { now: a.admittedAt, model, record, book, trade },
    reservation: reserve(a, firstHold.id, firstHold.amount).reservation,
  };
  const historical = calculatePaperStartedTransition(predecessor);
  expect(historical.order.status).toBe('FILLED');

  const admittedAt = first.now + 1;
  const startAt = admittedAt + 5;
  const now = startAt + model.latencyMs;
  const command = {
    ...a.command,
    clientOrderId: 'successor-calculation',
    size: { ...a.command.size, value: parseDecimal('0.2') },
  };
  const admission = {
    ...a,
    command,
    admittedAt,
    expiresAt: now + 100,
    admissionSequence: String(BigInt(a.admissionSequence) + 1n),
    orderId: randomUUID(),
    intentId: randomUUID(),
    reservationId: randomUUID(),
    decisionId: randomUUID(),
    commandHash: wireHash({ operation: 'createOrder', command, binding: a.binding }),
  };
  const prepared = preparePaperExecutionAttempt({
    attemptId: randomUUID(),
    preparedAt: admittedAt,
    admission,
  });
  const attempt = reducePaperExecutionAttempt({
    state: prepared,
    event: {
      id: randomUUID(),
      kind: 'START',
      expectedRevision: '1',
      at: startAt,
    },
  }).state;
  const original = {
    now: admittedAt,
    model,
    record,
    book: { ...book, receivedAt: admittedAt, exchangeTime: admittedAt },
    trade: { ...trade, receivedAt: admittedAt, exchangeTime: admittedAt },
  };
  const budget = calculatePaperReservationProgress({
    original: { ...original, order: command },
    fills: [],
  });
  const { hold, reservation } = reserve(admission, randomUUID(), budget.debits[0]!.original);
  const frame = preparePaperFrame({
    now,
    model,
    record,
    book: {
      ...book,
      sourceSequence: sequenced ? '9007199254740996' : null,
      snapshotVersion: 'book-successor',
      receivedAt: now,
      exchangeTime: now,
    },
    trade: {
      ...trade,
      tradeId: 'successor-trade',
      sourceSequence: sequenced ? '9007199254740994' : null,
      receivedAt: now,
      exchangeTime: now,
    },
  });
  return {
    historical,
    input: structuredClone({
      now,
      predecessor,
      attempt,
      frame,
      original,
      reservation,
      portfolio: { ...historical.state, holds: [hold] },
    }),
  };
}
