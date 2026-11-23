import type { CardEditedField, EditedChainStep } from '@agent-board/events';
import { DomainError, USER, type Card, type Change, type EventContext, type Task } from './card.js';
import { editChain } from './edit-chain.js';

/** A queued card's new title and goal, as the user wrote them. */
interface CardText {
  readonly title: string;
  readonly goal: string;
}

/** What the Edit form saves: the title and goal, and the whole chain when the form sends it. */
export interface CardEdit extends CardText {
  readonly tasks?: readonly EditedChainStep[];
}

/**
 * The user saves a card's Edit form. Its waiting tasks can change while it has any (see `editChain`); its title and
 * goal only before it starts. Whichever changed is recorded, the chain's event first.
 */
export function editCard(card: Card, next: CardEdit, ctx: EventContext): Change {
  if (next.tasks === undefined) return editText(card, next, ctx);
  const chained = editChain(card, next.tasks, ctx);
  const sameText = next.title.trim() === card.title && next.goal.trim() === card.goal;
  if (!sameText) return withText(chained ?? { card, events: [] }, next, ctx);
  if (chained) return chained;
  throw new DomainError('Nothing to save: the card is already like this');
}

/** The chain's change, then the title and goal's, in one. */
function withText(chained: Change, next: CardText, ctx: EventContext): Change {
  const edited = editText(chained.card, next, ctx);
  return { card: edited.card, events: [...chained.events, ...edited.events] };
}

/**
 * The user changes a Backlog or Ready card's title and goal before it starts. Its project and files stay as they
 * are, and so does its chain, except that a first task named after the card (as a one-step card's is) takes the new
 * title too. An issue card is refused, since its title and goal follow its issue while it is in Backlog.
 */
function editText(card: Card, next: CardText, ctx: EventContext): Change {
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

/** Only a queued card that is still on the board, and not an issue card, can have its title and goal edited. */
function assertEditable(card: Card): void {
  if (card.away !== undefined) throw new DomainError(`This card cannot be edited: it is ${card.away.kind}`);
  if (card.column !== 'backlog' && card.column !== 'ready') {
    throw new DomainError('This card has started, so its title and goal can no longer change');
  }
  if (card.issue) throw new DomainError('This card follows its GitHub issue, so edit the issue instead');
}

/** The card's first task, when it carries the card's title. */
function namedAfterCard(card: Card): Task | undefined {
  const [first] = card.tasks;
  return first?.title === card.title ? first : undefined;
}
