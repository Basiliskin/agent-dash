// Cards at each stage of their life, for the domain's unit tests. Not a test suite itself.
import type { NewTask } from '@agent-board/events';
import { createCard, moveCardToReady, startCard, type Card, type EventContext, type Task } from './card.js';
import { finishTask, type ChainRules } from './chain.js';

export const HANDOFF = '## Done\nAdded the route\n## Found\nNothing odd\n## Left\nNothing\n## Risks\nNone';
export const WORKSPACE = { sessionId: 'session-1', worktreePath: '/wt/t', branch: 'task/t' } as const;

/** Agents builder, reviewer, investigator and planner exist; each next task works in a workspace named after it. */
export const RULES: ChainRules = {
  isAgent: (name) => ['builder', 'reviewer', 'investigator', 'planner'].includes(name),
  workspaceFor: (task: Task) => ({
    sessionId: `s-${task.id}`,
    worktreePath: `/wt/${task.id}`,
    branch: `task/${task.id}`,
  }),
  reportWritten: false,
};

export const BUILD: readonly NewTask[] = [
  { agent: 'builder', title: 'Build it' },
  { agent: 'reviewer', title: 'Review it' },
];

export function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}` };
}

/** Ids from a context of its own, so they never clash with the card's. */
export function laterContext(): EventContext {
  let n = 0;
  return { at: '2026-11-13T11:00:00.000Z', nextId: () => `later-${String(++n)}` };
}

export function backlogCard(tasks: readonly NewTask[] = [{ agent: 'builder', title: 'Add route' }]): Card {
  return createCard(
    { title: 'Add route', goal: 'Add GET /hello', work: { kind: 'repo', repoPath: '/repo' }, tasks },
    context(),
  ).card;
}

export function runningCard(tasks?: readonly NewTask[]): Card {
  return startCard(moveCardToReady(backlogCard(tasks), context()).card, WORKSPACE, context()).card;
}

/** A Running general-work card: its first task works in the card's folder, with no branch. */
export function generalRunningCard(tasks?: readonly NewTask[]): Card {
  const card: Card = { ...backlogCard(tasks), work: { kind: 'general' } };
  return startCard(moveCardToReady(card, context()).card, FOLDER, context()).card;
}

/** Where a general card's tasks work. */
export const FOLDER = { sessionId: 'session-1', worktreePath: '/work/c' } as const;

/** The card after its running task finished with `resultText` (a full handoff note by default). */
export function finished(card: Card, resultText = HANDOFF): Card {
  return finishTask(card, { kind: 'succeeded', resultText }, laterContext(), RULES).card;
}

/** A card in Needs review after its task finished with `resultText` (a full handoff note by default). */
export function reviewCard(resultText = HANDOFF): Card {
  return finished(runningCard(), resultText);
}

/** A builder → reviewer card whose chain ran to the end and stopped for review. */
export function finishedChain(): Card {
  return finished(finished(runningCard(BUILD)));
}
