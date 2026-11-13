import { describe, expect, it } from 'vitest';
import { CreateCardCommand, CreateCardHandler, DEFAULT_AGENT } from './create-card.js';
import { fakeApp } from './fakes.test.js';

describe(CreateCardHandler.name, () => {
  it('creates a Backlog card with one task for the default agent', async () => {
    const { cards, store } = fakeApp();
    const view = await new CreateCardHandler(cards).execute(
      new CreateCardCommand({ title: 'Add route', goal: 'Add GET /x', repoPath: '/repo' }),
    );
    expect(view).toEqual({ id: 'id-1', title: 'Add route', column: 'backlog' });
    expect(store.get('id-1')?.tasks).toMatchObject([{ agent: DEFAULT_AGENT, status: 'pending' }]);
    expect(DEFAULT_AGENT).toBe('builder');
  });
});
