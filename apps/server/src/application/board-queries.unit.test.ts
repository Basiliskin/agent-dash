import { describe, expect, it } from 'vitest';
import {
  GetAgentsHandler,
  GetAgentsQuery,
  GetCapacityHandler,
  GetCapacityQuery,
  toAgentView,
} from './board-queries.js';
import { fakeApp } from './fakes.test.js';

describe(GetAgentsHandler.name, () => {
  it('lists every agent as the board shows it', async () => {
    const { agents } = fakeApp();
    expect(new GetAgentsQuery()).toBeInstanceOf(GetAgentsQuery);
    expect((await new GetAgentsHandler(agents).execute()).map((a) => a.name)).toEqual(['builder', 'investigator']);
  });
});

describe(GetCapacityHandler.name, () => {
  it('answers with the scheduler’s capacity', async () => {
    const { scheduler } = fakeApp();
    expect(new GetCapacityQuery()).toBeInstanceOf(GetCapacityQuery);
    expect(await new GetCapacityHandler(scheduler).execute()).toEqual({ running: 0, limit: 2, heldForUsage: false });
  });
});

describe('toAgentView', () => {
  const profile = {
    name: 'investigator',
    role: '\nYou investigate.\nMore.',
    tools: ['Read', 'WebFetch'],
    maxTurns: 40,
    timeLimitMinutes: 20,
  };

  it('summarises the role by its first line and says whether the agent may use the web', () => {
    expect(toAgentView({ ...profile, model: 'opus' })).toEqual({
      name: 'investigator',
      summary: 'You investigate.',
      tools: ['Read', 'WebFetch'],
      web: true,
      model: 'opus',
      maxTurns: 40,
      timeLimitMinutes: 20,
    });
  });

  it('leaves out a model that is not set, and copes with an empty role', () => {
    const view = toAgentView({ ...profile, role: '', tools: ['Read'] });
    expect(view).toMatchObject({ summary: '', web: false });
    expect(view).not.toHaveProperty('model');
  });
});
