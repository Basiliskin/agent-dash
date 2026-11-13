import { describe, expect, it } from 'vitest';
import { canMoveToReady, groupCardsByColumn, waitingNote } from './board';

describe('groupCardsByColumn', () => {
  it('puts each card in its column, keeping order, with every column present', () => {
    const a = { id: 'a', title: 'A', column: 'backlog', agent: 'builder' } as const;
    const b = { id: 'b', title: 'B', column: 'running', agent: 'builder' } as const;
    const c = { id: 'c', title: 'C', column: 'backlog', agent: 'builder' } as const;
    expect(groupCardsByColumn([a, b, c])).toEqual({
      backlog: [a, c],
      ready: [],
      running: [b],
      needs_review: [],
      done: [],
    });
  });
});

describe('waitingNote', () => {
  it('tells a card in Ready that it waits for a slot, and says nothing for other columns', () => {
    expect(waitingNote({ id: 'a', title: 'A', column: 'ready', agent: 'builder' })).toBe('Waiting for a free slot');
    expect(waitingNote({ id: 'a', title: 'A', column: 'running', agent: 'builder' })).toBeUndefined();
  });
});

describe('canMoveToReady', () => {
  it('allows only Backlog cards', () => {
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'backlog', agent: 'builder' })).toBe(true);
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'running', agent: 'builder' })).toBe(false);
  });
});
