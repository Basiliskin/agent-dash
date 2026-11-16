import { describe, expect, it } from 'vitest';
import type { SessionLineView, TaskFailureReason } from '@agent-board/events';
import type { Card, Task } from './card.js';
import { finishTask } from './chain.js';
import { BUILD, context, finished, HANDOFF, laterContext, RULES, runningCard } from './fixtures.test.js';
import {
  buildSendBackPrompt,
  DRAFT_TRANSCRIPT_MAX,
  draftsInProgress,
  readSendBackDraft,
  requestSendBackDraft,
  sendBackDrafted,
  shouldDraftSendBack,
} from './send-back-draft.js';

const TURNS: TaskFailureReason = { kind: 'turn_limit', turns: 61, limit: 60 };

/** A builder → reviewer card whose builder finished and whose reviewer failed with `reason`. */
function failedCard(reason: TaskFailureReason = TURNS): Card {
  return finishTask(finished(runningCard(BUILD)), { kind: 'failed', reason }, laterContext(), RULES).card;
}

function failedTask(card: Card): Task {
  const task = card.tasks.find((t) => t.status === 'failed');
  if (!task) throw new Error('no failed task');
  return task;
}

function requested(card = failedCard()): Card {
  return requestSendBackDraft(card, failedTask(card), context()).card;
}

function line(id: string, text: string): SessionLineView {
  return { id, taskId: 't', at: 'now', kind: 'tool_result', text, isError: true, toolName: 'Bash' };
}

describe('shouldDraftSendBack', () => {
  it('drafts for a failed task the card waits on, whatever it failed on, except a stop by the user or the cost limit', () => {
    expect(shouldDraftSendBack(failedCard(), failedTask(failedCard()))).toBe(true);
    const resumed = failedCard({ kind: 'resume_failed', message: 'Interrupted again' });
    expect(shouldDraftSendBack(resumed, failedTask(resumed))).toBe(true);
    for (const reason of [{ kind: 'stopped_by_user' }, { kind: 'cost_limit', costUsd: 6, limitUsd: 5 }] as const) {
      const card = failedCard(reason);
      expect(shouldDraftSendBack(card, failedTask(card))).toBe(false);
    }
  });

  it('does not draft for a task that did not fail, or that a send-back would not reach', () => {
    const card = failedCard();
    const [builder] = card.tasks as [Task];
    expect(shouldDraftSendBack(card, builder)).toBe(false);
    expect(shouldDraftSendBack({ ...card, column: 'running' }, failedTask(card))).toBe(false);
    const proposer = { ...card, proposal: { taskId: builder.id, agent: 'builder', edits: [] } };
    expect(shouldDraftSendBack(proposer, failedTask(card))).toBe(false);
  });
});

describe('requestSendBackDraft', () => {
  it('marks the failed task as drafting and records the request with the failure', () => {
    const card = failedCard();
    const task = failedTask(card);
    const change = requestSendBackDraft(card, task, context());
    expect(change.draftId).toBe('id-1');
    expect(failedTask(change.card).sendBackDraft).toEqual({
      id: 'id-1',
      status: 'drafting',
      requestedAt: '2026-11-13T10:00:00.000Z',
    });
    expect(change.events).toEqual([
      expect.objectContaining({
        type: 'send_back.draft_requested',
        draftId: 'id-1',
        taskId: task.id,
        agent: 'reviewer',
        failure: TURNS,
        actor: { kind: 'server' },
      }),
    ]);
  });

  it('is refused for a task that gets no draft', () => {
    const card = failedCard({ kind: 'stopped_by_user' });
    expect(() => requestSendBackDraft(card, failedTask(card), context())).toThrow('gets no send-back draft');
  });
});

describe('sendBackDrafted', () => {
  it('keeps the written comment and its cost on the task that waited for it', () => {
    const card = requested();
    const task = failedTask(card);
    const outcome = { kind: 'written', comment: 'Stop rerunning the suite.', costUsd: 0.03 } as const;
    const change = sendBackDrafted(card, { taskId: task.id, draftId: 'id-1' }, outcome, laterContext());
    expect(failedTask(change.card).sendBackDraft).toMatchObject({ status: 'written', comment: outcome.comment });
    expect(change.events).toEqual([
      expect.objectContaining({ type: 'send_back.drafted', comment: outcome.comment, costUsd: 0.03 }),
    ]);
  });

  it('records a failed draft, with its cost when the session ran', () => {
    const card = requested();
    const ref = { taskId: failedTask(card).id, draftId: 'id-1' };
    const unread = sendBackDrafted(card, ref, { kind: 'failed', message: 'unreadable', costUsd: 0.02 }, context());
    expect(failedTask(unread.card).sendBackDraft).toMatchObject({
      status: 'failed',
      message: 'unreadable',
      costUsd: 0.02,
    });
    const crashed = sendBackDrafted(card, ref, { kind: 'failed', message: 'exit 1' }, context());
    expect(failedTask(crashed.card).sendBackDraft).not.toHaveProperty('costUsd');
    expect(crashed.events[0]).toMatchObject({ type: 'send_back.draft_failed', message: 'exit 1' });
    expect(crashed.events[0]).not.toHaveProperty('costUsd');
  });

  it('only records the event once the task no longer waits for this draft', () => {
    const card = requested();
    const task = failedTask(card);
    const outcome = { kind: 'written', comment: 'Late', costUsd: 0.03 } as const;
    const stale = sendBackDrafted(card, { taskId: task.id, draftId: 'older' }, outcome, context());
    expect(stale.card).toBe(card);
    expect(stale.events).toHaveLength(1);
    const written = { id: 'id-1', status: 'written', requestedAt: 'now', comment: 'Earlier', costUsd: 0 } as const;
    const plain = { ...card, tasks: card.tasks.map((t) => ({ ...t, sendBackDraft: written })) };
    expect(sendBackDrafted(plain, { taskId: task.id, draftId: 'id-1' }, outcome, context()).card).toBe(plain);
  });

  it('is refused for a task the card does not have', () => {
    const outcome = { kind: 'failed', message: 'x' } as const;
    expect(() => sendBackDrafted(requested(), { taskId: 'nope', draftId: 'id-1' }, outcome, context())).toThrow(
      'has no task nope',
    );
  });
});

describe('draftsInProgress', () => {
  it('lists the drafts still being written, to write again after a restart', () => {
    const card = requested();
    expect(draftsInProgress([card, failedCard()])).toEqual([{ card, task: failedTask(card), draftId: 'id-1' }]);
  });
});

describe('buildSendBackPrompt', () => {
  it('gives the card, the earlier notes and checkpoint decisions, the failure and the session', () => {
    const card = failedCard();
    const [builder, reviewer] = card.tasks as [Task, Task];
    const decided = { ...builder, checkpointPassed: { note: 'Build variant A' } };
    const prompt = buildSendBackPrompt({
      card: { ...card, tasks: [decided, reviewer] },
      task: reviewer,
      lines: [line('4.0', 'EADDRINUSE :3000')],
    });
    expect(prompt).toContain('its agent, "reviewer"');
    expect(prompt).toContain('<card title="Add route">\nAdd GET /hello\n</card>');
    expect(prompt).toContain(`<handoff_note agent="builder" title="Build it">\n${HANDOFF}\n</handoff_note>`);
    expect(prompt).toContain('<checkpoint_decision agent="builder" title="Build it">\nBuild variant A\n');
    expect(prompt).toContain(`<failed_task agent="reviewer" title="Review it">\n${JSON.stringify(TURNS)}`);
    expect(prompt).toContain('[4.0] tool_result Bash (error) EADDRINUSE :3000');
    expect(prompt).toContain('<comment></comment>');
  });

  it('leaves out the middle of a long session, and tasks with no note', () => {
    const card = failedCard();
    const [builder, reviewer] = card.tasks as [Task, Task];
    const bare: Task = { id: builder.id, agent: builder.agent, title: builder.title, status: 'done' };
    const long = [line('1.0', 'a'.repeat(DRAFT_TRANSCRIPT_MAX)), line('2.0', 'end')];
    const prompt = buildSendBackPrompt({ card: { ...card, tasks: [bare, reviewer] }, task: reviewer, lines: long });
    expect(prompt).toContain('characters of the middle left out');
    expect(prompt).toContain('[2.0] tool_result Bash (error) end');
    expect(prompt).not.toContain('<handoff_note');
  });
});

describe('readSendBackDraft', () => {
  it('reads the comment, and refuses an answer without one', () => {
    expect(readSendBackDraft('Sure.\n<comment>\n Free port 3000 first.\n</comment>')).toBe('Free port 3000 first.');
    expect(() => readSendBackDraft('No tags')).toThrow('could not be read');
    expect(() => readSendBackDraft('<comment> </comment>')).toThrow('could not be read');
  });
});
