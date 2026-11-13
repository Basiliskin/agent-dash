import { describe, expect, it } from 'vitest';
import { DomainError, createCard } from '../domain/card.js';
import { fakeApp, settle } from './fakes.test.js';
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
    expect(runner.started[0]?.spec).toMatchObject({ cardId: card.id, taskId, agent: 'builder', resume: false });
  });

  it('refuses a card that is already running and starts nothing more', async () => {
    const { handler, card, runner } = setup();
    await handler.execute(new MoveCardToReadyCommand(card.id));
    await expect(handler.execute(new MoveCardToReadyCommand(card.id))).rejects.toThrow(DomainError);
    await settle();
    expect(runner.started).toHaveLength(1);
  });
});
