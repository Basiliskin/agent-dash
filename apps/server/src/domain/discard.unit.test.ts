import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { killTask } from './control.js';
import { cancelPending, discardCard, failedTaskWaitedOn } from './discard.js';
import { BUILD, asked, finished, finishedChain, laterContext, runningCard } from './fixtures.test.js';

/** A builder → reviewer card whose builder the user killed: it waits in Needs review with the reviewer pending. */
function killedCard(): Card {
  return killTask(runningCard(BUILD), laterContext()).card;
}

describe('failedTaskWaitedOn', () => {
  it('is the failed task the card waits on', () => {
    expect(failedTaskWaitedOn(killedCard())).toMatchObject({ agent: 'builder', status: 'failed' });
    expect(failedTaskWaitedOn(finished(asked(runningCard()), 'no note'))).toMatchObject({ status: 'failed' });
  });

  it('is nothing when the last task that ran is done, a task asks, or the card is not in Needs review', () => {
    expect(failedTaskWaitedOn(finishedChain())).toBeUndefined();
    expect(failedTaskWaitedOn(runningCard(BUILD))).toBeUndefined();
    const asking = finished(runningCard(BUILD), '## Questions\n1. Which port?\nRecommended: 3000');
    expect(asking.tasks[0]).toMatchObject({ status: 'asking' });
    expect(failedTaskWaitedOn(asking)).toBeUndefined();
    const withAsking: Card = {
      ...killedCard(),
      tasks: killedCard().tasks.map((t) => (t.agent === 'reviewer' ? { ...t, status: 'asking' } : t)),
    };
    expect(failedTaskWaitedOn(withAsking)).toBeUndefined();
  });
});

describe('discardCard', () => {
  it('moves the card to Done, keeps the failed task failed and cancels the tasks not started', () => {
    const card = killedCard();
    const [builder, reviewer] = card.tasks;
    const { card: discarded, events } = discardCard(card, laterContext());
    expect(discarded.column).toBe('done');
    expect(discarded.tasks.map((t) => t.status)).toEqual(['failed', 'cancelled']);
    expect(discarded.tasks[0]).toEqual(builder);
    expect(discarded.pullRequestUrl).toBeUndefined();
    expect(events).toEqual([
      {
        id: 'later-1',
        type: 'card.discarded',
        at: '2026-11-13T11:00:00.000Z',
        cardId: card.id,
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'done',
        taskId: builder?.id,
      },
      {
        id: 'later-2',
        type: 'task.cancelled',
        at: '2026-11-13T11:00:00.000Z',
        cardId: card.id,
        actor: { kind: 'user' },
        taskId: reviewer?.id,
        agent: 'reviewer',
        from: 'pending',
        to: 'cancelled',
        discardEventId: 'later-1',
      },
    ]);
  });

  it('drops a proposal waiting on the card', () => {
    const card: Card = { ...killedCard(), proposal: { taskId: 't', agent: 'builder', edits: [] } };
    expect(discardCard(card, laterContext()).card.proposal).toBeUndefined();
  });

  it('refuses a card that is not in Needs review, or that waits on finished work', () => {
    expect(() => discardCard(runningCard(BUILD), laterContext())).toThrow(/it is in running, not needs_review/);
    expect(() => discardCard(finishedChain(), laterContext())).toThrow(/does not wait on a failed task/);
  });
});

describe('cancelPending', () => {
  it('cancels every task not started, linking each to the decision that did it', () => {
    const { tasks, events } = cancelPending(killedCard(), { stopEventId: 'stop' }, laterContext());
    expect(tasks.map((t) => t.status)).toEqual(['failed', 'cancelled']);
    expect(events).toMatchObject([{ type: 'task.cancelled', agent: 'reviewer', stopEventId: 'stop' }]);
  });
});
