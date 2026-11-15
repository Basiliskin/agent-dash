import type { CardId, SessionLineSummary } from '@agent-board/events';
import { DomainError, USER, type Card, type Change, type EventContext, type TaskOutcome } from './card.js';

/** What the card's sessions have cost so far: the sum of every session's reported cost, reruns included. */
export function cardSpendUsd(lines: readonly SessionLineSummary[]): number {
  return lines.reduce((sum, line) => sum + (line.kind === 'result' ? (line.costUsd ?? 0) : 0), 0);
}

/** The most the card's sessions may cost in all: its own limit once the user raised it, else the server's default. */
export function costLimitOf(card: Pick<Card, 'costLimitUsd'>, defaultUsd: number): number {
  return card.costLimitUsd ?? defaultUsd;
}

/**
 * The task's outcome once the card's spend is counted: work that ends with the card over its cost limit fails,
 * so the chain stops there. A task that failed already keeps its own reason.
 */
export function withinCostLimit(outcome: TaskOutcome, spentUsd: number, limitUsd: number): TaskOutcome {
  if (outcome.kind === 'failed' || spentUsd <= limitUsd) return outcome;
  return { kind: 'failed', reason: { kind: 'cost_limit', costUsd: spentUsd, limitUsd } };
}

/** Refuses to run another session on a card that has spent past its limit: it would fail at its end. */
export function requireCostRoom(cardId: CardId, spentUsd: number, limitUsd: number): void {
  if (spentUsd > limitUsd) {
    throw new DomainError(
      `Card ${cardId} has spent ${usd(spentUsd)} of its ${usd(limitUsd)} cost limit; raise the card's limit to go on`,
    );
  }
}

/**
 * The user lets the card spend more: `toUsd` becomes its own limit. Only upwards, and only until the card is Done,
 * since a Done card runs no more sessions.
 */
export function raiseCostLimit(card: Card, toUsd: number, fromUsd: number, ctx: EventContext): Change {
  if (card.column === 'done') throw new DomainError(`Card ${card.id} is Done: it runs no more sessions`);
  if (!Number.isFinite(toUsd) || toUsd <= fromUsd) {
    throw new DomainError(`A new cost limit must be more than the card's ${usd(fromUsd)}`);
  }
  return {
    card: { ...card, costLimitUsd: toUsd },
    events: [
      { id: ctx.nextId(), type: 'card.cost_limit_raised', at: ctx.at, cardId: card.id, actor: USER, fromUsd, toUsd },
    ],
  };
}

/** A dollar amount as the board shows it: "$5.00". */
export function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
