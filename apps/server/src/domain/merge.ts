import { DomainError, USER, type Card, type Change, type EventContext } from './card.js';

/**
 * The pull request a Done card may merge from the board: the one the server opened when the card was approved, and
 * only once. A card that opened none, such as general work or a branch with nothing new, has nothing to merge.
 */
export function pullRequestToMerge(card: Card): { repoPath: string; pullRequestUrl: string } {
  if (card.column !== 'done' || card.work.kind !== 'repo' || card.pullRequestUrl === undefined) {
    throw new DomainError(`Card ${card.id} has no approved pull request to merge`);
  }
  if (card.pullRequestMergedAt !== undefined) throw new DomainError(`Card ${card.id}'s pull request is merged already`);
  return { repoPath: card.work.repoPath, pullRequestUrl: card.pullRequestUrl };
}

/** Records that GitHub merged the card's pull request. Called only after the merge went through. */
export function pullRequestMerged(card: Card, ctx: EventContext): Change {
  const { pullRequestUrl } = pullRequestToMerge(card);
  return {
    card: { ...card, pullRequestMergedAt: ctx.at },
    events: [
      { id: ctx.nextId(), type: 'card.pull_request_merged', at: ctx.at, cardId: card.id, actor: USER, pullRequestUrl },
    ],
  };
}
