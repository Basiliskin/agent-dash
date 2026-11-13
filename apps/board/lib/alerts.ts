import type { CardSummaryView } from '@agent-board/events';

/** Something on the board the user should look at now: a browser notification. */
export interface Alert {
  cardId: string;
  title: string;
  body: string;
}

/**
 * What changed between two refreshes of the board that deserves a notification: a task started looking stuck,
 * or a card arrived in Needs review because a task hit the cost limit, a task failed, or the work waits for
 * review. The first load (`before` undefined) alerts nothing, so opening the board does not replay old news.
 */
export function newAlerts(before: readonly CardSummaryView[] | undefined, after: readonly CardSummaryView[]): Alert[] {
  if (!before) return [];
  const previous = new Map(before.map((card) => [card.id, card]));
  return after.flatMap((card) => {
    const was = previous.get(card.id);
    const alerts: Alert[] = [];
    if (card.flag === 'looks_stuck' && was?.flag !== 'looks_stuck') alerts.push(stuck(card));
    if (card.column === 'needs_review' && was?.column !== 'needs_review') alerts.push(review(card));
    return alerts;
  });
}

function stuck(card: CardSummaryView): Alert {
  return { cardId: card.id, title: 'Looks stuck', body: card.title };
}

function review(card: CardSummaryView): Alert {
  const failed = [...card.chain].reverse().find((step) => step.status === 'failed');
  if (failed?.failure === 'cost_limit') return { cardId: card.id, title: 'Card cost limit reached', body: card.title };
  if (failed) return { cardId: card.id, title: `Task failed: ${failed.agent}`, body: card.title };
  return { cardId: card.id, title: 'Waiting for your review', body: card.title };
}

/** Whether notifications are on: the browser allows them and the user has not switched them off. */
export function notificationsOn(permission: string | undefined, switchedOff: boolean): boolean {
  return permission === 'granted' && !switchedOff;
}
