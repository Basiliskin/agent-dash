import { describe, expect, it } from 'vitest';
import { describeFailure, describeReviewReason } from './failure-text.js';

describe('describeFailure', () => {
  it('says why a task failed, with the details each kind carries', () => {
    expect(describeFailure({ kind: 'time_limit', elapsedMs: 2, limitMs: 1 })).toBe('time limit');
    expect(describeFailure({ kind: 'cost_limit', costUsd: 6, limitUsd: 5 })).toBe('card cost limit ($6.00 of $5.00)');
    expect(describeFailure({ kind: 'cards_invalid', message: 'Card 2 has no goal' })).toBe('Card 2 has no goal');
    expect(describeFailure({ kind: 'handoff_note_incomplete', missing: ['left'] })).toBe('the handoff note lacks left');
    expect(describeFailure({ kind: 'turn_limit', turns: 40, limit: 40 })).toBe('turn limit (40)');
    expect(describeFailure({ kind: 'merge_unfinished', base: 'main' })).toBe('origin/main is not merged and committed');
  });
});

describe('describeReviewReason', () => {
  it('says why a card stopped for review', () => {
    expect(describeReviewReason({ kind: 'task_failed', taskId: 't' })).toBe('a task failed');
  });
});
