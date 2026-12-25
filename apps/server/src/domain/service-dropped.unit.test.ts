import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { serviceCreated } from './service-created.js';
import { dropFailure, isTaskDatabaseName, keptServices, listedTaskNames, serviceDropped } from './service-dropped.js';

const ctx = { at: '2026-12-25T10:00:00.000Z', nextId: () => 'e1' };
const card: Card = {
  id: 'c1',
  title: 'T',
  goal: 'G',
  work: { kind: 'repo', repoPath: '/repo' },
  column: 'needs_review',
  tasks: [{ id: 't1', agent: 'builder', title: 'Build', status: 'done' }],
};
const NAME = 'task_0123456789abcdef';
const mysql = { taskId: 't1', service: 'mysql', name: NAME, host: '127.0.0.1', port: 3306 };
const redis = { ...mysql, service: 'redis', port: 6380 };
const made = (kept: typeof mysql) => serviceCreated(card, kept.taskId, kept, ctx).events;

describe('isTaskDatabaseName', () => {
  it('takes only task_ and 16 hex digits', () => {
    expect(isTaskDatabaseName(NAME)).toBe(true);
    for (const other of ['task_', 'task_0123', `${NAME}0`, `x${NAME}`, 'task_0123456789ABCDEF', `${NAME}\n`, 'mysql'])
      expect(isTaskDatabaseName(other)).toBe(false);
  });
});

describe('listedTaskNames', () => {
  it('gives each task’s name once, from names and Redis keys, and nothing else on the server', () => {
    const lines = [NAME, `${NAME}:cache:a:b`, 'task_fedcba9876543210:x', 'task_list', 'task_list:1', 'shop', ''];
    expect(listedTaskNames(lines)).toEqual([NAME, 'task_fedcba9876543210']);
  });
});

describe('keptServices', () => {
  it('gives what was made and not dropped since, once for each service and place', () => {
    const moved = { ...mysql, port: 3307 };
    const dropped = serviceDropped(card, redis, undefined, ctx).events;
    const failed = serviceDropped(card, mysql, { error: 'no' }, ctx).events;
    const history = [made(mysql), made(redis), made(mysql), made(moved), dropped, failed].flat();
    expect(keptServices(history)).toEqual([mysql, moved]);
    expect(keptServices([...history, ...made(redis)])).toContainEqual(redis);
    expect(keptServices([])).toEqual([]);
  });
});

describe('dropFailure', () => {
  it('keeps the exit code and the first line, with the admin login masked', () => {
    const output = "\n  ERROR 1045: denied for 'admin-pw'\nmore\n";
    expect(dropFailure({ output, exitCode: 1 }, 'admin-pw')).toEqual({
      exitCode: 1,
      error: "ERROR 1045: denied for '***'",
    });
  });

  it('says when it printed nothing, with no exit code for a command that was stopped', () => {
    expect(dropFailure({ output: '' }, '')).toEqual({ error: 'it printed nothing' });
  });
});

describe('serviceDropped', () => {
  it('records the drop, or its failure, and leaves the card as it was', () => {
    const done = serviceDropped(card, mysql, undefined, ctx);
    expect(done.card).toBe(card);
    expect(done.events).toEqual([
      {
        id: 'e1',
        at: ctx.at,
        cardId: 'c1',
        actor: { kind: 'server' },
        agent: 'builder',
        from: 'done',
        to: 'done',
        type: 'task.service_dropped',
        ...mysql,
      },
    ]);
    expect(serviceDropped(card, mysql, { exitCode: 1, error: 'no' }, ctx).events).toMatchObject([
      { type: 'task.service_drop_failed', name: NAME, exitCode: 1, error: 'no' },
    ]);
  });
});
