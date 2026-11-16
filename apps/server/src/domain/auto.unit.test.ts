import { describe, expect, it } from 'vitest';
import type { BoardEvent, ReviewRequestReason } from '@agent-board/events';
import {
  AUTO_SEND_BACKS,
  AUTO_WAIT_MS,
  autoOn,
  autoReplyFailed,
  byAuto,
  decideAuto,
  hasOpenPullRequest,
  saveAutoSetting,
  setCardAuto,
  undoAutoReply,
  type AutoFacts,
} from './auto.js';
import type { Card, Change, Task } from './card.js';
import { DomainError } from './domain-error.js';
import { context } from './fixtures.test.js';

const BUILDER: Task = {
  id: 'b',
  agent: 'builder',
  title: 'Build',
  status: 'done',
  sessionId: 's',
  worktreePath: '/wt',
};
const REVIEWER: Task = {
  id: 'r',
  agent: 'reviewer',
  title: 'Review',
  status: 'done',
  sessionId: 's',
  worktreePath: '/wt',
};

function card(fields: Partial<Card> = {}): Card {
  return {
    id: 'c',
    title: 'Add dark mode',
    goal: 'Dark mode',
    work: { kind: 'repo', repoPath: '/repo' },
    column: 'needs_review',
    tasks: [BUILDER, REVIEWER],
    ...fields,
  };
}

function stop(reason: ReviewRequestReason, id = 'stop-1'): BoardEvent {
  return {
    id,
    type: 'card.review_requested',
    at: 'now',
    cardId: 'c',
    actor: { kind: 'server' },
    from: 'running',
    to: 'needs_review',
    reason,
  };
}

function facts(history: BoardEvent[], more: Partial<AutoFacts> = {}): AutoFacts {
  return { on: true, history, overCostLimit: false, conflicts: false, ...more };
}

function autoRejection(taskId: string, auto = true): BoardEvent {
  return {
    id: `rej-${taskId}`,
    type: 'card.rejected',
    at: 'now',
    cardId: 'c',
    actor: { kind: 'user' },
    from: 'needs_review',
    to: 'running',
    comment: 'Again',
    returnedToTaskId: taskId,
    ...(auto ? { auto: true } : {}),
  };
}

const FAILED: Task = { ...REVIEWER, status: 'failed', failure: { kind: 'turn_limit', turns: 61, limit: 60 } };
const failedCard = (task: Partial<Task> = {}): Card => card({ tasks: [BUILDER, { ...FAILED, ...task }] });
const FAILED_STOP = stop({ kind: 'task_failed', taskId: 'r' });

describe('Auto’s limits', () => {
  it('waits five seconds with Undo, and sends a failed task back twice', () => {
    expect(AUTO_WAIT_MS).toBe(5000);
    expect(AUTO_SEND_BACKS).toBe(2);
  });
});

describe('autoOn', () => {
  it('follows Settings until the card has its own switch', () => {
    expect(autoOn(card(), true)).toBe(true);
    expect(autoOn(card(), false)).toBe(false);
    expect(autoOn(card({ auto: false }), true)).toBe(false);
    expect(autoOn(card({ auto: true }), false)).toBe(true);
  });
});

describe('decideAuto', () => {
  it('approves a finished chain, which opens the pull request, or updates the one the card has', () => {
    const history = [stop({ kind: 'chain_finished', lastTaskId: 'r' })];
    expect(decideAuto(card(), facts(history))).toEqual({
      kind: 'reply',
      stop: 'stop-1',
      reply: { kind: 'approve' },
      words: 'Approve',
    });
    const reopened = card({ pullRequestUrl: 'https://github.com/o/r/pull/1' });
    expect(decideAuto(reopened, facts(history))).toMatchObject({ words: 'Approve and update the pull request' });
  });

  it('applies plan edits', () => {
    const history = [stop({ kind: 'plan_edit', taskId: 'b', planEditEventIds: [] })];
    expect(decideAuto(card(), facts(history))).toMatchObject({ kind: 'reply', reply: { kind: 'approve' } });
  });

  it('sends every recommended answer, unless the card is over its cost limit', () => {
    const asking: Task = {
      ...REVIEWER,
      status: 'asking',
      questions: [
        { text: 'Which colour?', recommended: 'Blue' },
        { text: 'Which font?', recommended: 'Inter' },
      ],
    };
    const history = [stop({ kind: 'questions', taskId: 'r' })];
    const waiting = card({ tasks: [BUILDER, asking] });
    expect(decideAuto(waiting, facts(history))).toMatchObject({
      kind: 'reply',
      reply: { kind: 'answer', answers: ['Blue', 'Inter'] },
      words: 'Send the recommended answers',
    });
    expect(decideAuto(card({ tasks: [BUILDER, { ...REVIEWER, status: 'asking' }] }), facts(history))).toMatchObject({
      reply: { kind: 'answer', answers: [] },
    });
    expect(decideAuto(waiting, facts(history, { overCostLimit: true }))).toEqual({
      kind: 'hold',
      stop: 'stop-1',
      why: 'Over its cost limit, so the server refuses answers',
    });
  });

  it('leaves checkpoints to the user, whatever the reason recorded', () => {
    const prototyper: Task = { ...BUILDER, checkpoint: 'fresh' };
    const pending: Task = { id: 'p', agent: 'builder', title: 'Build', status: 'pending' };
    const atCheckpoint = card({ tasks: [prototyper, pending] });
    const why = 'Checkpoints stop for you, even with Auto on';
    expect(decideAuto(atCheckpoint, facts([stop({ kind: 'checkpoint', taskId: 'b' })]))).toMatchObject({ why });
    const edits = stop({ kind: 'plan_edit', taskId: 'b', planEditEventIds: [] });
    expect(decideAuto(atCheckpoint, facts([edits]))).toMatchObject({ kind: 'hold', why });
    expect(decideAuto(card(), facts([stop({ kind: 'checkpoint', taskId: 'b' })]))).toMatchObject({ why });
  });

  it('sends a failed task back with its send-back draft once it is written', () => {
    const written = failedCard({
      sendBackDraft: { id: 'd', status: 'written', requestedAt: 'now', comment: 'Free port 3000', costUsd: 0.03 },
    });
    expect(decideAuto(written, facts([FAILED_STOP]))).toEqual({
      kind: 'reply',
      stop: 'stop-1',
      reply: { kind: 'send_back', comment: 'Free port 3000' },
      words: `Send reviewer back (1 of ${String(AUTO_SEND_BACKS)}): Free port 3000`,
    });
    const drafting = failedCard({ sendBackDraft: { id: 'd', status: 'drafting', requestedAt: 'now' } });
    expect(decideAuto(drafting, facts([FAILED_STOP]))).toEqual({
      kind: 'wait',
      stop: 'stop-1',
      why: 'Waiting for the send-back draft',
    });
  });

  it('sends the board’s own comment when no draft could be written', () => {
    const failedDraft = failedCard({ sendBackDraft: { id: 'd', status: 'failed', requestedAt: 'now', message: 'x' } });
    expect(decideAuto(failedDraft, facts([FAILED_STOP]))).toMatchObject({
      reply: { kind: 'send_back', comment: 'Keep going from where you stopped' },
    });
    const resumeFailed = [stop({ kind: 'resume_failed', taskId: 'r' })];
    expect(decideAuto(failedCard(), facts(resumeFailed))).toMatchObject({
      reply: { kind: 'send_back', comment: 'Start again from what is already in the worktree' },
    });
  });

  it('sends a failed task back only so many times, never one the user stopped or one over the cost limit', () => {
    const twice = [autoRejection('r'), autoRejection('b'), { ...autoRejection('r'), id: 'rej-2' }, FAILED_STOP];
    expect(decideAuto(failedCard(), facts(twice))).toMatchObject({
      kind: 'hold',
      why: `Auto sent reviewer back ${String(AUTO_SEND_BACKS)} times already`,
    });
    const once = [autoRejection('r'), autoRejection('b'), FAILED_STOP];
    const second = decideAuto(failedCard(), facts(once));
    expect(second.kind === 'reply' && second.words).toContain('(2 of 2)');
    const byUser = autoRejection('r', false);
    expect(decideAuto(failedCard(), facts([byUser, byUser, FAILED_STOP]))).toMatchObject({ kind: 'reply' });
    const killed = failedCard({ failure: { kind: 'stopped_by_user' } });
    expect(decideAuto(killed, facts([FAILED_STOP]))).toMatchObject({ kind: 'hold', why: 'You stopped this task' });
    const gone = facts([stop({ kind: 'task_failed', taskId: 'nobody' })]);
    expect(decideAuto(failedCard(), gone)).toMatchObject({ why: 'You stopped this task' });
    expect(decideAuto(failedCard(), facts([FAILED_STOP], { overCostLimit: true }))).toMatchObject({
      why: 'Over its cost limit, so the server refuses a send-back',
    });
  });

  it('updates a Done card’s pull request from main when it conflicts, unless the card cannot spend more', () => {
    const approved: BoardEvent = {
      id: 'approved-1',
      type: 'card.approved',
      at: 'now',
      cardId: 'c',
      actor: { kind: 'user' },
      from: 'needs_review',
      to: 'done',
    };
    const done = card({ column: 'done', pullRequestUrl: 'https://github.com/o/r/pull/1' });
    expect(decideAuto(done, facts([approved], { conflicts: true }))).toEqual({
      kind: 'reply',
      stop: 'approved-1',
      reply: { kind: 'update_from_main' },
      words: 'Update from main',
    });
    expect(decideAuto(done, facts([approved], { conflicts: true, overCostLimit: true }))).toMatchObject({
      kind: 'hold',
      stop: 'approved-1',
    });
    expect(decideAuto(done, facts([approved]))).toEqual({ kind: 'none' });
    expect(decideAuto(done, facts([], { conflicts: true }))).toEqual({ kind: 'none' });
  });

  it('does nothing for a card that waits on no one, or that left the Board', () => {
    expect(decideAuto(card({ column: 'running' }), facts([]))).toEqual({ kind: 'none' });
    expect(decideAuto(card(), facts([]))).toEqual({ kind: 'none' });
    const archived = card({ away: { kind: 'archived', at: 'now' } });
    expect(decideAuto(archived, facts([FAILED_STOP]))).toEqual({ kind: 'none' });
  });

  it('leaves the stop to the user when Auto is off, they pressed Undo, or Auto’s reply failed there', () => {
    const history = [stop({ kind: 'chain_finished', lastTaskId: 'r' })];
    expect(decideAuto(card(), facts(history, { on: false }))).toEqual({
      kind: 'hold',
      stop: 'stop-1',
      why: 'Auto is off for this card',
    });
    const undone = undoAutoReply(card(), { id: 'stop-1', words: 'Approve' }, context()).events;
    expect(decideAuto(card(), facts([...history, ...undone]))).toMatchObject({ why: 'You pressed Undo' });
    const failed = autoReplyFailed(card(), { id: 'stop-1', words: 'Approve' }, 'push rejected', context()).events;
    expect(decideAuto(card(), facts([...history, ...failed]))).toMatchObject({
      why: 'Auto’s reply failed: push rejected',
    });
    const earlier = undoAutoReply(card(), { id: 'stop-0', words: 'Approve' }, context()).events;
    expect(decideAuto(card(), facts([...earlier, ...history]))).toMatchObject({ kind: 'reply' });
  });
});

describe('hasOpenPullRequest', () => {
  it('holds for a Done repo card on the Board whose pull request was not merged from the Board', () => {
    const done = card({ column: 'done', pullRequestUrl: 'u' });
    expect(hasOpenPullRequest(done)).toBe(true);
    expect(hasOpenPullRequest({ ...done, pullRequestMergedAt: 'now' })).toBe(false);
    expect(hasOpenPullRequest({ ...done, column: 'needs_review' })).toBe(false);
    expect(hasOpenPullRequest({ ...done, work: { kind: 'general' } })).toBe(false);
    expect(hasOpenPullRequest({ ...done, away: { kind: 'archived', at: 'now' } })).toBe(false);
    expect(hasOpenPullRequest(card({ column: 'done' }))).toBe(false);
  });
});

describe('byAuto', () => {
  const approval: Change = {
    card: card(),
    events: [
      {
        id: 'a',
        type: 'card.approved',
        at: 'now',
        cardId: 'c',
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'done',
      },
      {
        id: 'm',
        type: 'card.moved_to_ready',
        at: 'now',
        cardId: 'c',
        actor: { kind: 'user' },
        from: 'backlog',
        to: 'ready',
      },
    ],
  };

  it('marks the decision events of a change Auto made, and only those', () => {
    const [approved, moved] = byAuto(approval, true).events;
    expect(approved).toMatchObject({ type: 'card.approved', auto: true });
    expect(moved).not.toHaveProperty('auto');
  });

  it('leaves the user’s own change as it is', () => {
    expect(byAuto(approval, false)).toBe(approval);
  });
});

describe('setCardAuto', () => {
  it('gives the card its own switch, and records it', () => {
    const change = setCardAuto(card(), false, context());
    expect(change.card.auto).toBe(false);
    expect(change.events).toEqual([
      { id: 'id-1', type: 'card.auto_set', at: context().at, cardId: 'c', actor: { kind: 'user' }, auto: false },
    ]);
  });

  it('makes the card follow Settings again with null', () => {
    const change = setCardAuto(card({ auto: true }), null, context());
    expect(change.card).not.toHaveProperty('auto');
    expect(change.events[0]).toMatchObject({ auto: null });
  });

  it('refuses a deleted card', () => {
    expect(() => setCardAuto(card({ away: { kind: 'deleted', at: 'now' } }), true, context())).toThrow(DomainError);
  });
});

describe('undoAutoReply and autoReplyFailed', () => {
  it('record which stop the user took back, and why the reply failed', () => {
    const at = { id: 'stop-1', words: 'Approve' };
    expect(undoAutoReply(card(), at, context()).events[0]).toMatchObject({
      type: 'card.auto_undone',
      actor: { kind: 'user' },
      stopEventId: 'stop-1',
      reply: 'Approve',
    });
    expect(autoReplyFailed(card(), at, 'refused', context()).events[0]).toMatchObject({
      type: 'card.auto_failed',
      actor: { kind: 'server' },
      stopEventId: 'stop-1',
      reply: 'Approve',
      message: 'refused',
    });
  });
});

describe('saveAutoSetting', () => {
  it('records the switch in Settings as the user set it', () => {
    expect(saveAutoSetting(true, false, context())).toEqual({
      id: 'id-1',
      type: 'settings.auto_saved',
      at: context().at,
      actor: { kind: 'user' },
      from: true,
      to: false,
    });
  });
});
