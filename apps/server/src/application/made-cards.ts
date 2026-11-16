import type { BoardEvent, CardId, MadeCardView, ScheduleView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import type { CardSpec } from './ports.js';

/** How many cards a schedule, webhook or the issue sync lists: enough for a few weeks of a daily schedule. */
const SHOWN = 30;

/**
 * The cards a schedule, webhook or the issue sync made, newest first: when each was made (its first event), where
 * it is now, and whether a failed task holds it. A deleted card shows nowhere, so not here either.
 */
export function madeCards(cards: readonly Card[], history: (id: CardId) => readonly BoardEvent[]): MadeCardView[] {
  return cards
    .filter((card) => card.away?.kind !== 'deleted')
    .map((card) => ({
      cardId: card.id,
      title: card.title,
      at: history(card.id)[0]?.at ?? '',
      column: card.column,
      failed: card.column === 'needs_review' && card.tasks.some((t) => t.status === 'failed'),
    }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, SHOWN);
}

/** What a schedule's or webhook's cards get, as the board lists it. */
export function specView(
  card: CardSpec,
): Pick<ScheduleView, 'title' | 'goal' | 'work' | 'project' | 'template' | 'agent'> {
  return {
    title: card.title,
    goal: card.goal,
    work: card.work.kind,
    ...(card.project === undefined ? {} : { project: card.project }),
    ...(card.template === undefined ? {} : { template: card.template }),
    ...(card.agent === undefined ? {} : { agent: card.agent }),
  };
}
