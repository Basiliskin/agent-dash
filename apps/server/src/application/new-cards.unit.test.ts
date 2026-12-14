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

  it('gives a repo card its project’s review steps and strictness, as the project has them when the card is made', async () => {
    const app = fakeApp();
    app.agents.reviews.add('reviewer');
    app.agents.reviews.add('investigator');
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    const steps = [{ agent: 'investigator', strictness: 'light' as const }, { agent: 'reviewer' }];
    app.projects.setReview(project.id, { steps, strictness: 'strict' }, new Set(['reviewer', 'investigator']));
    const repo = { ...input, work: { kind: 'repo', repoPath: '/repo' }, projectId: project.id } as const;
    const change = await app.newCards.change({ ...repo, template: 'build' });
    expect(change.card.strictness).toBe('strict');
    expect(change.events[0]).toMatchObject({ strictness: 'strict' });
    expect(change.card.tasks.map((t) => [t.agent, t.projectStep, t.strictness])).toEqual([
      ['builder', undefined, undefined],
      ['reviewer', true, undefined],
      ['investigator', true, 'light'],
    ]);
    const general = await app.newCards.change({ ...input, projectId: project.id });
    expect(general.card.tasks).toHaveLength(1);
    expect(general.card.strictness).toBeUndefined();
    const loose = await app.newCards.change({ ...input, work: { kind: 'repo', repoPath: '/elsewhere' } });
    expect(loose.card.strictness).toBeUndefined();
  });

  it('marks a repo card in a project as setting it up when its template does, and no other card', async () => {
    const app = fakeApp();
    app.templates.templates.push({
      name: 'setup',
      summary: 'Set up',
      setsUpProject: true,
      tasks: [{ agent: 'reviewer', title: 'R' }],
    });
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    const repo = { ...input, work: { kind: 'repo', repoPath: '/repo' }, projectId: project.id } as const;
    const setUp = await app.newCards.change({ ...repo, template: 'setup' });
    expect(setUp.card.setsUpProject).toBe(true);
    expect(setUp.events[0]).toMatchObject({ setsUpProject: true });
    expect((await app.newCards.change({ ...repo, template: 'build' })).card).not.toHaveProperty('setsUpProject');
    expect((await app.newCards.change({ ...input, projectId: project.id, template: 'setup' })).card).not.toHaveProperty(
      'setsUpProject',
    );
    const loose = await app.newCards.change({
      ...input,
      work: { kind: 'repo', repoPath: '/elsewhere' },
      template: 'setup',
    });
    expect(loose.card).not.toHaveProperty('setsUpProject');
    expect((await app.newCards.change(repo)).card).not.toHaveProperty('setsUpProject');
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
