import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import {
  checkReviewSteps,
  DEFAULT_STRICTNESS,
  findingsStop,
  heldFields,
  isStrictness,
  reviewInstructions,
  reviewMarks,
  stepMarks,
  strictnessField,
  strictnessOf,
  withReviewSteps,
  type StepRules,
} from './review-steps.js';

const RULES: StepRules = {
  changesFiles: (agent) => agent === 'builder' || agent === 'designer',
  makesCards: (agent) => agent === 'spec-writer' || agent === 'auditor',
};
const build: ChainStep = { agent: 'builder', title: 'Build it' };
const review: ChainStep = { agent: 'reviewer', title: 'Review it' };

describe('withReviewSteps', () => {
  it('adds the missing steps after the work, in the project’s order, each marked', () => {
    const chain = withReviewSteps(
      [build],
      [{ agent: 'security-reviewer', strictness: 'strict' }, { agent: 'reviewer' }],
      RULES,
    );
    expect(chain).toEqual([
      build,
      {
        agent: 'security-reviewer',
        title: 'Review the change as security-reviewer',
        projectStep: true,
        strictness: 'strict',
      },
      { agent: 'reviewer', title: 'Review the change as reviewer', projectStep: true },
    ]);
  });

  it('marks a check the chain already has after its work instead of adding it again', () => {
    const chain = withReviewSteps([review, build, review], [{ agent: 'reviewer', strictness: 'light' }], RULES);
    expect(chain).toEqual([review, build, { ...review, projectStep: true, strictness: 'light' }]);
  });

  it('leaves a chain with no steps, no work, or a last task that proposes cards as it is', () => {
    expect(withReviewSteps([build], [], RULES)).toEqual([build]);
    expect(withReviewSteps([review], [{ agent: 'reviewer' }], RULES)).toEqual([review]);
    const spec = [build, { agent: 'spec-writer', title: 'Write tickets' }];
    expect(withReviewSteps(spec, [{ agent: 'reviewer' }], RULES)).toEqual(spec);
  });
});

describe('checkReviewSteps', () => {
  const reviewers = new Set(['reviewer', 'security-reviewer']);

  it('keeps a step’s own strictness only when it differs from the project’s', () => {
    const steps = [
      { agent: 'reviewer', strictness: 'normal' as const },
      { agent: 'security-reviewer', strictness: 'strict' as const },
    ];
    expect(checkReviewSteps(steps, 'normal', reviewers)).toEqual([
      { agent: 'reviewer' },
      { agent: 'security-reviewer', strictness: 'strict' },
    ]);
  });

  it('refuses a strictness it does not know, an agent that does not review, and a step twice', () => {
    expect(() => checkReviewSteps([], 'harsh' as never, reviewers)).toThrow('Strictness is light, normal or strict');
    expect(() => checkReviewSteps([{ agent: 'builder' }], 'normal', reviewers)).toThrow(
      'builder cannot be a review step: only an agent whose agent.json says "reviews": true can',
    );
    expect(() => checkReviewSteps([{ agent: 'reviewer' }, { agent: 'reviewer' }], 'normal', reviewers)).toThrow(
      'reviewer is a review step twice',
    );
    expect(() => checkReviewSteps([{ agent: 'reviewer', strictness: 'harsh' as never }], 'normal', reviewers)).toThrow(
      'Strictness is light, normal or strict',
    );
  });
});

describe('strictness', () => {
  it('holds a task to its own strictness, else its card’s, else Normal', () => {
    expect(strictnessOf({ strictness: 'light' }, { strictness: 'strict' })).toBe('strict');
    expect(strictnessOf({ strictness: 'light' }, {})).toBe('light');
    expect(strictnessOf({}, {})).toBe(DEFAULT_STRICTNESS);
  });

  it('knows its three levels', () => {
    expect(['light', 'normal', 'strict', 'harsh', 3].map(isStrictness)).toEqual([true, true, true, false, false]);
  });

  it('copies only the marks a step has', () => {
    expect(reviewMarks({})).toEqual({});
    expect(stepMarks({ checkpoint: 'fresh', projectStep: true, strictness: 'light' })).toEqual({
      checkpoint: 'fresh',
      projectStep: true,
      strictness: 'light',
    });
    expect(stepMarks({})).toEqual({});
    expect(strictnessField({})).toEqual({});
    expect(strictnessField({ strictness: 'strict' })).toEqual({ strictness: 'strict' });
    expect(heldFields({ strictness: 'light', setsUpProject: true })).toEqual({
      strictness: 'light',
      setsUpProject: true,
    });
    expect(heldFields({})).toEqual({});
  });
});

describe('findingsStop', () => {
  const note = { done: 'd', found: 'f', left: 'l', risks: 'r' };

  it('stops on blocking findings first, and on notes only at Strict', () => {
    const both = { id: 't', handoffNote: { ...note, blocking: ['Bug'], notes: ['Name'] } };
    expect(findingsStop({ strictness: 'strict' }, both)).toEqual({ kind: 'blocking_findings', taskId: 't' });
    const noted = { id: 't', handoffNote: { ...note, notes: ['Name'] } };
    expect(findingsStop({ strictness: 'strict' }, noted)).toEqual({ kind: 'review_notes', taskId: 't' });
    expect(findingsStop({}, noted)).toBeUndefined();
    expect(findingsStop({}, { id: 't', handoffNote: note })).toBeUndefined();
  });
});

describe('reviewInstructions', () => {
  it('names what blocks at each level, and asks for notes only at Strict', () => {
    const light = reviewInstructions('light').join('\n');
    const normal = reviewInstructions('normal').join('\n');
    const strict = reviewInstructions('strict').join('\n');
    expect(light).toContain('(strictness: Light)');
    expect(light).toContain('a broken project rule included');
    expect(normal).toContain('a broken written project rule');
    expect(normal).not.toContain('## Notes');
    expect(strict).toContain('(strictness: Strict)');
    expect(strict).toContain('`## Notes`');
    expect(strict).toContain('`## Blocking`');
  });
});
