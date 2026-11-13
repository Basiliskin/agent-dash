import type { CardId, SessionLineSummary } from '@agent-board/events';
import { DomainError, type TaskOutcome } from './card.js';

/** What the card's sessions have cost so far: the sum of every session's reported cost, reruns included. */
export function cardSpendUsd(lines: readonly SessionLineSummary[]): number {
  return lines.reduce((sum, line) => sum + (line.kind === 'result' ? (line.costUsd ?? 0) : 0), 0);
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
      `Card ${cardId} has spent ${usd(spentUsd)} of its ${usd(limitUsd)} cost limit; raise AGENT_BOARD_CARD_COST_LIMIT_USD to go on`,
    );
  }
}

/** A dollar amount as the board shows it: "$5.00". */
export function usd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}
