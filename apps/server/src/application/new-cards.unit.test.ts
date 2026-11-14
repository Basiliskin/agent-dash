import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { DEFAULT_AGENT, NewCards } from './new-cards.js';

const input = { title: 'Notes', goal: 'Write notes', work: { kind: 'general' } } as const;

describe(NewCards.name, () => {
  it('makes an unsaved card for the default agent, with its folder, marked with the schedule run that asked', async () => {
    const app = fakeApp();
    const scheduledRun = { schedule: 'daily', dueAt: app.clock.at };
    const change = await app.newCards.change(input, { scheduledRun });
    expect(change.card.tasks.map((t) => t.agent)).toEqual([DEFAULT_AGENT]);
    expect(change.card.schedule).toEqual({ name: 'daily', dueAt: app.clock.at });
    expect(change.events[0]).toMatchObject({ type: 'card.created', actor: { kind: 'server' }, scheduledRun });
    expect(app.folders.created).toEqual([change.card.id]);
    expect(app.store.list()).toEqual([]);
  });

  it('reads a picked name as the template by that name, or else as an agent', async () => {
    const app = fakeApp();
    expect(await app.newCards.chainFor('build')).toEqual({ template: 'build' });
    expect(await app.newCards.chainFor('reviewer')).toEqual({ agent: 'reviewer' });
  });
});
