import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { killTask } from '../domain/control.js';
import { workedTask } from '../domain/review.js';
import { taskDatabaseName } from '../domain/task-services.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import type { Toolchain } from './toolchain-ports.js';
import type { ToolServer } from './tool-server-ports.js';
import { CardBackground, ProjectCatalogs, TaskBriefs, TaskLauncher } from './task-launcher.js';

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

  it('tells the last task of a card that sets up its project what settings it may propose', async () => {
    const app = fakeApp();
    app.agents.reviews.add('reviewer');
    app.toolchains.files = [{ name: 'rust', problem: 'not read here' }];
    app.services.files = [{ name: 'mysql', problem: 'not read here' }];
    const card = { ...runningCard(app), setsUpProject: true as const };
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    const prompt = app.runner.started[0]?.spec.prompt ?? '';
    expect(prompt).toContain('## Proposing the project’s settings');
    expect(prompt).toContain('Known: rust');
    expect(prompt).toContain('Known: mysql');
    expect(prompt).toContain('Known: reviewer');
    const plain = runningCard(app);
    await app.launcher.launch(plain, workedTask(plain.tasks[0] ?? nextTask(plain)));
    expect(app.runner.started[1]?.spec.prompt).not.toContain('Proposing the project’s settings');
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

/** A tool server told the task's port, so a task that has it gets one. */
const browser: ToolServer = {
  name: 'browser',
  kind: 'local',
  perProject: false,
  command: '/bin/browser',
  args: ['--allowed-origins', 'http://localhost:{{port}}'],
  env: {},
  tools: ['browser_navigate'],
};

describe('a task whose agent has tool servers', () => {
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

describe('a task whose project turned toolchains on', () => {
  const rust: Toolchain = {
    name: 'rust',
    read: ['/home/me/.cargo/bin'],
    write: ['/home/me/.cargo/registry'],
    websites: ['crates.io'],
    env: { RUST_BACKTRACE: '1' },
    install: { lock: 'Cargo.lock', command: 'cargo', args: ['fetch'] },
    buildFolder: { variable: 'CARGO_TARGET_DIR', shared: '/home/me/.cache/cargo-target', perTask: 'target' },
  };

  async function projectCard(app: FakeApp, buildPerTask: boolean): Promise<Card> {
    app.toolchains.files = [{ name: 'rust', toolchain: rust }];
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    app.projects.setToolchains(project.id, { toolchains: ['rust'], buildPerTask }, ['rust']);
    return { ...runningCard(app), projectId: project.id };
  }

  it('installs before the session, which may use the toolchain’s folders, websites and shared build folder', async () => {
    const app = fakeApp();
    const card = await projectCard(app, false);
    const task = workedTask(card.tasks[0] ?? nextTask(card));
    await app.launcher.launch(card, task);
    expect(app.workspaces.prepared[0]?.installs).toEqual([
      { lock: 'Cargo.lock', command: 'cargo', args: ['fetch'], toolchain: 'rust', env: { RUST_BACKTRACE: '1' } },
    ]);
    const access = {
      read: ['/home/me/.cargo/bin'],
      write: ['/home/me/.cargo/registry', '/home/me/.cache/cargo-target'],
      websites: ['crates.io'],
      env: { RUST_BACKTRACE: '1', CARGO_TARGET_DIR: '/home/me/.cache/cargo-target' },
    };
    expect(app.runner.started[0]?.spec.toolchain).toEqual(access);
    await app.launcher.resume(card, task, 'Go on');
    expect(app.runner.started[1]?.spec.toolchain).toEqual(access);
  });

  it('builds inside the task’s worktree when the project builds per task', async () => {
    const app = fakeApp();
    const card = await projectCard(app, true);
    const task = workedTask(card.tasks[0] ?? nextTask(card));
    await app.launcher.launch(card, task);
    expect(app.runner.started[0]?.spec.toolchain?.env).toEqual({
      RUST_BACKTRACE: '1',
      CARGO_TARGET_DIR: `${task.worktreePath}/target`,
    });
  });

  it('does not start when a toolchain the project turned on cannot be used, and says why', async () => {
    const app = fakeApp();
    const card = await projectCard(app, false);
    app.toolchains.files = [{ name: 'rust', problem: 'it is not JSON' }];
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.runner.started).toEqual([]);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: "Could not start the task: Error: The project's toolchain rust cannot be used: it is not JSON",
    });
  });

  it('tells a task with a port how its toolchains start the app, and one without nothing', async () => {
    const app = fakeApp();
    const card = await projectCard(app, false);
    app.toolchains.files = [{ name: 'rust', toolchain: { ...rust, startHint: 'Run `cargo run -- {{port}}`.' } }];
    const task = workedTask(card.tasks[0] ?? nextTask(card));
    await app.launcher.launch(card, task);
    expect(app.runner.started[0]?.spec.prompt).not.toContain('cargo run');

    app.agents.servers.set('builder', ['browser']);
    app.toolServers.files = [{ name: 'browser', server: browser }];
    await app.launcher.launch(card, task);
    expect(app.runner.started[1]?.spec.prompt).toContain('- Run `cargo run -- 4517`.');
  });

  it('opens nothing and installs nothing for a project with no toolchains', async () => {
    const app = fakeApp();
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    const card = { ...runningCard(app), projectId: project.id };
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.workspaces.prepared[0]).not.toHaveProperty('installs');
    expect(app.workspaces.prepared[0]).not.toHaveProperty('services');
    expect(app.runner.started[0]?.spec).not.toHaveProperty('toolchain');
  });
});

describe('a task whose project ticked services', () => {
  const PROBLEM = "The project's service mysql cannot be used: its admin login needs X set";
  const redis = {
    name: 'redis',
    host: '127.0.0.1',
    port: 6380,
    drop: ['redis-cli', '{{task}}'],
    env: { REDIS_PREFIX: '{{task}}:' },
  };
  const mysql = {
    name: 'mysql',
    host: '127.0.0.1',
    port: 3306,
    drop: ['mysql', 'drop', '{{task}}'],
    create: ['mysql', 'create', '{{task}}'],
    env: { DB_DATABASE: '{{task}}' },
  };
  const migrate = { when: 'artisan', command: 'php', args: ['artisan', 'migrate'] };
  const php: Toolchain = { name: 'php', read: [], write: [], websites: [], env: { A: '1' }, migrate };

  async function ticked(app: FakeApp, services: string[]) {
    app.services.files = [
      { name: 'mysql', problem: 'its admin login needs X set' },
      { name: 'redis', service: redis },
    ];
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    if (services.length > 0) app.projects.setServices(project.id, services, ['mysql', 'redis']);
    const card = { ...runningCard(app), projectId: project.id };
    return { card, task: workedTask(card.tasks[0] ?? nextTask(card)) };
  }

  it('does not start when a ticked service cannot be used, and says why before a worktree is made', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['mysql']);
    await app.launcher.launch(card, task);
    expect(app.runner.started).toEqual([]);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: `Could not start the task: Error: ${PROBLEM}`,
    });
  });

  it('does not start a fresh session or resume one either', async () => {
    const fresh = fakeApp();
    const sentBack = await ticked(fresh, ['mysql']);
    await fresh.launcher.fresh(sentBack.card, sentBack.task, { comment: 'Again', attached: [] });
    expect(fresh.runner.started).toEqual([]);
    expect(fresh.store.get(sentBack.card.id)?.tasks[0]?.failure).toMatchObject({
      message: expect.stringContaining(PROBLEM) as string,
    });
    const resumed = fakeApp();
    const paused = await ticked(resumed, ['mysql']);
    await resumed.launcher.resume(paused.card, paused.task, 'Go on');
    expect(resumed.runner.started).toEqual([]);
    expect(resumed.store.get(paused.card.id)?.tasks[0]?.failure).toMatchObject({
      message: expect.stringContaining(PROBLEM) as string,
    });
  });

  it('gives a task its own key prefix before its worktree, but no database steps when no service makes it a database', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['redis']);
    app.toolchains.files = [{ name: 'php', toolchain: php }];
    app.projects.setToolchains(card.projectId, { toolchains: ['php'], buildPerTask: false }, ['php']);
    await app.launcher.launch(card, task);
    const name = taskDatabaseName(task.id);
    expect(app.serviceServers.ran).toEqual([{ command: ['redis-cli', name], env: {} }]);
    expect(app.workspaces.prepared[0]?.services).toEqual({ env: { REDIS_PREFIX: `${name}:` }, steps: [] });
    expect(app.store.history(card.id).filter((e) => e.type === 'task.service_created')).toMatchObject([
      { taskId: task.id, service: 'redis', name, host: '127.0.0.1', port: 6380 },
    ]);
    expect(app.runner.started).toHaveLength(1);
  });

  it('makes the task’s own database before its worktree, which gets its keys and the database steps', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['mysql', 'redis']);
    app.services.files = [
      { name: 'mysql', service: mysql },
      { name: 'redis', service: redis },
    ];
    app.toolchains.files = [{ name: 'php', toolchain: php }];
    app.projects.setToolchains(card.projectId, { toolchains: ['php'], buildPerTask: false }, ['php']);
    await app.launcher.launch(card, task);
    const name = taskDatabaseName(task.id);
    expect(app.serviceServers.ran.map((r) => r.command)).toEqual([
      ['mysql', 'drop', name],
      ['mysql', 'create', name],
      ['redis-cli', name],
    ]);
    expect(app.workspaces.prepared[0]?.services).toEqual({
      env: { DB_DATABASE: name, REDIS_PREFIX: `${name}:` },
      steps: [{ ...migrate, toolchain: 'php', env: { A: '1' } }],
    });
    expect(app.runner.started).toHaveLength(1);
  });

  it('gives no database steps when the project has no toolchains', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['mysql']);
    app.services.files = [{ name: 'mysql', service: mysql }];
    await app.launcher.launch(card, task);
    expect(app.workspaces.prepared[0]?.services?.steps).toEqual([]);
  });

  /** Has the user stop the task while the service's create runs, which then gives `result`. */
  function stopDuringCreate(app: FakeApp, card: Card, result: { ok: true } | { ok: false; output: string }) {
    const run = app.serviceServers.run.bind(app.serviceServers);
    app.serviceServers.run = async (command, env) => {
      if (!command.includes('create')) return run(command, env);
      app.cards.save(killTask(app.cards.load(card.id), app.cards.context()));
      await run(command, env);
      return result;
    };
  }

  it('records the database of a task stopped while it was made, and sets up and starts nothing', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['mysql', 'redis']);
    app.services.files = [
      { name: 'mysql', service: mysql },
      { name: 'redis', service: redis },
    ];
    stopDuringCreate(app, card, { ok: true });
    await app.launcher.launch(card, task);
    expect(app.store.history(card.id).filter((e) => e.type === 'task.service_created')).toMatchObject([
      { taskId: task.id, service: 'mysql', name: taskDatabaseName(task.id) },
    ]);
    expect(app.serviceServers.ran).toHaveLength(2);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.runner.started).toEqual([]);
  });

  it('sets up no worktree, so migrates no database, for a task stopped during a service before mysql', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, []);
    // Ticks run in name order, so a key-prefix service named before mysql.
    app.services.files = [
      { name: 'cache', service: { ...redis, name: 'cache' } },
      { name: 'mysql', service: mysql },
    ];
    app.projects.setServices(card.projectId, ['cache', 'mysql'], ['cache', 'mysql']);
    app.toolchains.files = [{ name: 'php', toolchain: php }];
    app.projects.setToolchains(card.projectId, { toolchains: ['php'], buildPerTask: false }, ['php']);
    const run = app.serviceServers.run.bind(app.serviceServers);
    app.serviceServers.run = (command, env) => {
      if (command[0] === 'redis-cli') app.cards.save(killTask(app.cards.load(card.id), app.cards.context()));
      return run(command, env);
    };
    await app.launcher.launch(card, task);
    expect(app.serviceServers.ran.map((r) => r.command[0])).toEqual(['redis-cli']);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.runner.started).toEqual([]);
  });

  it('settles without failing a task again that was stopped while a service failed', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['mysql']);
    app.services.files = [{ name: 'mysql', service: mysql }];
    stopDuringCreate(app, card, { ok: false, output: 'Access denied' });
    await expect(app.launcher.launch(card, task)).resolves.toBeUndefined();
    expect(app.store.get(card.id)?.tasks[0]?.failure).not.toMatchObject({
      message: expect.stringContaining('Could not start the task') as string,
    });
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.runner.started).toEqual([]);
  });

  it('fails the task, with no worktree, when a ticked service does not answer', async () => {
    const app = fakeApp();
    const { card, task } = await ticked(app, ['redis']);
    app.serviceServers.silent.add('127.0.0.1:6380');
    await app.launcher.launch(card, task);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.runner.started).toEqual([]);
    expect(app.store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: expect.stringMatching(
        /^Could not start the task: Error: The service redis \(services\/redis.json\) does not answer on 127.0.0.1:6380\./,
      ) as string,
    });
  });

  it('makes no databases for a general card, which has no worktree', async () => {
    const app = fakeApp();
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    app.services.files = [{ name: 'redis', service: redis }];
    app.projects.setServices(project.id, ['redis'], ['redis']);
    const created = app.cards.save(
      createCard(
        { title: 'T', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'Build' }] },
        app.cards.context(),
      ),
    );
    const ready = app.cards.save(moveCardToReady(created, app.cards.context()));
    const plan = app.launcher.plan(ready, nextTask(ready));
    const card = { ...app.cards.save(startCard(ready, plan, app.cards.context())), projectId: project.id };
    await app.launcher.launch(card, workedTask(card.tasks[0] ?? nextTask(card)));
    expect(app.serviceServers.ran).toEqual([]);
    expect(app.runner.started).toHaveLength(1);
  });

  it('starts with a service that can be used, and with a broken one the project did not tick', async () => {
    for (const services of [['redis'], []]) {
      const app = fakeApp();
      const { card, task } = await ticked(app, services);
      await app.launcher.launch(card, task);
      expect(app.runner.started).toHaveLength(1);
    }
  });
});

describe(CardBackground.name, () => {
  it('tells every task where the card’s files are kept, and the card’s project when it has one', () => {
    const app = fakeApp();
    const background = new CardBackground(
      app.projectStore,
      app.attachmentFiles,
      app.store,
      new ProjectCatalogs(app.toolchains, app.services),
    );
    const card = createCard(
      { title: 'T', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'T' }] },
      app.cards.context(),
    ).card;
    expect(background.of(card)).toEqual({ attachmentsFolder: `/attachments/${card.id}` });
  });
});
