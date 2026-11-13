import { describe, expect, it } from 'vitest';
import { CreateCardCommand, CreateCardHandler, DEFAULT_AGENT } from './create-card.js';
import { fakeApp } from './fakes.test.js';
import { UnknownAgentError } from './ports.js';

const input = { title: 'Add route', goal: 'Add GET /x', repoPath: '/repo' };

describe(CreateCardHandler.name, () => {
  it('creates a Backlog card with one task for the default agent', async () => {
    const { cards, store, agents } = fakeApp();
    const view = await new CreateCardHandler(cards, agents).execute(new CreateCardCommand(input));
    expect(view).toEqual({ id: 'id-1', title: 'Add route', column: 'backlog', agent: 'builder' });
    expect(store.get('id-1')?.tasks).toMatchObject([{ agent: DEFAULT_AGENT, status: 'pending' }]);
    expect(DEFAULT_AGENT).toBe('builder');
  });

  it('gives the task the agent the user chose', async () => {
    const { cards, agents } = fakeApp();
    const view = await new CreateCardHandler(cards, agents).execute(
      new CreateCardCommand({ ...input, agent: 'investigator' }),
    );
    expect(view.agent).toBe('investigator');
  });

  it('refuses an agent that does not exist, and records nothing', async () => {
    const { cards, store, agents } = fakeApp();
    await expect(
      new CreateCardHandler(cards, agents).execute(new CreateCardCommand({ ...input, agent: 'ghost' })),
    ).rejects.toThrow(UnknownAgentError);
    expect(store.events).toEqual([]);
  });
});
