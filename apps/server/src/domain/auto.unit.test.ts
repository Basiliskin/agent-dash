import { describe, expect, it } from 'vitest';
import type { BoardEvent, PlanEdit, ReviewRequestReason } from '@agent-board/events';
import {
  AUTO_WAIT_MS,
  autoMergeStopped,
  autoOn,
  autoReplyFailed,
  byAuto,
  decideAuto,
  hasOpenPullRequest,
  saveAutoSetting,
  setCardAuto,
  setCardAutoMerge,
  undoAutoReply,
  type AutoFacts,
} from './auto.js';
import type { Card, Change, Task } from './card.js';
import { DomainError } from './domain-error.js';
import { AUTO_SEND_BACKS } from './auto-findings.js';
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
  return { on: true, history, overCostLimit: false, ...more };
}

const CONFLICTS = { mergeable: 'conflicts', checks: 'passing' } as const;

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

  it('leaves a strict review’s notes to the user', () => {
    expect(decideAuto(card(), facts([stop({ kind: 'review_notes', taskId: 'b' })]))).toMatchObject({
      kind: 'hold',
      why: 'A strict review’s notes stop for you, even with Auto on',
    });
  });

  it('leaves a setup card’s project settings to the user', () => {
    const settings = { toolchains: ['rust'], reviewSteps: [] };
    const note = { done: 'A', found: 'B', left: 'C', risks: 'D', settings };
    const setUp = card({ setsUpProject: true, projectId: 'p', tasks: [BUILDER, { ...REVIEWER, handoffNote: note }] });
    expect(decideAuto(setUp, facts([stop({ kind: 'chain_finished', lastTaskId: 'r' })]))).toMatchObject({
      kind: 'hold',
      why: 'Project settings to apply stop for you, even with Auto on',
    });
  });

  it('leaves plan edits that cancel a task to the user, and applies adds, splits and reorders', () => {
    const pending = (id: string, agent: string): Task => ({ id, agent, title: id, status: 'pending' });
    const edit = (e: PlanEdit, eventId = 'e') => ({ eventId, edit: e, reason: 'Not needed' });
    const proposed = (tasks: Task[], edits: ReturnType<typeof edit>[]): Card =>
      card({ tasks, proposal: { taskId: 'b', agent: 'builder', edits } });
    const history = [stop({ kind: 'plan_edit', taskId: 'b', planEditEventIds: ['e'] })];
    const why = 'Plan edits that cancel a task stop for you, even with Auto on';
    const prototyper: Task = { ...BUILDER, checkpoint: 'fresh' };
    const cancelsTheRest = proposed(
      [prototyper, pending('p1', 'builder'), pending('p2', 'reviewer')],
      [edit({ kind: 'cancel_task', taskId: 'p1' }, 'e1'), edit({ kind: 'cancel_task', taskId: 'p2' }, 'e2')],
    );
    expect(decideAuto(cancelsTheRest, facts(history))).toEqual({ kind: 'hold', stop: 'stop-1', why });
    const cancelsOne = proposed([BUILDER, pending('p2', 'reviewer')], [edit({ kind: 'cancel_task', taskId: 'p2' })]);
    expect(decideAuto(cancelsOne, facts(history))).toMatchObject({ kind: 'hold', why });
    const reshapes = proposed(
      [BUILDER, pending('p1', 'builder'), pending('p2', 'reviewer')],
      [
        edit({ kind: 'add_task', task: { agent: 'reviewer', title: 'Again' }, newTaskId: 'n1' }),
        edit({ kind: 'split_task', taskId: 'p1', into: [{ task: { agent: 'builder', title: 'A' }, newTaskId: 'n2' }] }),
        edit({ kind: 'reorder', order: ['p2', 'n2'] }),
      ],
    );
    expect(decideAuto(reshapes, facts(history))).toMatchObject({ kind: 'reply', reply: { kind: 'approve' } });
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

  it('sends the work back with the blocking findings as the comment, so many times for the same task', () => {
    const note = { done: 'Reviewed', found: '-', left: '-', risks: '-', blocking: ['No owner check', 'No event'] };
    const blocked = card({ tasks: [BUILDER, { ...REVIEWER, handoffNote: note }] });
    const findingsStop = stop({ kind: 'blocking_findings', taskId: 'r' });
    const comment = 'The reviewer found problems that must be fixed before review:\n\n1. No owner check\n2. No event';
    expect(decideAuto(blocked, facts([findingsStop]))).toEqual({
      kind: 'reply',
      stop: 'stop-1',
      reply: { kind: 'send_back', comment },
      words: `Send the work back for reviewer’s blocking findings (1 of ${String(AUTO_SEND_BACKS)})`,
    });
    // Only Auto's send-backs at this task's findings count: not one at a failure, nor the user's own.
    const earlier = [findingsStop, autoRejection('b'), FAILED_STOP, autoRejection('b'), findingsStop];
    const second = decideAuto(blocked, facts([...earlier, autoRejection('b', false), findingsStop]));
    expect(second.kind === 'reply' && second.words).toContain('(2 of 2)');
    const twice = [findingsStop, autoRejection('b'), findingsStop, autoRejection('b'), findingsStop];
    expect(decideAuto(blocked, facts(twice))).toMatchObject({
      kind: 'hold',
      why: `Auto sent the work back for reviewer’s blocking findings ${String(AUTO_SEND_BACKS)} times already`,
    });
    expect(decideAuto(blocked, facts([findingsStop], { overCostLimit: true }))).toMatchObject({
      why: 'Over its cost limit, so the server refuses a send-back',
    });
    expect(decideAuto(card(), facts([findingsStop]))).toMatchObject({ why: 'The blocking findings are gone' });
    const atCheckpoint = card({
      tasks: [
        { ...REVIEWER, handoffNote: note, checkpoint: 'fresh' },
        { ...BUILDER, status: 'pending' },
      ],
    });
    expect(decideAuto(atCheckpoint, facts([findingsStop]))).toMatchObject({
      why: 'Checkpoints stop for you, even with Auto on',
    });
    const first = card({
      tasks: [
        { ...REVIEWER, agent: 'product-reviewer', handoffNote: note },
        { ...BUILDER, status: 'pending' },
      ],
    });
    expect(decideAuto(first, facts([findingsStop]))).toMatchObject({
      kind: 'hold',
      why: 'Nothing ran before the product-reviewer to fix its findings: they are about the card’s goal',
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
    expect(decideAuto(done, facts([approved], { pullRequest: CONFLICTS }))).toEqual({
      kind: 'reply',
      stop: 'approved-1',
      reply: { kind: 'update_from_main' },
      words: 'Update from main',
    });
    expect(decideAuto(done, facts([approved], { pullRequest: CONFLICTS, overCostLimit: true }))).toMatchObject({
      kind: 'hold',
      stop: 'approved-1',
    });
    expect(decideAuto(done, facts([approved]))).toEqual({ kind: 'none' });
    expect(decideAuto(done, facts([], { pullRequest: CONFLICTS }))).toEqual({ kind: 'none' });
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

describe('Auto merge', () => {
  const approved: BoardEvent = {
    id: 'approved-1',
    type: 'card.approved',
    at: 'now',
    cardId: 'c',
    actor: { kind: 'user' },
    from: 'needs_review',
    to: 'done',
  };
  const done = card({ column: 'done', pullRequestUrl: 'https://github.com/o/r/pull/1', autoMerge: true });
  const ready = { mergeable: 'clean', checks: 'passing' } as const;

  it('merges once GitHub says it can merge and every check passed, with Auto on or off', () => {
    const merge = { kind: 'reply', stop: 'approved-1', reply: { kind: 'merge' }, words: 'Merge the pull request' };
    expect(decideAuto(done, facts([approved], { pullRequest: ready }))).toEqual(merge);
    expect(decideAuto(done, facts([approved], { pullRequest: ready, on: false }))).toEqual(merge);
  });

  it('says what it waits for until then', () => {
    const waits = (pullRequest?: AutoFacts['pullRequest'], on = true) =>
      decideAuto(done, facts([approved], { on, ...(pullRequest ? { pullRequest } : {}) }));
    expect(waits()).toEqual({ kind: 'merge_waits', why: 'Waiting for GitHub to say whether it can merge' });
    expect(waits({ mergeable: 'unknown', checks: 'passing' })).toMatchObject({ why: /still working out/ });
    expect(waits({ mergeable: 'clean', checks: 'pending' })).toMatchObject({ why: 'Checks are still running' });
    expect(waits({ mergeable: 'clean', checks: 'failing' })).toMatchObject({ why: 'A check failed' });
    expect(waits(CONFLICTS, false)).toMatchObject({ why: 'It conflicts with its base: Update from main first' });
  });

  it('waits and says why while GitHub cannot be read, even on an answer that could merge', () => {
    const unread = (pullRequest?: AutoFacts['pullRequest']) =>
      decideAuto(
        done,
        facts([approved], { pullRequestUnread: 'gh: HTTP 502', ...(pullRequest ? { pullRequest } : {}) }),
      );
    expect(unread()).toEqual({ kind: 'merge_waits', why: 'GitHub could not be read: gh: HTTP 502' });
    expect(unread({ mergeable: 'clean', checks: 'passing' })).toMatchObject({ kind: 'merge_waits' });
  });

  it('leaves conflicts to Auto’s Update from main when Auto is on', () => {
    expect(decideAuto(done, facts([approved], { pullRequest: CONFLICTS }))).toMatchObject({
      reply: { kind: 'update_from_main' },
    });
  });

  it('does nothing when off, merged, or never approved', () => {
    const off = card({ column: 'done', pullRequestUrl: 'u' });
    expect(decideAuto(off, facts([approved], { pullRequest: ready }))).toEqual({ kind: 'none' });
    const merged = { ...done, pullRequestMergedAt: 'now' };
    expect(decideAuto(merged, facts([approved], { pullRequest: ready }))).toEqual({ kind: 'none' });
    expect(decideAuto(done, facts([], { pullRequest: ready }))).toEqual({ kind: 'none' });
  });

  it('is set on a repo card with its event, and refused for general work or a deleted card', () => {
    const on = setCardAutoMerge(card(), true, context());
    expect(on.card.autoMerge).toBe(true);
    expect(on.events[0]).toMatchObject({ type: 'card.auto_merge_set', actor: { kind: 'user' }, on: true });
    expect(setCardAutoMerge(on.card, false, context()).card).not.toHaveProperty('autoMerge');
    expect(() => setCardAutoMerge(card({ work: { kind: 'general' } }), true, context())).toThrow(DomainError);
    expect(() => setCardAutoMerge(card({ away: { kind: 'deleted', at: 'now' } }), true, context())).toThrow(
      DomainError,
    );
  });

  it('turns off when the user undoes its merge or the merge fails, and the events say so', () => {
    const at = { id: 'approved-1', words: 'Merge the pull request', merge: true };
    const undone = undoAutoReply(done, at, context());
    expect(undone.card).not.toHaveProperty('autoMerge');
    expect(undone.events[0]).toMatchObject({ type: 'card.auto_undone', merge: true });
    const failed = autoReplyFailed(done, at, 'required reviews', context());
    expect(failed.card).not.toHaveProperty('autoMerge');
    expect(failed.events[0]).toMatchObject({ type: 'card.auto_failed', merge: true });
    expect(undoAutoReply(done, { id: 'approved-1', words: 'Update from main' }, context()).card.autoMerge).toBe(true);
  });

  it('still lets Auto resolve conflicts after its merge was undone or failed at the same approval', () => {
    const at = { id: 'approved-1', words: 'Merge the pull request', merge: true };
    const undone = undoAutoReply(done, at, context());
    const failed = autoReplyFailed(done, at, 'Base branch was modified', context());
    for (const { card: after, events } of [undone, failed]) {
      expect(decideAuto(after, facts([approved, ...events], { pullRequest: CONFLICTS }))).toMatchObject({
        kind: 'reply',
        reply: { kind: 'update_from_main' },
      });
      const back = { ...after, autoMerge: true as const };
      expect(decideAuto(back, facts([approved, ...events], { pullRequest: CONFLICTS }))).toMatchObject({
        reply: { kind: 'update_from_main' },
      });
    }
  });

  it('says why it turned off when GitHub refused its merge, until the user sets the switch again', () => {
    const at = { id: 'approved-1', words: 'Merge the pull request', merge: true };
    const failed = autoReplyFailed(done, at, 'GitHub did not merge u: Base branch was modified', context());
    const history = [approved, ...failed.events];
    expect(autoMergeStopped(failed.card, history)).toBe('GitHub did not merge u: Base branch was modified');
    const setAgain = setCardAutoMerge(failed.card, false, context()).events;
    expect(autoMergeStopped(failed.card, [...history, ...setAgain])).toBeUndefined();
    expect(autoMergeStopped(done, history)).toBeUndefined();
    expect(autoMergeStopped({ ...failed.card, pullRequestMergedAt: 'now' }, history)).toBeUndefined();
    const undone = undoAutoReply(done, at, context());
    expect(autoMergeStopped(undone.card, [approved, ...undone.events])).toBeUndefined();
    const otherFailure = autoReplyFailed(done, { id: 'approved-1', words: 'Update from main' }, 'x', context());
    expect(autoMergeStopped(failed.card, [approved, ...otherFailure.events])).toBeUndefined();
  });

  it('is refused once the pull request is merged', () => {
    const merged = { ...done, pullRequestMergedAt: 'now' };
    expect(() => setCardAutoMerge(merged, false, context())).toThrow('Its pull request is merged already');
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
      { id: 'id-1', type: 'card.auto_set', at: context().at, cardId: 'c', actor: { kind: 'user' }, on: false },
    ]);
  });

  it('makes the card follow Settings again with null', () => {
    const change = setCardAuto(card({ auto: true }), null, context());
    expect(change.card).not.toHaveProperty('auto');
    expect(change.events[0]).toMatchObject({ on: null });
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
