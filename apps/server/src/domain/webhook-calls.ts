import type { IsoTimestamp } from '@agent-board/events';
import { DomainError, SERVER, type Card, type Change, type EventContext } from './card.js';

/** The most text one call may add to its card's goal. */
export const MAX_WEBHOOK_TEXT = 20_000;

/** The webhook's newest card not deleted, while it is not Done: a call then makes no new card. */
export function openWebhookCard(name: string, cards: readonly Card[]): Card | undefined {
  const last = cards.filter((card) => card.webhook?.name === name && card.away?.kind !== 'deleted').at(-1);
  return last?.column === 'done' ? undefined : last;
}

/** Records on the open card that a call came while it was not Done. The card itself does not change. */
export function skipWebhookCall(card: Card, calledAt: IsoTimestamp, ctx: EventContext): Change {
  const webhook = card.webhook;
  if (!webhook) throw new Error(`Card ${card.id} was not made by a webhook`);
  return {
    card,
    events: [
      {
        id: ctx.nextId(),
        type: 'card.webhook_skipped',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        webhook: webhook.name,
        calledAt,
      },
    ],
  };
}

/** The webhook file's goal, then the text the caller sent, if any. */
export function webhookGoal(goal: string, text: string): string {
  if (text.length > MAX_WEBHOOK_TEXT) {
    throw new DomainError(`A webhook call may send at most ${String(MAX_WEBHOOK_TEXT)} characters`);
  }
  return text.trim() === '' ? goal : `${goal}\n\nThe caller sent:\n\n${text.trim()}`;
}

/** Compares a sent secret with the expected one in time that depends only on their lengths, not where they differ. */
export function sameSecret(expected: string, sent: string): boolean {
  let difference = expected.length ^ sent.length;
  for (let i = 0; i < expected.length; i += 1) {
    difference |= expected.charCodeAt(i) ^ sent.charCodeAt(i % Math.max(sent.length, 1));
  }
  return difference === 0;
}
