import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { checkpointCard } from '../domain/fixtures.test.js';
import { firstLine, reviewOf, toDetailView, toSummaryView, toTileView } from './card-views.js';

const pending = { id: 't1', agent: 'builder', title: 'T', status: 'pending' } as const;
const done = {
  id: 't2',
  agent: 'builder',
  title: 'T',
  status: 'failed',
  sessionId: 's',
  worktreePath: '/wt',
  branch: 'task/t2',
  handoffNote: { done: 'a', found: 'b', left: 'c', risks: 'd' },
  failure: { kind: 'session_error', message: 'x' },
} as const;
const card: Card = {
  id: 'c1',
  title: 'T',
  goal: 'G',
  work: { kind: 'repo', repoPath: '/r' },
  column: 'needs_review',
  tasks: [pending, done],
};

const facts = { history: [], costUsd: 1.5, costLimitUsd: 5, rejectsTo: undefined, glance: {} };

describe('toTileView', () => {
  it('adds the facts and where a server-made card came from', () => {
    expect(toTileView(card, facts)).toMatchObject({ id: 'c1', costUsd: 1.5, costLimitUsd: 5, updatedAt: '' });
    expect(toTileView(card, facts)).not.toHaveProperty('origin');
    expect(toTileView(card, facts)).not.toHaveProperty('review');
    const failed = requested({ kind: 'task_failed', taskId: 't2' });
    expect(toTileView(card, { ...facts, history: failed, rejectsTo: 'builder', glance: { runMs: 5 } })).toMatchObject({
      updatedAt: 'T',
      runMs: 5,
      review: { reason: 'task_failed', summary: 'builder failed: x', rejectsTo: 'builder' },
    });
    const at = 'T1';
    expect(toTileView({ ...card, schedule: { name: 'nightly', dueAt: at } }, facts).origin).toEqual({
      kind: 'schedule',
      label: 'nightly',
    });
    expect(toTileView({ ...card, issue: { number: 5, url: 'u' } }, facts).origin).toEqual({
      kind: 'issue',
      label: '#5',
    });
    expect(toTileView({ ...card, issue: { number: 5, key: 'SAM1-5', url: 'u' } }, facts).origin).toEqual({
      kind: 'issue',
      label: 'SAM1-5',
    });
    const webhook = { ...card, webhook: { name: 'build-failed', calledAt: at }, pullRequestUrl: 'https://pr/1' };
    expect(toTileView(webhook, facts)).toMatchObject({
      origin: { kind: 'webhook', label: 'build-failed' },
      pullRequestUrl: 'https://pr/1',
    });
    const prevention = { ...card, prevention: { cardId: 'f', taskId: 't', key: 'one-origin' } };
    expect(toTileView(prevention, facts).origin).toEqual({ kind: 'prevention', label: 'one-origin' });
    const merged = [{ cardId: 'm', title: 'M', pullRequestUrl: 'https://pr/2' }];
    const rulesCheck = { ...card, rulesCheck: { merged } };
    expect(toTileView(rulesCheck, facts).origin).toEqual({ kind: 'rules_check', label: '1 merged' });
  });

  it('says when the card’s project moved it to Ready as it was made', () => {
    const base = { id: 'e', at: 'T', cardId: 'c1', from: 'backlog', to: 'ready' } as const;
    const byUser: BoardEvent = { ...base, type: 'card.moved_to_ready', actor: { kind: 'user' } };
    const byProject: BoardEvent = { ...base, type: 'card.moved_to_ready', actor: { kind: 'server' }, byProject: true };
    expect(toTileView(card, { ...facts, history: [byUser] })).not.toHaveProperty('startedByProject');
    expect(toTileView(card, { ...facts, history: [byProject] }).startedByProject).toBe(true);
  });
});

function requested(reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason']): BoardEvent[] {
  const base = { id: 'e', at: 'T', cardId: 'c1', actor: { kind: 'server' } } as const;
  return [{ ...base, type: 'card.review_requested', from: 'running', to: 'needs_review', reason }];
}

describe('reviewOf', () => {
  const finished = {
    ...done,
    status: 'done',
    handoffNote: { done: '\n  Added paging.\nMore', found: '', left: '', risks: '' },
  } as const;

  it('says why a card waits for review, in one line, and who a rejection goes to', () => {
    const ok = { ...card, tasks: [finished] };
    expect(reviewOf(ok, requested({ kind: 'chain_finished', lastTaskId: 't2' }), 'builder')).toEqual({
      reason: 'chain_finished',
      summary: 'Added paging.',
      rejectsTo: 'builder',
    });
    expect(reviewOf({ ...card, tasks: [pending] }, requested({ kind: 'chain_finished', lastTaskId: 't1' }))).toEqual({
      reason: 'chain_finished',
      summary: 'The chain finished.',
    });
    expect(reviewOf(card, requested({ kind: 'task_failed', taskId: 't2' }))?.summary).toBe('builder failed: x');
    const unreadable = { ...done, failure: { kind: 'plan_edit_invalid', message: 'no task 4' } } as const;
    const fixable = reviewOf({ ...card, tasks: [unreadable] }, requested({ kind: 'task_failed', taskId: 't2' }));
    expect(fixable?.fixable).toBe(true);
    expect(reviewOf(card, requested({ kind: 'task_failed', taskId: 't2' }))).not.toHaveProperty('fixable');
    expect(reviewOf(card, requested({ kind: 'resume_failed', taskId: 'nope' }))?.summary).toBe('A task failed.');
    const questions = [{ text: 'Slim?', recommended: 'No' }];
    const asking = { ...done, status: 'asking', questions } as const;
    const waits = { ...card, tasks: [asking] };
    expect(reviewOf(waits, requested({ kind: 'questions', taskId: 't2' }))?.summary).toBe('builder asks 1 question');
    const two = { ...card, tasks: [{ ...asking, questions: [...questions, ...questions] }] };
    expect(reviewOf(two, requested({ kind: 'questions', taskId: 't2' }))?.summary).toBe('builder asks 2 questions');
    expect(reviewOf(card, requested({ kind: 'questions', taskId: 'nope' }))?.summary).toBe(
      'The agent asks 0 questions',
    );
    expect(toDetailView(waits, []).tasks[0]?.questions).toEqual(questions);
  });

  it('carries what the board suggests replies from: the questions asked, or the replies the reviewed note gave', () => {
    const questions = [{ text: 'Slim?', recommended: 'No', alternatives: ['Yes'] }];
    const asking = { ...card, tasks: [{ ...done, status: 'asking', questions } as const] };
    expect(reviewOf(asking, requested({ kind: 'questions', taskId: 't2' }))?.questions).toEqual(questions);
    const replies = [{ action: 'send_back', text: 'Cap the retries' }] as const;
    const note = { ...finished.handoffNote, replies: [...replies] };
    const reviewed = { ...card, tasks: [{ ...finished, handoffNote: note }] };
    expect(reviewOf(reviewed, requested({ kind: 'chain_finished', lastTaskId: 't2' }))?.replies).toEqual(replies);
    expect(reviewOf(reviewed, requested({ kind: 'checkpoint', taskId: 't2' }))?.replies).toEqual(replies);
    const failedAfter = { ...reviewed, tasks: [...reviewed.tasks, { ...done, id: 't3' }] };
    expect(reviewOf(failedAfter, requested({ kind: 'task_failed', taskId: 't3' }))).not.toHaveProperty('replies');
    expect(reviewOf(card, requested({ kind: 'chain_finished', lastTaskId: 't2' }))).not.toHaveProperty('replies');
  });

  it('carries the send-back draft of the failed task the card waits on', () => {
    const draft = {
      id: 'd1',
      status: 'written',
      requestedAt: 'now',
      comment: 'Free port 3000.',
      costUsd: 0.03,
    } as const;
    const drafted = { ...card, tasks: [pending, { ...done, sendBackDraft: draft }] };
    expect(reviewOf(drafted, requested({ kind: 'task_failed', taskId: 't2' }))?.sendBackDraft).toEqual(draft);
    expect(reviewOf(drafted, requested({ kind: 'resume_failed', taskId: 't2' }))?.sendBackDraft).toEqual(draft);
    expect(reviewOf(card, requested({ kind: 'task_failed', taskId: 't2' }))).not.toHaveProperty('sendBackDraft');
    const reviewed = reviewOf(drafted, requested({ kind: 'chain_finished', lastTaskId: 't2' }));
    expect(reviewed).not.toHaveProperty('sendBackDraft');
  });

  it('carries the blocking findings the card waits on, with the send-back comment for them', () => {
    const blocking = ['No owner check\nProof: 204', 'No event'];
    const reviewer = { ...finished, agent: 'reviewer', handoffNote: { ...finished.handoffNote, blocking } };
    const blocked = { ...card, tasks: [pending, reviewer] };
    const review = reviewOf(blocked, requested({ kind: 'blocking_findings', taskId: 't2' }));
    expect(review).toMatchObject({
      reason: 'blocking_findings',
      summary: 'reviewer found 2 blocking problems: No owner check (+1 more)',
      blocking: {
        agent: 'reviewer',
        findings: blocking,
        comment: `The reviewer found problems that must be fixed before review:\n\n1. No owner check\nProof: 204\n2. No event`,
      },
    });
    const one = { ...card, tasks: [{ ...reviewer, handoffNote: { ...finished.handoffNote, blocking: ['Bug'] } }] };
    expect(reviewOf(one, requested({ kind: 'blocking_findings', taskId: 't2' }))?.summary).toBe(
      'reviewer found 1 blocking problem: Bug',
    );
    const gone = reviewOf(card, requested({ kind: 'blocking_findings', taskId: 'nobody' }));
    expect(gone).toMatchObject({ summary: 'The agent found 0 blocking problems: ' });
    expect(gone).not.toHaveProperty('blocking');
    expect(reviewOf(blocked, requested({ kind: 'chain_finished', lastTaskId: 't2' }))).not.toHaveProperty('blocking');
  });

  it('carries the project settings approving a setup card applies', () => {
    const settings = { toolchains: [], reviewSteps: ['reviewer'], strictness: 'strict' as const };
    const last = { ...finished, handoffNote: { ...finished.handoffNote, settings } };
    const setUp = { ...card, tasks: [last], setsUpProject: true as const, projectId: 'p' };
    expect(reviewOf(setUp, requested({ kind: 'chain_finished', lastTaskId: last.id }))?.settings).toEqual(settings);
    expect(
      reviewOf({ ...card, tasks: [last] }, requested({ kind: 'chain_finished', lastTaskId: last.id })),
    ).not.toHaveProperty('settings');
  });

  it('carries a strict review’s notes the card waits on', () => {
    const notes = ['A weak name', 'A slow loop'];
    const reviewer = { ...finished, agent: 'reviewer', handoffNote: { ...finished.handoffNote, notes } };
    const noted = { ...card, tasks: [pending, reviewer] };
    expect(reviewOf(noted, requested({ kind: 'review_notes', taskId: 't2' }))).toMatchObject({
      reason: 'review_notes',
      summary: 'reviewer has 2 notes for you',
      notes: { agent: 'reviewer', notes },
    });
    const one = { ...card, tasks: [{ ...reviewer, handoffNote: { ...finished.handoffNote, notes: ['One'] } }] };
    expect(reviewOf(one, requested({ kind: 'review_notes', taskId: 't2' }))?.summary).toBe(
      'reviewer has 1 note for you',
    );
    const gone = reviewOf(card, requested({ kind: 'review_notes', taskId: 'nobody' }));
    expect(gone).toMatchObject({ summary: 'The reviewer has 0 notes for you' });
    expect(gone).not.toHaveProperty('notes');
    expect(reviewOf(card, requested({ kind: 'review_notes', taskId: 't2' }))).not.toHaveProperty('notes');
  });

  it('describes the first proposed plan edit with its reason', () => {
    const edit = { kind: 'cancel_task', taskId: 't1' } as const;
    const proposal = { taskId: 't2', agent: 'planner', edits: [{ eventId: 'e1', edit, reason: 'not needed' }] };
    const reason = { kind: 'plan_edit' as const, taskId: 't2', planEditEventIds: ['e1'] };
    expect(reviewOf({ ...card, proposal }, requested(reason))?.summary).toBe(
      'planner proposes: Cancel task 1 (builder: T): not needed',
    );
    const two = { ...proposal, edits: [...proposal.edits, ...proposal.edits] };
    expect(reviewOf({ ...card, proposal: two }, requested(reason))?.summary).toMatch(/\(\+1 more\)$/);
    expect(reviewOf(card, requested(reason))?.summary).toBe('Plan edits proposed.');
  });

  it('says where to try the work of a checkpoint the card waits at, and what follows it', () => {
    const checkpoint = { ...finished, checkpoint: 'fresh' } as const;
    const waiting = { ...card, tasks: [checkpoint, pending] };
    expect(reviewOf(waiting, requested({ kind: 'checkpoint', taskId: 't2' }))).toEqual({
      reason: 'checkpoint',
      summary: 'Added paging.',
      checkpoint: { taskId: 't2', worktreePath: '/wt', then: 'fresh' },
    });
    const runnable = { ...checkpoint, handoffNote: { ...finished.handoffNote, done: 'Demo\nTry it: `open d.html`' } };
    expect(
      reviewOf({ ...card, tasks: [runnable, pending] }, requested({ kind: 'checkpoint', taskId: 't2' }))?.checkpoint,
    ).toEqual({
      taskId: 't2',
      worktreePath: '/wt',
      then: 'fresh',
      tryIt: 'open d.html',
    });
    const noPlace = { id: 't2', agent: 'builder', title: 'T', status: 'done', checkpoint: 'fresh' } as const;
    const nowhere = { ...card, tasks: [noPlace, pending] };
    expect(reviewOf(nowhere, requested({ kind: 'checkpoint', taskId: 't2' }))?.checkpoint).toBeUndefined();
    const decided = { ...checkpoint, checkpointPassed: { note: 'B' } };
    expect(toDetailView({ ...card, tasks: [decided] }, []).tasks[0]).toMatchObject({
      checkpoint: 'fresh',
      checkpointPassed: { note: 'B' },
    });
    const skipped = [{ name: 'db', reason: 'not on for this project' }];
    const picked = { ...checkpoint, toolServers: { got: ['playwright'], skipped } };
    expect(toDetailView({ ...card, tasks: [picked] }, []).tasks[0]?.skippedToolServers).toEqual(skipped);
    const allGot = { ...checkpoint, toolServers: { got: ['playwright'], skipped: [] } };
    expect(toDetailView({ ...card, tasks: [allGot] }, []).tasks[0]).not.toHaveProperty('skippedToolServers');
  });

  it('marks the work of a checkpoint whose agent changes no files, such as an architect', () => {
    const note = { ...finished.handoffNote, done: 'Options\nTry it: `npm run dev`' };
    const checkpoint = { ...finished, agent: 'architect', checkpoint: 'fresh', handoffNote: note } as const;
    const waiting = { ...card, tasks: [checkpoint, pending] };
    const readOnly = (agent: string) => agent !== 'architect';
    const at = requested({ kind: 'checkpoint', taskId: 't2' });
    expect(reviewOf(waiting, at, undefined, readOnly)?.checkpoint).toMatchObject({ changesFiles: false });
    expect(reviewOf(waiting, at, undefined, () => true)?.checkpoint).not.toHaveProperty('changesFiles');
    const edit = { kind: 'cancel_task', taskId: 't1' } as const;
    const proposal = { taskId: 't2', agent: 'planner', edits: [{ eventId: 'e1', edit, reason: 'none' }] };
    const reason = { kind: 'plan_edit' as const, taskId: 't2', planEditEventIds: ['e1'] };
    expect(reviewOf({ ...waiting, proposal }, requested(reason), undefined, readOnly)?.tryOut).toMatchObject({
      changesFiles: false,
    });
  });

  it('gives the work to try of a checkpoint whose plan edits cancel what was to run after it', () => {
    const note = { ...finished.handoffNote, done: 'Demo\nTry it: `open d.html`' };
    const checkpoint = { ...finished, checkpoint: 'fresh', handoffNote: note } as const;
    const edit = { kind: 'cancel_task', taskId: 't1' } as const;
    const proposal = { taskId: 't2', agent: 'planner', edits: [{ eventId: 'e1', edit, reason: 'no code here' }] };
    const reason = { kind: 'plan_edit' as const, taskId: 't2', planEditEventIds: ['e1'] };
    const cancelling = { ...card, tasks: [checkpoint, pending], proposal };
    const review = reviewOf(cancelling, requested(reason));
    expect(review?.tryOut).toEqual({ taskId: 't2', worktreePath: '/wt', tryIt: 'open d.html' });
    expect(review).not.toHaveProperty('checkpoint');
    const waiting = reviewOf(
      { ...card, tasks: [checkpoint, pending] },
      requested({ kind: 'checkpoint', taskId: 't2' }),
    );
    expect(waiting?.checkpoint).toBeDefined();
    expect(waiting).not.toHaveProperty('tryOut');
    const plain = { ...checkpoint, handoffNote: finished.handoffNote };
    expect(reviewOf({ ...cancelling, tasks: [plain, pending] }, requested(reason))?.tryOut).toEqual({
      taskId: 't2',
      worktreePath: '/wt',
    });
    const noPlace = { id: 't2', agent: 'builder', title: 'T', status: 'done', checkpoint: 'fresh' } as const;
    expect(reviewOf({ ...cancelling, tasks: [noPlace, pending] }, requested(reason))).not.toHaveProperty('tryOut');
  });

  it('is nothing outside Needs review, or without a review request', () => {
    expect(reviewOf({ ...card, column: 'done' }, requested({ kind: 'task_failed', taskId: 't2' }))).toBeUndefined();
    expect(reviewOf(card, [])).toBeUndefined();
  });
});

describe('firstLine', () => {
  it('is the first line with text in it, or empty', () => {
    expect(firstLine('\n  one \ntwo')).toBe('one');
    expect(firstLine(' \n')).toBe('');
  });
});

describe('toSummaryView', () => {
  it('keeps only what the board shows', () => {
    expect(toSummaryView(card)).toEqual({
      id: 'c1',
      title: 'T',
      column: 'needs_review',
      work: 'repo',
      chain: [
        { taskId: 't1', agent: 'builder', status: 'pending' },
        { taskId: 't2', agent: 'builder', status: 'failed', failure: 'session_error' },
      ],
    });
  });
});

describe('toSummaryView of a card in a project', () => {
  it('says which project the card belongs to', () => {
    expect(toSummaryView({ ...card, projectId: 'p1' }).projectId).toBe('p1');
  });
});

describe('toDetailView', () => {
  it('shows tasks without internal fields and only the optional fields they have', () => {
    const line = { id: '1.0', taskId: 't2', at: 'now', kind: 'init', text: 'hi' } as const;
    expect(toDetailView(card, [line])).toEqual({
      id: 'c1',
      title: 'T',
      column: 'needs_review',
      work: 'repo',
      chain: [
        { taskId: 't1', agent: 'builder', status: 'pending' },
        { taskId: 't2', agent: 'builder', status: 'failed', failure: 'session_error' },
      ],
      goal: 'G',
      repoPath: '/r',
      tasks: [
        { id: 't1', agent: 'builder', title: 'T', status: 'pending' },
        {
          id: 't2',
          agent: 'builder',
          title: 'T',
          status: 'failed',
          branch: 'task/t2',
          handoffNote: done.handoffNote,
          failure: done.failure,
        },
      ],
      sessionLines: [line],
      costUsd: 0,
      costLimitUsd: 0,
      attachments: [],
    });
  });

  it('carries why the card waits and what it cost', () => {
    const review = { reason: 'task_failed', summary: 'builder failed' } as const;
    expect(toDetailView(card, [], { review, costUsd: 1.5, costLimitUsd: 9 })).toMatchObject({
      review,
      costUsd: 1.5,
      costLimitUsd: 9,
    });
  });
});

describe('toDetailView of a scheduled card', () => {
  it('names the schedule that made it', () => {
    const scheduled = { ...card, schedule: { name: 'weekly', dueAt: 'D' } };
    expect(toDetailView(scheduled, []).schedule).toBe('weekly');
  });

  it('names the webhook whose call made it', () => {
    const called = { ...card, webhook: { name: 'build-failed', calledAt: 'C' } };
    expect(toDetailView(called, []).webhook).toBe('build-failed');
  });

  it('links the issue an issue card came from, without what the server tracks about it', () => {
    const fromIssue = { ...card, issue: { number: 12, url: 'https://gh/12', left: 'closed' as const } };
    expect(toDetailView(fromIssue, []).issue).toEqual({ number: 12, url: 'https://gh/12' });
    const fromJira = { ...card, issue: { number: 7, key: 'SAM1-7', url: 'https://j/SAM1-7', commentUrl: 'c' } };
    expect(toDetailView(fromJira, []).issue).toEqual({ number: 7, key: 'SAM1-7', url: 'https://j/SAM1-7' });
  });
});

describe('toDetailView of a paused task', () => {
  it('says when the user asked to resume it', () => {
    const paused = { id: 't3', agent: 'builder', title: 'T', status: 'paused', resumeRequestedAt: 'now' } as const;
    expect(toDetailView({ ...card, column: 'running', tasks: [paused] }, []).tasks).toEqual([
      { id: 't3', agent: 'builder', title: 'T', status: 'paused', resumeRequested: true },
    ]);
  });
});

describe('toDetailView with a proposal', () => {
  it('describes each proposed plan edit with its reason', () => {
    const proposal = {
      taskId: 't2',
      agent: 'builder',
      edits: [{ eventId: 'e1', edit: { kind: 'cancel_task', taskId: 't1' }, reason: 'not needed' }],
    } as const;
    expect(toDetailView({ ...card, proposal }, []).proposal).toEqual({
      taskId: 't2',
      agent: 'builder',
      edits: [{ description: 'Cancel task 1 (builder: T)', reason: 'not needed' }],
    });
  });
});

describe('toDetailView with a pull request', () => {
  it('includes the pull request link once the card has one', () => {
    expect(toDetailView({ ...card, pullRequestUrl: 'https://pr/1' }, []).pullRequestUrl).toBe('https://pr/1');
    expect(toDetailView(card, [])).not.toHaveProperty('pullRequestUrl');
    const merged = { ...card, pullRequestUrl: 'https://pr/1', pullRequestMergedAt: '2026-11-15T10:00:00.000Z' };
    expect(toDetailView(merged, [])).toMatchObject({ pullRequestUrl: 'https://pr/1', pullRequestMerged: true });
    expect(toDetailView(card, [])).not.toHaveProperty('pullRequestMerged');
  });
});

describe('toDetailView with a prototype', () => {
  const opens = '## Done\nBuilt it.\nTry it: `open apps/x/demo.html`\n## Found\nx\n## Left\nx\n## Risks\nx';

  it('gives a repo task’s prototype when its agent changes files, and none otherwise or without knowing', () => {
    const card = checkpointCard(undefined, opens);
    expect(toDetailView(card, [], { canChangeFiles: () => true }).tasks[0]?.prototype).toBe('apps/x/demo.html');
    expect(toDetailView(card, [], { canChangeFiles: () => false }).tasks[0]).not.toHaveProperty('prototype');
    expect(toDetailView(card, []).tasks[0]).not.toHaveProperty('prototype');
  });
});
