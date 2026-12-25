import { describe, expect, it } from 'vitest';
import type { CardReviewView } from '@agent-board/events';
import { TILE_REPLIES, UNDO_MS, suggestedReplies } from './suggested-replies';

const card = { work: 'repo', costUsd: 1, costLimitUsd: 5 } as const;

function replies(review: CardReviewView, extra: Partial<Parameters<typeof suggestedReplies>[0]> = {}) {
  return suggestedReplies({ ...card, review, ...extra });
}

const short = (list: ReturnType<typeof suggestedReplies>) => list.map((r) => `${r.from} ${r.tag}: ${r.text}`);

describe('suggestedReplies', () => {
  it('offers nothing for a card that does not wait on the user', () => {
    expect(suggestedReplies(card)).toEqual([]);
  });

  it('gives a sent reply a few seconds to be undone, and a tile room for its first two', () => {
    expect(UNDO_MS).toBe(5000);
    expect(TILE_REPLIES).toBe(2);
  });

  it('puts the agent’s replies first, then the board’s, and recommends the first', () => {
    const review: CardReviewView = {
      reason: 'chain_finished',
      summary: 's',
      rejectsTo: 'builder',
      replies: [
        { action: 'send_back', text: 'Cap the retries at 5' },
        { action: 'approve', text: 'Fine as is' },
        { action: 'stop', text: 'Not at a checkpoint' },
      ],
    };
    const list = replies(review);
    expect(short(list)).toEqual([
      'agent Send back: Cap the retries at 5',
      'agent Approve & open PR: Fine as is',
      'board Send back: Fix what your handoff note lists under Risks, then hand off again',
      'board Send back: Finish what your handoff note lists under Left, then hand off again',
    ]);
    expect(list.map((r) => r.recommended)).toEqual([true, false, false, false]);
    expect(list[0]).toMatchObject({
      call: { kind: 'send_back', comment: 'Cap the retries at 5' },
      toast: 'Sent back to builder',
    });
    expect(list[1]).toMatchObject({ call: { kind: 'approve' }, toast: 'Pull request opened' });
  });

  it('says what approving does: opens or updates a PR, approves general work, applies plan edits', () => {
    const finished: CardReviewView = { reason: 'chain_finished', summary: 's' };
    expect(replies(finished, { pullRequestUrl: 'u' })[0]).toMatchObject({
      tag: 'Approve & update PR',
      toast: 'Pull request updated',
    });
    expect(replies(finished, { work: 'general' })[0]).toMatchObject({ tag: 'Approve', toast: 'Approved' });
    expect(replies(finished)[2]).toMatchObject({ toast: 'Sent back to the agent' });
    expect(short(replies({ reason: 'plan_edit', summary: 's' }))).toEqual([
      'board Approve plan edits: Apply the plan edits',
      'board Send back: Keep the plan as it was and finish your task',
    ]);
  });

  it('passes or stops a checkpoint with the reply as its note', () => {
    const review: CardReviewView = {
      reason: 'checkpoint',
      summary: 's',
      checkpoint: { taskId: 't1', worktreePath: '/wt', then: 'fresh' },
      replies: [
        { action: 'approve', text: 'Go with version B' },
        { action: 'stop', text: 'Neither, keep the current theme' },
      ],
    };
    const list = replies(review);
    expect(short(list)).toEqual([
      'agent Pass: Go with version B',
      'agent Stop here: Neither, keep the current theme',
      'board Pass: Looks right, go on',
      'board Stop here: Not what I wanted, stop here',
    ]);
    expect(list[0]).toMatchObject({ call: { kind: 'approve', note: 'Go with version B' }, toast: 'Checkpoint passed' });
    expect(list[1]).toMatchObject({ call: { kind: 'stop', note: 'Neither, keep the current theme' } });
  });

  it('only sends a failed task back, and nothing that sends back or answers past the cost limit', () => {
    const failed: CardReviewView = {
      reason: 'task_failed',
      summary: 's',
      replies: [{ action: 'approve', text: 'Ship it' }],
    };
    expect(short(replies(failed))).toEqual([
      'board Send back: Keep going from where you stopped',
      'board Send back: Get the checks green, then stop and write your handoff note',
    ]);
    expect(replies({ reason: 'resume_failed', summary: 's' })).toHaveLength(2);
    expect(replies(failed, { costUsd: 6 })).toEqual([]);
    expect(short(replies({ reason: 'chain_finished', summary: 's' }, { costUsd: 6 }))).toEqual([
      'board Approve & open PR: Approve as is',
    ]);
  });

  it('sends blocking findings back first, with the comment that carries them, or approves anyway', () => {
    const blocking: CardReviewView = {
      reason: 'blocking_findings',
      summary: 's',
      rejectsTo: 'builder',
      blocking: { agent: 'reviewer', findings: ['Bug'], comment: 'The reviewer found problems:\n\n1. Bug' },
    };
    const list = replies(blocking);
    expect(short(list)).toEqual([
      'board Send back: The reviewer found problems:\n\n1. Bug',
      'board Approve anyway: The findings are not blocking: go on as is',
    ]);
    expect(list[0]).toMatchObject({ recommended: true, toast: 'Sent back to builder' });
    expect(list[1]).toMatchObject({ call: { kind: 'approve' }, toast: 'Approved despite the findings' });
    expect(short(replies({ reason: 'blocking_findings', summary: 's' }))).toEqual([
      'board Approve anyway: The findings are not blocking: go on as is',
    ]);
  });

  it('approves past a strict review’s notes, or sends them back to be fixed', () => {
    const list = replies({ reason: 'review_notes', summary: 's', rejectsTo: 'builder' });
    expect(short(list)).toEqual([
      'board Approve, notes noted: Noted: go on as is',
      'board Send back: Fix the review notes, then hand off again',
    ]);
    expect(list[0]).toMatchObject({ call: { kind: 'approve' }, toast: 'Approved past the notes' });
  });

  it('finishes a card that made no changes only as the last choice, whatever approvals the agent suggested', () => {
    const list = replies({
      reason: 'review_notes',
      summary: 's',
      rejectsTo: 'builder',
      noChanges: true,
      replies: [
        { action: 'approve', text: 'Hold until card 05 is merged' },
        { action: 'send_back', text: 'Card 05 is merged now' },
      ],
    });
    expect(short(list)).toEqual([
      'agent Send back: Card 05 is merged now',
      'board Send back: Fix the review notes, then hand off again',
      'board Finish without changes: Nothing needs to change: move it to Done',
    ]);
    expect(list.map((r) => r.recommended)).toEqual([true, false, false]);
    expect(list[2]?.call).toEqual({ kind: 'finish_without_changes' });
  });

  it('answers one question with its recommended answer, another the agent gave, or leaves it to the agent', () => {
    const review: CardReviewView = {
      reason: 'questions',
      summary: 's',
      questions: [{ text: 'Done cards too?', recommended: 'Yes', alternatives: ['No'] }],
    };
    const list = replies(review);
    expect(short(list)).toEqual([
      'agent Answer: Yes',
      'agent Answer: No',
      'board Answer: Decide for yourself and say what you chose',
    ]);
    expect(list.map((r) => r.call)).toEqual([
      { kind: 'answer', answers: ['Yes'] },
      { kind: 'answer', answers: ['No'] },
      { kind: 'answer', answers: ['Decide this yourself and say what you chose in your handoff note.'] },
    ]);
    expect(list[0]?.toast).toBe('Answers sent');
    expect(replies(review, { costUsd: 6 })).toEqual([]);
  });

  it('changes one answer at a time of several, keeping the rest as recommended', () => {
    const review: CardReviewView = {
      reason: 'questions',
      summary: 's',
      questions: [
        { text: 'Columns?', recommended: 'Title' },
        { text: 'Done cards?', recommended: 'Yes', alternatives: ['No'] },
      ],
    };
    const list = replies(review);
    expect(short(list)).toEqual([
      'agent Answers: All the recommended answers',
      'agent Answers: Q2: No; the rest as recommended',
      'board Answers: Decide for yourself and say what you chose',
    ]);
    expect(list[1]?.call).toEqual({ kind: 'answer', answers: ['Title', 'No'] });
    expect(replies({ reason: 'questions', summary: 's' })).toEqual([]);
  });
});
