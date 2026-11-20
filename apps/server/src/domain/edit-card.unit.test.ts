import { describe, expect, it } from 'vitest';
import { deleteCard } from './archive.js';
import { moveCardToReady, type Card } from './card.js';
import { editCard } from './edit-card.js';
import { backlogCard, context, reviewCard, runningCard } from './fixtures.test.js';

const NEXT = { title: 'Add routes', goal: 'Add GET /hello and GET /bye' };

describe('editCard', () => {
  it('changes a Backlog card’s title and goal and records who did it', () => {
    const card = backlogCard();
    const ctx = context();
    const change = editCard(card, NEXT, ctx);
    const [task] = card.tasks;
    expect(change.card).toEqual({ ...card, ...NEXT, tasks: [{ ...task, title: NEXT.title }] });
    expect(change.events).toEqual([
      {
        id: 'id-1',
        type: 'card.edited',
        at: ctx.at,
        cardId: card.id,
        actor: { kind: 'user' },
        ...NEXT,
        changed: ['title', 'goal'],
        renamedTaskId: task?.id,
      },
    ]);
  });

  it('leaves a first task with its own title, and every later task, as they are', () => {
    const card = backlogCard([
      { agent: 'builder', title: 'Build the change' },
      { agent: 'checker', title: 'Add route' },
    ]);
    const change = editCard(card, NEXT, context());
    expect(change.card.tasks).toEqual(card.tasks);
    expect(change.events[0]).not.toHaveProperty('renamedTaskId');
  });

  it('keeps the first task named after the card when only the goal changes', () => {
    const card = backlogCard();
    const change = editCard(card, { title: card.title, goal: 'New goal' }, context());
    expect(change.card.tasks).toEqual(card.tasks);
    expect(change.events[0]).toMatchObject({ changed: ['goal'] });
    expect(change.events[0]).not.toHaveProperty('renamedTaskId');
  });

  it('changes a Ready card, which keeps its place in the queue', () => {
    const card = moveCardToReady(backlogCard(), context()).card;
    const edited = editCard(card, NEXT, context()).card;
    expect(edited).toMatchObject({ ...NEXT, column: 'ready', readyAt: card.readyAt });
  });

  it('trims the title and goal, and changes only one of them when the other is the same', () => {
    const card = backlogCard();
    const change = editCard(card, { title: '  New title ', goal: `${card.goal}\n` }, context());
    expect(change.card).toMatchObject({ title: 'New title', goal: card.goal });
    expect(change.events[0]).toMatchObject({ changed: ['title'] });
  });

  it('refuses a card that has started', () => {
    expect(() => editCard(runningCard(), NEXT, context())).toThrow(
      'This card has started, so it can no longer be edited',
    );
    expect(() => editCard(reviewCard(), NEXT, context())).toThrow('This card has started');
  });

  it('refuses a deleted card', () => {
    const card = deleteCard(backlogCard(), context()).card;
    expect(() => editCard(card, NEXT, context())).toThrow('This card cannot be edited: it is deleted');
  });

  it('refuses an issue card, whose title and goal follow its issue', () => {
    const card: Card = { ...backlogCard(), issue: { number: 7, url: 'https://github.com/o/r/issues/7' } };
    expect(() => editCard(card, NEXT, context())).toThrow(
      'This card follows its GitHub issue, so edit the issue instead',
    );
  });

  it('refuses an empty title or goal, and a change that changes nothing', () => {
    const card = backlogCard();
    expect(() => editCard(card, { title: ' ', goal: 'G' }, context())).toThrow('needs a title and a goal');
    expect(() => editCard(card, { title: 'T', goal: '' }, context())).toThrow('needs a title and a goal');
    expect(() => editCard(card, { title: card.title, goal: card.goal }, context())).toThrow(
      'The card already has this title and goal',
    );
  });
});
