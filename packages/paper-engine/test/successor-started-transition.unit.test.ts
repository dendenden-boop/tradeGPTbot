import { expect, it } from 'vitest';
import { parseDecimal } from '@ctp/exchange-core';
import { canonical } from '@ctp/portfolio';
import * as publicPaper from '../src/index.js';
import * as transitions from '../src/started-transition.js';
import {
  preparePaperExecutionAttempt,
  reducePaperExecutionAttempt,
} from '../src/execution-attempt.js';
import { successorStartedFixture as fixture } from './successor-started-fixture.js';

const calculate = transitions.calculatePaperSuccessorStartedTransition;

it('calculates a direct successor on the previous terminal book and conserves cash and collateral', () => {
  const { historical, input } = fixture();
  const frozen = canonical(input);
  const result = calculate(input);
  expect(result).toMatchObject({
    kind: 'PAPER_SUCCESSOR_STARTED_TRANSITION_CALCULATION',
    order: { executedQuantity: '0.2', remainingQuantity: '0', status: 'FILLED' },
    reservation: {
      status: 'RELEASED',
      revision: '2',
      debits: [{ spent: '2.01201', remaining: '0' }],
    },
  });
  expect(result.execution.calculation.before).toEqual(input.portfolio);
  expect(result.predecessor).toEqual({
    attemptId: input.predecessor.attempt.request.attemptId,
    startEventId: input.predecessor.attempt.lastEvent.id,
    orderId: historical.order.orderId,
  });
  expect(result.state.positions[0]!.quantity).toBe('0.7');
  expect(result.state.pending).toHaveLength(historical.state.pending.length + 1);
  expect(result.state.pending).toEqual(expect.arrayContaining(historical.state.pending));
  expect(result.state.holds).toEqual([]);
  expect(result.holdChanges[0]?.watermark.released).toBe(true);
  expect(
    result.execution.calculation.fills.every(
      (fill) =>
        !historical.execution.calculation.fills.some((prior) => prior.fillId === fill.fillId),
    ),
  ).toBe(true);
  expect(Object.isFrozen(result)).toBe(true);
  expect(calculate(input)).toEqual(result);
  expect(canonical(input)).toBe(frozen);
  expect(publicPaper).not.toHaveProperty('calculatePaperSuccessorStartedTransition');
  const { predecessor, ...pristineInput } = input;
  expect(predecessor.reservation.orderId).toBe(historical.order.orderId);
  expect(() => transitions.calculatePaperStartedTransition(pristineInput)).toThrow(
    'PAPER_STARTED_EXECUTION_HISTORY',
  );
});

it('retains the correct successor debit on a partial fill', () => {
  const { input } = fixture();
  input.frame.trade.quantity = parseDecimal('0.2');
  const result = calculate(input);
  expect(result).toMatchObject({
    order: { executedQuantity: '0.1', remainingQuantity: '0.1', status: 'PARTIALLY_FILLED' },
    reservation: {
      status: 'ACTIVE',
      revision: '2',
      debits: [{ spent: '1.006005', remaining: '1.05105' }],
    },
  });
  expect(result.state.holds[0]).toMatchObject({
    id: input.portfolio.holds[0]!.id,
    amount: '1.05105',
  });
});

it('retains the book and full hold while the START latency has not elapsed', () => {
  const { input } = fixture();
  input.frame.book.receivedAt--;
  input.frame.trade.receivedAt--;
  input.frame.book.exchangeTime = input.frame.book.receivedAt;
  input.frame.trade.exchangeTime = input.frame.trade.receivedAt;
  const result = calculate(input);
  expect(result.order.status).toBe('OPEN');
  expect(result.reservation).toMatchObject({
    status: 'ACTIVE',
    revision: '1',
    debits: [{ spent: '0', released: '0' }],
  });
  expect(result.execution.calculation.fills).toEqual([]);
  expect(result.holdChanges).toEqual([]);
  expect(result.state).toEqual(input.portfolio);
});

it('uses strictly increasing exchange timestamps for unsequenced snapshots and trades', () => {
  const { input } = fixture(false);
  expect(calculate(input).order.status).toBe('FILLED');
  input.frame.book.exchangeTime = input.predecessor.frame.book.exchangeTime;
  expect(() => calculate(input)).toThrow('PAPER_SUCCESSOR_TRANSITION_LIQUIDITY');
});

it('uses causal admission time when the independent certificate sequences coincide', () => {
  const { input } = fixture();
  const original = input.attempt;
  const prepared = preparePaperExecutionAttempt({
    ...original.request,
    admission: {
      ...original.request.admission,
      admissionSequence: input.predecessor.attempt.request.admission.admissionSequence,
    },
  });
  input.attempt = reducePaperExecutionAttempt({ state: prepared, event: original.lastEvent }).state;
  expect(calculate(input).order.status).toBe('FILLED');
});

it('accepts a newer native book under a repeated adapter snapshot label', () => {
  const { input } = fixture();
  input.frame.book.snapshotVersion = input.predecessor.frame.book.snapshotVersion;
  expect(calculate(input).order.status).toBe('FILLED');
});

it('rejects a historical accessor without reading its value', () => {
  const { input } = fixture();
  let evaluated = false;
  Object.defineProperty(input, 'predecessor', {
    enumerable: true,
    get() {
      evaluated = true;
      return null;
    },
  });
  expect(() => calculate(input)).toThrow('PAPER_STARTED_TRANSITION_INPUT');
  expect(evaluated).toBe(false);
});

type Input = ReturnType<typeof fixture>['input'];
it.each<[string, (x: Input) => void, string]>([
  [
    'unsettled predecessor',
    (x) => {
      x.predecessor.frame.trade.quantity = parseDecimal('0.5');
    },
    'HISTORY',
  ],
  [
    'reused trade identity',
    (x) => {
      x.frame.trade.tradeId = x.predecessor.frame.trade.tradeId;
    },
    'LIQUIDITY',
  ],
  [
    'trade identity scope change',
    (x) => {
      x.frame.trade.identityScope = 'different-scope';
    },
    'LIQUIDITY',
  ],
  [
    'regressing trade clock',
    (x) => {
      x.frame.trade.exchangeTime = x.predecessor.frame.trade.exchangeTime;
    },
    'LIQUIDITY',
  ],
  [
    'republished snapshot',
    (x) => {
      x.frame.book.sourceSequence = x.predecessor.frame.book.sourceSequence;
    },
    'LIQUIDITY',
  ],
  [
    'mixed snapshot ordering',
    (x) => {
      x.frame.book.sourceSequence = null;
    },
    'LIQUIDITY',
  ],
  [
    'nonempty allocation',
    (x) => {
      x.frame.volumeUsed = parseDecimal('0.1');
    },
    'LIQUIDITY',
  ],
  [
    'omitted historical fill',
    (x) => {
      x.portfolio.pending = [];
    },
    'HISTORY',
  ],
  [
    'altered cash',
    (x) => {
      x.portfolio.balances.find((b) => b.asset === 'USDT')!.available = parseDecimal('1');
    },
    'HISTORY',
  ],
  [
    'UNKNOWN hold',
    (x) => {
      x.portfolio.holds[0]!.status = 'UNKNOWN';
    },
    'HISTORY',
  ],
  [
    'outdated hold watermark',
    (x) => {
      x.reservation.watermarks[0]!.timestamp--;
    },
    'HISTORY',
  ],
])('fails closed on %s', (_title, change, code) => {
  const { input } = fixture();
  change(input);
  expect(() => calculate(input)).toThrow(`PAPER_SUCCESSOR_TRANSITION_${code}`);
});
