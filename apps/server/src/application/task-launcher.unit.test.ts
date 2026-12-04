import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { workedTask } from '../domain/review.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import type { ToolServer } from './tool-server-ports.js';
import { CardBackground, TaskBriefs, TaskLauncher } from './task-launcher.js';

function runningCard(app: FakeApp): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard(
      {
        title: 'T',
        goal: 'Do it',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [{ agent: 'builder', title: 'Build' }],
      },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  return cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
}

describe(TaskLauncher.name, () => {
  it('plans the worktree and branch for a task without creating anything', () => {
    const app = fakeApp();
    const card = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/repo' },
        tasks: [{ agent: 'builder', title: 'Build' }],
      },
      app.cards.context(),
    ).card;
    const task = nextTask(card);
    expect(app.launcher.plan(card, task)).toEqual({
      sessionId: 'id-4',
      worktreePath: `/wt/${task.id}`,
      branch: `task/${task.id}`,
    });
    expect(app.workspaces.prepared).toEqual([]);
  });

  it('creates the worktree, then starts a new session with the role and the card as its prompt', async () => {
    const app = fakeApp();
    const card = runningCard(app);
    const task = workedTask(card.tasks[0] ?? nextTask(card));

    await app.launcher.launch(card, task);

    expect(app.workspaces.prepared).toEqual([
      { repoPath: '/repo', worktreePath: task.worktreePath, branch: task.branch },
    ]);
    const started = app.runner.started[0];
    expect(started?.spec).toMatchObject({
      cardId: card.id,
      taskId: task.id,
      profile: { name: 'builder', maxTurns: 40 },
      sessionId: 'session-1',
      resume: false,
    });
    expect(started?.spec.prompt.startsWith('Role of builder.\n\n# Card: T\n\nDo it')).toBe(true);
    started?.listener.onLine('{"type":"system","subtype":"init","model":"m"}');
    expect(app.log.lines.map((l) => l.text)).toEqual(['Session started with m']);
  });

  it(`gives the session the card’s project and its description (${TaskBriefs.name})`, async () => {
    const app = fakeApp();
    const project = await app.projects.create({ name: 'shop', description: 'Carts.', folder: '/repo' });
    const plain = runningCard(app);
    const card = { ...plain, projectId: project.id };
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.runner.started[0]?.spec.prompt).toContain('# Project: shop\n\nCarts.\n\n# Card: T');
  });

  it('fails the task and sends the card to review when the worktree cannot be created', async () => {
    const app = fakeApp();
    app.workspaces.failPrepare = true;
    const card = runningCard(app);

    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));

    expect(app.runner.started).toEqual([]);
    expect(app.store.get(card.id)?.column).toBe('needs_review');
    expect(app.store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: 'Could not start the task: Error: git worktree add failed',
    });
  });

  it('starts the session with the limits saved while its worktree was set up', async () => {
    const app = fakeApp();
    const card = runningCard(app);
    const prepare = app.workspaces.prepare.bind(app.workspaces);
    app.workspaces.prepare = async (spec) => {
      const notes = await prepare(spec);
      app.agents.taskCost.set('builder', 3);
      return notes;
    };

    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));

    expect(app.runner.started[0]?.spec.profile).toMatchObject({ name: 'builder', taskCostUsd: 3 });
  });

  it('tells the agent what went wrong setting up its worktree, to pass on in its handoff note', async () => {
    const app = fakeApp();
    app.workspaces.notes = ['pnpm-lock.yaml found but pnpm is not installed; dependencies were not installed.'];
    const card = runningCard(app);

    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));

    const prompt = app.runner.started[0]?.spec.prompt ?? '';
    expect(prompt).toContain('# Worktree setup\n\n- pnpm-lock.yaml found but pnpm is not installed');
    expect(prompt).toContain('Say this in the Left part of your handoff note.');
  });

  it('continues an existing session with the given input', async () => {
    const app = fakeApp();
    const card = runningCard(app);
    await app.launcher.resume(card, workedTask(card.tasks[0] ?? nextTask(card)), 'Carry on');
    expect(app.runner.started[0]?.spec).toMatchObject({ prompt: 'Carry on', resume: true, sessionId: 'session-1' });
    expect(app.workspaces.prepared).toEqual([]);
  });

  it('fails the task when its agent can no longer be read', async () => {
    const app = fakeApp();
    const card = runningCard(app);
    app.agents.names.length = 0;
    await app.launcher.resume(card, workedTask(card.tasks[0] ?? nextTask(card)), 'Carry on');
    expect(app.store.get(card.id)?.tasks[0]?.failure).toMatchObject({
      message: expect.stringContaining('no agent named builder') as unknown,
    });
  });

  it('tells the scheduler when a task settles', async () => {
    const app = fakeApp();
    let settled = 0;
    app.launcher.whenTaskSettles(() => (settled += 1));
    await app.session.fail(runningCard(app).id, 'x');
    expect(settled).toBe(1);
  });
});

describe('a task whose agent has tool servers', () => {
  const browser: ToolServer = {
    name: 'browser',
    kind: 'local',
    perProject: false,
    command: '/bin/browser',
    args: ['--allowed-origins', 'http://localhost:{{port}}'],
    env: {},
    tools: ['browser_navigate'],
  };

  it('gets its servers and its own port, which its prompt names, on start and on resume', async () => {
    const app = fakeApp();
    app.agents.servers.set('builder', ['browser']);
    app.toolServers.files = [{ name: 'browser', server: browser }];
    const card = runningCard(app);
    const task = workedTask(card.tasks[0] ?? nextTask(card));
    await app.launcher.launch(card, task);
    expect(app.runner.started[0]?.spec).toMatchObject({ servers: [browser], port: 4517 });
    expect(app.runner.started[0]?.spec.prompt).toContain('Your port is 4517.');
    await app.launcher.resume(card, task, 'Go on');
    expect(app.runner.started[1]?.spec).toMatchObject({ servers: [browser], port: 4517, prompt: 'Go on' });
  });

  it('gets no port when no server is told one, and none of either without servers', async () => {
    const app = fakeApp();
    const card = runningCard(app);
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.runner.started[0]?.spec).not.toHaveProperty('servers');
    app.agents.servers.set('builder', ['plain']);
    app.toolServers.files = [{ name: 'plain', server: { ...browser, name: 'plain', args: [] } }];
    await app.launcher.resume(card, workedTask(card.tasks[0] ?? nextTask(card)), 'Go on');
    expect(app.runner.started[1]?.spec).toMatchObject({ servers: [{ name: 'plain' }] });
    expect(app.runner.started[1]?.spec).not.toHaveProperty('port');
    expect(app.ports.asked).toBe(0);
  });

  it('does not start when a server it names cannot be used, and says why', async () => {
    const app = fakeApp();
    app.agents.servers.set('builder', ['browser']);
    app.toolServers.files = [{ name: 'browser', problem: 'it is not JSON' }];
    const card = runningCard(app);
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.runner.started).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: "Could not start the task: Error: builder's tool server browser cannot be used: it is not JSON",
    });
  });

  const db: ToolServer = {
    name: 'db',
    kind: 'remote',
    perProject: true,
    type: 'http',
    url: 'https://db.dev/mcp',
    headers: {},
    tools: ['query'],
  };

  it('gets a per-project server only once the card’s project ticks it on, read again at each resume', async () => {
    const app = fakeApp();
    app.agents.servers.set('builder', ['browser', 'db']);
    app.toolServers.files = [
      { name: 'browser', server: browser },
      { name: 'db', server: db },
    ];
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    const card = { ...runningCard(app), projectId: project.id };
    const task = workedTask(card.tasks[0] ?? nextTask(card));
    await app.launcher.launch(card, task);
    expect(app.runner.started[0]?.spec.servers).toEqual([browser]);
    expect(app.store.get(card.id)?.tasks[0]?.toolServers).toEqual({
      got: ['browser'],
      skipped: [{ name: 'db', reason: 'not on for this project' }],
    });

    app.projects.setToolServers(project.id, ['db'], ['db']);
    await app.launcher.resume(card, task, 'Go on');
    expect(app.runner.started[1]?.spec.servers).toEqual([browser, db]);
    await app.launcher.resume(card, task, 'Go on again');
    const picked = app.store.history(card.id).filter((e) => e.type === 'task.tool_servers_picked');
    expect(picked).toMatchObject([
      { got: ['browser'], skipped: [{ name: 'db' }] },
      { got: ['browser', 'db'], skipped: [] },
    ]);
  });

  it('skips a per-project server on a card with no project, and records nothing for an agent without servers', async () => {
    const app = fakeApp();
    app.agents.servers.set('builder', ['db']);
    app.toolServers.files = [{ name: 'db', problem: 'its header A needs B set', perProject: true }];
    const card = runningCard(app);
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.runner.started[0]?.spec).not.toHaveProperty('servers');
    expect(app.store.get(card.id)?.tasks[0]?.toolServers).toEqual({
      got: [],
      skipped: [{ name: 'db', reason: 'the card has no project' }],
    });

    const plain = fakeApp();
    const other = runningCard(plain);
    await plain.launcher.launch(other, workedTask(other.tasks[0] ?? nextTask(other)));
    expect(plain.store.history(other.id).some((e) => e.type === 'task.tool_servers_picked')).toBe(false);
  });
});

describe(CardBackground.name, () => {
  it('tells every task where the card’s files are kept, and the card’s project when it has one', () => {
    const app = fakeApp();
    const background = new CardBackground(app.projectStore, app.attachmentFiles, app.store);
    const card = createCard(
      { title: 'T', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'T' }] },
      app.cards.context(),
    ).card;
    expect(background.of(card)).toEqual({ attachmentsFolder: `/attachments/${card.id}` });
  });
});
