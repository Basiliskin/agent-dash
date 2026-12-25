import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { serviceCreated } from './service-created.js';

const ctx = { at: '2026-12-25T10:00:00.000Z', nextId: () => 'e1' };
const card: Card = {
  id: 'c1',
  title: 'T',
  goal: 'G',
  work: { kind: 'general' },
  column: 'running',
  tasks: [
    { id: 't1', agent: 'builder', title: 'Build', status: 'running' },
    { id: 't2', agent: 'reviewer', title: 'Review', status: 'pending' },
  ],
};
const mysql = { service: 'mysql', name: 'task_0123456789abcdef', host: '127.0.0.1', port: 3306 };

describe('serviceCreated', () => {
  it('records the service made for the running task, leaving the card as it was', () => {
    expect(serviceCreated(card, 't1', mysql, ctx)).toEqual({
      card,
      events: [
        {
          id: 'e1',
          type: 'task.service_created',
          at: ctx.at,
          cardId: 'c1',
          actor: { kind: 'server' },
          taskId: 't1',
          agent: 'builder',
          from: 'running',
          to: 'running',
          ...mysql,
        },
      ],
    });
  });

  it('refuses a task that is not running', () => {
    expect(() => serviceCreated(card, 't2', mysql, ctx)).toThrow('Task t2 is not running');
    expect(() => serviceCreated(card, 'gone', mysql, ctx)).toThrow('Task gone is not running');
  });
});
