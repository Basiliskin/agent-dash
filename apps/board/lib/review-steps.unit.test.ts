import { describe, expect, it } from 'vitest';
import type { AgentView } from '@agent-board/events';
import {
  addStep,
  addableReviewers,
  moveStep,
  removeStep,
  reviewStepRows,
  reviewToSave,
  reviewerNames,
  stepStrictness,
  STRICTNESS_CHOICES,
} from './review-steps';

const agent = (name: string, reviews?: true): AgentView =>
  ({ name, ...(reviews ? { reviews } : {}) }) as unknown as AgentView;

describe('review steps', () => {
  it('offers only the agents that review, and those not yet steps', () => {
    const names = reviewerNames([agent('builder'), agent('reviewer', true), agent('security-reviewer', true)]);
    expect(names).toEqual(['reviewer', 'security-reviewer']);
    expect(addableReviewers([{ agent: 'reviewer' }], names)).toEqual(['security-reviewer']);
  });

  it('marks a step whose agent no longer reviews, and drops it on save', () => {
    const rows = reviewStepRows(
      { steps: [{ agent: 'reviewer', strictness: 'light' }, { agent: 'old' }], strictness: 'normal' },
      ['reviewer'],
    );
    expect(rows).toEqual([
      { agent: 'reviewer', strictness: 'light' },
      { agent: 'old', gone: true },
    ]);
    expect(reviewToSave(rows, 'strict')).toEqual({
      steps: [{ agent: 'reviewer', strictness: 'light' }],
      strictness: 'strict',
    });
  });

  it('adds, removes and moves steps, keeping the order at either end', () => {
    const rows = addStep(addStep([], 'a'), 'b');
    expect(rows).toEqual([{ agent: 'a' }, { agent: 'b' }]);
    expect(moveStep(rows, 'b', -1)).toEqual([{ agent: 'b' }, { agent: 'a' }]);
    expect(moveStep(rows, 'a', 1)).toEqual([{ agent: 'b' }, { agent: 'a' }]);
    expect(moveStep(rows, 'a', -1)).toEqual(rows);
    expect(moveStep(rows, 'b', 1)).toEqual(rows);
    expect(moveStep(rows, 'ghost', 1)).toEqual(rows);
    expect(removeStep(rows, 'a')).toEqual([{ agent: 'b' }]);
    expect(reviewToSave(rows, 'normal')).toEqual({ steps: rows, strictness: 'normal' });
  });

  it('holds a step to its own strictness, or back to the project’s', () => {
    const rows = [{ agent: 'a' }, { agent: 'b', gone: true as const }];
    const strict = stepStrictness(rows, 'a', 'strict');
    expect(strict).toEqual([{ agent: 'a', strictness: 'strict' }, rows[1]]);
    expect(stepStrictness(strict, 'a', undefined)).toEqual(rows);
    expect(stepStrictness([{ agent: 'b', gone: true, strictness: 'light' }], 'b', undefined)).toEqual([
      { agent: 'b', gone: true },
    ]);
  });

  it('says what each level changes', () => {
    expect(STRICTNESS_CHOICES.map((c) => c.label)).toEqual(['Light', 'Normal', 'Strict']);
  });
});
