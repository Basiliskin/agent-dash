import { describe, expect, it } from 'vitest';
import { FakeAgentFiles, InMemoryLimitStore } from './fakes.test.js';
import { LimitDefaults, LimitedAgentCatalog, Limits } from './limits.js';

function limitsApp() {
  const store = new InMemoryLimitStore();
  const limits = new Limits(store, new LimitDefaults(80, 45, 5));
  const files = new FakeAgentFiles();
  return { store, limits, files, catalog: new LimitedAgentCatalog(files, limits) };
}

describe(Limits.name, () => {
  it('gives the card budget from the server until the user sets a default, read anew each time', () => {
    const { store, limits } = limitsApp();
    expect(limits.cardCostUsd()).toBe(5);
    store.current = { defaults: { cardCostUsd: 12 }, agents: {} };
    expect(limits.cardCostUsd()).toBe(12);
  });

  it('saves a change through its store and reads it back', () => {
    const { store, limits } = limitsApp();
    limits.save({ values: { maxTurns: 9 }, event: {} as never });
    expect(limits.saved().defaults).toEqual({ maxTurns: 9 });
    expect(store.changes).toHaveLength(1);
  });

  it('shows the Settings page for the agents given', async () => {
    const { limits, files } = limitsApp();
    const view = limits.view(await files.list());
    expect(view.agents.map((a) => [a.name, a.inForce.maxTurns.value])).toEqual([
      ['builder', 80],
      ['reviewer', 30],
    ]);
  });
});

describe(LimitedAgentCatalog.name, () => {
  it('gives each agent the limits in force now, with a task cost limit only when one is set', async () => {
    const { store, catalog } = limitsApp();
    expect(await catalog.profile('reviewer')).toEqual({
      name: 'reviewer',
      role: 'Review.',
      tools: ['Read'],
      mcp: [],
      maxTurns: 30,
      timeLimitMinutes: 45,
    });
    store.current = { defaults: { taskCostUsd: 1 }, agents: { builder: { timeLimitMinutes: 90 } } };
    expect(await catalog.list()).toMatchObject([
      { name: 'builder', maxTurns: 80, timeLimitMinutes: 90, taskCostUsd: 1 },
      { name: 'reviewer', maxTurns: 30, timeLimitMinutes: 45, taskCostUsd: 1 },
    ]);
  });
});
