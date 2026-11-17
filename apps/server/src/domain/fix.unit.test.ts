import { describe, expect, it } from 'vitest';
import type { TaskFailureReason } from '@agent-board/events';
import { agentCanFix, askAgentToFix, fixableTask, requestFix, whatToFix } from './fix.js';
import { finishTask } from './chain.js';
import { RULES, context, reviewCard, runningCard } from './fixtures.test.js';

const unreadable = { kind: 'plan_edit_invalid', message: 'The chain has no task 4' } as const;
const canChangeFiles = () => true;

describe('agentCanFix and whatToFix', () => {
  it('names the failures an agent can fix, and says what to fix', () => {
    expect(agentCanFix(unreadable)).toBe(true);
    expect(agentCanFix({ kind: 'time_limit', elapsedMs: 2, limitMs: 1 })).toBe(false);
    expect(agentCanFix(undefined)).toBe(false);
    expect(whatToFix(unreadable)).toBe('The board could not read your plan edits: The chain has no task 4.');
    expect(whatToFix({ kind: 'handoff_note_incomplete', missing: ['left', 'risks'] })).toBe(
      'Your handoff note lacks left, risks.',
    );
    expect(whatToFix({ kind: 'cards_invalid', message: 'Card 1 has no goal' })).toBe(
      'The board could not take your cards: Card 1 has no goal.',
    );
    expect(whatToFix({ kind: 'no_report' })).toContain('REPORT.md is missing or empty');
    expect(agentCanFix({ kind: 'merge_unfinished', base: 'main' })).toBe(true);
    expect(whatToFix({ kind: 'merge_unfinished', base: 'main' })).toBe(
      'origin/main is not merged and committed on your branch yet.',
    );
  });
});

describe('requestFix', () => {
  const card = runningCard();
  const task = card.tasks[0];
  if (!task) throw new Error('no task');

  it('asks once a run, only for a failure the agent can fix, in its own session', () => {
    expect(requestFix(card, task, unreadable, context())).toMatchObject({
      task: { fixAsked: true },
      event: { type: 'task.fix_requested', actor: { kind: 'server' }, reason: unreadable },
    });
    const turns: TaskFailureReason = { kind: 'turn_limit', turns: 40, limit: 40 };
    expect(requestFix(card, task, turns, context())).toBeUndefined();
    expect(requestFix(card, { ...task, fixAsked: true }, unreadable, context())).toBeUndefined();
    const noSession = { id: task.id, agent: task.agent, title: task.title, status: task.status };
    expect(requestFix(card, noSession, unreadable, context())).toBeUndefined();
  });
});

describe('askAgentToFix', () => {
  it('sends the failed task back to its agent with what to fix as the comment', () => {
    const failed = reviewCard('no note');
    expect(fixableTask(failed)?.failure.kind).toBe('handoff_note_incomplete');
    const { change, failure } = askAgentToFix(failed, context(), canChangeFiles);
    const { card, events } = change;
    expect(failure.kind).toBe('handoff_note_incomplete');
    expect(card.column).toBe('running');
    expect(card.tasks[0]).toMatchObject({ status: 'running' });
    expect(card.tasks[0]).not.toHaveProperty('fixAsked');
    expect(events).toMatchObject([
      { type: 'card.rejected', comment: 'Your handoff note lacks done, found, left, risks.' },
      { type: 'task.reopened', from: 'failed' },
    ]);
  });

  it('refuses a card that is not waiting on a failure its agent can fix', () => {
    const timeLimit = { kind: 'time_limit', elapsedMs: 2, limitMs: 1 } as const;
    const timedOut = finishTask(runningCard(), { kind: 'failed', reason: timeLimit }, context(), RULES).card;
    expect(timedOut.column).toBe('needs_review');
    expect(fixableTask(timedOut)).toBeUndefined();
    expect(fixableTask(runningCard())).toBeUndefined();
    expect(fixableTask(reviewCard())).toBeUndefined();
    expect(() => askAgentToFix(timedOut, context(), canChangeFiles)).toThrow('has no failed task its agent can fix');
    expect(() => askAgentToFix(runningCard(), context(), canChangeFiles)).toThrow('Cannot ask a fix for card');
  });
});
