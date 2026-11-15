import { describe, expect, it } from 'vitest';
import type { LessonView } from '@agent-board/events';
import {
  ACTION_LABELS,
  BUSY_LABELS,
  isOpen,
  lessonActions,
  lessonSummary,
  lessonsToReview,
  lineCount,
  lineDiff,
  waitsForUser,
} from './lessons';

const lesson = (status: LessonView['status'], extra: Partial<LessonView> = {}): LessonView => ({
  id: `l-${status}`,
  agent: 'builder',
  cardId: 'c',
  cardTitle: 'Add route',
  comment: 'Run the tests',
  status,
  requestedAt: '2026-11-13T10:00:00.000Z',
  ...extra,
});

const proposal = (baseRole: string, role: string) =>
  lesson('proposed', { draft: { kind: 'proposed', baseRole, role, why: 'Test first.', costUsd: 0.0042 } });

describe('lineCount', () => {
  it('counts lines without the empty one after a final newline', () => {
    expect([lineCount('a\nb\n'), lineCount('a\nb'), lineCount('')]).toEqual([2, 2, 0]);
  });
});

describe('lineDiff', () => {
  it('keeps common lines and marks what the proposal removes and adds', () => {
    expect(lineDiff('a\nb\nc\n', 'a\nB\nc\nd\n')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'd' },
    ]);
  });

  it('handles an empty side and lines removed from the end', () => {
    expect(lineDiff('', 'x\n')).toEqual([{ kind: 'added', text: 'x' }]);
    expect(lineDiff('x\ny\n', 'x\n')).toEqual([
      { kind: 'same', text: 'x' },
      { kind: 'removed', text: 'y' },
    ]);
    expect(lineDiff('a\nb\n', 'b\n')).toEqual([
      { kind: 'removed', text: 'a' },
      { kind: 'same', text: 'b' },
    ]);
  });
});

describe('isOpen', () => {
  it('keeps lessons not yet accepted or set aside', () => {
    const lessons = [
      lesson('drafting'),
      lesson('accepted'),
      lesson('discarded'),
      lesson('no_change', { agent: 'reviewer' }),
      lesson('draft_failed'),
    ];
    expect(isOpen(lesson('proposed'))).toBe(true);
    expect(lessons.filter(isOpen).map((l) => l.status)).toEqual(['drafting', 'no_change', 'draft_failed']);
  });
});

describe('waitsForUser', () => {
  it('waits on proposals, no-change answers and failed drafts, not on drafting or decided lessons', () => {
    expect(
      ['proposed', 'no_change', 'draft_failed'].every((s) => waitsForUser(lesson(s as LessonView['status']))),
    ).toBe(true);
    expect(waitsForUser(lesson('drafting'))).toBe(false);
    expect(waitsForUser(lesson('accepted'))).toBe(false);
  });
});

describe('lessonsToReview', () => {
  it('counts lessons waiting for the user, not ones still drafting or decided', () => {
    expect(lessonsToReview([lesson('drafting'), lesson('accepted')])).toBeUndefined();
    expect(lessonsToReview([lesson('proposed')])).toBe('1 agent change to review');
    expect(lessonsToReview([lesson('proposed'), lesson('no_change'), lesson('draft_failed')])).toBe(
      '3 agent changes to review',
    );
  });
});

describe('lessonActions', () => {
  it('offers what each status allows, and drafting again once accepting was refused', () => {
    expect(lessonActions(lesson('proposed'), false)).toEqual(['accept', 'discard']);
    expect(lessonActions(lesson('proposed'), true)).toEqual(['redraft', 'discard']);
    expect(lessonActions(lesson('no_change'), false)).toEqual(['dismiss']);
    expect(lessonActions(lesson('draft_failed'), false)).toEqual(['redraft', 'dismiss']);
    for (const status of ['drafting', 'accepted', 'discarded'] as const) {
      expect(lessonActions(lesson(status), false)).toEqual([]);
    }
    expect(ACTION_LABELS.redraft).toBe('Draft again');
  });
});

describe('lessonSummary', () => {
  it('says what the draft proposes, with its cost and line counts', () => {
    expect(lessonSummary(proposal('a\nb\n', 'a\nb\nc\n'))).toEqual({
      said: 'Test first.',
      cost: '$0.004',
      lines: '2 → 3 lines',
    });
  });

  it('shows no change with its reason and note, a failure, and a lesson still drafting', () => {
    const none = lesson('no_change', {
      draft: { kind: 'no_change', reason: 'Card only.', note: 'Raise maxTurns.', costUsd: 0.001 },
    });
    expect(lessonSummary(none)).toEqual({ said: 'No change: Card only.', cost: '$0.001', note: 'Raise maxTurns.' });
    const failed = lesson('draft_failed', { draft: { kind: 'failed', message: 'timed out' } });
    expect(lessonSummary(failed)).toEqual({ said: 'The draft failed: timed out' });
    expect(lessonSummary(lesson('drafting'))).toEqual({ said: 'Drafting…' });
    expect(lessonSummary(lesson('proposed'))).toEqual({ said: 'Drafting…' });
  });
});

describe('BUSY_LABELS', () => {
  it('gives every lesson choice a label for while the server takes it', () => {
    expect(Object.keys(BUSY_LABELS).sort()).toEqual(Object.keys(ACTION_LABELS).sort());
    expect(BUSY_LABELS.accept).toBe('Accepting…');
  });
});
