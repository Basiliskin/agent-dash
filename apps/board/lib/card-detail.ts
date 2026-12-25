import type {
  CardDetailView,
  LiveItem,
  Question,
  SessionLineKind,
  SessionLineView,
  TaskFailureReason,
  TaskView,
} from '@agent-board/events';

/** Adds live session lines to the ones already shown, skipping any the card already has. */
export function mergeSessionLines(
  shown: readonly SessionLineView[],
  incoming: readonly SessionLineView[],
): SessionLineView[] {
  const seen = new Set(shown.map((line) => line.id));
  return [...shown, ...incoming.filter((line) => !seen.has(line.id))];
}

/** The card after one live item. A column change also means the tasks changed, so the caller reloads the card. */
export function applyLiveItem(card: CardDetailView, item: LiveItem): { card: CardDetailView; reload: boolean } {
  if (item.type === 'session_lines') {
    return { card: { ...card, sessionLines: mergeSessionLines(card.sessionLines, item.lines) }, reload: false };
  }
  return { card: { ...card, column: item.column }, reload: true };
}

const LABELS: Record<SessionLineKind, string> = {
  init: 'Start',
  assistant_text: 'Agent',
  tool_call: 'Tool',
  tool_result: 'Output',
  permission_denied: 'Denied',
  rate_limit: 'Usage',
  result: 'Result',
  other: 'Other',
  unparsed: 'Raw',
};

export interface LineDisplay {
  readonly label: string;
  readonly tone: 'normal' | 'quiet' | 'error';
}

/** How one session line looks on the card: a short label, and red when it is an error. */
export function describeLine(line: SessionLineView): LineDisplay {
  if (line.isError === true) return { label: LABELS[line.kind], tone: 'error' };
  const quiet = line.kind === 'other' || line.kind === 'tool_result' || line.kind === 'rate_limit';
  return { label: LABELS[line.kind], tone: quiet ? 'quiet' : 'normal' };
}

export interface ReviewActions {
  /** Reject with a comment: the last task that can change files continues its session, and the tasks after it run again. */
  readonly canReject: boolean;
  /** Approve: plan edits are applied and the chain goes on, or the server pushes and opens a draft pull request. */
  readonly canApprove: boolean;
  /** What the approve button says. */
  readonly approveLabel: string;
  /** What it says while the server approves, which for a pull request means a push first and can take seconds. */
  readonly approvingLabel: string;
  /** The toast once the server has approved. */
  readonly approvedToast: string;
}

/**
 * What the user can do with the card from its page. Both actions need the card in Needs review, and approving
 * also needs the last task that ran to have finished well.
 */
/** What the user can do to the card's running or paused task, and a note while a resume waits for a slot. */
export interface ControlActions {
  canPause: boolean;
  canResume: boolean;
  canKill: boolean;
  note?: string;
}

export function controlActions(card: CardDetailView): ControlActions {
  const task =
    card.column === 'running' ? card.tasks.find((t) => t.status === 'running' || t.status === 'paused') : undefined;
  const waiting = task?.resumeRequested === true;
  return {
    canPause: task?.status === 'running',
    canResume: task?.status === 'paused' && !waiting,
    // A task waiting on answers can be stopped too, from Needs review.
    canKill: task !== undefined || questionRound(card) !== undefined,
    ...(waiting ? { note: 'Resumes when a slot is free' } : {}),
  };
}

/** The reject form's box for asking for a lesson, naming the agent the comment goes back to. */
export function lessonLabel(card: CardDetailView): string | undefined {
  return card.rejectsTo === undefined ? undefined : `Also suggest a change to ${card.rejectsTo}'s instructions`;
}

/** Approving applies a proposal, or publishes: a repo card's branch becomes a draft pull request. */
function approveLabels(card: Pick<CardDetailView, 'proposal' | 'work' | 'pullRequestUrl' | 'review'>): {
  approveLabel: string;
  approvingLabel: string;
  approvedToast: string;
} {
  if (card.proposal) {
    return {
      approveLabel: 'Approve plan edits',
      approvingLabel: 'Applying plan edits…',
      approvedToast: 'Plan edits applied',
    };
  }
  if (card.review?.noChanges) {
    return {
      approveLabel: 'Finish without changes',
      approvingLabel: 'Finishing…',
      approvedToast: 'Finished without changes',
    };
  }
  // Reopened to resolve conflicts: approving pushes to the pull request it opened before.
  if (card.pullRequestUrl !== undefined) {
    return {
      approveLabel: 'Approve & update PR',
      approvingLabel: 'Pushing to the PR…',
      approvedToast: 'Pull request updated',
    };
  }
  return card.work === 'repo'
    ? {
        approveLabel: 'Approve & open PR',
        approvingLabel: 'Pushing & opening PR…',
        approvedToast: 'Pull request opened',
      }
    : { approveLabel: 'Approve', approvingLabel: 'Approving…', approvedToast: 'Approved' };
}

/**
 * Send back and Approve for a card in Needs review. Neither while a one-click reply to the card is being sent
 * (`replySending`): that reply already decides the card, and a second decision would be refused.
 */
export function reviewActions(card: CardDetailView, replySending = false): ReviewActions {
  // While the agent waits on answers there is nothing to approve or send back yet.
  const inReview = card.column === 'needs_review' && questionRound(card) === undefined && !replySending;
  const lastRun = card.tasks.findLast((t) => t.status === 'done' || t.status === 'failed');
  return {
    canReject: inReview,
    // At a checkpoint the card is passed or stopped at with a note, not approved.
    canApprove: inReview && lastRun?.status === 'done' && card.review?.checkpoint === undefined,
    ...approveLabels(card),
  };
}

/** The questions a card's agent waits on, each with the answer it recommends, while the card waits on them. */
export interface QuestionRound {
  readonly agent: string;
  readonly questions: readonly Question[];
  /** The answers the boxes start with: the recommended ones. */
  readonly answers: readonly string[];
}

export function questionRound(card: Pick<CardDetailView, 'column' | 'tasks'>): QuestionRound | undefined {
  const task = card.column === 'needs_review' ? card.tasks.find((t) => t.status === 'asking') : undefined;
  if (!task?.questions) return undefined;
  return { agent: task.agent, questions: task.questions, answers: task.questions.map((q) => q.recommended) };
}

/** What a send-back may still spend before the card's cost limit, or that it is past it. */
export interface CostRoom {
  /** The card spent more than its limit: no session can run until the user raises it. */
  readonly over: boolean;
  readonly text: string;
  /** The limit the raise box starts with: half the current limit again on top of what is spent, in whole dollars. */
  readonly suggestedLimitUsd: number;
}

export function costRoom(card: Pick<CardDetailView, 'costUsd' | 'costLimitUsd'>): CostRoom {
  const { costUsd: spent, costLimitUsd: limit } = card;
  const over = spent > limit;
  return {
    over,
    text: over
      ? `Spent ${dollars(spent)} of its ${dollars(limit)} limit. Raise the limit to send it back.`
      : `${dollars(limit - spent)} left of its ${dollars(limit)} limit`,
    suggestedLimitUsd: Math.ceil(Math.max(spent, limit) + limit / 2),
  };
}

function dollars(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/**
 * The button that asks a failed task's agent to fix what it left out, when the card stopped for that. Not while the
 * card is past its cost limit, since the server would refuse it.
 */
export function fixLabel(card: CardDetailView): string | undefined {
  if (card.review?.fixable !== true || costRoom(card).over) return undefined;
  return `Ask ${card.rejectsTo ?? 'the agent'} to fix it`;
}

/** Where the card works: its repo, or for general work its own folder, where input files can be dropped. */
export function workPlace(card: CardDetailView): { label: string; path: string } | undefined {
  if (card.folder !== undefined) return { label: 'Folder', path: card.folder };
  if (card.repoPath !== undefined) return { label: 'Repo', path: card.repoPath };
  return undefined;
}

/** Failures whose words carry no details. */
const PLAIN_FAILURES = {
  time_limit: 'it ran out of time',
  stopped_by_user: 'you stopped it',
  no_report: 'the chain ended without a report: REPORT.md is missing or empty',
} as const;

function isPlainFailure(
  reason: TaskFailureReason,
): reason is Extract<TaskFailureReason, { kind: keyof typeof PLAIN_FAILURES }> {
  return reason.kind in PLAIN_FAILURES;
}

/** Failures over a cost limit: the card's, or one run of the task's. */
const COST_FAILURES = {
  cost_limit: 'the card reached its cost limit',
  task_cost_limit: "this run of the task reached its agent's task cost limit",
} as const;

function isCostFailure(
  failure: TaskFailureReason,
): failure is Extract<TaskFailureReason, { kind: keyof typeof COST_FAILURES }> {
  return failure.kind in COST_FAILURES;
}

/** Why a task failed, in words. */
export function failureText(failure: TaskFailureReason): string {
  if (isPlainFailure(failure)) return PLAIN_FAILURES[failure.kind];
  if (isCostFailure(failure)) return `${COST_FAILURES[failure.kind]} (${failure.limitUsd.toFixed(2)} USD)`;
  if ('message' in failure) return failure.message;
  switch (failure.kind) {
    case 'turn_limit':
      return `it reached its turn limit (${String(failure.limit)})`;
    case 'handoff_note_incomplete':
      return `its handoff note lacks ${failure.missing.join(', ')}`;
    case 'merge_unfinished':
      return `it did not finish merging ${failure.base}: the merge is not committed on its branch`;
  }
}

/** What the card page offers at a checkpoint: where to try the work, and what passing it starts. */
export interface CheckpointChoice extends TryWork {
  /** What the next task starts from once the checkpoint is passed. */
  readonly next: string;
  readonly passLabel: string;
}

export function checkpointChoice(card: CardDetailView): CheckpointChoice | undefined {
  const wait = card.column === 'needs_review' ? card.review?.checkpoint : undefined;
  if (wait === undefined) return undefined;
  const after = card.tasks.findIndex((t) => t.id === wait.taskId) + 1;
  const agent = card.tasks.slice(after).find((t) => t.status === 'pending')?.agent ?? 'The next task';
  const next =
    wait.then === 'fresh'
      ? `${agent} starts fresh from the default branch, with your note and this work's branch to read.`
      : `${agent} builds on this work, with your note.`;
  return { ...tryWork(card, wait), next, passLabel: card.proposal ? 'Pass & apply plan edits' : 'Pass checkpoint' };
}

/** Where a checkpoint's work is and a command to paste into a terminal for it. */
export interface TryWork {
  /** The checkpoint task's worktree, or the card's folder for general work. */
  readonly path: string;
  /** Going there, then trying the work when the task said how. */
  readonly command: string;
  /** Whether the command also starts or opens the work, not only goes to it. */
  readonly runs: boolean;
  /** Whether the checkpoint's agent changes no files, such as an architect: there is nothing to run, only options. */
  readonly readOnly: boolean;
  /** Where the server serves the HTML prototype the command opens, below its address, when it opens one. */
  readonly prototype?: string;
}

/**
 * The work of a finished checkpoint the card does not wait at, because its plan edits leave nothing to run, while the
 * card is in Needs review: approving opens the pull request without it, so it can be tried first.
 */
export function tryOut(card: CardDetailView): TryWork | undefined {
  const found = card.column === 'needs_review' ? card.review?.tryOut : undefined;
  return found && tryWork(card, found);
}

/** A read-only agent's Try it line, which notes written before it was told not to give one may still hold, is left out. */
function tryWork(
  card: CardDetailView,
  work: {
    readonly taskId: string;
    readonly worktreePath: string;
    readonly tryIt?: string;
    readonly changesFiles?: false;
  },
): TryWork {
  const readOnly = work.changesFiles === false;
  const tryIt = readOnly ? undefined : work.tryIt;
  const prototype = prototypePath(
    card.id,
    card.tasks.find((t) => t.id === work.taskId),
  );
  return {
    ...(prototype === undefined ? {} : { prototype }),
    path: work.worktreePath,
    command: [`cd '${work.worktreePath.replaceAll("'", `'\\''`)}'`, ...(tryIt === undefined ? [] : [tryIt])].join(
      ' && ',
    ),
    runs: tryIt !== undefined,
    readOnly,
  };
}

/**
 * Where the server serves a task's HTML prototype, below its address, with each part of the path escaped: the files it
 * links sit beside it there. Nothing when the task has none.
 */
export function prototypePath(
  cardId: string,
  task: Pick<TaskView, 'id' | 'prototype'> | undefined,
): string | undefined {
  if (task?.prototype === undefined) return undefined;
  const file = task.prototype.split('/').map(encodeURIComponent).join('/');
  return `/cards/${encodeURIComponent(cardId)}/tasks/${encodeURIComponent(task.id)}/files/${file}`;
}
