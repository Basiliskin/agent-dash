import { describe, expect, it } from 'vitest';
import type { SessionLineSummary } from '@agent-board/events';
import { cardSpendUsd, requireCostRoom, usd, withinCostLimit } from './cost.js';

const result = (costUsd?: number): SessionLineSummary => ({
  kind: 'result',
  text: 'ok',
  ...(costUsd === undefined ? {} : { costUsd }),
});

describe('cardSpendUsd', () => {
  it('adds up every session’s reported cost and ignores other lines', () => {
    expect(cardSpendUsd([result(1.25), { kind: 'init', text: 'hi' }, result(), result(2.5)])).toBe(3.75);
  });
});

describe('withinCostLimit', () => {
  const succeeded = { kind: 'succeeded', resultText: 'done' } as const;

  it('fails work that ends with the card over its limit', () => {
    expect(withinCostLimit(succeeded, 5.01, 5)).toEqual({
      kind: 'failed',
      reason: { kind: 'cost_limit', costUsd: 5.01, limitUsd: 5 },
    });
  });

  it('keeps the outcome at or under the limit, and keeps an earlier failure’s reason', () => {
    expect(withinCostLimit(succeeded, 5, 5)).toBe(succeeded);
    const failed = { kind: 'failed', reason: { kind: 'stopped_by_user' } } as const;
    expect(withinCostLimit(failed, 9, 5)).toBe(failed);
  });
});

describe('requireCostRoom', () => {
  it('refuses another session once the card is over its limit', () => {
    expect(() => {
      requireCostRoom('c1', 5.5, 5);
    }).toThrow('Card c1 has spent $5.50 of its $5.00 cost limit');
    expect(() => {
      requireCostRoom('c1', 5, 5);
    }).not.toThrow();
    expect(usd(0.1)).toBe('$0.10');
  });
});
