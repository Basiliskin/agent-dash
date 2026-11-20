import type { CardSummaryView, CardTileView, LessonView } from '@agent-board/events';
import { autoHandles } from './auto';

/** Something on the board the user should look at now: a browser notification. */
export interface Alert {
  cardId: string;
  title: string;
  body: string;
  /** Where clicking the notification goes, when not the card. */
  href?: string;
}

/** A card as alerts read it: its summary, and what Auto does with it when the board knows. */
type AlertCard = CardSummaryView & Pick<CardTileView, 'auto'>;

/** The card waits in Needs review for the user, not for Auto's reply. */
function waitsForYou(card: AlertCard | undefined): boolean {
  return card?.column === 'needs_review' && !autoHandles(card);
}

/**
 * What changed between two refreshes of the board that deserves a notification: a task started looking stuck,
 * or a card came to wait on the user in Needs review because a task hit the cost limit, a task failed, or the work
 * waits for review. A card Auto answers waits on no one, so it alerts only once Auto leaves it to the user. The first
 * load (`before` undefined) alerts nothing, so opening the board does not replay old news.
 */
export function newAlerts(before: readonly AlertCard[] | undefined, after: readonly AlertCard[]): Alert[] {
  if (!before) return [];
  const previous = new Map(before.map((card) => [card.id, card]));
  return after.flatMap((card) => {
    const was = previous.get(card.id);
    const alerts: Alert[] = [];
    if (card.flag === 'looks_stuck' && was?.flag !== 'looks_stuck') alerts.push(stuck(card));
    if (waitsForYou(card) && !waitsForYou(was)) alerts.push(review(card));
    return alerts;
  });
}

function stuck(card: CardSummaryView): Alert {
  return { cardId: card.id, title: 'Looks stuck', body: card.title };
}

function review(card: CardSummaryView): Alert {
  const failed = [...card.chain].reverse().find((step) => step.status === 'failed');
  if (failed?.failure === 'cost_limit') return { cardId: card.id, title: 'Card cost limit reached', body: card.title };
  if (failed?.failure === 'task_cost_limit') {
    return { cardId: card.id, title: `Task cost limit reached: ${failed.agent}`, body: card.title };
  }
  if (failed) return { cardId: card.id, title: `Task failed: ${failed.agent}`, body: card.title };
  return { cardId: card.id, title: 'Waiting for your review', body: card.title };
}

/**
 * Lessons whose draft became ready between two refreshes: a proposed change, "no change", or a failed draft.
 * Like `newAlerts`, the first load alerts nothing.
 */
export function newLessonAlerts(before: readonly LessonView[] | undefined, after: readonly LessonView[]): Alert[] {
  if (!before) return [];
  const drafting = new Set(before.filter((l) => l.status === 'drafting').map((l) => l.id));
  const known = new Set(before.map((l) => l.id));
  return after.flatMap((l) => {
    const ready = READY_TITLES[l.status];
    const fresh = drafting.has(l.id) || !known.has(l.id);
    if (ready === undefined || !fresh) return [];
    return [{ cardId: l.cardId, title: `${ready} for ${l.agent}`, body: l.cardTitle, href: '/agents' }];
  });
}

const READY_TITLES: Partial<Record<LessonView['status'], string>> = {
  proposed: 'Lesson ready',
  no_change: 'No lesson',
  draft_failed: 'Lesson draft failed',
};

/** Whether notifications are on: the browser allows them and the user has not switched them off. */
export function notificationsOn(permission: string | undefined, switchedOff: boolean): boolean {
  return permission === 'granted' && !switchedOff;
}

/**
 * Whether a refresh plays the sound: some card came to need the user (it looks stuck, or it waits in Needs review),
 * and the user has not switched the sound off. Unlike a notification, a sound needs no browser permission.
 */
export function playsSound(alerts: readonly Alert[], soundOff: boolean): boolean {
  return alerts.length > 0 && !soundOff;
}
