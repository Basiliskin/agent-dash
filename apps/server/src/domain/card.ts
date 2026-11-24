import type {
  AgentName,
  BoardEvent,
  CardCreated,
  CheckpointDecided,
  CheckpointThen,
  CardColumn,
  CardId,
  CardWork,
  EventId,
  HandoffNote,
  IsoTimestamp,
  ProjectId,
  PlanEdit,
  Question,
  ReviewRequestReason,
  IssueLink,
  TaskFailureReason,
  TaskId,
  TaskStatus,
  CardAttachment,
  PreventionLink,
  RulesCheckLink,
  SendBackDraft,
  TicketLink,
} from '@agent-board/events';
import { DomainError } from './domain-error.js';
import type { CardsProposal, FailureAnalysis, Lesson, NewCard, TaskToolServers } from './types.js';

export type { FailureAnalysis, Lesson, NewCard, TaskToolServers } from './types.js';

export interface Task {
  readonly id: TaskId;
  readonly agent: AgentName;
  readonly title: string;
  readonly status: TaskStatus;
  readonly sessionId?: string;
  readonly worktreePath?: string;
  readonly branch?: string;
  readonly handoffNote?: HandoffNote;
  readonly failure?: TaskFailureReason;
  /** True once the server asked the agent to fix its final message in this run. It asks only once a run. */
  readonly fixAsked?: boolean;
  /** True once the task was resumed after an interruption. It gets only one resume. */
  readonly resumed?: boolean;
  /** What an asking task's agent asked the user, waiting on the answers. */
  readonly questions?: readonly Question[];
  /** How long the task ran before it was last paused or asked. Its time limit counts only running time. */
  readonly ranMs?: number;
  /** When the user asked to resume the paused task. Paused tasks resume in this order, ahead of Ready cards. */
  readonly resumeRequestedAt?: IsoTimestamp;
  /** How a restart held for a slot starts once one frees: a new session, or its own session with this input. */
  readonly heldStart?: HeldStart;
  /** The card stops for the user's review after this task, and what the next task starts from. */
  readonly checkpoint?: CheckpointThen;
  /** The user's note when they passed or stopped at this checkpoint, and the record of its work. */
  readonly checkpointPassed?: CheckpointPassed;
  /** The branch this task merges into the card's approved work, resolving its conflicts, such as "main". */
  readonly updatesFrom?: string;
  /** The send-back comment the server writes when the task fails; sending the task back drops it. */
  readonly sendBackDraft?: SendBackDraft;
  /** The tool servers its latest session got, and those its agent names that it did not get, with why. */
  readonly toolServers?: TaskToolServers;
}

/** How a task held for a slot starts: `launch` sets up its workspace and starts its session; `resume` continues it. */
export type HeldStart = { readonly kind: 'launch' } | { readonly kind: 'resume'; readonly prompt: string };

/** A checkpoint the user decided on: what they said, any files they added to it, and where its work is kept. */
export type CheckpointPassed = Readonly<CheckpointDecided>;

export interface Card {
  readonly id: CardId;
  readonly title: string;
  readonly goal: string;
  readonly work: CardWork;
  /** The project the card belongs to: always for repo work, by choice for general work. */
  readonly projectId?: ProjectId;
  readonly column: CardColumn;
  readonly tasks: readonly Task[];
  /** The draft pull request opened when the card was approved, and when the user merged it from the board. */
  readonly pullRequestUrl?: string;
  readonly pullRequestMergedAt?: IsoTimestamp;
  /** When the card was moved to Ready: cards waiting there start in this order. */
  readonly readyAt?: IsoTimestamp;
  /** Plan edits the last task proposed, waiting for the user's review. */
  readonly proposal?: Proposal;
  /** The schedule run that made the card, for a scheduled card. */
  readonly schedule?: CardSchedule;
  /** The GitHub issue the card was made from, for an issue card. */
  readonly issue?: CardIssue;
  /** The webhook whose call made the card, and when. */
  readonly webhook?: { readonly name: string; readonly calledAt: IsoTimestamp };
  /** The most the card's sessions may cost in all, once the user raised it; the server's default otherwise. */
  readonly costLimitUsd?: number;
  /** Every file the user added to the card, in number order; those without a task came with the goal. */
  readonly attachments?: readonly CardAttachment[];
  /** The Done card left the Board: archived (on the Archive page), or deleted for good (shown nowhere), and when. */
  readonly away?: { readonly kind: 'archived' | 'deleted'; readonly at: IsoTimestamp };
  /** The failed task a failure analysis made this prevention card for. Its own failures make no more cards. */
  readonly prevention?: PreventionLink;
  /** The merged cards this rule check card asks about. Its own merge makes no rule check card. */
  readonly rulesCheck?: RulesCheckLink;
  /** The card's own Auto switch, once the user set it; the card follows Settings without it. */
  readonly auto?: boolean;
  /** Auto merge is on: the server merges the card's pull request once GitHub can merge it and every check passed. */
  readonly autoMerge?: true;
  /** Cards the last task proposed, made when the user approves the card. */
  readonly cardsProposal?: CardsProposal;
  /** The card whose approved list made this ticket card. */
  readonly ticket?: TicketLink;
  /** The ticket cards that must be cleared before the server moves this one to Ready. */
  readonly blockedBy?: readonly CardId[];
}

/** The issue behind an issue card: whether it has left (closed or unlabelled), and the comment made on approve. */
export interface CardIssue extends IssueLink {
  readonly left?: 'closed' | 'unlabelled';
  readonly commentUrl?: string;
}

/** Which schedule made a card, for which due time, and the latest later run skipped because the card was open. */
export interface CardSchedule {
  readonly name: string;
  readonly dueAt: IsoTimestamp;
  readonly skippedAt?: IsoTimestamp;
}

/** Plan edits one task proposed. They apply, in order, only when the user approves. */
export interface Proposal {
  readonly taskId: TaskId;
  readonly agent: AgentName;
  readonly edits: readonly ProposedEdit[];
}

interface ProposedEdit {
  /** The `chain.plan_edit_proposed` event that recorded it. */
  readonly eventId: EventId;
  readonly edit: PlanEdit;
  readonly reason: string;
}

/** Time and ids for the events one change produces. Passed in so the domain stays pure. */
export interface EventContext {
  readonly at: IsoTimestamp;
  readonly nextId: () => string;
}

/** A card's new state and the events that explain it. Saved together or not at all. */
export interface Change {
  readonly card: Card;
  readonly events: readonly BoardEvent[];
  /** Lessons asked for or changed by the same command, written in the same transaction. */
  readonly lessons?: readonly Lesson[];
  /** Failure analyses asked for or settled by the same command, written in the same transaction. */
  readonly analyses?: readonly FailureAnalysis[];
}

export { DomainError };

/** How a task's session ended, as far as the domain cares. */
export type TaskOutcome = { kind: 'succeeded'; resultText: string } | { kind: 'failed'; reason: TaskFailureReason };

/** Where a task works: a worktree on its own branch, or for general work the card's folder, with no branch. */
export interface Workspace {
  readonly sessionId: string;
  readonly worktreePath: string;
  readonly branch?: string;
}

export const SERVER = { kind: 'server' } as const;
export const USER = { kind: 'user' } as const;

export function createCard(input: NewCard, ctx: EventContext): Change {
  if (input.tasks.length === 0) throw new DomainError('A card needs at least one task');
  if (input.autoMerge === true && input.work.kind === 'general') {
    throw new DomainError('General work opens no pull request to merge');
  }
  const card: Card = {
    id: ctx.nextId(),
    title: input.title,
    goal: input.goal,
    work: input.work,
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    column: 'backlog',
    tasks: input.tasks.map((t) => ({
      id: ctx.nextId(),
      agent: t.agent,
      title: t.title,
      status: 'pending',
      ...(t.checkpoint === undefined ? {} : { checkpoint: t.checkpoint }),
    })),
    ...origin(input).card,
    ...(input.autoMerge === true ? { autoMerge: true } : {}),
  };
  const tasks = card.tasks.map((t) => ({
    taskId: t.id,
    agent: t.agent,
    title: t.title,
    ...(t.checkpoint === undefined ? {} : { checkpoint: t.checkpoint }),
  }));
  const event: BoardEvent = {
    id: ctx.nextId(),
    type: 'card.created',
    at: ctx.at,
    cardId: card.id,
    actor: origin(input).actor,
    title: card.title,
    goal: card.goal,
    ...(card.work.kind === 'repo' ? { repoPath: card.work.repoPath } : {}),
    ...(input.projectId === undefined ? {} : { projectId: input.projectId }),
    ...(input.template === undefined ? {} : { template: input.template }),
    tasks,
    ...origin(input).event,
    ...(card.autoMerge === true ? { autoMerge: true } : {}),
  };
  return { card, events: [event] };
}

/**
 * What a schedule run, an issue, a webhook call, a failure analysis or a merge adds to a new card and its event; a
 * card the user creates has none of them.
 */
function origin(input: NewCard): {
  card: Pick<Card, 'schedule' | 'issue' | 'webhook' | 'prevention' | 'rulesCheck' | 'ticket' | 'blockedBy'>;
  event: Pick<
    CardCreated,
    'scheduledRun' | 'issue' | 'webhookCall' | 'prevention' | 'rulesCheck' | 'ticket' | 'blockedBy'
  >;
  actor: typeof SERVER | typeof USER;
} {
  const { scheduledRun, issue, webhookCall, prevention, rulesCheck, ticket, blockedBy } = input;
  const blocked = blockedBy?.length ? { blockedBy: [...blockedBy] } : {};
  if (ticket) return { card: { ticket, ...blocked }, event: { ticket, ...blocked }, actor: SERVER };
  if (prevention) return { card: { prevention }, event: { prevention }, actor: SERVER };
  if (rulesCheck) return { card: { rulesCheck }, event: { rulesCheck }, actor: SERVER };
  if (scheduledRun) {
    const schedule = { name: scheduledRun.schedule, dueAt: scheduledRun.dueAt };
    return { card: { schedule }, event: { scheduledRun }, actor: SERVER };
  }
  if (issue) return { card: { issue: { number: issue.number, url: issue.url } }, event: { issue }, actor: SERVER };
  if (webhookCall) {
    return {
      card: { webhook: { name: webhookCall.webhook, calledAt: webhookCall.calledAt } },
      event: { webhookCall },
      actor: SERVER,
    };
  }
  return { card: {}, event: {}, actor: USER };
}

/** The user moves a card to Ready, or the server moves a schedule's or webhook's card there as soon as it is made. */
export function moveCardToReady(card: Card, ctx: EventContext, actor: typeof USER | typeof SERVER = USER): Change {
  requireColumn(card, 'backlog', 'move to Ready');
  return {
    card: { ...card, column: 'ready', readyAt: ctx.at },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.moved_to_ready',
        at: ctx.at,
        cardId: card.id,
        actor,
        from: 'backlog',
        to: 'ready',
      },
    ],
  };
}

/** The first pending task of a Ready card, which `startCard` will start. */
export function nextTask(card: Card): Task {
  const task = card.tasks.find((t) => t.status === 'pending');
  if (!task) throw new DomainError(`Card ${card.id} has no pending task`);
  return task;
}

export function startCard(card: Card, workspace: Workspace, ctx: EventContext): Change {
  requireColumn(card, 'ready', 'start');
  const task = nextTask(card);
  const started: Task = { ...task, status: 'running', ...workspace };
  return {
    card: { ...card, column: 'running', tasks: replaceTask(card.tasks, started) },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.started',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        from: 'ready',
        to: 'running',
        firstTaskId: task.id,
      },
      taskStarted(card.id, task, workspace, ctx),
    ],
  };
}

/** pending → running, in the given workspace. */
export function taskStarted(cardId: CardId, task: Task, workspace: Workspace, ctx: EventContext): BoardEvent {
  return {
    id: ctx.nextId(),
    type: 'task.started',
    at: ctx.at,
    cardId,
    actor: SERVER,
    taskId: task.id,
    agent: task.agent,
    from: 'pending',
    to: 'running',
    ...workspace,
  };
}

/** The running task of a Running card. */
export function runningTask(card: Card): Task {
  const task = card.tasks.find((t) => t.status === 'running');
  if (!task) throw new DomainError(`Card ${card.id} has no running task`);
  return task;
}

/** Running → Needs review. */
export function reviewRequested(cardId: CardId, reason: ReviewRequestReason, ctx: EventContext): BoardEvent {
  return {
    id: ctx.nextId(),
    type: 'card.review_requested',
    at: ctx.at,
    cardId,
    actor: SERVER,
    from: 'running',
    to: 'needs_review',
    reason,
  };
}

/** A task's settled state and the event that records it. */
export interface Settled {
  readonly task: Task;
  readonly event: (cardId: CardId, ctx: EventContext) => BoardEvent;
}

/** Why a card whose task just failed stops for review. */
export function failureReason(task: Task): ReviewRequestReason {
  return task.resumed === true ? { kind: 'resume_failed', taskId: task.id } : { kind: 'task_failed', taskId: task.id };
}

export function failed(task: Task, reason: TaskFailureReason): Settled {
  return {
    task: { ...task, status: 'failed', failure: reason },
    event: (cardId, ctx) => ({
      id: ctx.nextId(),
      type: 'task.failed',
      at: ctx.at,
      cardId,
      actor: SERVER,
      taskId: task.id,
      agent: task.agent,
      from: 'running',
      to: 'failed',
      reason,
    }),
  };
}

/** The card without a proposal, once its plan edits or proposed cards were approved or dropped. */
export function withoutProposal(card: Card): Card {
  const rest: { -readonly [K in keyof Card]: Card[K] } = { ...card };
  delete rest.proposal;
  delete rest.cardsProposal;
  return rest;
}

export function requireColumn(card: Card, column: CardColumn, action: string): void {
  const where = `it is in ${card.column}, not ${column}`;
  if (card.column !== column) throw new DomainError(`Cannot ${action} card ${card.id}: ${where}`);
}

export function replaceTask(tasks: readonly Task[], next: Task): readonly Task[] {
  return tasks.map((t) => (t.id === next.id ? next : t));
}
