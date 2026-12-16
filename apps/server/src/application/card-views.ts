import { fixableTask } from '../domain/fix.js';
import type {
  BoardEvent,
  CardDetailView,
  CheckpointWaitView,
  CardFlag,
  CardOriginView,
  CardReviewView,
  CardSummaryView,
  CardTileView,
  IsoTimestamp,
  IssueLink,
  ProposalView,
  SessionLineView,
  TaskView,
  TryOutView,
} from '@agent-board/events';
import type { Card, Proposal, Task } from '../domain/card.js';
import { atCheckpoint, checkpointThen, finishedCheckpoint, tryItCommand } from '../domain/checkpoint.js';
import { settingsToApply } from '../domain/project-setup.js';
import { findingsComment } from '../domain/auto-findings.js';
import { describePlanEdit } from '../domain/plan.js';
import { describeFailure } from './card-trace.js';
import { startedByProject } from './backlog-trace.js';

/** What the board's tile is worked out from, besides the card: its events, sessions and running task. */
export interface TileFacts {
  readonly history: readonly BoardEvent[];
  readonly costUsd: number;
  /** The most the card's sessions may cost in all. */
  readonly costLimitUsd: number;
  /** The agent a rejection would go back to. */
  readonly rejectsTo: string | undefined;
  /** Which agents can change files; a checkpoint whose agent cannot has nothing to run. */
  readonly canChangeFiles?: (agent: string) => boolean;
  /** The running or paused task's badge, run time and last tool call. */
  readonly glance: { readonly flag?: CardFlag; readonly runMs?: number; readonly now?: string };
  /** The card's place in the Ready queue, from 1, while it waits there. */
  readonly queuePlace?: number;
  /** For a ticket card in Backlog: the titles of the cards it still waits on. */
  readonly waitsOn?: readonly string[];
  /** While it waits in Ready: its project has as many working cards as its limit. */
  readonly projectFull?: true;
}

export function toTileView(card: Card, facts: TileFacts): CardTileView {
  const origin = originOf(card);
  const review = reviewOf(card, facts.history, facts.rejectsTo, facts.canChangeFiles);
  const updatedAt: IsoTimestamp = facts.history.at(-1)?.at ?? '';
  return {
    ...toSummaryView(card),
    costUsd: facts.costUsd,
    costLimitUsd: facts.costLimitUsd,
    updatedAt,
    ...facts.glance,
    ...(facts.queuePlace === undefined ? {} : { queuePlace: facts.queuePlace }),
    ...(facts.waitsOn === undefined ? {} : { waitsOn: [...facts.waitsOn] }),
    ...startedByProject(facts.history),
    ...(facts.projectFull ? { projectFull: true } : {}),
    ...(review ? { review } : {}),
    ...(origin ? { origin } : {}),
    ...pullRequestOf(card),
    ...(card.away?.kind === 'archived' ? { archivedAt: card.away.at } : {}),
  };
}

/** The card's pull request, and whether the user merged it from the board. */
function pullRequestOf(card: Card): Pick<CardTileView, 'pullRequestUrl' | 'pullRequestMerged'> {
  return {
    ...(card.pullRequestUrl === undefined ? {} : { pullRequestUrl: card.pullRequestUrl }),
    ...(card.pullRequestMergedAt === undefined ? {} : { pullRequestMerged: true }),
  };
}

function originOf(card: Card): CardOriginView | undefined {
  if (card.schedule) return { kind: 'schedule', label: card.schedule.name };
  if (card.issue) return { kind: 'issue', label: card.issue.key ?? `#${String(card.issue.number)}` };
  if (card.webhook) return { kind: 'webhook', label: card.webhook.name };
  if (card.prevention) return { kind: 'prevention', label: card.prevention.key };
  if (card.rulesCheck) return { kind: 'rules_check', label: `${String(card.rulesCheck.merged.length)} merged` };
  if (card.ticket) return { kind: 'ticket', label: String(card.ticket.number) };
  return undefined;
}

/** Why a card in Needs review waits there, from the newest review request in its history, in one line. */
export function reviewOf(
  card: Card,
  history: readonly BoardEvent[],
  rejectsTo?: string,
  canChangeFiles: (agent: string) => boolean = () => true,
): CardReviewView | undefined {
  if (card.column !== 'needs_review') return undefined;
  const requested = history
    .filter((e): e is Extract<BoardEvent, { type: 'card.review_requested' }> => e.type === 'card.review_requested')
    .at(-1);
  if (!requested) return undefined;
  const { reason } = requested;
  return {
    reason: reason.kind,
    summary: reviewSummary(card, reason),
    ...(rejectsTo === undefined ? {} : { rejectsTo }),
    ...checkpointWork(card, canChangeFiles),
    ...(fixableTask(card) === undefined ? {} : { fixable: true as const }),
    ...suggestionSources(card, reason),
    ...sendBackDraftOf(card, reason),
    ...blockingOf(card, reason),
    ...notesOf(card, reason),
    ...settingsOf(card),
  };
}

/** The project settings approving a setup card would apply. */
function settingsOf(card: Card): Pick<CardReviewView, 'settings'> {
  const settings = settingsToApply(card);
  return settings === undefined ? {} : { settings: { ...settings } };
}

/** The notes a strict review step stopped the card with. */
function notesOf(
  card: Card,
  reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason'],
): Pick<CardReviewView, 'notes'> {
  if (reason.kind !== 'review_notes') return {};
  const task = card.tasks.find((t) => t.id === reason.taskId);
  const notes = task?.handoffNote?.notes;
  return task === undefined || notes === undefined ? {} : { notes: { agent: task.agent, notes: [...notes] } };
}

/** The blocking findings the card waits on, with the send-back comment for them. */
function blockingOf(
  card: Card,
  reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason'],
): Pick<CardReviewView, 'blocking'> {
  if (reason.kind !== 'blocking_findings') return {};
  const task = card.tasks.find((t) => t.id === reason.taskId);
  const findings = task?.handoffNote?.blocking;
  if (task === undefined || findings === undefined) return {};
  return { blocking: { agent: task.agent, findings: [...findings], comment: findingsComment(task.agent, findings) } };
}

/** The send-back comment the server is writing or wrote for the failed task the card waits on. */
function sendBackDraftOf(
  card: Card,
  reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason'],
): Pick<CardReviewView, 'sendBackDraft'> {
  if (reason.kind !== 'task_failed' && reason.kind !== 'resume_failed') return {};
  const draft = card.tasks.find((t) => t.id === reason.taskId)?.sendBackDraft;
  return draft === undefined ? {} : { sendBackDraft: draft };
}

/** What the board suggests replies from: the questions the card waits on, or the replies the reviewed note gave. */
function suggestionSources(
  card: Card,
  reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason'],
): Pick<CardReviewView, 'questions' | 'replies'> {
  if (reason.kind === 'questions') {
    const questions = card.tasks.find((t) => t.id === reason.taskId)?.questions;
    return questions === undefined ? {} : { questions: [...questions] };
  }
  const replies = AFTER_WORK.has(reason.kind) ? lastDone(card)?.handoffNote?.replies : undefined;
  return replies === undefined ? {} : { replies: [...replies] };
}

/** The task whose work the user reviews when the card stops after a finished task: the last one done. */
function lastDone(card: Card): Task | undefined {
  return card.tasks.filter((t) => t.status === 'done').at(-1);
}

/**
 * The stops that come after a task finished its work, where the replies its note suggests are about this stop. A
 * failed task wrote none, and a note from a task before it is not about the failure.
 */
const AFTER_WORK: ReadonlySet<CardReviewView['reason']> = new Set(['chain_finished', 'checkpoint', 'plan_edit']);

function checkpointWait(card: Card, canChangeFiles: (agent: string) => boolean): CheckpointWaitView | undefined {
  const task = atCheckpoint(card);
  const then = task && checkpointThen(card, task);
  if (!task?.worktreePath || then === undefined) return undefined;
  return { taskId: task.id, worktreePath: task.worktreePath, then, ...workToTry(task, canChangeFiles) };
}

/** The checkpoint the card waits at, or else the work of a finished checkpoint it does not wait at. */
function checkpointWork(
  card: Card,
  canChangeFiles: (agent: string) => boolean,
): Pick<CardReviewView, 'checkpoint' | 'tryOut'> {
  const checkpoint = checkpointWait(card, canChangeFiles);
  if (checkpoint) return { checkpoint };
  const tryOut = tryOutOf(card, canChangeFiles);
  return tryOut ? { tryOut } : {};
}

/** The work of a finished checkpoint the card does not wait at, while its working folder is still there. */
function tryOutOf(card: Card, canChangeFiles: (agent: string) => boolean): TryOutView | undefined {
  const task = finishedCheckpoint(card);
  if (!task?.worktreePath) return undefined;
  return { taskId: task.id, worktreePath: task.worktreePath, ...workToTry(task, canChangeFiles) };
}

/** The checkpoint task's command for trying its work, and whether its agent changes no files at all. */
function workToTry(task: Task, canChangeFiles: (agent: string) => boolean): Pick<TryOutView, 'tryIt' | 'changesFiles'> {
  const tryIt = tryItCommand(task.handoffNote);
  return {
    ...(tryIt === undefined ? {} : { tryIt }),
    ...(canChangeFiles(task.agent) ? {} : { changesFiles: false as const }),
  };
}

function finishedSummary(card: Card): string {
  const proposal = card.cardsProposal;
  if (proposal) {
    return `${proposal.agent} proposes ${String(proposal.cards.length)} card(s), made when you approve`;
  }
  const done = lastDone(card)?.handoffNote?.done ?? '';
  return firstLine(done) || 'The chain finished.';
}

function planSummary(card: Card, proposal: Proposal | undefined): string {
  const [first, ...rest] = proposal?.edits ?? [];
  if (!proposal || !first) return 'Plan edits proposed.';
  const more = rest.length === 0 ? '' : ` (+${String(rest.length)} more)`;
  return `${proposal.agent} proposes: ${describePlanEdit(card, first.edit)}: ${first.reason}${more}`;
}

function questionsSummary(task: Task | undefined): string {
  const count = task?.questions?.length ?? 0;
  return `${task?.agent ?? 'The agent'} asks ${String(count)} question${count === 1 ? '' : 's'}`;
}

/** One line saying why the card waits: the last note's "done", the plan edit, the questions, findings or failure. */
function reviewSummary(card: Card, reason: Extract<BoardEvent, { type: 'card.review_requested' }>['reason']): string {
  switch (reason.kind) {
    case 'chain_finished':
    case 'checkpoint':
      return finishedSummary(card);
    case 'plan_edit':
      return planSummary(card, card.proposal);
    case 'questions':
      return questionsSummary(card.tasks.find((t) => t.id === reason.taskId));
    case 'blocking_findings':
      return blockingSummary(card.tasks.find((t) => t.id === reason.taskId));
    case 'review_notes':
      return notesSummary(card.tasks.find((t) => t.id === reason.taskId));
    case 'task_failed':
    case 'resume_failed':
      return failedSummary(card.tasks.find((t) => t.id === reason.taskId));
  }
}

function notesSummary(task: Task | undefined): string {
  const count = task?.handoffNote?.notes?.length ?? 0;
  return `${task?.agent ?? 'The reviewer'} has ${String(count)} note${count === 1 ? '' : 's'} for you`;
}

function blockingSummary(task: Task | undefined): string {
  const findings = task?.handoffNote?.blocking ?? [];
  const count = findings.length;
  const more = count > 1 ? ` (+${String(count - 1)} more)` : '';
  const problems = `${String(count)} blocking problem${count === 1 ? '' : 's'}`;
  return `${task?.agent ?? 'The agent'} found ${problems}: ${firstLine(findings[0] ?? '')}${more}`;
}

function failedSummary(task: Task | undefined): string {
  return task?.failure ? `${task.agent} failed: ${describeFailure(task.failure)}` : 'A task failed.';
}

/** The first line with text in it. */
function firstLine(text: string): string {
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

export function toSummaryView(card: Card): CardSummaryView {
  return {
    id: card.id,
    title: card.title,
    column: card.column,
    work: card.work.kind,
    ...(card.projectId === undefined ? {} : { projectId: card.projectId }),
    chain: card.tasks.map((t) => ({
      taskId: t.id,
      agent: t.agent,
      status: t.status,
      ...(t.failure === undefined ? {} : { failure: t.failure.kind }),
    })),
  };
}

/** `folder` is the card's own folder, for general work. */
export function toDetailView(
  card: Card,
  sessionLines: SessionLineView[],
  extra: { rejectsTo?: string; folder?: string; review?: CardReviewView; costUsd?: number; costLimitUsd?: number } = {},
): CardDetailView {
  const { rejectsTo, folder, review } = extra;
  return {
    ...toSummaryView(card),
    goal: card.goal,
    ...(card.work.kind === 'repo' ? { repoPath: card.work.repoPath } : {}),
    ...(folder === undefined ? {} : { folder }),
    ...sourceAndResult(card),
    tasks: card.tasks.map(toTaskView),
    ...(card.proposal ? { proposal: toProposalView(card, card.proposal) } : {}),
    sessionLines,
    ...(rejectsTo === undefined ? {} : { rejectsTo }),
    ...(review === undefined ? {} : { review }),
    costUsd: extra.costUsd ?? 0,
    costLimitUsd: extra.costLimitUsd ?? 0,
    attachments: [...(card.attachments ?? [])],
  };
}

/** Where the card came from, and the pull request it led to, for the fields it has. */
function sourceAndResult(
  card: Card,
): Pick<CardDetailView, 'schedule' | 'issue' | 'webhook' | 'pullRequestUrl' | 'pullRequestMerged'> {
  return {
    ...(card.schedule ? { schedule: card.schedule.name } : {}),
    ...(card.issue ? { issue: issueLink(card.issue) } : {}),
    ...(card.webhook ? { webhook: card.webhook.name } : {}),
    ...pullRequestOf(card),
  };
}

function toTaskView(task: Task): TaskView {
  return {
    id: task.id,
    agent: task.agent,
    title: task.title,
    status: task.status,
    ...(task.branch === undefined ? {} : { branch: task.branch }),
    ...(task.handoffNote === undefined ? {} : { handoffNote: task.handoffNote }),
    ...(task.failure === undefined ? {} : { failure: task.failure }),
    ...(task.resumeRequestedAt === undefined ? {} : { resumeRequested: true }),
    ...(task.questions === undefined ? {} : { questions: [...task.questions] }),
    ...(task.checkpoint === undefined ? {} : { checkpoint: task.checkpoint }),
    ...(task.checkpointPassed === undefined ? {} : { checkpointPassed: task.checkpointPassed }),
    ...(task.toolServers?.skipped.length ? { skippedToolServers: [...task.toolServers.skipped] } : {}),
  };
}

function toProposalView(card: Card, proposal: Proposal): ProposalView {
  return {
    taskId: proposal.taskId,
    agent: proposal.agent,
    edits: proposal.edits.map(({ edit, reason }) => ({ description: describePlanEdit(card, edit), reason })),
  };
}

/** The card's issue as the board links it: number, address, and a Jira issue's key. */
function issueLink(issue: IssueLink): IssueLink {
  return { number: issue.number, url: issue.url, ...(issue.key === undefined ? {} : { key: issue.key }) };
}
