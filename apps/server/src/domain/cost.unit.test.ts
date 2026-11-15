import { describe, expect, it } from 'vitest';
import type { SessionLineSummary } from '@agent-board/events';
import { DomainError } from './card.js';
import { cardSpendUsd, costLimitOf, raiseCostLimit, requireCostRoom, usd, withinCostLimit } from './cost.js';
import { context, reviewCard } from './fixtures.test.js';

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

describe('costLimitOf', () => {
  it('is the card’s own limit once raised, else the server’s default', () => {
    expect(costLimitOf({}, 5)).toBe(5);
    expect(costLimitOf({ costLimitUsd: 9 }, 5)).toBe(9);
  });
});

describe('raiseCostLimit', () => {
  it('gives the card its own, higher limit and records by how much', () => {
    const change = raiseCostLimit(reviewCard(), 9, 5, context());

    expect(change.card.costLimitUsd).toBe(9);
    expect(change.events).toEqual([
      {
        id: 'id-1',
        type: 'card.cost_limit_raised',
        at: '2026-11-13T10:00:00.000Z',
        cardId: change.card.id,
        actor: { kind: 'user' },
        fromUsd: 5,
        toUsd: 9,
      },
    ]);
  });

  it('refuses a limit that is not higher, or not a number', () => {
    expect(() => raiseCostLimit(reviewCard(), 5, 5, context())).toThrow(
      "A new cost limit must be more than the card's $5.00",
    );
    expect(() => raiseCostLimit(reviewCard(), Number.NaN, 5, context())).toThrow(DomainError);
    expect(() => raiseCostLimit(reviewCard(), Infinity, 5, context())).toThrow(DomainError);
  });

  it('refuses a Done card, which runs no more sessions', () => {
    const done = { ...reviewCard(), column: 'done' } as const;

    expect(() => raiseCostLimit(done, 9, 5, context())).toThrow('is Done: it runs no more sessions');
  });
});
