import { describe, expect, it } from 'vitest';
import type { AutoEvent, BoardEvent } from '@agent-board/events';
import type { Card } from '../../domain/card.js';
import { cardTrace } from '../card-trace.js';
import { describeAutoEvent, isAutoEvent } from './auto-trace.js';

const card: Card = {
  id: 'c',
  title: 'T',
  goal: 'G',
  work: { kind: 'repo', repoPath: '/r' },
  column: 'running',
  tasks: [{ id: 'b', agent: 'builder', title: 'Build', status: 'running' }],
};
const base = { cardId: 'c', id: 'e', at: '01' } as const;
const user = { kind: 'user' } as const;

describe('describeAutoEvent', () => {
  it('says what the user did to the card’s Auto, and which of Auto’s replies did not go', () => {
    const set = (auto: boolean | null): AutoEvent => ({ ...base, type: 'card.auto_set', actor: user, auto });
    expect(isAutoEvent(set(true))).toBe(true);
    const lines: AutoEvent[] = [
      set(true),
      set(false),
      set(null),
      { ...base, type: 'card.auto_undone', actor: user, stopEventId: 's', reply: 'Approve' },
      {
        ...base,
        type: 'card.auto_failed',
        actor: { kind: 'server' },
        stopEventId: 's',
        reply: 'Approve',
        message: 'push rejected',
      },
    ];
    expect(lines.map((e) => describeAutoEvent(e))).toEqual([
      'Turned Auto on for this card',
      'Turned Auto off for this card',
      'Auto follows Settings again',
      'Undid Auto’s reply: Approve',
      'Auto’s reply failed: Approve. push rejected',
    ]);
  });
});

describe('the trace of what Auto decided', () => {
  it('names Auto on the decisions it made for the user', () => {
    const events: BoardEvent[] = [
      { ...base, type: 'card.auto_set', actor: user, auto: false },
      {
        ...base,
        type: 'card.rejected',
        actor: user,
        from: 'needs_review',
        to: 'running',
        comment: 'Free the port',
        returnedToTaskId: 'b',
        auto: true,
      },
      {
        ...base,
        type: 'card.questions_answered',
        actor: user,
        from: 'needs_review',
        to: 'running',
        taskId: 'b',
        agent: 'builder',
        answers: [{ question: 'Slim?', answer: 'No' }],
        auto: true,
      },
      { ...base, type: 'card.approved', actor: user, from: 'needs_review', to: 'done' },
    ];
    expect(cardTrace(card, events, []).map((e) => e.text)).toEqual([
      'Turned Auto off for this card',
      'Auto: Rejected: Free the port',
      'Auto answered: 1. Slim? No',
      'Approved',
    ]);
  });
});
