import type { CardEditedField } from '@agent-board/events';
import { DomainError, USER, type Card, type Change, type EventContext, type Task } from './card.js';

/** A queued card's new title and goal, as the user wrote them. */
export interface CardText {
  readonly title: string;
  readonly goal: string;
}

/**
 * The user changes a Backlog or Ready card's title and goal before it starts. Its project and files stay as they
 * are, and so does its chain, except that a first task named after the card (as a one-step card's is) takes the new
 * title too. An issue card is refused, since its title and goal follow its issue while it is in Backlog.
 */
export function editCard(card: Card, next: CardText, ctx: EventContext): Change {
  assertEditable(card);
  const title = next.title.trim();
  const goal = next.goal.trim();
  if (title === '' || goal === '') throw new DomainError('A card needs a title and a goal');
  const changed: CardEditedField[] = [
    ...(title === card.title ? [] : ['title' as const]),
    ...(goal === card.goal ? [] : ['goal' as const]),
  ];
  if (changed.length === 0) throw new DomainError('The card already has this title and goal');
  const renamed = changed.includes('title') ? namedAfterCard(card) : undefined;
  const tasks = renamed ? [{ ...renamed, title }, ...card.tasks.slice(1)] : card.tasks;
  return {
    card: { ...card, title, goal, tasks },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.edited',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        title,
        goal,
        changed,
        ...(renamed ? { renamedTaskId: renamed.id } : {}),
      },
    ],
  };
}

/** Only a queued card that is still on the board, and not an issue card, can be edited. */
function assertEditable(card: Card): void {
  if (card.away !== undefined) throw new DomainError(`This card cannot be edited: it is ${card.away.kind}`);
  if (card.column !== 'backlog' && card.column !== 'ready') {
    throw new DomainError('This card has started, so it can no longer be edited');
  }
  if (card.issue) throw new DomainError('This card follows its GitHub issue, so edit the issue instead');
}

/** The card's first task, when it carries the card's title. */
function namedAfterCard(card: Card): Task | undefined {
  const [first] = card.tasks;
  return first?.title === card.title ? first : undefined;
}
