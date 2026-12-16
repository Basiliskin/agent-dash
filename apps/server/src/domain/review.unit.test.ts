import { describe, expect, it } from 'vitest';
import { DomainError } from './card.js';
import type { Card, Task } from './card.js';
import { finishTask } from './chain.js';
import {
  BUILD,
  asked,
  HANDOFF,
  PROTOTYPE,
  checkpointCard,
  WORKSPACE,
  backlogCard,
  context,
  finished,
  finishedChain,
  FOLDER,
  RULES,
  generalRunningCard,
  laterContext,
  reviewCard,
  runningCard,
} from './fixtures.test.js';
import {
  findingsStopTask,
  inFreshSession,
  branchOf,
  approveCard,
  continueChain,
  PULL_REQUEST_BODY_LIMIT,
  pullRequestText,
  rejectCard,
  rejectionTarget,
  taskBeforeFinder,
  rejectsTo,
  reviewedTask,
  taskToApprove,
  taskToContinueWith,
  waitsOnAnswers,
  workedTask,
  withLessonRequest,
} from './review.js';
import { passCheckpoint } from './checkpoint.js';

/** Only the builder can change files. */
const canChangeFiles = (agent: string): boolean => agent === 'builder';

/** A builder → reviewer card whose builder proposed `edits`, stopped for review. */
function proposingCard(edits: string): Card {
  return finished(runningCard(BUILD), `${HANDOFF}\n## Plan edits\n${edits}`);
}

describe('reviewedTask', () => {
  it('is the last task that ran, with its workspace', () => {
    expect(reviewedTask(reviewCard())).toMatchObject({ status: 'done', ...WORKSPACE });
  });

  it('refuses a card with no finished task', () => {
    expect(() => reviewedTask(runningCard())).toThrow('has no finished task to review');
  });

  it('refuses a finished task without a workspace', () => {
    const card = reviewCard();
    const bare = {
      ...card,
      tasks: card.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status })),
    };
    expect(() => reviewedTask(bare)).toThrow(DomainError);
  });
});

describe('taskToApprove', () => {
  it('is the finished task of a card in Needs review', () => {
    expect(taskToApprove(reviewCard()).branch).toBe('task/t');
  });

  it('refuses a card outside Needs review, and one whose last task failed', () => {
    expect(() => taskToApprove(backlogCard())).toThrow('Cannot approve card');
    expect(() => taskToApprove(reviewCard('no note'))).toThrow('its last task failed');
  });
});

describe('approveCard', () => {
  it('moves the card to Done with the pull request link', () => {
    const { card, events } = approveCard(reviewCard(), { pullRequestUrl: 'https://pr/1' }, context());
    expect(card).toMatchObject({ column: 'done', pullRequestUrl: 'https://pr/1' });
    expect(events).toMatchObject([
      {
        type: 'card.approved',
        actor: { kind: 'user' },
        from: 'needs_review',
        to: 'done',
        pullRequestUrl: 'https://pr/1',
      },
    ]);
  });

  it('moves the card to Done without a link when nothing was published', () => {
    const { card, events } = approveCard(reviewCard(), {}, context());
    expect(card.column).toBe('done');
    expect('pullRequestUrl' in card).toBe(false);
    expect(events[0]).not.toHaveProperty('pullRequestUrl');
  });
});

describe('rejectCard', () => {
  it('sends a finished task back to running in its session, without the old note', () => {
    const before = reviewCard();
    const { card, events } = rejectCard(before, ' Wrong words ', context(), canChangeFiles);
    expect(card.column).toBe('running');
    expect(card.tasks[0]).toEqual({
      id: before.tasks[0]?.id,
      agent: 'builder',
      title: 'Add route',
      status: 'running',
      ...WORKSPACE,
    });
    expect(events).toMatchObject([
      {
        type: 'card.rejected',
        from: 'needs_review',
        to: 'running',
        comment: ' Wrong words ',
        returnedToTaskId: before.tasks[0]?.id,
      },
      { type: 'task.reopened', from: 'done', to: 'running', sessionId: 'session-1', comment: ' Wrong words ' },
    ]);
  });

  it('reopens a failed task too, dropping its failure', () => {
    const { card, events } = rejectCard(reviewCard('no note'), 'Write the note', context(), canChangeFiles);
    expect(card.tasks[0]).not.toHaveProperty('failure');
    expect(events[1]).toMatchObject({ from: 'failed' });
  });

  it('refuses an empty comment and a card outside Needs review', () => {
    expect(() => rejectCard(reviewCard(), '  ', context(), canChangeFiles)).toThrow('needs a comment');
    expect(() => rejectCard(runningCard(), 'x', context(), canChangeFiles)).toThrow('Cannot reject card');
  });
});

describe('inFreshSession', () => {
  it('moves the reopened task to the new session and records it, why, and the session it left', () => {
    const before = finishedChain();
    const rejection = rejectCard(before, 'Fix the finding', context(), canChangeFiles);
    const { card, events } = inFreshSession(rejection, { sessionId: 'fresh-1', reason: 'later_work' });
    expect(card.tasks[0]).toMatchObject({ status: 'running', sessionId: 'fresh-1', worktreePath: '/wt/t' });
    expect(card.tasks[1]?.status).toBe('pending');
    expect(events.map((e) => e.type)).toEqual(['card.rejected', 'task.reopened', 'task.requeued']);
    expect(events[1]).toMatchObject({ sessionId: 'fresh-1', fresh: 'later_work', previousSessionId: 'session-1' });
  });

  it('refuses a change that reopens no task', () => {
    const card = reviewCard();
    expect(() => inFreshSession({ card, events: [] }, { sessionId: 'f', reason: 'costly_run' })).toThrow(
      'Only a rejection',
    );
    const rejection = rejectCard(card, 'x', context(), canChangeFiles);
    const gone = { ...rejection, card: { ...rejection.card, tasks: [] } };
    expect(() => inFreshSession(gone, { sessionId: 'f', reason: 'costly_run' })).toThrow('is not on card');
  });
});

describe('rejectCard in a chain', () => {
  it('returns a finished chain to the last task that can change files, and requeues the tasks after it', () => {
    const before = finishedChain();
    const [builder, reviewer] = before.tasks;
    const { card, events } = rejectCard(before, 'Handle errors', context(), canChangeFiles);
    expect(card.tasks.map((t) => t.status)).toEqual(['running', 'pending']);
    expect(card.tasks[1]).toEqual({
      id: reviewer?.id,
      agent: 'reviewer',
      title: 'Review it',
      status: 'pending',
      branch: reviewer?.branch,
    });
    expect(card.tasks[1]?.branch).toBeDefined();
    expect(events).toMatchObject([
      { id: 'id-1', type: 'card.rejected', returnedToTaskId: builder?.id },
      { type: 'task.reopened', taskId: builder?.id },
      {
        type: 'task.requeued',
        taskId: reviewer?.id,
        from: 'done',
        to: 'pending',
        rejectionEventId: 'id-1',
        actor: { kind: 'user' },
      },
    ]);
  });

  it('requeues a task that ran without a branch, without one', () => {
    const before = finishedChain();
    const unbranched: Card = {
      ...before,
      tasks: before.tasks.map((t) => {
        const rest: { -readonly [K in keyof Task]: Task[K] } = { ...t };
        delete rest.branch;
        return rest;
      }),
    };
    const { card } = rejectCard(unbranched, 'Handle errors', context(), canChangeFiles);
    expect(card.tasks.map((t) => t.status)).toEqual(['running', 'pending']);
    expect(card.tasks[1]).not.toHaveProperty('branch');
  });

  it('returns to the last task when no agent can change files', () => {
    const card = finishedChain();
    expect(rejectionTarget(card, () => false).id).toBe(card.tasks[1]?.id);
  });

  it('returns to a failed task, and to the task that proposed plan edits, dropping them', () => {
    const failedReviewer = finished(asked(finished(runningCard(BUILD))), 'no note');
    expect(rejectionTarget(failedReviewer, canChangeFiles).id).toBe(failedReviewer.tasks[1]?.id);
    const proposing = proposingCard('- cancel 2. Reason: x');
    const { card } = rejectCard(proposing, 'Keep the review', context(), () => false);
    expect(card.tasks.map((t) => t.status)).toEqual(['running', 'pending']);
    expect(card.proposal).toBeUndefined();
  });
});

describe('approving plan edits', () => {
  it('continues the chain with the edits applied, starting the next task', () => {
    const before = proposingCard('- add builder after 1: Write docs. Reason: x');
    const next = taskToContinueWith(before);
    expect(next).toMatchObject({ agent: 'builder', title: 'Write docs', status: 'pending' });
    const workspace = { sessionId: 's2', worktreePath: '/wt/2', branch: 'task/2' };
    const { card, events } = continueChain(before, workspace, laterContext());
    expect(card.column).toBe('running');
    expect(card.proposal).toBeUndefined();
    expect(card.tasks.map((t) => `${t.agent}:${t.status}`)).toEqual([
      'builder:done',
      'builder:running',
      'reviewer:pending',
    ]);
    expect(card.tasks[1]).toMatchObject(workspace);
    expect(events).toMatchObject([
      {
        type: 'card.chain_continued',
        from: 'needs_review',
        to: 'running',
        appliedPlanEditEventIds: [before.proposal?.edits[0]?.eventId],
        nextTaskId: next?.id,
      },
      { type: 'task.started', taskId: next?.id },
    ]);
  });

  it('approves like any card when the edits leave nothing to run', () => {
    const before = proposingCard('- cancel 2. Reason: no review needed');
    expect(taskToContinueWith(before)).toBeUndefined();
    expect(() => continueChain(before, WORKSPACE, context())).toThrow('does not continue its chain');
    const { card, events } = approveCard(before, {}, context());
    expect(card.column).toBe('done');
    expect(card.proposal).toBeUndefined();
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'cancelled']);
    expect(events.map((e) => e.type)).toEqual(['task.cancelled', 'card.approved']);
  });

  it('refuses to publish a card whose approval continues the chain', () => {
    const before = proposingCard('- add builder: More. Reason: x');
    expect(() => approveCard(before, {}, context())).toThrow('continues its chain');
    expect(taskToContinueWith(reviewCard())).toBeUndefined();
    expect(() => taskToContinueWith(runningCard())).toThrow('Cannot approve card');
  });
});

describe('reviewing blocking findings', () => {
  const BLOCKING = `${HANDOFF}\n## Blocking\n1. No owner check. Proof: curl returned 204`;
  const CHECKED = [...BUILD, { agent: 'checker', title: 'Check it' }];

  it('sends the findings back to the task that made the work, then reviews again', () => {
    const card = finished(finished(runningCard(BUILD)), BLOCKING);
    expect(findingsStopTask(card)?.agent).toBe('reviewer');
    expect(taskToContinueWith(card)).toBeUndefined();
    const { card: after, events } = rejectCard(card, 'Fix them', context(), canChangeFiles);
    expect(after.tasks.map((t) => [t.agent, t.status])).toEqual([
      ['builder', 'running'],
      ['reviewer', 'pending'],
    ]);
    expect(events[0]).toMatchObject({ type: 'card.rejected', returnedToTaskId: card.tasks[0]?.id });
    expect(findingsStopTask(after)).toBeUndefined();
  });

  it('publishes the work when the user approves it anyway at the end of the chain', () => {
    const card = finished(finished(runningCard(BUILD)), BLOCKING);
    expect(approveCard(card, {}, context()).card.column).toBe('done');
  });

  it('goes on to the next task when the user approves it anyway with tasks left', () => {
    const card = finished(finished(runningCard(CHECKED)), BLOCKING);
    expect(card.column).toBe('needs_review');
    expect(taskToContinueWith(card)?.agent).toBe('checker');
    const { card: after, events } = continueChain(card, WORKSPACE, laterContext());
    expect(after.column).toBe('running');
    expect(after.tasks.map((t) => t.status)).toEqual(['done', 'done', 'running']);
    expect(events).toMatchObject([
      { type: 'card.chain_continued', appliedPlanEditEventIds: [], nextTaskId: after.tasks[2]?.id },
      { type: 'task.started', taskId: after.tasks[2]?.id },
    ]);
    expect(() => approveCard(card, {}, context())).toThrow('continues its chain');
  });

  it('goes on past a strict review’s notes with tasks left, and sees no stop in notes below Strict', () => {
    const NOTED = `${HANDOFF}\n## Notes\n1. A weak name`;
    const strict = { ...runningCard(CHECKED), strictness: 'strict' as const };
    const card = finished(finished(strict), NOTED);
    expect(findingsStopTask(card)?.agent).toBe('reviewer');
    expect(taskToContinueWith(card)?.agent).toBe('checker');
    const normal = { ...card, strictness: 'normal' as const };
    expect(findingsStopTask(normal)).toBeUndefined();
  });

  it('sends findings made before any work to the task that ran just before them, such as the plan’s writer', () => {
    const PLANNED = [
      { agent: 'planner', title: 'Plan it' },
      { agent: 'product-reviewer', title: 'Check the plan' },
      ...BUILD,
    ];
    const card = finished(finished(runningCard(PLANNED)), BLOCKING);
    expect(card.column).toBe('needs_review');
    expect(taskBeforeFinder(card)?.agent).toBe('planner');
    expect(rejectionTarget(card, canChangeFiles).agent).toBe('planner');
    expect(rejectsTo(card, canChangeFiles)).toBe('planner');
    const first = finished(runningCard(PLANNED.slice(1)), BLOCKING);
    expect(taskBeforeFinder(first)).toBeUndefined();
    expect(rejectionTarget(first, canChangeFiles).agent).toBe('product-reviewer');
    expect(taskBeforeFinder(runningCard(BUILD))).toBeUndefined();
  });

  it('is no stop while the card runs, after a failure, or without findings', () => {
    expect(findingsStopTask(runningCard(BUILD))).toBeUndefined();
    expect(findingsStopTask(finishedChain())).toBeUndefined();
    expect(findingsStopTask(reviewCard('no note'))).toBeUndefined();
  });
});

describe('pullRequestText', () => {
  it('puts each finished task of a chain under its own heading', () => {
    const body = pullRequestText(finishedChain()).body;
    expect(body).toContain('# builder: Build it\n\n## Done');
    expect(body).toContain('# reviewer: Review it');
  });

  it('uses the card title, and the goal followed by the handoff note', () => {
    expect(pullRequestText(reviewCard())).toEqual({
      title: 'Add route',
      body: '## Goal\n\nAdd GET /hello\n\n## Done\n\nAdded the route\n\n## Found\n\nNothing odd\n\n## Left\n\nNothing\n\n## Risks\n\nNone',
    });
  });

  it('uses only the goal when the task has no note', () => {
    const card = reviewCard();
    const noNote = {
      ...card,
      tasks: card.tasks.map((t) => ({ id: t.id, agent: t.agent, title: t.title, status: t.status, ...WORKSPACE })),
    };
    expect(pullRequestText(noNote).body).toBe('## Goal\n\nAdd GET /hello');
  });

  it('keeps the whole text when it fits the limit', () => {
    const full = pullRequestText(finishedChain()).body;
    expect(pullRequestText(finishedChain(), full.length).body).toBe(full);
  });

  it('leaves out the oldest notes first, keeping the goal and the last note, and says so', () => {
    const full = pullRequestText(finishedChain()).body;
    const body = pullRequestText(finishedChain(), full.length - 1).body;
    expect(body).toContain('## Goal');
    expect(body).not.toContain('# builder: Build it');
    expect(body).toContain('# reviewer: Review it');
    expect(body).toContain('1 earlier handoff note(s) left out');
    expect(body.length).toBeLessThan(full.length);
  });

  it('cuts the goal and the last note when they alone are too long', () => {
    const body = pullRequestText(finishedChain(), 120).body;
    expect(body).toHaveLength(120);
    expect(body.startsWith('## Goal')).toBe(true);
    expect(body).toMatch(/The full text is on the card\._$/);
  });

  it('keeps a real description under GitHub’s 65,536 characters', () => {
    const card = finishedChain();
    const long = 'x'.repeat(40_000);
    const big = {
      ...card,
      tasks: card.tasks.map((t) => (t.handoffNote ? { ...t, handoffNote: { ...t.handoffNote, done: long } } : t)),
    };
    expect(pullRequestText(big).body.length).toBeLessThanOrEqual(PULL_REQUEST_BODY_LIMIT);
  });
});

describe('workedTask', () => {
  it('is the task with its workspace, and refuses one that never started', () => {
    const task = runningCard().tasks[0];
    expect(task && workedTask(task)).toMatchObject(WORKSPACE);
    const pending = backlogCard().tasks[0];
    expect(() => pending && workedTask(pending)).toThrow(DomainError);
  });
});

describe('asking for a lesson', () => {
  it('names the agent a rejection would go back to, only while the card waits for review', () => {
    expect(rejectsTo(finishedChain(), canChangeFiles)).toBe('builder');
    expect(rejectsTo(finishedChain(), () => false)).toBe('reviewer');
    expect(rejectsTo(runningCard(BUILD), canChangeFiles)).toBeUndefined();
  });

  it('adds a lesson for the reopened task’s agent to the rejection, with its event, in the same change', () => {
    const card = finishedChain();
    const ctx = laterContext();
    const target = rejectionTarget(card, canChangeFiles);
    const rejection = rejectCard(card, 'Run the tests', ctx, canChangeFiles);
    const once = withLessonRequest(rejection, target, ' Run the tests ', ctx);
    const twice = withLessonRequest(once, target, 'Again', ctx);

    expect(once.card).toBe(rejection.card);
    expect(once.lessons).toEqual([
      {
        id: once.lessons?.[0]?.id,
        cardId: card.id,
        taskId: target.id,
        agent: 'builder',
        comment: 'Run the tests',
        status: 'drafting',
        requestedAt: ctx.at,
        handoffNote: target.handoffNote,
      },
    ]);
    expect(once.events.slice(rejection.events.length)).toEqual([
      {
        id: once.events.at(-1)?.id,
        type: 'lesson.requested',
        at: ctx.at,
        actor: { kind: 'user' },
        cardId: card.id,
        lessonId: once.lessons?.[0]?.id,
        taskId: target.id,
        agent: 'builder',
        comment: 'Run the tests',
      },
    ]);
    expect(target.handoffNote).toBeDefined();
    expect(twice.lessons?.map((l) => l.comment)).toEqual(['Run the tests', 'Again']);
    const noNote = withLessonRequest(
      rejection,
      { id: target.id, agent: target.agent, title: target.title, status: target.status },
      'x',
      ctx,
    );
    expect(noNote.lessons?.[0]).not.toHaveProperty('handoffNote');
  });
});

describe('general work in review', () => {
  it('sends a rejection to the last task even when its agent cannot change files, keeping it without a branch', () => {
    const inFolder = { ...RULES, workspaceFor: () => FOLDER, reportWritten: true };
    const end = (c: Card): Card =>
      finishTask(c, { kind: 'succeeded', resultText: HANDOFF }, laterContext(), inFolder).card;
    const card = end(end(generalRunningCard(BUILD)));
    expect(rejectionTarget(card, () => false).id).toBe(card.tasks[1]?.id);
    const reopened = rejectCard(card, 'More detail', context(), () => false).card.tasks[1];
    expect(reopened).toMatchObject({ status: 'running', worktreePath: '/work/c' });
    expect(reopened).not.toHaveProperty('branch');
  });

  it('knows a repo task’s branch and refuses a task without one', () => {
    const repoTask = runningCard().tasks[0];
    expect(repoTask && branchOf(repoTask)).toBe(WORKSPACE.branch);
    const folderTask = generalRunningCard().tasks[0];
    expect(() => folderTask && branchOf(folderTask)).toThrow('has no branch');
  });
});

describe('reviewing at a checkpoint', () => {
  it('sends a comment back to the checkpoint task, which keeps its checkpoint', () => {
    const card = checkpointCard([{ agent: 'reviewer', title: 'Plan it', checkpoint: 'continue' }, ...BUILD]);
    const { card: back } = rejectCard(card, 'Try again', laterContext(), canChangeFiles);
    expect(back.tasks[0]).toMatchObject({ title: 'Plan it', status: 'running', checkpoint: 'continue' });
  });

  it('refuses a plain approve: the checkpoint is passed or stopped at with a note', () => {
    expect(() => approveCard(checkpointCard(), {}, context())).toThrow('waits at a checkpoint');
  });

  it('never sends a later comment back past a passed checkpoint', () => {
    const passed = passCheckpoint(checkpointCard(), { note: 'B' }, WORKSPACE, laterContext()).card;
    const reviewed = finished(finished(passed));
    expect(rejectionTarget(reviewed, () => false).title).toBe('Review it');
    expect(rejectionTarget(reviewed, canChangeFiles).title).toBe('Build it');
    const { card } = rejectCard(reviewed, 'Fix', laterContext(), canChangeFiles);
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'running', 'pending']);
    expect(PROTOTYPE[0]?.checkpoint).toBe('fresh');
  });
});

describe('waitsOnAnswers', () => {
  it('is true only while a task of the card waits on answers to its questions', () => {
    const ask = '## Questions\n1. Slim?\nRecommended: No';
    expect(waitsOnAnswers(finished(runningCard(), ask))).toBe(true);
    expect(waitsOnAnswers(finished(runningCard()))).toBe(false);
  });
});
