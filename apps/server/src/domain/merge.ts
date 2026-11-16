import type { RulesCheckOutcome } from '@agent-board/events';
import {
  DomainError,
  USER,
  taskStarted,
  type Card,
  type Change,
  type EventContext,
  type Task,
  type Workspace,
} from './card.js';
import { onBoard } from './archive.js';
import { branchOf, reviewedTask } from './review.js';

/**
 * The pull request a Done card may merge from the board: the one the server opened when the card was approved, and
 * only once. A card that opened none, such as general work or a branch with nothing new, has nothing to merge.
 */
export function pullRequestToMerge(card: Card): { repoPath: string; pullRequestUrl: string } {
  const gone = card.away?.kind === 'deleted';
  if (card.column !== 'done' || card.work.kind !== 'repo' || card.pullRequestUrl === undefined || gone) {
    throw new DomainError(`Card ${card.id} has no approved pull request to merge`);
  }
  if (card.pullRequestMergedAt !== undefined) throw new DomainError(`Card ${card.id}'s pull request is merged already`);
  return { repoPath: card.work.repoPath, pullRequestUrl: card.pullRequestUrl };
}

/**
 * Records that GitHub merged the card's pull request, and the rule check card it went to or why none. Called only
 * after the merge went through.
 */
export function pullRequestMerged(card: Card, ctx: EventContext, rulesCheck?: RulesCheckOutcome): Change {
  const { pullRequestUrl } = pullRequestToMerge(card);
  return {
    card: { ...card, pullRequestMergedAt: ctx.at },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.pull_request_merged',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        pullRequestUrl,
        ...(rulesCheck === undefined ? {} : { rulesCheck }),
      },
    ],
  };
}

/**
 * The open pull request of a Done card with the local branch it was published from: the last task's, which approve
 * pushed.
 */
export function pullRequestToUpdate(card: Card): { repoPath: string; pullRequestUrl: string; branch: string } {
  return { ...pullRequestToMerge(card), branch: branchOf(reviewedTask(card)) };
}

/** Records that the base branch merged cleanly into the pull request's branch, which the server pushed. */
export function branchUpdated(card: Card, base: string, ctx: EventContext): Change {
  const { pullRequestUrl } = pullRequestToMerge(card);
  return {
    card,
    events: [
      {
        id: ctx.nextId(),
        type: 'card.branch_updated',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        pullRequestUrl,
        base,
      },
    ],
  };
}

/** A task that merges `base` into the card's approved work and resolves the conflicts, for `agent`. */
export type ConflictTask = Task & { readonly updatesFrom: string };

export function conflictTask(id: string, agent: string, base: string): ConflictTask {
  return {
    id,
    agent,
    title: `Merge ${base} into the approved work and resolve the conflicts`,
    status: 'pending',
    updatesFrom: base,
  };
}

/**
 * Done → Running: the base branch conflicts with the pull request's branch, so `task` is added to the end of the chain
 * and starts on top of the approved work. Approving the card again pushes to the same pull request.
 */
export function reopenForConflicts(card: Card, task: ConflictTask, workspace: Workspace, ctx: EventContext): Change {
  const { pullRequestUrl } = pullRequestToMerge(card);
  return {
    // An archived card comes back to the Board while it runs again.
    card: { ...onBoard(card), column: 'running', tasks: [...card.tasks, { ...task, status: 'running', ...workspace }] },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.reopened_for_conflicts',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        from: 'done',
        to: 'running',
        pullRequestUrl,
        base: task.updatesFrom,
        addedTaskId: task.id,
        agent: task.agent,
        title: task.title,
      },
      taskStarted(card.id, task, workspace, ctx),
    ],
  };
}
