import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { killTask } from '../domain/control.js';
import { taskDatabaseName } from '../domain/task-services.js';
import { fakeApp, FakePasswords, type FakeApp } from './fakes.test.js';
import type { Service } from './service-ports.js';
import { ANSWER_MS, TaskServices } from './task-services.js';

const mysql: Service = {
  name: 'mysql',
  host: '127.0.0.1',
  port: 3306,
  admin: { as: 'MYSQL_PWD', value: 'admin-secret' },
  create: ['mysql', "--execute=CREATE USER '{{task}}' IDENTIFIED BY '{{password}}'"],
  drop: ['mysql', '--execute=DROP DATABASE IF EXISTS {{task}}'],
  env: { DB_HOST: '{{host}}', DB_PORT: '{{port}}', DB_DATABASE: '{{task}}', DB_PASSWORD: '{{password}}' },
};
const redis: Service = {
  name: 'redis',
  host: '127.0.0.1',
  port: 6380,
  drop: ['redis-cli', '-p', '{{port}}', '{{task}}:*'],
  env: { REDIS_PREFIX: '{{task}}:' },
};

function running(app: FakeApp): Card {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard(
      { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks: [{ agent: 'builder', title: 'B' }] },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  return cards.save(startCard(ready, launcher.plan(ready, nextTask(ready)), cards.context()));
}

function setup() {
  const app = fakeApp();
  const card = running(app);
  const task = card.tasks[0] ?? nextTask(card);
  const services = new TaskServices(app.serviceServers, new FakePasswords(), app.cards, app.serviceCleanup);
  const created = () => app.store.history(card.id).filter((e) => e.type === 'task.service_created');
  return { app, card, task, services, name: taskDatabaseName(task.id), created };
}

describe(TaskServices.name, () => {
  it('drops then makes each service in tick order, records each, and gives their filled .env keys', async () => {
    const { app, card, task, services, name, created } = setup();
    const env = await services.prepare(card, task, [mysql, redis]);
    expect(env).toEqual({
      DB_HOST: '127.0.0.1',
      DB_PORT: '3306',
      DB_DATABASE: name,
      DB_PASSWORD: 'pw-secret',
      REDIS_PREFIX: `${name}:`,
    });
    expect(app.serviceServers.asked).toEqual([
      { host: '127.0.0.1', port: 3306, timeoutMs: ANSWER_MS },
      { host: '127.0.0.1', port: 6380, timeoutMs: ANSWER_MS },
    ]);
    expect(app.serviceServers.ran).toEqual([
      { command: ['mysql', `--execute=DROP DATABASE IF EXISTS ${name}`], env: { MYSQL_PWD: 'admin-secret' } },
      {
        command: ['mysql', `--execute=CREATE USER '${name}' IDENTIFIED BY 'pw-secret'`],
        env: { MYSQL_PWD: 'admin-secret' },
      },
      { command: ['redis-cli', '-p', '6380', `${name}:*`], env: {} },
    ]);
    expect(created()).toMatchObject([
      { taskId: task.id, service: 'mysql', name, host: '127.0.0.1', port: 3306 },
      { taskId: task.id, service: 'redis', name, host: '127.0.0.1', port: 6380 },
    ]);
    expect(JSON.stringify(created())).not.toContain('pw-secret');
    expect(JSON.stringify(created())).not.toContain('admin-secret');
  });

  it('records what it made for a task stopped during its create, and makes nothing more for it', async () => {
    const { app, card, task, services, name, created } = setup();
    const run = app.serviceServers.run.bind(app.serviceServers);
    app.serviceServers.run = (command, env) => {
      if (command.join(' ').includes('CREATE')) app.cards.save(killTask(app.cards.load(card.id), app.cards.context()));
      return run(command, env);
    };
    const env = await services.prepare(card, task, [mysql, redis]);
    expect(created()).toMatchObject([{ taskId: task.id, service: 'mysql', name, from: 'failed', to: 'failed' }]);
    expect(app.serviceServers.ran.map((r) => r.command[0])).toEqual(['mysql', 'mysql']);
    expect(env).toBeUndefined();
  });

  it('makes nothing for a task stopped before its first service, and gives no keys', async () => {
    const { app, card, task, services, created } = setup();
    app.cards.save(killTask(app.cards.load(card.id), app.cards.context()));
    expect(await services.prepare(card, task, [mysql])).toBeUndefined();
    expect(app.serviceServers.asked).toEqual([]);
    expect(app.serviceServers.ran).toEqual([]);
    expect(created()).toEqual([]);
  });

  it('gives the keys of a task stopped during its last service, whose databases are all made', async () => {
    const { app, card, task, services, name } = setup();
    const run = app.serviceServers.run.bind(app.serviceServers);
    app.serviceServers.run = (command, env) => {
      app.cards.save(killTask(app.cards.load(card.id), app.cards.context()));
      return run(command, env);
    };
    expect(await services.prepare(card, task, [redis])).toEqual({ REDIS_PREFIX: `${name}:` });
  });

  it('fails at a service that does not answer, recording nothing for it or those after it', async () => {
    const { app, card, task, services, created } = setup();
    app.serviceServers.silent.add('127.0.0.1:6380');
    await expect(services.prepare(card, task, [mysql, redis, mysql])).rejects.toThrow(
      'The service redis (services/redis.json) does not answer on 127.0.0.1:6380.',
    );
    expect(created()).toMatchObject([{ service: 'mysql' }]);
    expect(app.serviceServers.ran.map((r) => r.command[0])).toEqual(['mysql', 'mysql']);
  });

  it('fails with a failed create’s output, with the passwords masked, and records nothing', async () => {
    const { app, card, task, services, name, created } = setup();
    const create = `mysql --execute=CREATE USER '${name}' IDENTIFIED BY 'pw-secret'`;
    app.serviceServers.results.set(create, { ok: false, output: "ERROR: pw-secret admin-secret denied for '***'" });
    const failed = services.prepare(card, task, [mysql]);
    await expect(failed).rejects.toThrow(
      `could not make the database ${name}: it said: ERROR: *** *** denied for '***'`,
    );
    await failed.catch((error: unknown) => {
      expect(String(error)).not.toContain('pw-secret');
      expect(String(error)).not.toContain('admin-secret');
    });
    expect(created()).toEqual([]);
  });

  it('fails at a failed drop before running the create', async () => {
    const { app, card, task, services, name } = setup();
    app.serviceServers.results.set(`mysql --execute=DROP DATABASE IF EXISTS ${name}`, { ok: false, output: 'no' });
    await expect(services.prepare(card, task, [mysql])).rejects.toThrow(`could not drop the old database ${name}`);
    expect(app.serviceServers.ran).toHaveLength(1);
  });

  it('fails at a failed command of a service with no admin login', async () => {
    const { app, card, task, services, name } = setup();
    app.serviceServers.results.set(`redis-cli -p 6380 ${name}:*`, { ok: false, output: 'NOAUTH' });
    await expect(services.prepare(card, task, [redis])).rejects.toThrow('it said: NOAUTH.');
  });

  it('names a client that is not installed, never the rest of its command', async () => {
    const { app, card, task, services, name } = setup();
    const create = `mysql --execute=CREATE USER '${name}' IDENTIFIED BY 'pw-secret'`;
    app.serviceServers.results.set(create, { missing: true });
    const failed = services.prepare(card, task, [mysql]);
    await expect(failed).rejects.toThrow(
      'The service mysql (services/mysql.json) needs mysql, which is not installed.',
    );
    await failed.catch((error: unknown) => {
      expect(String(error)).not.toContain('pw-secret');
    });
  });
});
