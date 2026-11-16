import { describe, expect, it } from 'vitest';
import type { TaskFailureReason } from '@agent-board/events';
import type { Card, FailureAnalysis, Task } from './card.js';
import { finishTask } from './chain.js';
import { DomainError } from './domain-error.js';
import {
  BUILD,
  asked,
  backlogCard,
  context,
  generalRunningCard,
  laterContext,
  RULES,
  runningCard,
} from './fixtures.test.js';
import type { PreventionProposal } from './prevention-answer.js';
import {
  analysisFailed,
  planPrevention,
  preventionGoal,
  PREVENTION_TEMPLATE,
  PREVENTION_TRIGGERS,
  requestAnalysis,
  shouldAnalyse,
} from './prevention.js';

const TURNS: TaskFailureReason = { kind: 'turn_limit', turns: 61, limit: 60 };

function failedCard(reason: TaskFailureReason = TURNS, card: Card = runningCard()): { card: Card; task: Task } {
  const failed = finishTask(asked(card), { kind: 'failed', reason }, laterContext(), RULES).card;
  const task = failed.tasks[0];
  if (!task) throw new Error('no task');
  return { card: { ...failed, projectId: 'p1' }, task };
}

function proposal(key: string, proof: PreventionProposal['proof'] = { kind: 'test', how: 'A fake-claude recording' }) {
  return {
    key,
    title: `Fix ${key}`,
    goal: `Do ${key}.`,
    evidence: [{ line: '4387.0', why: 'Blocked call' }],
    changes: [{ file: 'tools/playwright.json', lines: '3-9', what: 'Allow the server port' }],
    whyMainLacksIt: 'Main allows one port.',
    proof,
  };
}

function requested(reason: TaskFailureReason = TURNS) {
  const { card, task } = failedCard(reason);
  return { ...requestAnalysis(card, task, [], context()), task };
}

describe('shouldAnalyse', () => {
  it('runs for limits and crashes, and never for kills, cost limits or answers the agent could fix', () => {
    const triggers: TaskFailureReason[] = [
      TURNS,
      { kind: 'time_limit', elapsedMs: 1, limitMs: 1 },
      { kind: 'session_error', message: 'exit 1' },
      { kind: 'resume_failed', message: 'again' },
      { kind: 'handoff_note_incomplete', missing: ['risks'] },
    ];
    const never: TaskFailureReason[] = [
      { kind: 'stopped_by_user' },
      { kind: 'cost_limit', costUsd: 6, limitUsd: 5 },
      { kind: 'task_cost_limit', costUsd: 2, limitUsd: 1 },
      { kind: 'no_report' },
      { kind: 'plan_edit_invalid', message: 'x' },
      { kind: 'questions_invalid', message: 'x' },
      { kind: 'merge_unfinished', base: 'main' },
    ];
    for (const reason of triggers) expect(shouldAnalyse(...withNone(failedCard(reason)))).toBe(true);
    for (const reason of never) expect(shouldAnalyse(...withNone(failedCard(reason)))).toBe(false);
    expect([...PREVENTION_TRIGGERS].sort()).toEqual(triggers.map((r) => r.kind).sort());
  });

  it('skips a task still running, general work, a prevention card, and a task analysed before', () => {
    const running = runningCard();
    expect(shouldAnalyse(running, firstTask(running), [])).toBe(false);
    expect(shouldAnalyse(...withNone(failedCard(TURNS, generalRunningCard())))).toBe(false);
    const { card, task } = failedCard();
    const guarded = { ...card, prevention: { cardId: 'c0', taskId: 't0', key: 'k' } };
    expect(shouldAnalyse(guarded, task, [])).toBe(false);
    const { analysis } = requestAnalysis(card, task, [], context());
    expect(shouldAnalyse(card, task, [analysis])).toBe(false);
    expect(() => requestAnalysis(card, task, [analysis], context())).toThrow(DomainError);
  });
});

function firstTask(card: Card): Task {
  const [task] = card.tasks;
  if (!task) throw new Error('no task');
  return task;
}

function withNone({ card, task }: { card: Card; task: Task }): [Card, Task, FailureAnalysis[]] {
  return [card, task, []];
}

describe('requestAnalysis', () => {
  it('records the request under the failed card, with the analysis to run', () => {
    const { card, task, events, analyses, analysis } = requested();
    expect(analysis).toEqual({
      id: 'id-1',
      cardId: card.id,
      taskId: task.id,
      agent: 'builder',
      failure: TURNS,
      status: 'analysing',
      requestedAt: '2026-11-13T10:00:00.000Z',
    });
    expect(analyses).toEqual([analysis]);
    expect(events).toEqual([
      {
        id: 'id-2',
        type: 'prevention.requested',
        at: '2026-11-13T10:00:00.000Z',
        cardId: card.id,
        actor: { kind: 'server' },
        analysisId: 'id-1',
        taskId: task.id,
        agent: 'builder',
        failure: TURNS,
      },
    ]);
  });
});

describe('preventionGoal', () => {
  it('names the failure, the evidence, the change on main and the proof', () => {
    const { card, analysis } = requested();
    const goal = preventionGoal(proposal('one-origin'), card, analysis);
    expect(goal).toContain('Do one-origin.');
    expect(goal).toContain(
      `task ${analysis.taskId} (builder) on card "${card.title}" (${card.id}), which failed with turn_limit`,
    );
    expect(goal).toContain('- line 4387.0: Blocked call');
    expect(goal).toContain('- tools/playwright.json (3-9): Allow the server port');
    expect(goal).toContain('Why main does not fix it already: Main allows one port.');
    expect(goal).toContain(
      'Add a test that replays the failing pattern and fails before the fix: A fake-claude recording',
    );
    expect(goal).toContain('Pass `npm run check:full`.');
    const manual = preventionGoal(proposal('file-input', { kind: 'manual', how: 'Open a file input' }), card, analysis);
    expect(manual).toContain('cannot be replayed in a test (sandbox or browser behaviour)');
    expect(manual).toContain('Open a file input');
  });
});

describe('planPrevention', () => {
  const plan = (cards: Card[], keys: string[]) => {
    const { card, analysis } = requested();
    const answer = { proposals: keys.map((k) => proposal(k)), dropped: [{ idea: 'Run code', why: 'Unsafe' }] };
    const changes = planPrevention(
      { failed: card, analysis, answer, cards, tasks: BUILD, costUsd: 0.4, base: 'main', commit: 'abc' },
      laterContext(),
    );
    return { card, analysis, changes, made: changes.slice(0, -1), last: changes.at(-1) };
  };

  it('makes Backlog cards with the build chain, at most three, linked both ways', () => {
    const keys = [
      'checker-browser-one-origin',
      'checker-role-file-inputs',
      'sandbox-background-servers',
      'checker-tasks-browser-only',
    ];
    const { card, analysis, made, last } = plan([], keys);
    expect(made).toHaveLength(3);
    for (const [i, change] of made.entries()) {
      expect(change.card).toMatchObject({
        column: 'backlog',
        work: card.work,
        projectId: 'p1',
        prevention: { cardId: card.id, taskId: analysis.taskId, key: keys[i] },
      });
      expect(change.card.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
      expect(change.events[0]).toMatchObject({
        type: 'card.created',
        actor: { kind: 'server' },
        template: PREVENTION_TEMPLATE,
        prevention: { cardId: card.id, key: keys[i] },
      });
    }
    const result = {
      made: made.map((m, i) => ({ cardId: m.card.id, key: keys[i], title: `Fix ${keys[i] ?? ''}` })),
      dropped: [
        { idea: 'Run code', why: 'Unsafe' },
        {
          idea: 'Fix checker-tasks-browser-only',
          key: 'checker-tasks-browser-only',
          why: 'Over the cap of 3 cards per failure',
        },
      ],
      costUsd: 0.4,
      base: 'main',
      commit: 'abc',
    };
    expect(last?.card).toBe(card);
    expect(last?.events[0]).toMatchObject({
      type: 'prevention.analysed',
      cardId: card.id,
      analysisId: analysis.id,
      ...result,
    });
    expect(last?.analyses).toEqual([{ ...analysis, status: 'done', result: { kind: 'done', ...result } }]);
  });

  it('makes no card for a key repeated in the answer or open on another card, but does once that card is Done', () => {
    const open: Card = {
      ...backlogCard(),
      id: 'open-1',
      prevention: { cardId: 'c0', taskId: 't0', key: 'one-origin' },
    };
    const repeated = plan([open], ['one-origin', 'file-inputs', 'file-inputs']);
    expect(repeated.made.map((m) => m.card.prevention?.key)).toEqual(['file-inputs']);
    expect(repeated.last?.events[0]).toMatchObject({
      dropped: [
        { idea: 'Run code', why: 'Unsafe' },
        { key: 'one-origin', why: 'Already open as card open-1', duplicateOf: 'open-1' },
        { key: 'file-inputs', why: 'Its key repeats an idea earlier in the answer' },
      ],
    });
    const done = plan([{ ...open, column: 'done' }], ['one-origin']);
    expect(done.made).toHaveLength(1);
    const deleted = plan([{ ...open, away: { kind: 'deleted', at: 'then' } }], ['one-origin']);
    expect(deleted.made).toHaveLength(1);
  });

  it('refuses an analysis that is no longer analysing', () => {
    const { card, analysis } = requested();
    const settled = { ...analysis, status: 'done' as const };
    const input = { failed: card, analysis: settled, answer: { proposals: [], dropped: [] } };
    expect(() =>
      planPrevention({ ...input, cards: [], tasks: BUILD, costUsd: 0, base: 'm', commit: 'c' }, context()),
    ).toThrow(DomainError);
    expect(() => analysisFailed(card, settled, { message: 'x' }, context())).toThrow(DomainError);
  });

  it('refuses a failed card in an archived project, and plans as usual in an active one', () => {
    const { card, analysis } = requested();
    const input = { failed: card, analysis, answer: { proposals: [proposal('one-origin')], dropped: [] } };
    const rest = { cards: [], tasks: BUILD, costUsd: 0, base: 'm', commit: 'c' };
    expect(() =>
      planPrevention({ ...input, ...rest, project: { name: 'agent-dash', archived: true } }, context()),
    ).toThrow('Project agent-dash is archived, so no prevention card is made');
    const active = planPrevention({ ...input, ...rest, project: { name: 'agent-dash', archived: false } }, context());
    expect(active).toHaveLength(2);
  });
});

describe('analysisFailed', () => {
  it('records why and any cost, and makes no card', () => {
    const { card, analysis } = requested();
    const change = analysisFailed(card, analysis, { message: 'unreadable', costUsd: 0.1 }, laterContext());
    expect(change.card).toBe(card);
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'prevention.failed',
        analysisId: analysis.id,
        message: 'unreadable',
        costUsd: 0.1,
      }),
    ]);
    expect(change.analyses).toEqual([
      { ...analysis, status: 'failed', result: { kind: 'failed', message: 'unreadable', costUsd: 0.1 } },
    ]);
  });
});
