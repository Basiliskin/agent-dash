import { describe, expect, it } from 'vitest';
import { AUTO_SEND_BACKS, answerFindings, findingsComment } from './auto-findings.js';
import type { Card } from './card.js';

describe('findingsComment', () => {
  it('numbers the findings under one line naming the agent that found them', () => {
    expect(findingsComment('checker', ['Spills at 820 px', 'Hint unreadable\nin dark mode'])).toBe(
      'The checker found problems that must be fixed before review:\n\n1. Spills at 820 px\n2. Hint unreadable\nin dark mode',
    );
  });
});

describe('answerFindings', () => {
  const note = { done: 'Planned', found: '-', left: '-', risks: '-', blocking: ['Step 2 drops the export'] };
  const task = { id: 'p', agent: 'product-reviewer', title: 'Check', sessionId: 's', worktreePath: '/wt' } as const;
  const card = (tasks: Card['tasks']): Card => ({
    id: 'c',
    title: 'Export',
    goal: 'Export',
    work: { kind: 'repo', repoPath: '/repo' },
    column: 'needs_review',
    tasks,
  });

  it('sends the findings to the task before their finder, and leaves them to the user when none ran', () => {
    const planner = { ...task, id: 'pl', agent: 'planner', status: 'done' as const };
    const checked = card([planner, { ...task, status: 'done', handoffNote: note }]);
    expect(answerFindings(checked, 'p', [], false)).toEqual({
      comment: findingsComment('product-reviewer', note.blocking),
      words: `Send the work back for product-reviewer’s blocking findings (1 of ${String(AUTO_SEND_BACKS)})`,
    });
    const first = card([{ ...task, status: 'done', handoffNote: note }]);
    expect(answerFindings(first, 'p', [], false)).toEqual({
      hold: 'Nothing ran before the product-reviewer to fix its findings: they are about the card’s goal',
    });
  });

  it('sends a task’s own failed check back to it, even when nothing ran before it, but not once it passed', () => {
    const built = card([{ ...task, agent: 'builder', status: 'done', handoffNote: note }]);
    const ran = { id: 'e', at: 't', cardId: 'c', taskId: 'p', agent: 'builder', actor: { kind: 'server' } } as const;
    const check = {
      ...ran,
      type: 'task.check_ran',
      from: 'running',
      to: 'running',
      command: 'npm run test:e2e',
    } as const;
    const failed = { ...check, passed: false, exitCode: 1, durationMs: 1, output: '' };
    const passed = { ...check, passed: true, exitCode: 0, durationMs: 1, output: '' };
    expect(answerFindings(built, 'p', [failed], false)).toMatchObject({
      comment: findingsComment('builder', note.blocking),
    });
    expect(answerFindings(built, 'p', [failed, passed], false)).toEqual({
      hold: 'Nothing ran before the builder to fix its findings: they are about the card’s goal',
    });
  });
});
