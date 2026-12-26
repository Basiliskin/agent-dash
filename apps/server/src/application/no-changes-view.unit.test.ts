import { describe, expect, it } from 'vitest';
import { finishedChain } from '../domain/fixtures.test.js';
import { withNoChanges } from './no-changes-view.js';

describe('withNoChanges', () => {
  const card = finishedChain();
  const review = { reason: 'chain_finished', summary: 'All good', rejectsTo: 'builder' } as const;
  const leaving = (left: string) => ({
    ...card,
    tasks: card.tasks.map((t) => ({ ...t, handoffNote: { done: 'd', found: 'f', left, risks: 'r' } })),
  });

  it('says what the agent a send-back goes to left to do, and keeps why else the card waits', () => {
    const waiting = leaving('- Merge card 05, then send this back\n- More');
    const nothing = 'builder committed nothing. Left to do: Merge card 05, then send this back';
    expect(withNoChanges(waiting, review)).toEqual({ ...review, noChanges: true, summary: nothing });
    const noted = { ...review, reason: 'review_notes', summary: 'reviewer has 1 note for you' } as const;
    expect(withNoChanges(waiting, noted).summary).toBe(`${nothing} (reviewer has 1 note for you)`);
  });

  it('says only that nothing was committed when nothing was left, or no agent is known', () => {
    expect(withNoChanges(leaving(''), review).summary).toBe('builder committed nothing');
    expect(withNoChanges(card, { reason: 'chain_finished', summary: 's' }).summary).toBe('The agent committed nothing');
  });
});
