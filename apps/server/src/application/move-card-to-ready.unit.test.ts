import { describe, expect, it } from 'vitest';
import { DomainError, createCard } from '../domain/card.js';
import { fakeApp } from './fakes.test.js';
import { MoveCardToReadyCommand, MoveCardToReadyHandler } from './move-card-to-ready.js';

function setup() {
  const app = fakeApp();
  const card = app.cards.save(
    createCard({ title: 'Add route', goal: 'Add GET /x', repoPath: '/repo', agent: 'builder' }, app.cards.context()),
  );
  const handler = new MoveCardToReadyHandler(app.cards, app.launcher);
  return { ...app, card, handler };
}

describe(MoveCardToReadyHandler.name, () => {
  it('moves the card through Ready to Running and starts its task in a fresh worktree', async () => {
    const { handler, card, store, runner, workspaces } = setup();
    const task = card.tasks[0];

    const view = await handler.execute(new MoveCardToReadyCommand(card.id));

    expect(view.column).toBe('running');
    expect(workspaces.prepared).toEqual([{ repoPath: '/repo', taskId: task?.id }]);
    expect(store.events.map((e) => e.type)).toEqual([
      'card.created',
      'card.moved_to_ready',
      'card.started',
      'task.started',
    ]);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'running',
      worktreePath: `/wt/${String(task?.id)}`,
      branch: `task/${String(task?.id)}`,
    });
    expect(runner.started).toHaveLength(1);
    expect(runner.started[0]?.spec).toMatchObject({ cardId: card.id, taskId: task?.id, agent: 'builder' });
  });

  it('refuses a card that is already running and starts nothing', async () => {
    const { handler, card, runner } = setup();
    await handler.execute(new MoveCardToReadyCommand(card.id));
    await expect(handler.execute(new MoveCardToReadyCommand(card.id))).rejects.toThrow(DomainError);
    expect(runner.started).toHaveLength(1);
  });
});
