import { describe, expect, it } from 'vitest';
import { deleteCard } from './archive.js';
import { moveCardToReady, type Card } from './card.js';
import { editCard } from './edit-card.js';
import { BUILD, backlogCard, context, laterContext, reviewCard, runningCard } from './fixtures.test.js';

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
      'This card has started, so its title and goal can no longer change',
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

describe('editCard with the chain', () => {
  const chainOf = (card: Card) => card.tasks.map((t) => ({ taskId: t.id, agent: t.agent, title: t.title }));

  it('saves a chain edit alone on a started card, whose title and goal it sends as they are', () => {
    const card = runningCard(BUILD);
    const [running] = chainOf(card);
    const tasks = [...(running ? [running] : []), { agent: 'planner', title: 'Plan it' }];
    const change = editCard(card, { title: card.title, goal: card.goal, tasks }, laterContext());
    expect(change.events.map((e) => e.type)).toEqual(['card.chain_edited']);
    expect(change.card.tasks.map((t) => t.agent)).toEqual(['builder', 'planner']);
  });

  it('records the chain first, then the title, which renames the task still named after the card', () => {
    const card = backlogCard();
    const tasks = [...chainOf(card), { agent: 'reviewer', title: 'Review it' }];
    const change = editCard(card, { ...NEXT, tasks }, laterContext());
    expect(change.events.map((e) => e.type)).toEqual(['card.chain_edited', 'card.edited']);
    expect(change.card.tasks.map((t) => t.title)).toEqual([NEXT.title, 'Review it']);
  });

  it('saves a title change with the chain sent unchanged', () => {
    const card = backlogCard();
    const change = editCard(card, { ...NEXT, tasks: chainOf(card) }, laterContext());
    expect(change.events.map((e) => e.type)).toEqual(['card.edited']);
  });

  it('refuses a save that changes nothing, and a title change on a started card', () => {
    const card = runningCard(BUILD);
    const same = { title: card.title, goal: card.goal, tasks: chainOf(card) };
    expect(() => editCard(card, same, laterContext())).toThrow('Nothing to save');
    expect(() => editCard(card, { ...same, title: 'Other' }, laterContext())).toThrow('title and goal can no longer');
  });
});
