import { describe, expect, it } from 'vitest';
import { backlogCard } from '../domain/fixtures.test.js';
import { FixedClock, InMemoryCardStore, InMemoryProjectStore, InMemorySessionLog } from './fakes.test.js';
import { GetStatsHandler, GetStatsQuery } from './stats-queries.js';

function handler() {
  const store = new InMemoryCardStore();
  const log = new InMemorySessionLog();
  const projects = new InMemoryProjectStore();
  const clock = new FixedClock();
  return { store, log, projects, clock, stats: new GetStatsHandler(store, log, projects, clock) };
}

describe(GetStatsHandler.name, () => {
  it("reads every card's events and session results over the period before now", async () => {
    const { store, log, projects, clock, stats } = handler();
    const card = { ...backlogCard(), projectId: 'p1' };
    store.save({ card, events: [] });
    log.append({
      cardId: card.id,
      taskId: card.tasks[0]?.id ?? '',
      at: '2026-11-13T09:00:00.000Z',
      raw: '{}',
      summaries: [{ kind: 'result', text: 'ok', costUsd: 0.5 }],
    });
    projects.projects.set('p1', { id: 'p1', name: 'agent-dash', archived: false } as never);
    const view = await stats.execute(new GetStatsQuery(7));
    expect(view).toMatchObject({ days: 7, to: clock.at, all: { spendUsd: 0.5, open: 1 } });
    expect(view.projects).toMatchObject([{ projectId: 'p1', name: 'agent-dash', spendUsd: 0.5 }]);
  });
});
