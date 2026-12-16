import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import { movedToReady, startedByProject, waitsLine } from './backlog-trace.js';

const base = { id: 'e', at: 'T', cardId: 'c', from: 'backlog', to: 'ready' } as const;
const created: Extract<BoardEvent, { type: 'card.created' }> = {
  id: 'e',
  at: 'T',
  cardId: 'c',
  type: 'card.created',
  actor: { kind: 'server' },
  title: 'T',
  goal: 'G',
  tasks: [],
};

describe('movedToReady', () => {
  it('says who moved the card: the user, the project’s Backlog setting, or the blocker that cleared', () => {
    const user = { kind: 'user' } as const;
    const server = { kind: 'server' } as const;
    expect(movedToReady({ ...base, type: 'card.moved_to_ready', actor: user })).toBe('Moved to Ready');
    expect(movedToReady({ ...base, type: 'card.moved_to_ready', actor: server, byProject: true })).toBe(
      'Moved to Ready by its project’s Backlog setting',
    );
    expect(movedToReady({ ...base, type: 'card.moved_to_ready', actor: server, unblockedBy: 'b' })).toBe(
      'Moved to Ready: card b cleared the way',
    );
  });
});

describe('waitsLine', () => {
  it('says why a new card waits in Backlog, and nothing for one that does not', () => {
    expect(waitsLine(created)).toBe('');
    expect(waitsLine({ ...created, waitsInBacklog: 'untrusted author' })).toBe('. Waits in Backlog: untrusted author');
  });
});

describe('startedByProject', () => {
  it('marks a tile whose card its project moved to Ready, and no other', () => {
    const byUser = { ...base, type: 'card.moved_to_ready', actor: { kind: 'user' } } as const;
    expect(startedByProject([created, byUser])).toEqual({});
    expect(startedByProject([created, { ...byUser, actor: { kind: 'server' }, byProject: true }])).toEqual({
      startedByProject: true,
    });
  });
});
