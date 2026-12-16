import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { DomainError, createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { KillTaskCommand, KillTaskHandler } from './control-task.js';
import { DiscardCardCommand, DiscardCardHandler } from './discard-card.js';
import { fakeApp, type FakeApp } from './fakes.test.js';

const BUILD: ChainStep[] = [
  { agent: 'builder', title: 'Build' },
  { agent: 'reviewer', title: 'Review' },
];

function runningCard(app: FakeApp): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks: BUILD }, cards.context()),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  return cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
}

async function killedCard(app: FakeApp): Promise<Card> {
  const card = runningCard(app);
  await new KillTaskHandler(app.cards, app.runner, app.scheduler).execute(new KillTaskCommand(card.id));
  return app.cards.load(card.id);
}

function discard(app: FakeApp): DiscardCardHandler {
  return new DiscardCardHandler(app.cards, app.policy);
}

describe(DiscardCardHandler.name, () => {
  it('moves a card whose task failed to Done, cancels the rest and publishes nothing', async () => {
    const app = fakeApp();
    const card = await killedCard(app);
    const view = await discard(app).execute(new DiscardCardCommand(card.id));
    expect(view.column).toBe('done');
    expect(app.store.get(card.id)?.tasks.map((t) => t.status)).toEqual(['failed', 'cancelled']);
    expect(app.store.events.filter((e) => e.type === 'card.discarded')).toHaveLength(1);
    expect(app.publisher.published).toHaveLength(0);
    expect(app.publisher.kept).toHaveLength(0);
  });

  it('removes the worktrees before the card is saved as Done', async () => {
    const app = fakeApp();
    const card = await killedCard(app);
    const columns: string[] = [];
    const remove = app.workspaces.remove.bind(app.workspaces);
    app.workspaces.remove = (spec) => {
      columns.push(app.store.get(card.id)?.column ?? 'missing');
      return remove(spec);
    };
    await discard(app).execute(new DiscardCardCommand(card.id));
    expect(columns).toEqual(['needs_review']);
  });

  it('refuses a card that does not wait on a failed task, and leaves its worktrees', async () => {
    const app = fakeApp();
    const running = runningCard(app);
    await expect(discard(app).execute(new DiscardCardCommand(running.id))).rejects.toBeInstanceOf(DomainError);
    expect(app.workspaces.removed).toHaveLength(0);
    expect(app.store.get(running.id)?.column).toBe('running');
  });
});
