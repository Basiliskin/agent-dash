import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { pickToolServers } from './tool-server-picks.js';

const ctx = { at: '2026-11-16T10:00:00.000Z', nextId: () => 'e1' };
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
const picked = { got: ['playwright'], skipped: [{ name: 'db', reason: 'not on for this project' }] };

describe('pickToolServers', () => {
  it('records the servers a running task’s session gets and skips, once, until they change', () => {
    const first = pickToolServers(card, 't1', picked, ctx);
    expect(first.card.tasks[0]?.toolServers).toEqual(picked);
    expect(first.events).toEqual([
      {
        id: 'e1',
        type: 'task.tool_servers_picked',
        at: ctx.at,
        cardId: 'c1',
        actor: { kind: 'server' },
        taskId: 't1',
        agent: 'builder',
        from: 'running',
        to: 'running',
        ...picked,
      },
    ]);
    expect(pickToolServers(first.card, 't1', picked, ctx)).toEqual({ card: first.card, events: [] });
    const all = pickToolServers(first.card, 't1', { got: ['playwright', 'db'], skipped: [] }, ctx);
    expect(all.events).toHaveLength(1);
  });

  it('refuses a task that is not running', () => {
    expect(() => pickToolServers(card, 't2', picked, ctx)).toThrow('Task t2 is not running');
    expect(() => pickToolServers(card, 'nope', picked, ctx)).toThrow('Task nope is not running');
  });
});
