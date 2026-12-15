import type { BacklogCardKind, ProjectId } from '@agent-board/events';
import { moveCardToReady, SERVER, type Card, type Change, type EventContext } from './card.js';
import type { Project } from './project.js';

/**
 * The kind of a card that waits in Backlog when it is made, for its project's Backlog setting: an issue card, a
 * prevention card, the rule check card, an auditor's finding, or the user's own. A schedule's or webhook's card goes
 * to Ready by itself, and a ticket card with blockers waits for them, so neither has a kind.
 */
export function backlogKind(card: Card): BacklogCardKind | undefined {
  if (card.issue) return 'issue';
  if (card.prevention) return 'prevention';
  if (card.rulesCheck) return 'rules_check';
  // A ticket card nothing blocks is in Backlog only when it came from findings, which wait for the user.
  if (card.ticket) return card.blockedBy === undefined ? 'finding' : undefined;
  if (card.schedule || card.webhook) return undefined;
  return 'own';
}

/**
 * A new card's change, marked to wait in Backlog whatever its project's Backlog setting says, and why: such as an issue
 * whose text someone the board does not trust wrote.
 */
export function waitInBacklog(change: Change, why: string): Change {
  const events = change.events.map((e) =>
    e.type === 'card.created' && e.cardId === change.card.id ? { ...e, waitsInBacklog: why } : e,
  );
  return { ...change, events };
}

/** Whether the change makes its card in Backlog, not marked to wait there. */
function waitsToMove(change: Change): boolean {
  const created = change.events.find((e) => e.type === 'card.created' && e.cardId === change.card.id);
  return created?.type === 'card.created' && created.waitsInBacklog === undefined && change.card.column === 'backlog';
}

/**
 * A change that makes a card in Backlog, with the server's move to Ready added when the card's project starts that
 * kind of card at once, so both are saved together. Any other change is returned as it is.
 */
export function readyAtOnce(
  change: Change,
  projectOf: (id: ProjectId) => Project | undefined,
  ctx: EventContext,
): Change {
  const { card } = change;
  if (!waitsToMove(change) || card.projectId === undefined) return change;
  const kind = backlogKind(card);
  const project = projectOf(card.projectId);
  if (kind === undefined || project?.readyAtOnce.includes(kind) !== true) return change;
  const moved = moveCardToReady(card, ctx, SERVER);
  return {
    ...change,
    card: moved.card,
    events: [...change.events, ...moved.events.map((e) => ({ ...e, byProject: true as const }))],
  };
}
