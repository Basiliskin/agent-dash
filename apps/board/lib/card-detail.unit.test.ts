import { describe, expect, it } from 'vitest';
import type { CardDetailView, SessionLineView } from '@agent-board/events';
import { applyLiveItem, describeLine, mergeSessionLines } from './card-detail';

const line = (id: string, extra: Partial<SessionLineView> = {}): SessionLineView => ({
  id,
  taskId: 't',
  at: 'now',
  kind: 'assistant_text',
  text: id,
  ...extra,
});

const card: CardDetailView = {
  id: 'c',
  title: 'T',
  column: 'running',
  goal: 'G',
  repoPath: '/r',
  tasks: [],
  sessionLines: [line('1.0')],
};

describe('mergeSessionLines', () => {
  it('appends new lines and skips ones already shown', () => {
    expect(mergeSessionLines([line('1.0')], [line('1.0'), line('2.0')]).map((l) => l.id)).toEqual(['1.0', '2.0']);
  });
});

describe('applyLiveItem', () => {
  it('adds live session lines without reloading', () => {
    const next = applyLiveItem(card, { type: 'session_lines', lines: [line('2.0')] });
    expect(next.reload).toBe(false);
    expect(next.card.sessionLines.map((l) => l.id)).toEqual(['1.0', '2.0']);
  });

  it('moves the card and asks for a reload on a column change', () => {
    const next = applyLiveItem(card, { type: 'card_changed', column: 'needs_review' });
    expect(next).toEqual({ card: { ...card, column: 'needs_review' }, reload: true });
  });
});

describe('describeLine', () => {
  it('labels each kind, shows errors in red and background lines quietly', () => {
    expect(describeLine(line('a'))).toEqual({ label: 'Agent', tone: 'normal' });
    expect(describeLine(line('a', { kind: 'tool_call' }))).toEqual({ label: 'Tool', tone: 'normal' });
    expect(describeLine(line('a', { kind: 'tool_result' }))).toEqual({ label: 'Output', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'rate_limit' }))).toEqual({ label: 'Usage', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'other' }))).toEqual({ label: 'Other', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'tool_result', isError: true }))).toEqual({ label: 'Output', tone: 'error' });
    expect(describeLine(line('a', { kind: 'result', isError: false }))).toEqual({ label: 'Result', tone: 'normal' });
  });
});
