import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, startCard } from '../domain/card.js';
import { FakeAgentFiles, InMemoryLimitStore, fakeApp } from './fakes.test.js';
import {
  GetLimitsHandler,
  GetLimitsQuery,
  LimitChanges,
  SaveAgentLimitsCommand,
  SaveAgentLimitsHandler,
  SaveDefaultLimitsCommand,
  SaveDefaultLimitsHandler,
} from './limit-commands.js';
import { LimitDefaults, Limits } from './limits.js';
import { UnknownAgentError } from './ports.js';

/** A board with one running task for `agent`. */
function limitsApp(agent = 'builder') {
  const app = fakeApp();
  const { cards } = app;
  const created = cards.save(
    createCard(
      { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent, title: 'Work' }] },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const card = cards.save(startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'b' }, cards.context()));
  const store = new InMemoryLimitStore();
  const files = new FakeAgentFiles();
  const limits = new Limits(store, new LimitDefaults(80, 45, 5));
  const changes = new LimitChanges(cards, files, limits, app.runner);
  return { ...app, card, store, files, limits, changes };
}

describe(SaveDefaultLimitsHandler.name, () => {
  it('saves the defaults with their event and gives running sessions their new time limit at once', async () => {
    const { changes, store, runner, card } = limitsApp();
    const view = await new SaveDefaultLimitsHandler(changes).execute(
      new SaveDefaultLimitsCommand({ timeLimitMinutes: 10, cardCostUsd: 7 }),
    );
    expect(store.changes[0]?.event).toMatchObject({
      type: 'limits.saved',
      to: { timeLimitMinutes: 10, cardCostUsd: 7 },
    });
    expect(runner.retimed).toEqual([{ taskId: card.tasks[0]?.id, timeLimitMinutes: 10 }]);
    expect(view.defaults.inForce.cardCostUsd).toEqual({ value: 7, source: 'default' });
  });

  it('leaves alone a running task whose agent has no folder any more', async () => {
    const { changes, runner } = limitsApp('investigator');
    await new SaveDefaultLimitsHandler(changes).execute(new SaveDefaultLimitsCommand({ timeLimitMinutes: 10 }));
    expect(runner.retimed).toEqual([]);
  });
});

describe(SaveAgentLimitsHandler.name, () => {
  it('saves one agent’s limits, which win over its file and the defaults', async () => {
    const { changes, files, runner } = limitsApp();
    const view = await new SaveAgentLimitsHandler(changes, files).execute(
      new SaveAgentLimitsCommand('builder', { timeLimitMinutes: 90, taskCostUsd: 2 }),
    );
    expect(view.agents[0]).toMatchObject({
      name: 'builder',
      set: { timeLimitMinutes: 90, taskCostUsd: 2 },
      inForce: { timeLimitMinutes: { value: 90, source: 'agent' }, taskCostUsd: { value: 2, source: 'agent' } },
    });
    expect(runner.retimed.map((r) => r.timeLimitMinutes)).toEqual([90]);
  });

  it('refuses an agent that has no folder, saving nothing', async () => {
    const { changes, files, store } = limitsApp();
    await expect(
      new SaveAgentLimitsHandler(changes, files).execute(new SaveAgentLimitsCommand('ghost', { maxTurns: 5 })),
    ).rejects.toThrow(UnknownAgentError);
    expect(store.changes).toEqual([]);
  });
});

describe(GetLimitsHandler.name, () => {
  it('shows the defaults and every agent', async () => {
    const { limits, files } = limitsApp();
    expect(new GetLimitsQuery()).toBeInstanceOf(GetLimitsQuery);
    const view = await new GetLimitsHandler(limits, files).execute();
    expect(view.agents.map((a) => a.name)).toEqual(['builder', 'reviewer']);
  });
});
