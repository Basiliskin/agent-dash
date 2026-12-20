import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { baseBranch, finishTask, type ChainRules } from './chain.js';
import { continueChain } from './review.js';
import {
  BUILD,
  asked,
  FOLDER,
  HANDOFF,
  RULES,
  backlogCard,
  context,
  finished,
  generalRunningCard,
  laterContext,
  runningCard,
  WORKSPACE,
} from './fixtures.test.js';

const succeeded = (resultText: string) => ({ kind: 'succeeded', resultText }) as const;

describe('finishTask', () => {
  it('marks the last task done with its handoff note and sends the card to review', () => {
    const { card, events } = finishTask(runningCard(), succeeded(HANDOFF), laterContext(), RULES);
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]).toMatchObject({ status: 'done', handoffNote: { done: 'Added the route', risks: 'None' } });
    expect(events).toMatchObject([
      { type: 'task.finished', from: 'running', to: 'done' },
      { type: 'card.review_requested', reason: { kind: 'chain_finished', lastTaskId: 'id-2' } },
    ]);
  });

  it('starts the next task in its own workspace when the chain goes on', () => {
    const { card, events } = finishTask(runningCard(BUILD), succeeded(HANDOFF), laterContext(), RULES);
    expect(card.column).toBe('running');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'running']);
    expect(card.tasks[1]).toMatchObject({ sessionId: 's-id-3', worktreePath: '/wt/id-3', branch: 'task/id-3' });
    expect(events).toMatchObject([
      { type: 'task.finished', taskId: 'id-2' },
      { type: 'task.started', taskId: 'id-3', from: 'pending', to: 'running', branch: 'task/id-3' },
    ]);
  });

  it('asks the agent once a run to fix a final message it can fix, keeping the task running', () => {
    const { card, events } = finishTask(runningCard(), succeeded('## Done\nx'), laterContext(), RULES);
    expect(card.column).toBe('running');
    expect(card.tasks[0]).toMatchObject({ status: 'running', fixAsked: true });
    expect(card.tasks[0]).not.toHaveProperty('failure');
    expect(events).toMatchObject([
      {
        type: 'task.fix_requested',
        from: 'running',
        to: 'running',
        sessionId: card.tasks[0]?.sessionId,
        reason: { kind: 'handoff_note_incomplete', missing: ['found', 'left', 'risks'] },
      },
    ]);
    const timedOut = { kind: 'failed', reason: { kind: 'time_limit', elapsedMs: 2, limitMs: 1 } } as const;
    expect(finishTask(runningCard(), timedOut, laterContext(), RULES).card.tasks[0]?.status).toBe('failed');
  });

  it('fails the task when the handoff note is incomplete', () => {
    const { card, events } = finishTask(asked(runningCard()), succeeded('## Done\nx'), laterContext(), RULES);
    expect(card.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'handoff_note_incomplete', missing: ['found', 'left', 'risks'] },
    });
    expect(events).toMatchObject([
      { type: 'task.failed', to: 'failed' },
      { type: 'card.review_requested', reason: { kind: 'task_failed', taskId: 'id-2' } },
    ]);
  });

  it('stops the chain for review when a task fails, even with tasks left', () => {
    const reason = { kind: 'session_error', message: 'boom', exitCode: 1 } as const;
    const { card } = finishTask(runningCard(BUILD), { kind: 'failed', reason }, laterContext(), RULES);
    expect(card.column).toBe('needs_review');
    expect(card.tasks.map((t) => t.status)).toEqual(['failed', 'pending']);
    expect(card.tasks[0]).toMatchObject({ failure: reason });
  });

  it('stops at a checkpoint after a task a plan edit added for an agent that stops by default', () => {
    const rules: ChainRules = {
      ...RULES,
      isAgent: () => true,
      checkpointOf: (agent) => (agent === 'prototyper' ? 'fresh' : undefined),
    };
    const text = `${HANDOFF}\n\n## Plan edits\n- add prototyper after 1: Try two variants. Reason: pick one first.`;
    const proposed = finishTask(runningCard(BUILD), succeeded(text), laterContext(), rules).card;
    expect(proposed.proposal?.edits[0]?.edit).toMatchObject({ task: { agent: 'prototyper', checkpoint: 'fresh' } });
    const prototyping = continueChain(proposed, WORKSPACE, laterContext()).card;
    expect(prototyping.tasks.map((t) => `${t.agent}:${t.status}`)).toEqual([
      'builder:done',
      'prototyper:running',
      'reviewer:pending',
    ]);
    const { card, events } = finishTask(prototyping, succeeded(HANDOFF), context(), rules);
    expect(card.column).toBe('needs_review');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'done', 'pending']);
    expect(events.at(-1)).toMatchObject({
      type: 'card.review_requested',
      reason: { kind: 'checkpoint', taskId: prototyping.tasks[1]?.id },
    });
  });

  it('keeps earlier work on the branch past the stop of a plan-edit-added agent that continues', () => {
    const rules: ChainRules = {
      ...RULES,
      isAgent: () => true,
      checkpointOf: (agent) => (agent === 'architect' ? 'continue' : undefined),
    };
    const text = `${HANDOFF}\n\n## Plan edits\n- add architect after 1: Choose the approach. Reason: two ways.`;
    const proposed = finishTask(runningCard(BUILD), succeeded(text), laterContext(), rules).card;
    const designing = continueChain(proposed, WORKSPACE, laterContext()).card;
    const [builder, architect, reviewer] = designing.tasks;
    expect(architect).toMatchObject({ agent: 'architect', status: 'running', checkpoint: 'continue' });
    expect(architect && baseBranch(designing, architect)).toBe(builder?.branch);
    const stopped = finishTask(designing, succeeded(HANDOFF), context(), rules).card;
    expect(stopped.column).toBe('needs_review');
    expect(reviewer && baseBranch(stopped, reviewer)).toBe(architect?.branch);
  });

  it('stops for review with the plan edits as a proposal', () => {
    const text = `${HANDOFF}\n\n## Plan edits\n- add builder after 1: Write the docs. Reason: the API changed.\n- cancel 2. Reason: nothing to review.`;
    const { card, events } = finishTask(runningCard(BUILD), succeeded(text), laterContext(), RULES);
    expect(card.column).toBe('needs_review');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'pending']);
    expect(card.tasks[0]?.handoffNote?.risks).toBe('None');
    expect(card.proposal).toEqual({
      taskId: 'id-2',
      agent: 'builder',
      edits: [
        {
          eventId: 'later-3',
          edit: {
            kind: 'add_task',
            task: { agent: 'builder', title: 'Write the docs' },
            newTaskId: 'later-1',
            after: 'id-2',
          },
          reason: 'the API changed.',
        },
        { eventId: 'later-4', edit: { kind: 'cancel_task', taskId: 'id-3' }, reason: 'nothing to review.' },
      ],
    });
    expect(events).toMatchObject([
      { type: 'task.finished' },
      { type: 'chain.plan_edit_proposed', id: 'later-3', actor: { kind: 'agent', agent: 'builder', taskId: 'id-2' } },
      { type: 'chain.plan_edit_proposed', id: 'later-4' },
      {
        type: 'card.review_requested',
        reason: { kind: 'plan_edit', taskId: 'id-2', planEditEventIds: ['later-3', 'later-4'] },
      },
    ]);
  });

  it('runs the review again after work a plan edit adds behind it, as part of the proposal', () => {
    const rules: ChainRules = { ...RULES, changesFiles: (agent) => agent === 'builder' };
    const reviewing = finishTask(runningCard(BUILD), succeeded(HANDOFF), laterContext(), rules).card;
    const text = `${HANDOFF}\n\n## Plan edits\n- add builder after 2: Fix the price. Reason: cents are lost.`;
    const { card, events } = finishTask(reviewing, succeeded(text), laterContext(), rules);
    expect(card.proposal?.edits.map((e) => [e.edit.kind === 'add_task' && e.edit.task.agent, e.reason])).toEqual([
      ['builder', 'cents are lost.'],
      ['reviewer', 'Added by the board: new work runs the chain’s checks again'],
    ]);
    expect(events.filter((e) => e.type === 'chain.plan_edit_proposed')).toMatchObject([
      { reason: 'cents are lost.' },
      { byBoard: true },
    ]);
    const approved = continueChain(card, WORKSPACE, laterContext()).card;
    expect(approved.tasks.map((t) => `${t.agent}:${t.status}`)).toEqual([
      'builder:done',
      'reviewer:done',
      'builder:running',
      'reviewer:pending',
    ]);
  });

  it('fails the task when its plan edits cannot be read or cannot apply', () => {
    const unreadable = finishTask(
      asked(runningCard(BUILD)),
      succeeded(`${HANDOFF}\n## Plan edits\n- shuffle all`),
      context(),
      RULES,
    );
    expect(unreadable.card.tasks[0]?.failure).toEqual({
      kind: 'plan_edit_invalid',
      message: 'Cannot read the plan edit "shuffle all"',
    });
    const started = finishTask(
      asked(runningCard(BUILD)),
      succeeded(`${HANDOFF}\n## Plan edits\n- cancel 1. Reason: x`),
      context(),
      RULES,
    );
    expect(started.card.tasks[0]?.failure).toEqual({
      kind: 'plan_edit_invalid',
      message: 'Task 1 has already started',
    });
    expect(started.card.column).toBe('needs_review');
  });

  it('stops the chain for review when a note has blocking findings, even with tasks left', () => {
    const blocking = `${HANDOFF}\n## Blocking\n- The route skips the owner check. Proof: curl returned 204`;
    const { card, events } = finishTask(runningCard(BUILD), succeeded(blocking), laterContext(), RULES);
    expect(card.column).toBe('needs_review');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'pending']);
    expect(card.tasks[0]?.handoffNote?.blocking).toEqual(['The route skips the owner check. Proof: curl returned 204']);
    expect(events).toMatchObject([
      { type: 'task.finished', to: 'done' },
      { type: 'card.review_requested', reason: { kind: 'blocking_findings', taskId: 'id-2' } },
    ]);
  });

  it('stops for the user on a strict review’s notes, even with tasks left, and not below Strict', () => {
    const noted = `${HANDOFF}\n## Notes\n1. The name hides what it does`;
    const strict = { ...runningCard(BUILD), strictness: 'strict' as const };
    const { card, events } = finishTask(strict, succeeded(noted), laterContext(), RULES);
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]?.handoffNote?.notes).toEqual(['The name hides what it does']);
    expect(events.at(-1)).toMatchObject({ reason: { kind: 'review_notes', taskId: 'id-2' } });
    const goneOn = continueChain(card, WORKSPACE, laterContext()).card;
    expect(goneOn.tasks.map((t) => t.status)).toEqual(['done', 'running']);
    const normal = finishTask(runningCard(BUILD), succeeded(noted), laterContext(), RULES);
    expect(normal.card.column).toBe('running');
    const ownStrict = runningCard(BUILD.map((t, i) => (i === 0 ? { ...t, strictness: 'strict' as const } : t)));
    expect(finishTask(ownStrict, succeeded(noted), laterContext(), RULES).card.column).toBe('needs_review');
  });

  it('sends blocking findings back before a strict review’s notes', () => {
    const both = `${HANDOFF}\n## Blocking\n1. A bug\n## Notes\n1. A note`;
    const strict = { ...runningCard(BUILD), strictness: 'strict' as const };
    const { events } = finishTask(strict, succeeded(both), laterContext(), RULES);
    expect(events.at(-1)).toMatchObject({ reason: { kind: 'blocking_findings' } });
  });

  it('fails a task whose blocking findings come with plan edits or cards', () => {
    const blocking = `${HANDOFF}\n## Blocking\n- A bug`;
    const edits = finishTask(
      asked(runningCard(BUILD)),
      succeeded(`${blocking}\n## Plan edits\n- cancel 2. Reason: x`),
      context(),
      RULES,
    );
    expect(edits.card.tasks[0]?.failure).toEqual({
      kind: 'plan_edit_invalid',
      message: 'Blocking findings go alone: leave the plan edits out until the findings are fixed',
    });
    const cards = finishTask(
      asked(runningCard()),
      succeeded(`${blocking}\n## Cards\n### 1. A\nTemplate: build\nBlocked by: none\nGo`),
      context(),
      { ...RULES, isTemplate: () => true },
    );
    expect(cards.card.tasks[0]?.failure).toEqual({
      kind: 'cards_invalid',
      message: 'Blocking findings go alone: leave the cards out until the findings are fixed',
    });
  });

  it('refuses a card that is not Running', () => {
    expect(() => finishTask(backlogCard(), succeeded(HANDOFF), context(), RULES)).toThrow(
      'Cannot finish a task of card',
    );
  });

  it('refuses a Running card without a running task', () => {
    const card: Card = { ...runningCard(), tasks: [] };
    expect(() => finishTask(card, succeeded(HANDOFF), context(), RULES)).toThrow('has no running task');
  });

  it('runs a whole chain to the end', () => {
    const card = finished(finished(runningCard(BUILD)));
    expect(card.column).toBe('needs_review');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'done']);
  });
});

describe('finishTask for a task resolving conflicts', () => {
  it('fails it when its branch does not hold the base merged and committed, and finishes it when it does', () => {
    const card = finished(runningCard());
    const running = {
      ...card,
      column: 'running',
      tasks: [
        ...card.tasks,
        { id: 't-fix', agent: 'builder', title: 'Merge', status: 'running', updatesFrom: 'main', ...WORKSPACE },
      ],
    } as const;
    const unmerged = finishTask(running, succeeded(HANDOFF), laterContext(), { ...RULES, baseMerged: false });
    expect(unmerged.events[0]).toMatchObject({
      type: 'task.fix_requested',
      reason: { kind: 'merge_unfinished', base: 'main' },
    });
    const merged = finishTask(running, succeeded(HANDOFF), laterContext(), { ...RULES, baseMerged: true });
    expect(merged.card.tasks.at(-1)?.status).toBe('done');
    expect(merged.card.column).toBe('needs_review');
  });
});

describe('baseBranch', () => {
  it('is the branch of the last finished task before the task, or none for the first', () => {
    const card = finished(runningCard(BUILD));
    const [builder, reviewer] = card.tasks;
    expect(reviewer && baseBranch(card, reviewer)).toBe(builder?.branch);
    expect(builder && baseBranch(card, builder)).toBeUndefined();
  });

  it('is the approved branch for a task resolving conflicts, even after a fresh checkpoint', () => {
    const card = finished(runningCard([{ agent: 'builder', title: 'Build', checkpoint: 'fresh' }]));
    const [builder] = card.tasks;
    const plain = { id: 't-fix', agent: 'builder', title: 'Merge', status: 'pending' } as const;
    const fixing = { ...plain, updatesFrom: 'main' };
    expect(baseBranch({ ...card, tasks: [...card.tasks, fixing] }, fixing)).toBe(builder?.branch);
    expect(baseBranch({ ...card, tasks: [...card.tasks, plain] }, plain)).toBeUndefined();
  });
});

describe('finishTask for general work', () => {
  const inFolder = { ...RULES, workspaceFor: () => FOLDER };

  it('fails the last task when the folder has no report, and finishes it when it has one', () => {
    const missing = finishTask(asked(generalRunningCard()), succeeded(HANDOFF), laterContext(), inFolder);
    expect(missing.card.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'no_report' } });
    expect(missing.card.column).toBe('needs_review');
    const written = finishTask(generalRunningCard(), succeeded(HANDOFF), laterContext(), {
      ...inFolder,
      reportWritten: true,
    });
    expect(written.card.tasks[0]?.status).toBe('done');
  });

  it('asks for the report only when the chain ends: not before a later task, nor with plan edits', () => {
    const { card, events } = finishTask(generalRunningCard(BUILD), succeeded(HANDOFF), laterContext(), inFolder);
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'running']);
    expect(card.tasks[1]).toEqual(expect.objectContaining(FOLDER));
    expect(card.tasks[1]).not.toHaveProperty('branch');
    expect(events[1]).not.toHaveProperty('branch');
    const proposing = finishTask(
      generalRunningCard([{ agent: 'planner', title: 'Plan' }]),
      succeeded(`${HANDOFF}\n\n## Plan edits\n- add builder: Build it. Reason: needed`),
      laterContext(),
      inFolder,
    );
    expect(proposing.card.tasks[0]?.status).toBe('done');
    expect(proposing.card.proposal?.edits).toHaveLength(1);
  });
});

describe('finishTask with a project check', () => {
  const failedCheck = {
    command: 'npm run test:e2e',
    passed: false,
    exitCode: 1,
    durationMs: 60_000,
    output: '1 failed',
  } as const;

  it('records a passed check before the task finishes, and the chain goes on', () => {
    const check = { ...failedCheck, passed: true, exitCode: 0, output: '12 passed' };
    const { card, events } = finishTask(runningCard(BUILD), succeeded(HANDOFF), laterContext(), { ...RULES, check });
    expect(card.column).toBe('running');
    expect(card.tasks[0]?.handoffNote?.blocking).toBeUndefined();
    expect(events).toMatchObject([
      { type: 'task.check_ran', taskId: 'id-2', passed: true, command: 'npm run test:e2e' },
      { type: 'task.finished', taskId: 'id-2' },
      { type: 'task.started', taskId: 'id-3' },
    ]);
  });

  it('stops the card on a failed check as on blocking findings, with tasks left', () => {
    const rules = { ...RULES, check: failedCheck };
    const { card, events } = finishTask(runningCard(BUILD), succeeded(HANDOFF), laterContext(), rules);
    expect(card.column).toBe('needs_review');
    expect(card.tasks[0]?.handoffNote?.blocking?.[0]).toContain("The project's check `npm run test:e2e` failed");
    expect(events).toMatchObject([
      { type: 'task.check_ran', passed: false, exitCode: 1 },
      { type: 'task.finished', handoffNote: { blocking: [expect.stringContaining('1 failed')] } },
      { type: 'card.review_requested', reason: { kind: 'blocking_findings', taskId: 'id-2' } },
    ]);
  });

  it('sets the plan edits a task proposed aside when its check fails', () => {
    const text = `${HANDOFF}\n\n## Plan edits\n- add architect after 1: Choose the approach. Reason: two ways.`;
    const rules = { ...RULES, isAgent: () => true, check: failedCheck };
    const { card, events } = finishTask(runningCard(BUILD), succeeded(text), laterContext(), rules);
    expect(card.proposal).toBeUndefined();
    expect(events.map((e) => e.type)).not.toContain('chain.plan_edit_proposed');
    expect(events.at(-1)).toMatchObject({ reason: { kind: 'blocking_findings' } });
  });

  it('records no check for a task that does not finish', () => {
    const { events } = finishTask(asked(runningCard()), succeeded('## Done\nx'), laterContext(), {
      ...RULES,
      check: failedCheck,
    });
    expect(events.map((e) => e.type)).toEqual(['task.failed', 'card.review_requested']);
  });
});
