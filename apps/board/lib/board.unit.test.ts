import { describe, expect, it } from 'vitest';
import { canMoveToReady, groupCardsByColumn } from './board';

describe('groupCardsByColumn', () => {
  it('puts each card in its column, keeping order, with every column present', () => {
    const a = { id: 'a', title: 'A', column: 'backlog' } as const;
    const b = { id: 'b', title: 'B', column: 'running' } as const;
    const c = { id: 'c', title: 'C', column: 'backlog' } as const;
    expect(groupCardsByColumn([a, b, c])).toEqual({
      backlog: [a, c],
      ready: [],
      running: [b],
      needs_review: [],
      done: [],
    });
  });
});

describe('canMoveToReady', () => {
  it('allows only Backlog cards', () => {
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'backlog' })).toBe(true);
    expect(canMoveToReady({ id: 'a', title: 'A', column: 'running' })).toBe(false);
  });
});
