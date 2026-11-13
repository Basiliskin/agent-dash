import type {
  AgentName,
  BoardEvent,
  CardColumn,
  CardId,
  HandoffNote,
  IsoTimestamp,
  ReviewRequestReason,
  TaskFailureReason,
  TaskId,
  TaskStatus,
} from '@agent-board/events';
import { parseHandoffNote } from './handoff-note.js';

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
  /** True once the task was resumed after an interruption. It gets only one resume. */
  readonly resumed?: boolean;
}

export interface Card {
  readonly id: CardId;
  readonly title: string;
  readonly goal: string;
  readonly repoPath: string;
  readonly column: CardColumn;
  readonly tasks: readonly Task[];
  /** The draft pull request opened when the card was approved. */
  readonly pullRequestUrl?: string;
  /** When the card was moved to Ready: cards waiting there start in this order. */
  readonly readyAt?: IsoTimestamp;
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
}

/** A rule of the task model was broken, such as starting a card that is not Ready. */
export class DomainError extends Error {
  override readonly name = 'DomainError';
}

/** How a task's session ended, as far as the domain cares. */
export type TaskOutcome = { kind: 'succeeded'; resultText: string } | { kind: 'failed'; reason: TaskFailureReason };

export interface Workspace {
  readonly sessionId: string;
  readonly worktreePath: string;
  readonly branch: string;
}

export const SERVER = { kind: 'server' } as const;
export const USER = { kind: 'user' } as const;

export function createCard(
  input: { title: string; goal: string; repoPath: string; agent: AgentName },
  ctx: EventContext,
): Change {
  const card: Card = {
    id: ctx.nextId(),
    title: input.title,
    goal: input.goal,
    repoPath: input.repoPath,
    column: 'backlog',
    tasks: [{ id: ctx.nextId(), agent: input.agent, title: input.title, status: 'pending' }],
  };
  const tasks = card.tasks.map((t) => ({ taskId: t.id, agent: t.agent, title: t.title }));
  const event: BoardEvent = {
    id: ctx.nextId(),
    type: 'card.created',
    at: ctx.at,
    cardId: card.id,
    actor: USER,
    title: card.title,
    goal: card.goal,
    repoPath: card.repoPath,
    tasks,
  };
  return { card, events: [event] };
}

export function moveCardToReady(card: Card, ctx: EventContext): Change {
  requireColumn(card, 'backlog', 'move to Ready');
  return {
    card: { ...card, column: 'ready', readyAt: ctx.at },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.moved_to_ready',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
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
      {
        id: ctx.nextId(),
        type: 'task.started',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        taskId: task.id,
        agent: task.agent,
        from: 'pending',
        to: 'running',
        ...workspace,
      },
    ],
  };
}

/** Ends the card's running task and sends the card to Needs review. */
export function finishTask(card: Card, outcome: TaskOutcome, ctx: EventContext): Change {
  requireColumn(card, 'running', 'finish a task of');
  const task = runningTask(card);
  const settled = settleTask(task, outcome);
  const taskEvent = settled.event(card.id, ctx);
  return {
    card: { ...card, column: 'needs_review', tasks: replaceTask(card.tasks, settled.task) },
    events: [taskEvent, reviewRequested(card.id, reviewReason(settled.task), ctx)],
  };
}

/** The running task of a Running card. */
export function runningTask(card: Card): Task {
  const task = card.tasks.find((t) => t.status === 'running');
  if (!task) throw new DomainError(`Card ${card.id} has no running task`);
  return task;
}

function reviewReason(task: Task): ReviewRequestReason {
  if (task.status === 'done') return { kind: 'chain_finished', lastTaskId: task.id };
  return task.resumed === true ? { kind: 'resume_failed', taskId: task.id } : { kind: 'task_failed', taskId: task.id };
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

interface Settled {
  readonly task: Task;
  readonly event: (cardId: CardId, ctx: EventContext) => BoardEvent;
}

function settleTask(task: Task, outcome: TaskOutcome): Settled {
  if (outcome.kind === 'failed') return failed(task, outcome.reason);
  const parsed = parseHandoffNote(outcome.resultText);
  if (!parsed.ok) return failed(task, { kind: 'handoff_note_incomplete', missing: parsed.missing });
  const done: Task = { ...task, status: 'done', handoffNote: parsed.note };
  return {
    task: done,
    event: (cardId, ctx) => ({
      id: ctx.nextId(),
      type: 'task.finished',
      at: ctx.at,
      cardId,
      actor: SERVER,
      taskId: task.id,
      agent: task.agent,
      from: 'running',
      to: 'done',
      handoffNote: parsed.note,
    }),
  };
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

export function requireColumn(card: Card, column: CardColumn, action: string): void {
  if (card.column !== column) {
    throw new DomainError(`Cannot ${action} card ${card.id}: it is in ${card.column}, not ${column}`);
  }
}

export function replaceTask(tasks: readonly Task[], next: Task): readonly Task[] {
  return tasks.map((t) => (t.id === next.id ? next : t));
}
