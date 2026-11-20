import { DomainError, USER, type Card, type Change, type EventContext } from './card.js';

/** A queued card's new title and goal, as the user wrote them. */
export interface CardText {
  readonly title: string;
  readonly goal: string;
}

/**
 * The user changes a Backlog or Ready card's title and goal before it starts. Its chain, project and files stay as
 * they are. An issue card is refused, since its title and goal follow its issue while it is in Backlog.
 */
export function editCard(card: Card, next: CardText, ctx: EventContext): Change {
  if (card.away !== undefined) throw new DomainError(`Cannot edit card ${card.id}: it is ${card.away.kind}`);
  if (card.column !== 'backlog' && card.column !== 'ready') {
    throw new DomainError(
      `Cannot edit card ${card.id}: only Backlog and Ready cards can be, and it is in ${card.column}`,
    );
  }
  if (card.issue) {
    throw new DomainError(`Cannot edit card ${card.id}: it follows its GitHub issue, so edit the issue instead`);
  }
  const title = next.title.trim();
  const goal = next.goal.trim();
  if (title === '' || goal === '') throw new DomainError('A card needs a title and a goal');
  if (title === card.title && goal === card.goal)
    throw new DomainError(`Card ${card.id} already has this title and goal`);
  return {
    card: { ...card, title, goal },
    events: [{ id: ctx.nextId(), type: 'card.edited', at: ctx.at, cardId: card.id, actor: USER, title, goal }],
  };
}
