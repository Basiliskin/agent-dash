import { describe, expect, it } from 'vitest';
import type { BoardEvent, SessionLineView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { cardTrace, describeFailure } from './card-trace.js';

const card: Card = {
  id: 'c',
  title: 'T',
  goal: 'G',
  work: { kind: 'repo', repoPath: '/r' },
  column: 'done',
  tasks: [
    { id: 'b', agent: 'builder', title: 'Build', status: 'done' },
    { id: 'r', agent: 'reviewer', title: 'Review', status: 'cancelled' },
  ],
};

const base = { cardId: 'c', id: 'e' } as const;
const user = { kind: 'user' } as const;
const server = { kind: 'server' } as const;
const note = { done: '\n- Built it\n- Tested it', found: 'f', left: 'l', risks: 'r' };
const task = (taskId: string, agent: string) => ({ ...base, taskId, agent });

const EVENTS: [BoardEvent, string][] = [
  [
    {
      ...base,
      at: '01',
      type: 'card.created',
      actor: user,
      title: 'T',
      goal: 'G',
      repoPath: '/r',
      template: 'build',
      tasks: [
        { taskId: 'b', agent: 'builder', title: 'x' },
        { taskId: 'r', agent: 'reviewer', title: 'y' },
      ],
    },
    'Created with template build: builder → reviewer',
  ],
  [
    {
      ...base,
      at: '02',
      type: 'card.created',
      actor: user,
      title: 'T',
      goal: 'G',
      repoPath: '/r',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
    },
    'Created with builder',
  ],
  [{ ...base, at: '03', type: 'card.moved_to_ready', actor: user, from: 'backlog', to: 'ready' }, 'Moved to Ready'],
  [
    { ...base, at: '04', type: 'card.started', actor: server, from: 'ready', to: 'running', firstTaskId: 'b' },
    'Started',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '05',
      type: 'task.started',
      actor: server,
      from: 'pending',
      to: 'running',
      sessionId: 's',
      worktreePath: '/w',
      branch: 'task/b',
    },
    'Started on task/b',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '06',
      type: 'task.finished',
      actor: server,
      from: 'running',
      to: 'done',
      handoffNote: note,
    },
    'Finished: Built it',
  ],
  [
    {
      ...base,
      at: '07',
      type: 'chain.plan_edit_proposed',
      actor: { kind: 'agent', agent: 'builder', taskId: 'b' },
      edit: { kind: 'cancel_task', taskId: 'r' },
      reason: 'no need',
    },
    'Proposed: Cancel task 2 (reviewer: Review). Reason: no need',
  ],
  [
    {
      ...base,
      at: '08',
      type: 'card.review_requested',
      actor: server,
      from: 'running',
      to: 'needs_review',
      reason: { kind: 'plan_edit', taskId: 'b', planEditEventIds: ['e'] },
    },
    'Stopped for review: plan edits to approve',
  ],
  [
    { ...task('b', 'builder'), at: '085', type: 'lesson.requested', actor: user, lessonId: 'l', comment: 'Test first' },
    'Asked for a lesson for builder',
  ],
  [
    {
      ...base,
      at: '086',
      type: 'lesson.drafted',
      actor: server,
      lessonId: 'l',
      agent: 'builder',
      outcome: 'proposed',
      why: 'Test first.',
      costUsd: 0.004,
    },
    'Lesson for builder drafted: Test first.',
  ],
  [
    {
      ...base,
      at: '087',
      type: 'lesson.drafted',
      actor: server,
      lessonId: 'l',
      agent: 'builder',
      outcome: 'no_change',
      why: 'Card only.',
      costUsd: 0.002,
    },
    'No lesson for builder: Card only.',
  ],
  [
    {
      ...base,
      at: '088',
      type: 'lesson.draft_failed',
      actor: server,
      lessonId: 'l',
      agent: 'builder',
      message: 'timed out',
    },
    'Lesson for builder could not be drafted: timed out',
  ],
  [
    { ...base, at: '0885', type: 'card.project_assigned', actor: { kind: 'server' }, projectId: 'p' },
    "Joined its repo's project",
  ],
  [
    { ...base, at: '0886', type: 'card.moved_to_ready', actor: server, from: 'backlog', to: 'ready', byProject: true },
    'Moved to Ready by its project’s Backlog setting',
  ],
  [
    { ...base, at: '089', type: 'lesson.redraft_requested', actor: user, lessonId: 'l', agent: 'builder' },
    'Asked to draft the lesson for builder again',
  ],
  [
    {
      ...base,
      at: '0891',
      type: 'lesson.accepted',
      actor: user,
      lessonId: 'l',
      agent: 'builder',
      before: 'a',
      after: 'b',
    },
    "Accepted the lesson: builder's instructions changed",
  ],
  [
    { ...base, at: '0892', type: 'lesson.discarded', actor: user, lessonId: 'l', agent: 'builder', from: 'no_change' },
    'Set aside the lesson for builder',
  ],
  [
    {
      ...base,
      at: '09',
      type: 'card.chain_continued',
      actor: user,
      from: 'needs_review',
      to: 'running',
      appliedPlanEditEventIds: ['e'],
      nextTaskId: 'r',
    },
    'Approved 1 plan edit(s); the chain continues',
  ],
  [
    {
      ...task('r', 'reviewer'),
      at: '10',
      type: 'task.cancelled',
      actor: user,
      from: 'pending',
      to: 'cancelled',
      planEditEventId: 'e',
    },
    'Cancelled by an approved plan edit',
  ],
  [
    {
      ...base,
      at: '11',
      type: 'card.rejected',
      actor: user,
      from: 'needs_review',
      to: 'running',
      comment: ' Redo ',
      returnedToTaskId: 'b',
    },
    'Rejected: Redo',
  ],
  [
    { ...base, at: '1101', type: 'card.cost_limit_raised', actor: user, fromUsd: 5, toUsd: 9 },
    "Raised the card's cost limit from $5.00 to $9.00",
  ],
  [
    {
      ...base,
      at: '1102',
      type: 'card.pull_request_merged',
      actor: user,
      pullRequestUrl: 'https://github.com/o/r/pull/1',
    },
    'Merged pull request https://github.com/o/r/pull/1 into the default branch',
  ],
  [
    {
      ...base,
      at: '1102',
      type: 'card.pull_request_merged',
      actor: user,
      pullRequestUrl: 'https://github.com/o/r/pull/1',
      rulesCheck: { cardId: 'rc1' },
    },
    'Merged pull request https://github.com/o/r/pull/1 into the default branch; rule check card rc1',
  ],
  [
    {
      ...base,
      at: '1102',
      type: 'card.pull_request_merged',
      actor: user,
      pullRequestUrl: 'https://github.com/o/r/pull/1',
      rulesCheck: { skipped: 'It is a prevention card' },
    },
    'Merged pull request https://github.com/o/r/pull/1 into the default branch; no rule check card: It is a prevention card',
  ],
  [
    {
      ...base,
      at: '1102',
      type: 'card.rules_check_extended',
      actor: server,
      merged: { cardId: 'c9', title: 'Add page', pullRequestUrl: 'https://github.com/o/r/pull/2' },
      goal: 'G',
    },
    'Added merged card "Add page" (c9) to this rule check',
  ],
  [
    {
      ...base,
      at: '1103',
      type: 'card.branch_updated',
      actor: user,
      pullRequestUrl: 'https://github.com/o/r/pull/1',
      base: 'main',
    },
    'Merged main into pull request https://github.com/o/r/pull/1 cleanly and pushed it',
  ],
  [
    {
      ...base,
      at: '1104',
      type: 'card.reopened_for_conflicts',
      actor: user,
      from: 'done',
      to: 'running',
      pullRequestUrl: 'https://github.com/o/r/pull/1',
      base: 'main',
      addedTaskId: 'm',
      agent: 'builder',
      title: 'Merge main',
    },
    'Reopened: pull request https://github.com/o/r/pull/1 conflicts with main, so the builder resolves them',
  ],
  [{ ...base, at: '1105', type: 'card.archived', actor: user }, 'Archived: moved from the Board to the Archive page'],
  [{ ...base, at: '1106', type: 'card.restored', actor: user }, 'Restored from the Archive page to the Board'],
  [{ ...base, at: '1107', type: 'card.deleted', actor: user, wasArchived: false }, 'Deleted for good'],
  [
    { ...base, at: '1108', type: 'card.deleted', actor: user, wasArchived: true },
    'Deleted for good from the Archive page',
  ],
  [
    { ...base, at: '1109', type: 'card.deleted', actor: user, wasArchived: false, fromColumn: 'backlog' },
    'Deleted for good from Backlog',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '12',
      type: 'task.reopened',
      actor: user,
      from: 'done',
      to: 'running',
      sessionId: 's',
      comment: 'Redo',
    },
    'Sent back into its own session',
  ],
  ...(['later_work', 'sent_back_often', 'costly_run'] as const).map((fresh, i): [BoardEvent, string] => [
    {
      ...task('b', 'builder'),
      at: '12',
      type: 'task.reopened',
      actor: user,
      from: 'done',
      to: 'running',
      sessionId: 's2',
      comment: 'Redo',
      fresh,
      previousSessionId: 's',
    },
    `Sent back into a fresh session: ${
      ['other tasks ran after it', 'its session was sent back 2 times already', 'its last run cost $3.00 or more'][i] ??
      ''
    }`,
  ]),
  [
    {
      ...task('r', 'reviewer'),
      at: '13',
      type: 'task.requeued',
      actor: user,
      from: 'done',
      to: 'pending',
      rejectionEventId: 'e',
    },
    'Will run again after the rework',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '14',
      type: 'task.interrupted',
      actor: server,
      from: 'running',
      to: 'interrupted',
      sessionId: 's',
    },
    'Interrupted by a server restart',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.resumed',
      actor: server,
      from: 'interrupted',
      to: 'running',
      sessionId: 's',
    },
    'Resumed after the restart',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.paused',
      actor: user,
      from: 'running',
      to: 'paused',
      sessionId: 's',
      ranMs: 1,
    },
    'Paused by you',
  ],
  [
    { ...task('b', 'builder'), at: '15', type: 'task.resume_requested', actor: user, from: 'paused', to: 'paused' },
    'Asked to resume',
  ],
  [
    {
      ...task('b', 'builder'),
      ...{ at: '15', type: 'task.check_started', actor: server, from: 'running', to: 'running' },
      command: 'npm run test:e2e',
    },
    "Running the project's check outside the sandbox: npm run test:e2e",
  ],
  [
    {
      ...task('b', 'builder'),
      ...{ at: '15', type: 'task.bumped', actor: server, from: 'running', to: 'paused' },
      ...{ sessionId: 's', ranMs: 1, byCardId: 'merging' },
    },
    'Paused to give its slot to a conflict task from To merge; resumes first',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.tool_servers_picked',
      actor: server,
      from: 'running',
      to: 'running',
      got: ['playwright'],
      skipped: [{ name: 'db', reason: 'not on for this project' }],
    },
    'Tool servers: playwright; skipped db: not on for this project',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.tool_servers_picked',
      actor: server,
      from: 'running',
      to: 'running',
      got: [],
      skipped: [],
    },
    'Tool servers: none',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.service_created',
      actor: server,
      from: 'running',
      to: 'running',
      service: 'mysql',
      name: 'task_0123456789abcdef',
      host: '127.0.0.1',
      port: 3306,
    },
    'Service mysql: task_0123456789abcdef on 127.0.0.1:3306, made afresh for this run',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.resumed',
      actor: server,
      from: 'paused',
      to: 'running',
      sessionId: 's',
    },
    'Resumed after the pause',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.resumed',
      actor: server,
      from: 'paused',
      to: 'running',
      sessionId: 's',
      held: 'launch',
    },
    'Started once a slot was free',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.resumed',
      actor: server,
      from: 'paused',
      to: 'running',
      sessionId: 's',
      held: 'resume',
    },
    'Went on once a slot was free',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '15',
      type: 'task.resumed',
      actor: server,
      from: 'paused',
      to: 'running',
      sessionId: 's',
      held: 'fresh',
    },
    'Started its fresh session once a slot was free',
  ],
  [
    { ...task('b', 'builder'), at: '15', type: 'task.killed', actor: user, from: 'paused', to: 'failed' },
    'Stopped by you',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '16',
      type: 'task.failed',
      actor: server,
      from: 'running',
      to: 'failed',
      reason: { kind: 'turn_limit', turns: 9, limit: 8 },
    },
    'Failed: turn limit (8)',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '17',
      type: 'task.failed',
      actor: server,
      from: 'running',
      to: 'failed',
      reason: { kind: 'time_limit', elapsedMs: 2, limitMs: 1 },
    },
    'Failed: time limit',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '18',
      type: 'task.failed',
      actor: server,
      from: 'running',
      to: 'failed',
      reason: { kind: 'handoff_note_incomplete', missing: ['left', 'risks'] },
    },
    'Failed: the handoff note lacks left, risks',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '19',
      type: 'task.failed',
      actor: server,
      from: 'running',
      to: 'failed',
      reason: { kind: 'plan_edit_invalid', message: 'bad edit' },
    },
    'Failed: bad edit',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '19',
      type: 'task.fix_requested',
      actor: server,
      from: 'running',
      to: 'running',
      sessionId: 's',
      reason: { kind: 'plan_edit_invalid', message: 'The chain has no task 4' },
    },
    'Asked to fix its final message: The chain has no task 4',
  ],
  [
    {
      ...base,
      at: '20',
      type: 'card.review_requested',
      actor: server,
      from: 'running',
      to: 'needs_review',
      reason: { kind: 'chain_finished', lastTaskId: 'b' },
    },
    'Stopped for review: the chain finished',
  ],
  [
    {
      ...base,
      at: '21',
      type: 'card.review_requested',
      actor: server,
      from: 'running',
      to: 'needs_review',
      reason: { kind: 'task_failed', taskId: 'b' },
    },
    'Stopped for review: a task failed',
  ],
  [
    {
      ...base,
      at: '22',
      type: 'card.review_requested',
      actor: server,
      from: 'running',
      to: 'needs_review',
      reason: { kind: 'resume_failed', taskId: 'b' },
    },
    'Stopped for review: a task failed after its resume',
  ],
  [{ ...base, at: '23', type: 'card.approved', actor: user, from: 'needs_review', to: 'done' }, 'Approved'],
  [
    {
      ...base,
      at: '24',
      type: 'card.approved',
      actor: user,
      from: 'needs_review',
      to: 'done',
      pullRequestUrl: 'https://pr/1',
    },
    'Approved; pull request https://pr/1',
  ],
  [
    {
      ...base,
      at: '25',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      scheduledRun: { schedule: 'weekly', dueAt: 'D1' },
    },
    'Created by schedule weekly with builder',
  ],
  [
    { ...base, at: '26', type: 'card.schedule_skipped', actor: server, schedule: 'weekly', dueAt: 'D2' },
    'Skipped the weekly run due D2: this card is not Done yet',
  ],
  [
    {
      ...base,
      at: '27',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      issue: { number: 12, url: 'https://gh/12' },
    },
    'Created from issue #12 with builder',
  ],
  [
    {
      ...base,
      at: '27',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      issue: { number: 7, key: 'SHOP-7', url: 'https://acme.atlassian.net/browse/SHOP-7' },
    },
    'Created from Jira issue SHOP-7 with builder',
  ],
  [
    { ...base, at: '28', type: 'card.issue_changed', actor: server, title: 'Fix sign-in', goal: 'G2' },
    "Took the issue's new title and text: Fix sign-in",
  ],
  [
    {
      ...base,
      at: '28',
      type: 'card.edited',
      actor: user,
      title: 'Fix log-in',
      goal: 'G3',
      changed: ['title', 'goal'],
    },
    'Edited the title and goal: Fix log-in',
  ],
  [
    {
      ...base,
      at: '28',
      type: 'card.edited',
      actor: user,
      title: 'Fix log-in',
      goal: 'G3',
      changed: ['title'],
      renamedTaskId: 'b',
    },
    'Edited the title: Fix log-in, and the first task took it too',
  ],
  [
    { ...base, at: '28', type: 'card.edited', actor: user, title: 'Fix log-in', goal: 'G4', changed: ['goal'] },
    'Edited the goal',
  ],
  [
    {
      ...base,
      at: '28',
      type: 'card.chain_edited',
      actor: user,
      tasks: [
        { taskId: 'n', agent: 'planner', title: 'Plan it', checkpoint: 'fresh' },
        { taskId: 'b', agent: 'builder', title: 'Build it' },
      ],
      addedTaskIds: ['n'],
      removedTaskIds: ['r', 's'],
    },
    'Edited the tasks to come: planner (stop after) → builder; added 1, removed 2',
  ],
  [
    {
      ...base,
      at: '28',
      type: 'card.chain_edited',
      actor: user,
      tasks: [{ taskId: 'b', agent: 'builder', title: 'Build it' }],
      addedTaskIds: [],
      removedTaskIds: [],
    },
    'Edited the tasks to come: builder',
  ],
  [{ ...base, at: '29', type: 'card.issue_left', actor: server, reason: 'closed' }, 'The issue was closed'],
  [
    { ...base, at: '30', type: 'card.issue_left', actor: server, reason: 'unlabelled' },
    'The issue lost the agent-board label',
  ],
  [
    { ...base, at: '31', type: 'card.issue_commented', actor: server, commentUrl: 'https://gh/12#c' },
    'Commented on the issue with the pull request: https://gh/12#c',
  ],
  [
    {
      ...base,
      at: '32',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      webhookCall: { webhook: 'build-failed', calledAt: 'C1' },
    },
    'Created by webhook build-failed with builder',
  ],
  [
    {
      ...base,
      at: '3201',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      prevention: { cardId: 'f1', taskId: 't1', key: 'checker-browser-one-origin' },
    },
    'Created by a failure analysis of card f1 (checker-browser-one-origin) with builder',
  ],
  [
    {
      ...base,
      at: '3201',
      type: 'card.created',
      actor: server,
      title: 'T',
      goal: 'G',
      tasks: [{ taskId: 'b', agent: 'builder', title: 'x' }],
      rulesCheck: { merged: [{ cardId: 'c9', title: 'Add page', pullRequestUrl: 'https://github.com/o/r/pull/2' }] },
    },
    'Created by a merge of card c9 with builder',
  ],
  [
    {
      ...base,
      at: '3202',
      type: 'prevention.requested',
      actor: server,
      analysisId: 'a1',
      taskId: 'b',
      agent: 'checker',
      failure: { kind: 'turn_limit', turns: 61, limit: 60 },
    },
    "Asked for a failure analysis of checker's failure: turn limit (60)",
  ],
  [
    {
      ...base,
      at: '3203',
      type: 'prevention.analysed',
      actor: server,
      analysisId: 'a1',
      taskId: 'b',
      made: [{ cardId: 'p1', key: 'one-origin', title: 'One origin' }],
      dropped: [{ idea: 'Run code', why: 'Unsafe' }],
      costUsd: 0.6,
      base: 'main',
      commit: 'abc',
    },
    'Failure analysis made 1 prevention card(s): One origin; dropped 1 idea(s)',
  ],
  [
    {
      ...base,
      at: '3204',
      type: 'prevention.analysed',
      actor: server,
      analysisId: 'a1',
      taskId: 'b',
      made: [],
      dropped: [],
      costUsd: 0.6,
      base: 'main',
      commit: 'abc',
    },
    'Failure analysis made 0 prevention card(s)',
  ],
  [
    {
      ...base,
      at: '3205',
      type: 'prevention.failed',
      actor: server,
      analysisId: 'a1',
      taskId: 'b',
      message: 'no network',
    },
    'Failure analysis failed: no network',
  ],
  [
    {
      ...base,
      at: '3206',
      type: 'send_back.draft_requested',
      actor: server,
      draftId: 'd1',
      taskId: 'b',
      agent: 'builder',
      failure: { kind: 'turn_limit', turns: 61, limit: 60 },
    },
    'Asked for a send-back comment for turn limit (60)',
  ],
  [
    {
      ...base,
      at: '3207',
      type: 'send_back.drafted',
      actor: server,
      draftId: 'd1',
      taskId: 'b',
      comment: 'Free port 3000 first.',
      costUsd: 0.031,
    },
    'Suggested a send-back comment ($0.03): Free port 3000 first.',
  ],
  [
    {
      ...base,
      at: '3208',
      type: 'send_back.draft_failed',
      actor: server,
      draftId: 'd1',
      taskId: 'b',
      message: 'claude exited with 1',
    },
    'Could not suggest a send-back comment: claude exited with 1',
  ],
  [
    { ...base, at: '33', type: 'card.webhook_skipped', actor: server, webhook: 'build-failed', calledAt: 'C2' },
    'Skipped a call to webhook build-failed at C2: this card is not Done yet',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '34',
      type: 'task.asked',
      actor: { kind: 'agent', agent: 'builder', taskId: 'b' },
      from: 'running',
      to: 'asking',
      sessionId: 's',
      questions: [
        { text: 'Slim sidebar?\nFor example icons only.', recommended: 'No' },
        { text: 'Dark mode?', recommended: 'Yes' },
      ],
      ranMs: 1,
    },
    'Asked you: Slim sidebar? · Dark mode?',
  ],
  [
    {
      ...base,
      at: '35',
      type: 'card.review_requested',
      actor: server,
      from: 'running',
      to: 'needs_review',
      reason: { kind: 'questions', taskId: 'b' },
    },
    'Stopped for review: questions for you to answer',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '36',
      type: 'card.questions_answered',
      actor: user,
      from: 'needs_review',
      to: 'running',
      answers: [
        { question: 'Slim sidebar?\nFor example icons only.', answer: 'No' },
        { question: 'Dark mode?', answer: 'Yes' },
      ],
    },
    'You answered: 1. Slim sidebar? No\n2. Dark mode? Yes',
  ],
  [
    {
      ...task('b', 'builder'),
      at: '37',
      type: 'task.resumed',
      actor: server,
      from: 'asking',
      to: 'running',
      sessionId: 's',
    },
    'Went on with your answers',
  ],
];

describe('cardTrace', () => {
  it('describes a finished task by the first line of its Done part, or by nothing when it is empty', () => {
    const finishedWith = (done: string): string =>
      cardTrace(
        card,
        [
          {
            ...task('b', 'builder'),
            at: '1',
            type: 'task.finished',
            actor: server,
            from: 'running',
            to: 'done',
            handoffNote: { ...note, done },
          },
        ],
        [],
      )[0]?.text ?? '';
    expect(finishedWith('1. Added the route\n2. Tested it')).toBe('Finished: Added the route');
    expect(finishedWith('  ')).toBe('Finished: ');
  });

  it('describes a checkpoint: why the card stopped, the user’s decision, and the tasks Stop here cancelled', () => {
    const transition = { ...base, actor: user, taskId: 'b', note: 'Go with B' };
    const events: BoardEvent[] = [
      {
        ...base,
        at: '01',
        type: 'card.review_requested',
        actor: server,
        from: 'running',
        to: 'needs_review',
        reason: { kind: 'checkpoint', taskId: 'b' },
      },
      {
        ...transition,
        at: '02',
        type: 'card.checkpoint_passed',
        from: 'needs_review',
        to: 'running',
        recordBranch: 'task/b',
        recordUrl: 'https://github.com/o/r/tree/task/b',
        appliedPlanEditEventIds: [],
        nextTaskId: 'r',
      },
      {
        ...transition,
        at: '03',
        type: 'card.stopped_at_checkpoint',
        from: 'needs_review',
        to: 'done',
        recordBranch: 'task/b',
      },
      { ...transition, at: '04', type: 'card.stopped_at_checkpoint', from: 'needs_review', to: 'done' },
      {
        ...task('r', 'reviewer'),
        at: '05',
        type: 'task.cancelled',
        actor: user,
        from: 'pending',
        to: 'cancelled',
        stopEventId: 'e',
      },
    ];
    expect(cardTrace(card, events, []).map((entry) => entry.text)).toEqual([
      'Stopped for review: a checkpoint: try the work, then pass it or stop here',
      'Passed the checkpoint: Go with B. Its work is kept on https://github.com/o/r/tree/task/b',
      'Stopped at the checkpoint: Go with B. Its work is kept on task/b',
      'Stopped at the checkpoint: Go with B',
      'Cancelled: the card stopped at the checkpoint',
    ]);
  });

  it('describes a discard and the tasks it cancelled', () => {
    const events: BoardEvent[] = [
      { ...base, at: '01', type: 'card.discarded', actor: user, from: 'needs_review', to: 'done', taskId: 'b' },
      {
        ...task('r', 'reviewer'),
        at: '02',
        type: 'task.cancelled',
        actor: user,
        from: 'pending',
        to: 'cancelled',
        discardEventId: 'e',
      },
    ];
    expect(cardTrace(card, events, []).map((entry) => entry.text)).toEqual([
      'Discarded: moved to Done, nothing published; the tasks not started were cancelled',
      'Cancelled: the card was discarded',
    ]);
  });

  it('describes every kind of event in words, naming the task’s agent', () => {
    const trace = cardTrace(
      card,
      EVENTS.map(([event]) => event),
      [],
    );
    expect(trace.map((entry) => entry.text)).toEqual(EVENTS.map(([, text]) => text));
    expect(trace[4]).toEqual({
      at: '05',
      type: 'task.started',
      text: 'Started on task/b',
      taskId: 'b',
      agent: 'builder',
      sessionId: 's',
    });
    expect(trace[0]).not.toHaveProperty('taskId');
  });

  it('carries a send-back’s comment, and says when Auto sent it', () => {
    const rejected = {
      ...base,
      at: '1',
      type: 'card.rejected',
      actor: user,
      from: 'needs_review',
      to: 'running',
      comment: ' Fix the test \n',
      returnedToTaskId: 'b',
    } as const;
    const [byYou, byAuto] = cardTrace(card, [rejected, { ...rejected, at: '2', auto: true }], []);
    expect(byYou).toMatchObject({ comment: 'Fix the test' });
    expect(byYou).not.toHaveProperty('auto');
    expect(byAuto).toMatchObject({ comment: 'Fix the test', auto: true, text: 'Auto: Rejected: Fix the test' });
  });

  it('describes a general task starting in the card’s folder, and a missing report', () => {
    const started = {
      ...task('b', 'builder'),
      at: '1',
      type: 'task.started',
      actor: server,
      from: 'pending',
      to: 'running',
      sessionId: 's',
      worktreePath: '/work/c',
    } as const;
    const failed = {
      ...task('b', 'builder'),
      at: '2',
      type: 'task.failed',
      actor: server,
      from: 'running',
      to: 'failed',
      reason: { kind: 'no_report' },
    } as const;
    expect(cardTrace(card, [started, failed], []).map((e) => e.text)).toEqual([
      'Started in the card’s folder',
      'Failed: no report: REPORT.md is missing or empty',
    ]);
  });

  it('puts session results among the events by time, with turns, duration and cost', () => {
    const line = (at: string, extra: Partial<SessionLineView>): SessionLineView => ({
      id: at,
      taskId: 'b',
      at,
      kind: 'result',
      text: '',
      ...extra,
    });
    const lines = [
      line('05', { turns: 7, durationMs: 60_000, costUsd: 0.4 }),
      line('06', { isError: true }),
      { ...line('06', {}), kind: 'init' as const },
      { ...line('07', {}), taskId: 'gone' },
    ];
    const trace = cardTrace(
      card,
      EVENTS.slice(4, 6).map(([event]) => event),
      lines,
    );
    expect(trace).toEqual([
      { at: '05', type: 'task.started', text: 'Started on task/b', taskId: 'b', agent: 'builder', sessionId: 's' },
      {
        at: '05',
        type: 'session.result',
        text: 'Session ended',
        taskId: 'b',
        agent: 'builder',
        turns: 7,
        durationMs: 60_000,
        costUsd: 0.4,
      },
      { at: '06', type: 'task.finished', text: 'Finished: Built it', taskId: 'b', agent: 'builder' },
      { at: '06', type: 'session.result', text: 'Session ended with an error', taskId: 'b', agent: 'builder' },
      { at: '07', type: 'session.result', text: 'Session ended', taskId: 'gone', agent: '' },
    ]);
  });

  it('describes a session error and a failed resume by their message', () => {
    const failedWith = (reason: Extract<BoardEvent, { type: 'task.failed' }>['reason']): string =>
      cardTrace(
        card,
        [
          {
            ...task('b', 'builder'),
            at: '1',
            type: 'task.failed',
            actor: server,
            from: 'running',
            to: 'failed',
            reason,
          },
        ],
        [],
      )[0]?.text ?? '';
    expect(failedWith({ kind: 'session_error', message: 'boom' })).toBe('Failed: boom');
    expect(failedWith({ kind: 'resume_failed', message: 'again' })).toBe('Failed: again');
    expect(failedWith({ kind: 'stopped_by_user' })).toBe('Failed: stopped by you');
    expect(failedWith({ kind: 'cost_limit', costUsd: 5.2, limitUsd: 5 })).toBe(
      'Failed: card cost limit ($5.20 of $5.00)',
    );
    expect(failedWith({ kind: 'task_cost_limit', costUsd: 2, limitUsd: 1.5 })).toBe(
      'Failed: task cost limit ($2.00 of $1.50)',
    );
  });
});

describe('describeFailure', () => {
  it('says why a task failed in a few words', () => {
    expect(describeFailure({ kind: 'turn_limit', turns: 40, limit: 40 })).toBe('turn limit (40)');
    expect(describeFailure({ kind: 'session_error', message: 'boom' })).toBe('boom');
    expect(describeFailure({ kind: 'time_limit', elapsedMs: 2, limitMs: 1 })).toBe('time limit');
    expect(describeFailure({ kind: 'merge_unfinished', base: 'main' })).toBe('origin/main is not merged and committed');
    expect(describeFailure({ kind: 'questions_invalid', message: 'too many' })).toBe('too many');
  });
});
