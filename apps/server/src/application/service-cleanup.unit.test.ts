import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCard, type Card } from '../domain/card.js';
import { serviceCreated } from '../domain/service-created.js';
import { taskDatabaseName } from '../domain/task-services.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { ServiceCleanup } from './service-cleanup.js';
import type { Service, ServiceRun } from './service-ports.js';

const mysql: Service = {
  name: 'mysql',
  host: '127.0.0.1',
  port: 3306,
  admin: { as: 'MYSQL_PWD', value: 'admin-secret' },
  drop: ['mysql', 'DROP {{task}}'],
  list: ['mysql', '--port={{port}}', 'SHOW'],
  env: {},
};
const redis: Service = {
  name: 'redis',
  host: '127.0.0.1',
  port: 6380,
  drop: ['redis-cli', '{{task}}:*'],
  list: ['redis-cli', '--scan'],
  env: {},
};
const LIST_MYSQL = 'mysql --port=3306 SHOW';
const LIST_REDIS = 'redis-cli --scan';

let ids = 0;
/** Ids as real ones are, since only a name made from one is ever dropped. */
const nextId = () => `${(ids += 1).toString(16).padStart(8, '0')}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;

/** A card whose two tasks each had a worktree, with their names on the services. */
function setup(work: Card['work'] = { kind: 'repo', repoPath: '/repo' }) {
  const app = fakeApp();
  app.services.files = [mysql, redis].map((service) => ({ name: service.name, service }));
  const tasks = [
    { agent: 'builder', title: 'B' },
    { agent: 'reviewer', title: 'R' },
  ];
  const { card, events } = createCard({ title: 'T', goal: 'G', work, tasks }, { at: 'now', nextId });
  const worked = {
    ...card,
    tasks: card.tasks.map((t) => ({ ...t, worktreePath: `/wt/${t.id}`, branch: `b/${t.id}` })),
  };
  app.cards.save({ card: worked, events });
  const names = card.tasks.map((t) => taskDatabaseName(t.id));
  return { app, card: worked, first: names[0] ?? '', second: names[1] ?? '' };
}

function make(app: FakeApp, card: Card, index: number, { name: service, host, port }: Service): void {
  const taskId = card.tasks[index]?.id ?? '';
  const created = { service, name: taskDatabaseName(taskId), host, port };
  app.cards.save(serviceCreated(app.cards.load(card.id), taskId, created, app.cards.context()));
}

const drops = (app: FakeApp) => app.store.events.filter((e) => e.type.startsWith('task.service_drop'));
const commands = (app: FakeApp) => app.serviceServers.ran.map((r) => r.command.join(' '));

beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockReturnValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe(`${ServiceCleanup.name} after a card’s worktrees go`, () => {
  it('drops what each task still keeps, as the admin, and records each on its task', async () => {
    const { app, card, first, second } = setup();
    make(app, card, 0, mysql);
    make(app, card, 0, redis);
    make(app, card, 1, mysql);
    await app.policy.removeWorktrees(card);
    expect(app.workspaces.removed).toHaveLength(2);
    expect(app.serviceServers.ran).toEqual([
      { command: ['mysql', `DROP ${first}`], env: { MYSQL_PWD: 'admin-secret' } },
      { command: ['redis-cli', `${first}:*`], env: {} },
      { command: ['mysql', `DROP ${second}`], env: { MYSQL_PWD: 'admin-secret' } },
    ]);
    expect(drops(app)).toMatchObject([
      { type: 'task.service_dropped', taskId: card.tasks[0]?.id, service: 'mysql', name: first, port: 3306 },
      { type: 'task.service_dropped', taskId: card.tasks[0]?.id, service: 'redis', name: first, port: 6380 },
      { type: 'task.service_dropped', taskId: card.tasks[1]?.id, service: 'mysql', name: second },
    ]);
    await app.serviceCleanup.dropFor(card);
    expect(drops(app)).toHaveLength(3);
  });

  it('asks nothing of any service for a card that has nothing there', async () => {
    const { app, card } = setup();
    const list = vi.spyOn(app.services, 'list');
    await app.serviceCleanup.dropFor(card);
    expect(list).not.toHaveBeenCalled();
    expect(app.serviceServers.asked).toEqual([]);
  });

  it('records a failed drop with its exit code and first line, the admin login masked, and never rejects', async () => {
    const { app, card, first } = setup();
    make(app, card, 0, mysql);
    make(app, card, 0, redis);
    const denied = { ok: false, output: 'ERROR 1045: admin-secret denied\nmore', exitCode: 1 } as const;
    app.serviceServers.results.set(`mysql DROP ${first}`, denied);
    app.serviceServers.results.set(`redis-cli ${first}:*`, { ok: false, output: 'NOAUTH', exitCode: 1 });
    await app.serviceCleanup.dropFor(card);
    expect(drops(app)).toMatchObject([
      { type: 'task.service_drop_failed', exitCode: 1, error: 'ERROR 1045: *** denied' },
      { type: 'task.service_drop_failed', exitCode: 1, error: 'NOAUTH' },
    ]);
    expect(JSON.stringify(app.store.events)).not.toContain('admin-secret');
  });

  it.each<[string, (app: FakeApp, name: string) => void]>([
    ['there is no service file services/mysql.json', (app) => (app.services.files = [])],
    [
      'services/mysql.json cannot be used: it is not JSON',
      (app) => (app.services.files = [{ name: 'mysql', problem: 'it is not JSON' }]),
    ],
    ['there is no service file', (app) => (app.services.list = () => Promise.reject(new Error('EACCES')))],
    ['it did not answer', (app) => app.serviceServers.silent.add('127.0.0.1:3306')],
    ['mysql is not installed', (app, name) => app.serviceServers.results.set(`mysql DROP ${name}`, { missing: true })],
    [
      'the board could not run its drop command',
      (app) => (app.serviceServers.run = () => Promise.reject(new Error('admin-secret'))),
    ],
  ])('records why a drop never ran: %s', async (error, breaks) => {
    const { app, card, first } = setup();
    make(app, card, 0, mysql);
    breaks(app, first);
    await app.serviceCleanup.dropFor(card);
    expect(drops(app)).toMatchObject([
      { type: 'task.service_drop_failed', error: expect.stringContaining(error) as string },
    ]);
  });

  it('never drops a name that is not a task’s', async () => {
    const { app, card } = setup();
    const taskId = card.tasks[0]?.id ?? '';
    const shop = { service: 'mysql', name: 'shop', host: '127.0.0.1', port: 3306 };
    app.cards.save(serviceCreated(card, taskId, shop, app.cards.context()));
    await app.serviceCleanup.dropFor(card);
    expect(app.serviceServers.ran).toEqual([]);
    expect(drops(app)).toMatchObject([{ error: "its name is not a task's, so nothing was dropped" }]);
  });
});

describe(`${ServiceCleanup.name} when the server starts`, () => {
  it('drops what is listed for this board’s tasks with no worktree, and nothing else', async () => {
    const { app, card, first, second } = setup();
    app.workspaces.left = new Set([`/wt/${String(card.tasks[1]?.id)}`]);
    app.serviceServers.printed.set(LIST_MYSQL, [first, first, second, 'task_ffffffffffffffff', 'task_list', 'shop']);
    app.serviceServers.printed.set(LIST_REDIS, [`${first}:cache:a`, `${first}:b`, `${second}:c`]);
    app.serviceCleanup.onApplicationBootstrap();
    await settle();
    expect(commands(app)).toEqual([`mysql DROP ${first}`, `redis-cli ${first}:*`]);
    expect(drops(app)).toMatchObject([
      { type: 'task.service_dropped', cardId: card.id, taskId: card.tasks[0]?.id, service: 'mysql' },
      { type: 'task.service_dropped', cardId: card.id, taskId: card.tasks[0]?.id, service: 'redis' },
    ]);
  });

  it('takes a task that never got a worktree as having none, and leaves general cards alone', async () => {
    const { app, card, first } = setup();
    app.cards.save({
      card: { ...card, tasks: card.tasks.map(({ id, agent, title, status }) => ({ id, agent, title, status })) },
      events: [],
    });
    app.serviceServers.printed.set(LIST_MYSQL, [first]);
    await app.serviceCleanup.sweep();
    expect(commands(app)).toEqual([`mysql DROP ${first}`]);

    const general = setup({ kind: 'general' });
    general.app.workspaces.left = new Set();
    general.app.serviceServers.printed.set(LIST_MYSQL, [general.first]);
    await general.app.serviceCleanup.sweep();
    expect(general.app.serviceServers.ran).toEqual([]);
  });

  it('skips a service with no list, a broken file, and one that does not answer', async () => {
    const { app, first } = setup();
    app.workspaces.left = new Set();
    const { name, host, port, drop, env } = redis;
    app.services.files = [
      { name: 'mysql', service: mysql },
      { name: 'odd', problem: 'it is not JSON' },
      { name: 'redis', service: { name, host, port, drop, env } },
    ];
    app.serviceServers.printed.set(LIST_MYSQL, [first]);
    app.serviceServers.silent.add('127.0.0.1:3306');
    await app.serviceCleanup.sweep();
    expect(app.serviceServers.asked).toHaveLength(1);
    expect(app.serviceServers.ran).toEqual([]);
  });

  it('logs a service it cannot list, and a sweep that cannot run at all', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const { app } = setup();
    app.services.files = [{ name: 'mysql', service: mysql }];
    await app.serviceCleanup.sweep();
    expect(warn).toHaveBeenLastCalledWith('Could not list what tasks left on the service mysql (services/mysql.json)');
    app.services.list = () => Promise.reject(new Error('EACCES'));
    app.serviceCleanup.onApplicationBootstrap();
    await settle();
    expect(warn).toHaveBeenLastCalledWith('Could not look for databases left by tasks: Error: EACCES');
  });

  it('leaves the databases of a task that started meanwhile, which has them before its worktree', async () => {
    const { app, first } = setup();
    app.workspaces.left = new Set();
    app.serviceServers.printed.set(LIST_MYSQL, [first]);
    const sweeping = app.serviceCleanup.sweep();
    await app.serviceCleanup.claim(first);
    await sweeping;
    expect(app.serviceServers.ran).toEqual([]);
  });

  it('makes a task that starts during its drop wait until the drop is done', async () => {
    const { app, first } = setup();
    app.workspaces.left = new Set();
    app.serviceServers.printed.set(LIST_MYSQL, [first]);
    let finish: (ran: ServiceRun) => void = vi.fn();
    app.serviceServers.run = () => new Promise((resolve) => (finish = resolve));
    const sweeping = app.serviceCleanup.sweep();
    await settle();
    let started = false;
    const claiming = app.serviceCleanup.claim(first).then(() => (started = true));
    await settle();
    expect(started).toBe(false);
    finish({ ok: true });
    await Promise.all([sweeping, claiming]);
    expect(started).toBe(true);
  });
});
