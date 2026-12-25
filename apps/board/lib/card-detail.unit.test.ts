import { describe, expect, it } from 'vitest';
import type { CardDetailView, SessionLineView, TaskStatus } from '@agent-board/events';
import {
  failureText,
  workPlace,
  applyLiveItem,
  describeLine,
  controlActions,
  mergeSessionLines,
  lessonLabel,
  fixLabel,
  costRoom,
  reviewActions,
  checkpointChoice,
  prototypePath,
  tryOut,
  questionRound,
} from './card-detail';

const line = (id: string, extra: Partial<SessionLineView> = {}): SessionLineView => ({
  id,
  taskId: 't',
  at: 'now',
  kind: 'assistant_text',
  text: id,
  ...extra,
});

const card: CardDetailView = {
  id: 'c',
  costUsd: 0,
  costLimitUsd: 5,
  attachments: [],
  title: 'T',
  work: 'repo',
  column: 'running',
  chain: [],
  goal: 'G',
  repoPath: '/r',
  tasks: [],
  sessionLines: [line('1.0')],
};

describe('mergeSessionLines', () => {
  it('appends new lines and skips ones already shown', () => {
    expect(mergeSessionLines([line('1.0')], [line('1.0'), line('2.0')]).map((l) => l.id)).toEqual(['1.0', '2.0']);
  });
});

describe('applyLiveItem', () => {
  it('adds live session lines without reloading', () => {
    const next = applyLiveItem(card, { type: 'session_lines', lines: [line('2.0')] });
    expect(next.reload).toBe(false);
    expect(next.card.sessionLines.map((l) => l.id)).toEqual(['1.0', '2.0']);
  });

  it('moves the card and asks for a reload on a column change', () => {
    const next = applyLiveItem(card, { type: 'card_changed', column: 'needs_review' });
    expect(next).toEqual({ card: { ...card, column: 'needs_review' }, reload: true });
  });
});

describe('describeLine', () => {
  it('labels each kind, shows errors in red and background lines quietly', () => {
    expect(describeLine(line('a'))).toEqual({ label: 'Agent', tone: 'normal' });
    expect(describeLine(line('a', { kind: 'tool_call' }))).toEqual({ label: 'Tool', tone: 'normal' });
    expect(describeLine(line('a', { kind: 'tool_result' }))).toEqual({ label: 'Output', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'rate_limit' }))).toEqual({ label: 'Usage', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'other' }))).toEqual({ label: 'Other', tone: 'quiet' });
    expect(describeLine(line('a', { kind: 'tool_result', isError: true }))).toEqual({ label: 'Output', tone: 'error' });
    expect(describeLine(line('a', { kind: 'result', isError: false }))).toEqual({ label: 'Result', tone: 'normal' });
  });
});

describe('lessonLabel', () => {
  it('names the agent a rejection goes back to, and offers nothing outside review', () => {
    expect(lessonLabel({ ...card, column: 'needs_review', rejectsTo: 'builder' })).toBe(
      "Also suggest a change to builder's instructions",
    );
    expect(lessonLabel(card)).toBeUndefined();
  });
});

describe('fixLabel', () => {
  it('asks the agent a send-back goes to, only when the card stopped for a failure it can fix', () => {
    const review = { reason: 'task_failed', summary: 'reviewer failed', fixable: true } as const;
    expect(fixLabel({ ...card, column: 'needs_review', review, rejectsTo: 'reviewer' })).toBe('Ask reviewer to fix it');
    expect(fixLabel({ ...card, column: 'needs_review', review })).toBe('Ask the agent to fix it');
    expect(fixLabel({ ...card, review: { reason: 'task_failed', summary: 'x' } })).toBeUndefined();
    expect(fixLabel(card)).toBeUndefined();
  });

  it('offers nothing while the card is past its cost limit, which the server would refuse', () => {
    const review = { reason: 'task_failed', summary: 'reviewer failed', fixable: true } as const;
    expect(fixLabel({ ...card, column: 'needs_review', review, costUsd: 5.5 })).toBeUndefined();
  });
});

describe('costRoom', () => {
  it('says what is left under the limit', () => {
    expect(costRoom({ costUsd: 1.25, costLimitUsd: 5 })).toEqual({
      over: false,
      text: '$3.75 left of its $5.00 limit',
      suggestedLimitUsd: 8,
    });
    expect(costRoom({ costUsd: 5, costLimitUsd: 5 }).over).toBe(false);
  });

  it('says the card is past its limit and suggests half the limit again on top of what it spent', () => {
    expect(costRoom({ costUsd: 6.44, costLimitUsd: 5 })).toEqual({
      over: true,
      text: 'Spent $6.44 of its $5.00 limit. Raise the limit to send it back.',
      suggestedLimitUsd: 9,
    });
  });
});

describe('reviewActions', () => {
  const task = (status: TaskStatus) => ({ id: status, agent: 'builder', title: 'T', status });
  const inReview = (...statuses: TaskStatus[]): CardDetailView => ({
    ...card,
    column: 'needs_review',
    tasks: statuses.map(task),
  });

  it('offers approve and reject in Needs review when the last task that ran is done', () => {
    expect(reviewActions(inReview('done', 'cancelled'))).toEqual({
      canReject: true,
      canApprove: true,
      approveLabel: 'Approve & open PR',
      approvingLabel: 'Pushing & opening PR…',
      approvedToast: 'Pull request opened',
    });
  });

  it('offers neither while a one-click reply to the card is being sent', () => {
    expect(reviewActions(inReview('done'), true)).toMatchObject({ canReject: false, canApprove: false });
  });

  it('says only Approve for general work, which opens no pull request', () => {
    expect(reviewActions({ ...inReview('done'), work: 'general' })).toMatchObject({
      approveLabel: 'Approve',
      approvingLabel: 'Approving…',
      approvedToast: 'Approved',
    });
  });

  it('finishes a card that made no changes, rather than opening a pull request', () => {
    const review = { reason: 'chain_finished', summary: 's', noChanges: true } as const;
    expect(reviewActions({ ...inReview('done'), review })).toMatchObject({
      canApprove: true,
      approveLabel: 'Finish without changes',
      approvedToast: 'Finished without changes',
    });
  });

  it('says the work goes to the pull request the card opened before, once reopened for conflicts', () => {
    expect(reviewActions({ ...inReview('done'), pullRequestUrl: 'https://github.com/o/r/pull/1' })).toMatchObject({
      approveLabel: 'Approve & update PR',
      approvingLabel: 'Pushing to the PR…',
      approvedToast: 'Pull request updated',
    });
  });

  it('offers to approve plan edits while later tasks wait', () => {
    const proposal = { taskId: 'done', agent: 'builder', edits: [] };
    expect(reviewActions({ ...inReview('done', 'pending'), proposal })).toMatchObject({
      canApprove: true,
      approveLabel: 'Approve plan edits',
      approvingLabel: 'Applying plan edits…',
      approvedToast: 'Plan edits applied',
    });
  });

  it('offers only reject when the last task failed, and nothing outside Needs review', () => {
    expect(reviewActions(inReview('done', 'failed'))).toMatchObject({ canReject: true, canApprove: false });
    expect(reviewActions({ ...card, tasks: [task('done')] })).toMatchObject({ canReject: false, canApprove: false });
  });
});

describe('controlActions', () => {
  const running = (status: TaskStatus, extra: object = {}): CardDetailView => ({
    ...card,
    tasks: [
      { id: 'a', agent: 'builder', title: 'T', status: 'done' },
      { id: 'b', agent: 'reviewer', title: 'T', status, ...extra },
    ],
  });

  it('offers pause and kill for a running task, resume and kill for a paused one', () => {
    expect(controlActions(running('running'))).toEqual({ canPause: true, canResume: false, canKill: true });
    expect(controlActions(running('paused'))).toEqual({ canPause: false, canResume: true, canKill: true });
  });

  it('says a resumed task waits for a slot, and offers nothing outside Running', () => {
    expect(controlActions(running('paused', { resumeRequested: true }))).toEqual({
      canPause: false,
      canResume: false,
      canKill: true,
      note: 'Resumes when a slot is free',
    });
    expect(controlActions({ ...running('running'), column: 'needs_review' })).toMatchObject({ canKill: false });
  });
});

describe('workPlace', () => {
  it('shows a general card’s folder, else the repo, else nothing', () => {
    expect(workPlace({ ...card, folder: '/data/work/c' })).toEqual({ label: 'Folder', path: '/data/work/c' });
    expect(workPlace({ ...card, repoPath: '/r' })).toEqual({ label: 'Repo', path: '/r' });
    const bare: CardDetailView = {
      id: 'c',
      costUsd: 0,
      costLimitUsd: 5,
      attachments: [],
      title: 'T',
      column: 'running',
      work: 'repo',
      chain: [],
      goal: 'G',
      tasks: [],
      sessionLines: [],
    };
    expect(workPlace(bare)).toBeUndefined();
  });
});

describe('failureText', () => {
  it('says in words why each kind of failure happened', () => {
    expect(failureText({ kind: 'turn_limit', turns: 9, limit: 8 })).toBe('it reached its turn limit (8)');
    expect(failureText({ kind: 'time_limit', elapsedMs: 2, limitMs: 1 })).toBe('it ran out of time');
    expect(failureText({ kind: 'handoff_note_incomplete', missing: ['found', 'risks'] })).toBe(
      'its handoff note lacks found, risks',
    );
    expect(failureText({ kind: 'cost_limit', costUsd: 5.5, limitUsd: 5 })).toBe(
      'the card reached its cost limit (5.00 USD)',
    );
    expect(failureText({ kind: 'task_cost_limit', costUsd: 2, limitUsd: 1.5 })).toBe(
      "this run of the task reached its agent's task cost limit (1.50 USD)",
    );
    expect(failureText({ kind: 'stopped_by_user' })).toBe('you stopped it');
    expect(failureText({ kind: 'no_report' })).toBe('the chain ended without a report: REPORT.md is missing or empty');
    expect(failureText({ kind: 'session_error', message: 'boom' })).toBe('boom');
    expect(failureText({ kind: 'merge_unfinished', base: 'main' })).toBe(
      'it did not finish merging main: the merge is not committed on its branch',
    );
    expect(failureText({ kind: 'resume_failed', message: 'again' })).toBe('again');
    expect(failureText({ kind: 'plan_edit_invalid', message: 'bad edit' })).toBe('bad edit');
  });
});

describe('tryOut', () => {
  const stopped = (tryIt?: string, path = '/wt/p'): CardDetailView => ({
    ...card,
    column: 'needs_review',
    review: {
      reason: 'plan_edit',
      summary: 's',
      tryOut: { taskId: 'p', worktreePath: path, ...(tryIt === undefined ? {} : { tryIt }) },
    },
  });

  it('goes to the work of a checkpoint the card does not wait at, and tries it when the task said how', () => {
    expect(tryOut(stopped())).toEqual({ path: '/wt/p', command: "cd '/wt/p'", runs: false, readOnly: false });
    expect(tryOut(stopped('open d.html', "/it's here"))).toEqual({
      path: "/it's here",
      command: "cd '/it'\\''s here' && open d.html",
      runs: true,
      readOnly: false,
    });
  });

  it('only goes to the work of an agent that changes no files, even when its note gave a Try it', () => {
    const card = stopped('npm run dev');
    const review = card.review && {
      ...card.review,
      tryOut: { taskId: 'p', worktreePath: '/wt/p', tryIt: 'npm run dev', changesFiles: false as const },
    };
    expect(tryOut({ ...card, ...(review ? { review } : {}) })).toEqual({
      path: '/wt/p',
      command: "cd '/wt/p'",
      runs: false,
      readOnly: true,
    });
  });

  it('is nothing outside Needs review or without such work', () => {
    expect(tryOut({ ...stopped(), column: 'done' })).toBeUndefined();
    expect(tryOut({ ...card, column: 'needs_review' })).toBeUndefined();
  });
});

describe('checkpointChoice', () => {
  const tasks = [
    { id: 'p', agent: 'prototyper', title: 'P', status: 'done', checkpoint: 'fresh' },
    { id: 'b', agent: 'builder', title: 'B', status: 'pending' },
  ] as const;
  const waiting = (then: 'fresh' | 'continue', path = '/wt/p'): CardDetailView => ({
    ...card,
    column: 'needs_review',
    tasks: [...tasks],
    review: { reason: 'checkpoint', summary: 's', checkpoint: { taskId: 'p', worktreePath: path, then } },
  });

  it('says where to try the work, with a command to go there, and what passing starts', () => {
    expect(checkpointChoice(waiting('fresh'))).toEqual({
      path: '/wt/p',
      command: "cd '/wt/p'",
      runs: false,
      readOnly: false,
      next: "builder starts fresh from the default branch, with your note and this work's branch to read.",
      passLabel: 'Pass checkpoint',
    });
    expect(checkpointChoice(waiting('continue'))?.next).toBe('builder builds on this work, with your note.');
    expect(checkpointChoice(waiting('fresh', "/it's here"))?.command).toBe("cd '/it'\\''s here'");
  });

  it('goes there and tries the work in one command, when the task said how', () => {
    const card = waiting('fresh');
    const review = card.review && {
      ...card.review,
      checkpoint: { taskId: 'p', worktreePath: '/wt/p', then: 'fresh' as const, tryIt: 'open d.html' },
    };
    expect(checkpointChoice({ ...card, ...(review ? { review } : {}) })).toMatchObject({
      command: "cd '/wt/p' && open d.html",
      runs: true,
    });
  });

  it('marks a checkpoint whose agent changes no files, and leaves out a Try it its note still gave', () => {
    const card = waiting('fresh');
    const checkpoint = { taskId: 'p', worktreePath: '/wt/p', then: 'fresh' as const, changesFiles: false as const };
    const review = card.review && { ...card.review, checkpoint };
    expect(checkpointChoice({ ...card, ...(review ? { review } : {}) })).toMatchObject({
      command: "cd '/wt/p'",
      runs: false,
      readOnly: true,
    });
    const stale = card.review && { ...card.review, checkpoint: { ...checkpoint, tryIt: 'npm run dev' } };
    expect(checkpointChoice({ ...card, ...(stale ? { review: stale } : {}) })).toMatchObject({
      command: "cd '/wt/p'",
      readOnly: true,
    });
  });

  it('applies plan edits on pass, names no agent when none is left, and is nothing away from a checkpoint', () => {
    const proposal = { taskId: 'p', agent: 'prototyper', edits: [] };
    expect(checkpointChoice({ ...waiting('fresh'), proposal })?.passLabel).toBe('Pass & apply plan edits');
    expect(checkpointChoice({ ...waiting('continue'), tasks: [tasks[0]] })?.next).toBe(
      'The next task builds on this work, with your note.',
    );
    expect(checkpointChoice({ ...waiting('fresh'), column: 'running' })).toBeUndefined();
    expect(checkpointChoice({ ...card, column: 'needs_review' })).toBeUndefined();
  });

  it('keeps Approve off a card waiting at a checkpoint', () => {
    expect(reviewActions(waiting('fresh')).canApprove).toBe(false);
  });
});

describe('questionRound', () => {
  const questions = [
    { text: 'Slim sidebar?', recommended: 'No' },
    { text: 'Dark mode?', recommended: 'Yes' },
  ];
  const asking: CardDetailView = {
    ...card,
    column: 'needs_review',
    tasks: [{ id: 'a', agent: 'griller', title: 'Q', status: 'asking', questions }],
  };

  it('gives the questions the card waits on, the boxes starting on the recommended answers', () => {
    expect(questionRound(asking)).toEqual({ agent: 'griller', questions, answers: ['No', 'Yes'] });
    expect(questionRound({ ...asking, column: 'running' })).toBeUndefined();
    expect(
      questionRound({ ...asking, tasks: [{ id: 'a', agent: 'griller', title: 'Q', status: 'asking' }] }),
    ).toBeUndefined();
  });

  it('offers Kill but neither approve nor send back while the agent waits on answers', () => {
    expect(controlActions(asking)).toEqual({ canPause: false, canResume: false, canKill: true });
    expect(reviewActions(asking)).toMatchObject({ canReject: false, canApprove: false });
  });

  it('shows why questions could not be read', () => {
    expect(failureText({ kind: 'questions_invalid', message: 'too many' })).toBe('too many');
  });
});

describe('prototypePath', () => {
  it('is where the server serves the task’s prototype, each part escaped, and nothing without one', () => {
    expect(prototypePath('c1', { id: 't1', prototype: 'apps/x/my page.html' })).toBe(
      '/cards/c1/tasks/t1/files/apps/x/my%20page.html',
    );
    expect(prototypePath('c1', { id: 't1' })).toBeUndefined();
    expect(prototypePath('c1', undefined)).toBeUndefined();
  });
});

describe('checkpointChoice with a prototype', () => {
  it('gives where to open the prototype the waiting task built', () => {
    const tasks = [
      { id: 'p', agent: 'prototyper', title: 'P', status: 'done', checkpoint: 'fresh', prototype: 'x/demo.html' },
      { id: 'b', agent: 'builder', title: 'B', status: 'pending' },
    ] as const;
    const checkpoint = { taskId: 'p', worktreePath: '/wt/p', then: 'fresh', tryIt: 'open x/demo.html' } as const;
    const waiting: CardDetailView = {
      ...card,
      column: 'needs_review',
      tasks: [...tasks],
      review: { reason: 'checkpoint', summary: 's', checkpoint },
    };
    expect(checkpointChoice(waiting)?.prototype).toBe(`/cards/${card.id}/tasks/p/files/x/demo.html`);
  });
});
