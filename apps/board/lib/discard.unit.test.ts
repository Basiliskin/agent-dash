import { describe, expect, it } from 'vitest';
import type { CardReviewView, ChainStepView } from '@agent-board/events';
import { canDiscard, columnText, discardQuestion, wasDiscarded } from './discard';

const failed = (reason: CardReviewView['reason']) => ({
  column: 'needs_review' as const,
  review: { reason, summary: 'x' } as CardReviewView,
});

const step = (status: ChainStepView['status']): ChainStepView => ({ taskId: status, agent: 'builder', status });

describe('canDiscard', () => {
  it('is true only in Needs review on a failed task', () => {
    expect(canDiscard(failed('task_failed'))).toBe(true);
    expect(canDiscard(failed('resume_failed'))).toBe(true);
    expect(canDiscard(failed('chain_finished'))).toBe(false);
    expect(canDiscard(failed('questions'))).toBe(false);
    expect(canDiscard({ column: 'needs_review' })).toBe(false);
    expect(canDiscard({ ...failed('task_failed'), column: 'done' })).toBe(false);
  });
});

describe('discardQuestion', () => {
  it('says what is kept: branches for repo work, the folder for general work', () => {
    expect(discardQuestion({ title: 'Fix it', work: 'repo' })).toBe(
      'Discard “Fix it”? No agent runs on it again and nothing is pushed. Its branches and history are kept, ' +
        'and it moves to Done, where you can archive or delete it.',
    );
    expect(discardQuestion({ title: 'Ask', work: 'general' })).toContain('Its folder and history are kept');
  });
});

describe('wasDiscarded and columnText', () => {
  it('marks a Done card whose last task that ran failed', () => {
    const discarded = { column: 'done' as const, chain: [step('failed'), step('cancelled')] };
    expect(wasDiscarded(discarded)).toBe(true);
    expect(columnText(discarded)).toBe('Done · discarded');
  });

  it('leaves approved cards, empty chains and other columns as they are', () => {
    const approved = { column: 'done' as const, chain: [step('done'), step('cancelled')] };
    expect(wasDiscarded(approved)).toBe(false);
    expect(columnText(approved)).toBe('Done');
    expect(wasDiscarded({ column: 'done', chain: [] })).toBe(false);
    expect(wasDiscarded({ column: 'needs_review', chain: [step('failed')] })).toBe(false);
    expect(columnText({ column: 'needs_review', chain: [step('failed')] })).toBe('Needs review');
  });
});
