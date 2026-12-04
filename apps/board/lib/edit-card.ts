import type { CardDetailView } from '@agent-board/events';
import { chainChanged, chainEditRefusal, chainProblem, type DraftStep } from './edit-chain';

type TextEditable = Pick<CardDetailView, 'column' | 'issue'>;
type Editable = TextEditable & Pick<CardDetailView, 'tasks' | 'proposal'>;

/**
 * Why a card's title and goal cannot be edited, or undefined when they can: only a queued card's (Backlog or Ready)
 * can be, and an issue card's follow its issue instead.
 */
export function textEditRefusal(card: TextEditable): string | undefined {
  if (card.column !== 'backlog' && card.column !== 'ready')
    return 'Title and goal can change only before the card starts';
  if (card.issue?.key !== undefined)
    return 'This card follows its Jira issue: edit the issue to change its title and goal';
  if (card.issue) return 'This card follows its GitHub issue: edit the issue to change its title and goal';
  return undefined;
}

/** The card can be edited, so the board offers Edit: its title and goal, or its tasks that have not started. */
export function canEdit(card: Editable): boolean {
  return textEditRefusal(card) === undefined || chainEditRefusal(card) === undefined;
}

/**
 * The draft can be saved: it has a title and a goal, it keeps a task that has not started, and it differs from what
 * the card has. `steps` is the chain when the form edits it.
 */
export function canSaveEdit(
  card: Pick<CardDetailView, 'title' | 'goal' | 'tasks'>,
  title: string,
  goal: string,
  steps?: readonly DraftStep[],
): boolean {
  const next = { title: title.trim(), goal: goal.trim() };
  if (next.title === '' || next.goal === '') return false;
  if (steps !== undefined && chainProblem(steps) !== undefined) return false;
  const textChanged = next.title !== card.title || next.goal !== card.goal;
  return textChanged || (steps !== undefined && chainChanged(card, steps));
}
