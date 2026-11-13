import { describe, expect, it } from 'vitest';
import type { CardColumn } from '@agent-board/events';
import { BOARD_COLUMNS, columnLabel } from './board-columns';

describe('BOARD_COLUMNS', () => {
  it('lists the five columns in board order', () => {
    expect(BOARD_COLUMNS.map((c) => c.id)).toEqual(['backlog', 'ready', 'running', 'needs_review', 'done']);
  });
});

describe('columnLabel', () => {
  it('returns the human label for a column', () => {
    expect(columnLabel('needs_review')).toBe('Needs review');
  });

  it('throws for a column the board does not know', () => {
    expect(() => columnLabel('archived' as CardColumn)).toThrow('Unknown card column: archived');
  });
});
