import { deleteCard } from '../domain/archive.js';
import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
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
import { fakeApp, settle } from './fakes.test.js';

describe(GetAgentsHandler.name, () => {
  it('lists every agent as the board shows it', async () => {
    const { agents, store, log, toolServers } = fakeApp();
    expect(new GetAgentsQuery()).toBeInstanceOf(GetAgentsQuery);
    expect((await new GetAgentsHandler(agents, store, log, toolServers).execute()).map((a) => a.name)).toEqual([
      'builder',
      'investigator',
      'reviewer',
    ]);
  });

  it('gives each agent its record from the cards it worked on', async () => {
    const { agents, cards, store, log, toolServers } = fakeApp();
    const card = cards.save(
      createCard(
        { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    log.append({ cardId: card.id, taskId: 't', at: 'z', raw: '{}', summaries: [{ kind: 'result', text: '' }] });
    const [builder] = await new GetAgentsHandler(agents, store, log, toolServers).execute();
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
    expect(await new GetCapacityHandler(scheduler).execute()).toEqual({
      running: 0,
      limit: 2,
      usageHold: 0.8,
      heldForUsage: false,
    });
  });
});

describe(GetFleetHandler.name, () => {
  it('answers with the capacity, the queue and no tasks on an empty board', async () => {
    const { scheduler, watch, agents } = fakeApp();
    expect(new GetFleetQuery()).toBeInstanceOf(GetFleetQuery);
    expect(await new GetFleetHandler(watch, scheduler, agents).execute()).toEqual({
      capacity: { running: 0, limit: 2, usageHold: 0.8, heldForUsage: false },
      tasks: [],
      queue: [],
    });
  });

  it('gives each task its agent’s limits, and lists Ready cards waiting for a slot', async () => {
    const app = fakeApp();
    const start = (title: string, agent: string) => {
      const tasks = [{ agent, title: 'T' }];
      const card = app.cards.save(
        createCard({ title, goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
      );
      app.cards.save(moveCardToReady(card, app.cards.context()));
    };
    start('A', 'builder');
    start('B', 'reviewer');
    start('C', 'investigator');
    app.scheduler.fill();
    await settle();
    app.agents.names.splice(app.agents.names.indexOf('reviewer'), 1);
    const fleet = await new GetFleetHandler(app.watch, app.scheduler, app.agents).execute();
    expect(fleet.tasks[0]).toMatchObject({ agent: 'builder', timeLimitMinutes: 20, maxTurns: 40, cardCostLimitUsd: 5 });
    expect(fleet.tasks[1]).not.toHaveProperty('maxTurns');
    expect(fleet.queue).toMatchObject([{ cardTitle: 'C', agent: 'investigator', waitsFor: 'slot' }]);
  });

  it('never shows a deleted Backlog card', async () => {
    const app = fakeApp();
    const tasks = [{ agent: 'builder', title: 'T' }];
    const card = app.cards.save(
      createCard({ title: 'Gone', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
    );
    app.cards.save(deleteCard(card, app.cards.context()));
    app.scheduler.fill();
    await settle();
    const fleet = await new GetFleetHandler(app.watch, app.scheduler, app.agents).execute();
    expect(fleet.tasks).toEqual([]);
    expect(fleet.queue).toEqual([]);
  });
});

describe('toAgentView', () => {
  const profile = {
    name: 'investigator',
    role: '\nYou investigate.\nMore.',
    tools: ['Read', 'WebFetch'],
    maxTurns: 40,
    timeLimitMinutes: 20,
    mcp: [],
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
      servers: [],
    });
  });

  it('names the skills an agent’s sessions get', () => {
    const skills = { folder: '/agents/investigator', names: ['pdf-forms'] };
    expect(toAgentView({ ...profile, skills }).skills).toEqual(['pdf-forms']);
    expect(toAgentView(profile)).not.toHaveProperty('skills');
  });

  it('says when the card stops after the agent’s tasks by default', () => {
    expect(toAgentView({ ...profile, checkpoint: 'fresh' }).checkpoint).toBe('fresh');
    expect(toAgentView(profile)).not.toHaveProperty('checkpoint');
    expect(toAgentView({ ...profile, reviews: true }).reviews).toBe(true);
    expect(toAgentView(profile)).not.toHaveProperty('reviews');
  });

  it('leaves out a model that is not set, and copes with an empty role', () => {
    const view = toAgentView({ ...profile, role: '', tools: ['Read'] });
    expect(view).toMatchObject({ summary: '', web: false });
    expect(view).not.toHaveProperty('model');
    expect(view).not.toHaveProperty('taskCostUsd');
  });

  it('shows the agent’s task cost limit when it has one', () => {
    expect(toAgentView({ ...profile, taskCostUsd: 1.5 }).taskCostUsd).toBe(1.5);
  });

  it('lists the agent’s tool servers, each with why it cannot be used', () => {
    const server = {
      name: 'browser',
      kind: 'local' as const,
      perProject: false,
      command: 'b',
      args: [],
      env: {},
      tools: ['open'],
    };
    const files = [
      { name: 'browser', server },
      { name: 'broken', problem: 'it is not JSON' },
    ];
    const view = toAgentView({ ...profile, mcp: ['browser', 'broken', 'gone'] }, [], files);
    expect(view.servers).toEqual([
      { name: 'browser' },
      { name: 'broken', problem: 'it is not JSON' },
      { name: 'gone', problem: 'there is no tool server file tools/gone.json' },
    ]);
  });
});
