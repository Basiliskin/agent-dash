import { describe, expect, it } from 'vitest';
import { CreateCardCommand, CreateCardHandler, DEFAULT_AGENT } from './create-card.js';
import { fakeApp } from './fakes.test.js';
import { ChainPicker, NewCards } from './new-cards.js';
import { UnknownAgentError, UnknownTemplateError } from './ports.js';

const input = { title: 'Add route', goal: 'Add GET /x', work: { kind: 'repo', repoPath: '/repo' } } as const;

function handler(app = fakeApp()): { app: ReturnType<typeof fakeApp>; create: CreateCardHandler } {
  return {
    app,
    create: new CreateCardHandler(
      app.cards,
      new NewCards(app.cards, new ChainPicker(app.agents, app.templates), app.folders, app.projects),
    ),
  };
}

describe(CreateCardHandler.name, () => {
  it('creates a Backlog card with one task for the default agent, titled like the card', async () => {
    const { app, create } = handler();
    const view = await create.execute(new CreateCardCommand(input));
    expect(view).toMatchObject({ id: 'id-1', title: 'Add route', column: 'backlog', chain: [{ agent: 'builder' }] });
    expect(app.store.get('id-1')?.tasks).toMatchObject([
      { agent: DEFAULT_AGENT, title: 'Add route', status: 'pending' },
    ]);
    expect(DEFAULT_AGENT).toBe('builder');
  });

  it('gives the task the agent the user chose', async () => {
    const { create } = handler();
    const view = await create.execute(new CreateCardCommand({ ...input, agent: 'investigator' }));
    expect(view.chain.map((s) => s.agent)).toEqual(['investigator']);
  });

  it('gives the card a template’s chain, and records the template', async () => {
    const { app, create } = handler();
    const view = await create.execute(new CreateCardCommand({ ...input, template: 'build' }));
    expect(view.chain.map((s) => s.agent)).toEqual(['builder', 'reviewer']);
    expect(app.store.get(view.id)?.tasks.map((t) => t.title)).toEqual(['Build it', 'Review it']);
    expect(app.store.events[0]).toMatchObject({ type: 'card.created', template: 'build' });
  });

  it('refuses an agent or template that does not exist, and records nothing', async () => {
    const { app, create } = handler();
    await expect(create.execute(new CreateCardCommand({ ...input, agent: 'ghost' }))).rejects.toThrow(
      UnknownAgentError,
    );
    await expect(create.execute(new CreateCardCommand({ ...input, template: 'none' }))).rejects.toThrow(
      UnknownTemplateError,
    );
    app.templates.templates.push({ name: 'bad', summary: 's', tasks: [{ agent: 'ghost', title: 'x' }] });
    await expect(create.execute(new CreateCardCommand({ ...input, template: 'bad' }))).rejects.toThrow(
      UnknownAgentError,
    );
    expect(app.store.events).toEqual([]);
  });

  it('creates a general-work card’s folder before saving it, and makes no folder for repo work', async () => {
    const { app, create } = handler();
    await create.execute(new CreateCardCommand(input));
    expect(app.folders.created).toEqual([]);
    const view = await create.execute(new CreateCardCommand({ ...input, work: { kind: 'general' } }));
    expect(view.work).toBe('general');
    expect(app.folders.created).toEqual([view.id]);
    expect(app.store.events.at(-1)).not.toHaveProperty('repoPath');
  });

  it('saves nothing when the folder cannot be created', async () => {
    const { app, create } = handler();
    app.folders.fail = true;
    await expect(create.execute(new CreateCardCommand({ ...input, work: { kind: 'general' } }))).rejects.toThrow(
      'cannot create folder',
    );
    expect(app.store.events).toEqual([]);
  });
});
