import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import {
  GetAgentsHandler,
  GetAgentsQuery,
  GetCapacityHandler,
  GetCapacityQuery,
  GetFleetHandler,
  GetFleetQuery,
  GetTemplatesHandler,
  GetTemplatesQuery,
  toAgentView,
} from './board-queries.js';
import { fakeApp } from './fakes.test.js';

describe(GetAgentsHandler.name, () => {
  it('lists every agent as the board shows it', async () => {
    const { agents, store, log } = fakeApp();
    expect(new GetAgentsQuery()).toBeInstanceOf(GetAgentsQuery);
    expect((await new GetAgentsHandler(agents, store, log).execute()).map((a) => a.name)).toEqual([
      'builder',
      'investigator',
      'reviewer',
    ]);
  });

  it('gives each agent its record from the cards it worked on', async () => {
    const { agents, cards, store, log } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    log.append({ cardId: card.id, taskId: 't', at: 'z', raw: '{}', summaries: [{ kind: 'result', text: '' }] });
    const [builder] = await new GetAgentsHandler(agents, store, log).execute();
    expect(builder).toMatchObject({ name: 'builder', record: { tasks: 0 }, runs: [] });
  });
});

describe(GetTemplatesHandler.name, () => {
  it('lists every template with its chain', async () => {
    const { templates } = fakeApp();
    expect(new GetTemplatesQuery()).toBeInstanceOf(GetTemplatesQuery);
    expect(await new GetTemplatesHandler(templates).execute()).toEqual([
      {
        name: 'build',
        summary: 'Build, then review',
        tasks: [
          { agent: 'builder', title: 'Build it' },
          { agent: 'reviewer', title: 'Review it' },
        ],
      },
    ]);
  });
});

describe(GetCapacityHandler.name, () => {
  it('answers with the scheduler’s capacity', async () => {
    const { scheduler } = fakeApp();
    expect(new GetCapacityQuery()).toBeInstanceOf(GetCapacityQuery);
    expect(await new GetCapacityHandler(scheduler).execute()).toEqual({ running: 0, limit: 2, heldForUsage: false });
  });
});

describe(GetFleetHandler.name, () => {
  it('answers with the capacity and every running or paused task', async () => {
    const { scheduler, watch } = fakeApp();
    expect(new GetFleetQuery()).toBeInstanceOf(GetFleetQuery);
    expect(await new GetFleetHandler(watch, scheduler).execute()).toEqual({
      capacity: { running: 0, limit: 2, heldForUsage: false },
      tasks: [],
    });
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
      role: '\nYou investigate.\nMore.',
      record: { tasks: 0, done: 0, failed: 0, sentBack: 0, costUsd: 0 },
      runs: [],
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
