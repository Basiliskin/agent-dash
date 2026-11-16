import { describe, expect, it } from 'vitest';
import type { SendBackDraft } from '@agent-board/events';
import { draftNote } from './send-back-draft';

const at = '2026-11-16T11:00:00.000Z';
const comment = 'You were interrupted by a server restart. Build variant A.';
const written: SendBackDraft = { id: 'd1', status: 'written', requestedAt: at, comment, costUsd: 0.031 };

describe('draftNote', () => {
  it('offers nothing without a draft, or when the draft failed', () => {
    expect(draftNote(undefined, '', undefined)).toEqual({ kind: 'none' });
    const failed: SendBackDraft = { id: 'd1', status: 'failed', requestedAt: at, message: 'exit 1' };
    expect(draftNote(failed, '', undefined)).toEqual({ kind: 'none' });
  });

  it('says the draft is being written while the box is empty, and keeps quiet once the user writes', () => {
    const drafting: SendBackDraft = { id: 'd1', status: 'drafting', requestedAt: at };
    expect(draftNote(drafting, ' ', undefined)).toEqual({ kind: 'writing' });
    expect(draftNote(drafting, 'Try again', undefined)).toEqual({ kind: 'none' });
  });

  it('fills the empty box once, then says the box holds the suggestion and what it cost', () => {
    expect(draftNote(written, '', undefined)).toEqual({ kind: 'fill', comment });
    expect(draftNote(written, comment, 'd1')).toEqual({ kind: 'suggested', cost: '$0.03' });
  });

  it('never fills over the user’s text, even text they deleted, and offers the draft instead', () => {
    expect(draftNote(written, 'My own words', undefined)).toEqual({
      kind: 'offer',
      comment,
      label: 'Replace my text with the suggested comment',
    });
    expect(draftNote(written, '', 'd1')).toEqual({ kind: 'offer', comment, label: 'Use the suggested comment' });
  });

  it('fills the box again for a new draft after the task failed again', () => {
    expect(draftNote({ ...written, id: 'd2' }, '', 'd1')).toEqual({ kind: 'fill', comment });
  });
});
