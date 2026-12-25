import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { finishedChain } from './fixtures.test.js';
import { taskThatMustChange } from './no-changes.js';

describe('taskThatMustChange', () => {
  const card = finishedChain();
  const last = card.tasks.at(-1);

  it('is the last task of a finished repo card', () => {
    expect(taskThatMustChange(card)?.id).toBe(last?.id);
  });

  it('is none when approving publishes no new work', () => {
    const proposal = { taskId: 't', agent: 'investigator', eventId: 'e', cards: [] };
    const others: Partial<Card>[] = [
      { column: 'done' },
      { work: { kind: 'general' } },
      { pullRequestUrl: 'https://github.com/o/r/pull/1' },
      { cardsProposal: proposal },
      { tasks: card.tasks.map((t) => (t === last ? { ...t, status: 'asking' as const } : t)) },
      { tasks: card.tasks.map((t) => (t === last ? { ...t, status: 'failed' as const } : t)) },
    ];
    for (const other of others) expect(taskThatMustChange({ ...card, ...other })).toBeUndefined();
  });
});
