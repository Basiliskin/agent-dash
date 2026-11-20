import type { CardDetailView } from '@agent-board/events';

type Editable = Pick<CardDetailView, 'column' | 'issue'>;

/**
 * Why a card's title and goal cannot be edited, or undefined when they can: only a queued card (Backlog or Ready)
 * can be, and an issue card follows its issue instead.
 */
export function editRefusal(card: Editable): string | undefined {
  if (card.column !== 'backlog' && card.column !== 'ready') return 'Only a card in Backlog or Ready can be edited';
  if (card.issue) return 'This card follows its GitHub issue: edit the issue instead';
  return undefined;
}

/** The card can be edited, so the board offers Edit. */
export function canEdit(card: Editable): boolean {
  return editRefusal(card) === undefined;
}

/** The draft can be saved: it has a title and a goal, and differs from what the card has. */
export function canSaveEdit(card: Pick<CardDetailView, 'title' | 'goal'>, title: string, goal: string): boolean {
  const next = { title: title.trim(), goal: goal.trim() };
  if (next.title === '' || next.goal === '') return false;
  return next.title !== card.title || next.goal !== card.goal;
}
