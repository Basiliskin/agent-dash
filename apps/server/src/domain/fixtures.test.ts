// Cards at each stage of their life, for the domain's unit tests. Not a test suite itself.
import { createCard, finishTask, moveCardToReady, startCard, type Card, type EventContext } from './card.js';

export const HANDOFF = '## Done\nAdded the route\n## Found\nNothing odd\n## Left\nNothing\n## Risks\nNone';
export const WORKSPACE = { sessionId: 'session-1', worktreePath: '/wt/t', branch: 'task/t' } as const;

export function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}` };
}

export function backlogCard(): Card {
  return createCard({ title: 'Add route', goal: 'Add GET /hello', repoPath: '/repo', agent: 'builder' }, context())
    .card;
}

export function runningCard(): Card {
  return startCard(moveCardToReady(backlogCard(), context()).card, WORKSPACE, context()).card;
}

/** A card in Needs review after its task finished with `resultText` (a full handoff note by default). */
export function reviewCard(resultText = HANDOFF): Card {
  return finishTask(runningCard(), { kind: 'succeeded', resultText }, context()).card;
}
