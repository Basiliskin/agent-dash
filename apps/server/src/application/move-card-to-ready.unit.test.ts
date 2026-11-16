import { describe, expect, it } from 'vitest';
import { DomainError, createCard } from '../domain/card.js';
import { CardNotFoundError } from './card-access.js';
import { fakeApp, settle } from './fakes.test.js';
import { MoveCardToReadyCommand, MoveCardToReadyHandler } from './move-card-to-ready.js';

function setup() {
  const app = fakeApp();
  const card = app.cards.save(
    createCard(
      {
        title: 'Add route',
        goal: 'Add GET /x',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [{ agent: 'builder', title: 'Build' }],
      },
      app.cards.context(),
    ),
  );
  const handler = new MoveCardToReadyHandler(app.cards, app.scheduler);
  return { ...app, card, handler };
}

describe(MoveCardToReadyHandler.name, () => {
  it('answers with the card Running at once, then sets up the worktree and starts the session', async () => {
    const { handler, card, store, runner, workspaces } = setup();
    const taskId = card.tasks[0]?.id ?? '';

    const view = await handler.execute(new MoveCardToReadyCommand(card.id));

    expect(view.column).toBe('running');
    expect(store.events.map((e) => e.type)).toEqual([
      'card.created',
      'card.moved_to_ready',
      'card.started',
      'task.started',
    ]);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'running',
      worktreePath: `/wt/${taskId}`,
      branch: `task/${taskId}`,
    });
    await settle();
    expect(workspaces.prepared).toEqual([
      { repoPath: '/repo', worktreePath: `/wt/${taskId}`, branch: `task/${taskId}` },
    ]);
    expect(runner.started[0]?.spec).toMatchObject({
      cardId: card.id,
      taskId,
      profile: { name: 'builder' },
      resume: false,
    });
  });

  it('leaves the card waiting in Ready when every slot is taken', async () => {
    const { handler, cards, card } = setup();
    for (const title of ['A', 'B']) {
      const other = cards.save(
        createCard(
          {
            title,
            goal: 'G',
            work: { kind: 'repo', repoPath: '/repo' },
            tasks: [{ agent: 'builder', title: 'Build' }],
          },
          cards.context(),
        ),
      );
      await handler.execute(new MoveCardToReadyCommand(other.id));
    }
    const view = await handler.execute(new MoveCardToReadyCommand(card.id));
    expect(view.column).toBe('ready');
  });

  it('refuses a card that is already running and starts nothing more', async () => {
    const { handler, card, runner } = setup();
    await handler.execute(new MoveCardToReadyCommand(card.id));
    await expect(handler.execute(new MoveCardToReadyCommand(card.id))).rejects.toThrow(DomainError);
    await settle();
    expect(runner.started).toHaveLength(1);
  });

  it('does not find a deleted Backlog card, so it never starts', async () => {
    const { handler, card, store, runner } = setup();
    store.save({ card: { ...card, away: { kind: 'deleted', at: 'T' } }, events: [] });
    await expect(handler.execute(new MoveCardToReadyCommand(card.id))).rejects.toThrow(CardNotFoundError);
    await settle();
    expect(runner.started).toHaveLength(0);
  });
});
