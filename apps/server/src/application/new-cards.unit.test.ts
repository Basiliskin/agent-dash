import { describe, expect, it } from 'vitest';
import { fakeApp } from './fakes.test.js';
import { ChainPicker, DEFAULT_AGENT, NewCards } from './new-cards.js';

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

  it('puts repo work in the picked project’s folder', async () => {
    const app = fakeApp();
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    const change = await app.newCards.change({
      ...input,
      work: { kind: 'repo', repoPath: '/repo' },
      projectId: project.id,
    });
    expect(change.card).toMatchObject({ work: { kind: 'repo', repoPath: '/code/shop' }, projectId: project.id });
    expect(change.events[0]).toMatchObject({ repoPath: '/code/shop', projectId: project.id });
  });

  it(`refuses an agent without a folder before anything is made (the ${ChainPicker.name})`, async () => {
    const app = fakeApp();
    await expect(app.newCards.change({ ...input, agent: 'ghost' })).rejects.toThrow('ghost');
    expect(app.folders.created).toEqual([]);
  });

  it('gives the card a chain composed for it alone, checked as a template’s would be', async () => {
    const app = fakeApp();
    const tasks = [
      { agent: 'investigator', title: ' Look ', checkpoint: 'fresh' as const },
      { agent: 'builder', title: 'Build' },
    ];
    const change = await app.newCards.change({ ...input, tasks });
    expect(change.card.tasks.map((t) => [t.agent, t.title, t.checkpoint])).toEqual([
      ['investigator', 'Look', 'fresh'],
      ['builder', 'Build', undefined],
    ]);
    expect(change.events[0]).not.toHaveProperty('template');
    await expect(app.newCards.change({ ...input, tasks: [{ agent: 'ghost', title: 'G' }] })).rejects.toThrow('ghost');
    await expect(app.newCards.change({ ...input, tasks: [] })).rejects.toThrow('at least one task');
  });

  it('reads a picked name as the template by that name, or else as an agent', async () => {
    const app = fakeApp();
    expect(await app.newCards.chainFor('build')).toEqual({ template: 'build' });
    expect(await app.newCards.chainFor('reviewer')).toEqual({ agent: 'reviewer' });
  });
});
