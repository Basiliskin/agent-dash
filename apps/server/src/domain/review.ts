import type { CardId, FreshSessionReason, TaskStatus } from '@agent-board/events';
import type { BoardEvent } from '@agent-board/events';
import {
  DomainError,
  USER,
  replaceTask,
  requireColumn,
  taskStarted,
  withoutProposal,
  type Card,
  type Change,
  type EventContext,
  type Lesson,
  type Task,
  type Workspace,
} from './card.js';
import { atCheckpoint, wallIndex } from './checkpoint.js';
import { applyProposal, proposedChain } from './plan.js';
import { findingsStop, reviewMarks } from './review-steps.js';

/** A task that ran, with the workspace it ran in. */
export type WorkedTask = Task & { readonly sessionId: string; readonly worktreePath: string };

/** Whether a task of the card waits on the user's answers to its questions. */
export function waitsOnAnswers(card: Card): boolean {
  return card.tasks.some((t) => t.status === 'asking');
}

/** The task the user is reviewing: the last one that ran. None while a task waits on answers to its questions. */
export function reviewedTask(card: Card): WorkedTask {
  if (waitsOnAnswers(card)) throw new DomainError(`Card ${card.id} waits on your answers to its agent's questions`);
  const task = [...card.tasks].reverse().find((t) => t.status === 'done' || t.status === 'failed');
  if (!task) throw new DomainError(`Card ${card.id} has no finished task to review`);
  return workedTask(task);
}

/** The task with its workspace, which every task has from the moment it starts. */
export function workedTask(task: Task): WorkedTask {
  if (!task.sessionId || !task.worktreePath) throw new DomainError(`Task ${task.id} has no workspace`);
  return { ...task, sessionId: task.sessionId, worktreePath: task.worktreePath };
}

/** The branch a repo task worked on, which approval publishes. */
export function branchOf(task: Task): string {
  if (task.branch === undefined) throw new DomainError(`Task ${task.id} has no branch`);
  return task.branch;
}

/** The task whose branch approval publishes. Only finished work can be approved; failed work is rejected. */
export function taskToApprove(card: Card): WorkedTask {
  requireColumn(card, 'needs_review', 'approve');
  const task = reviewedTask(card);
  if (task.status !== 'done') throw new DomainError(`Cannot approve card ${card.id}: its last task failed`);
  return task;
}

/**
 * The task approving the card starts, when the card holds plan edits that leave a task to run, or stopped on blocking
 * findings with tasks left: the user approves the work anyway. Otherwise approving publishes the work and the card
 * is done.
 */
export function taskToContinueWith(card: Card): Task | undefined {
  requireColumn(card, 'needs_review', 'approve');
  if (card.proposal) return proposedChain(card).find((t) => t.status === 'pending');
  return findingsStopTask(card) ? card.tasks.find((t) => t.status === 'pending') : undefined;
}

/**
 * The task whose findings the card waits on: the last task that ran finished with blocking findings in its note, or
 * with notes at Strict. None while a task waits on answers.
 */
export function findingsStopTask(card: Card): Task | undefined {
  if (card.column !== 'needs_review' || waitsOnAnswers(card)) return undefined;
  const last = [...card.tasks].reverse().find((t) => t.status === 'done' || t.status === 'failed');
  return last?.status === 'done' && findingsStop(card, last) !== undefined ? last : undefined;
}

/**
 * Needs review → Running: applies the proposed plan edits, if any, and starts the next task in `workspace`.
 */
export function continueChain(card: Card, workspace: Workspace, ctx: EventContext): Change {
  const next = taskToContinueWith(card);
  if (!next) throw new DomainError(`Approving card ${card.id} does not continue its chain`);
  const proposal = card.proposal ?? { edits: [] };
  const applied = card.proposal ? applyProposal(card, ctx) : { tasks: card.tasks, events: [] };
  const tasks = replaceTask(applied.tasks, { ...next, status: 'running', ...workspace });
  const rest = withoutProposal(card);
  return {
    card: { ...rest, column: 'running', tasks },
    events: [
      ...applied.events,
      {
        id: ctx.nextId(),
        type: 'card.chain_continued',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        from: 'needs_review',
        to: 'running',
        appliedPlanEditEventIds: proposal.edits.map((e) => e.eventId),
        nextTaskId: next.id,
      },
      taskStarted(card.id, next, workspace, ctx),
    ],
  };
}

/**
 * Needs review → Done. `pullRequestUrl` is the draft pull request the server opened, if any, and `madeCards` the
 * ticket cards made from the cards the last task proposed. Plan edits that leave nothing to run, such as cancelling
 * the last pending task, apply first.
 */
export function approveCard(
  card: Card,
  published: { pullRequestUrl?: string },
  ctx: EventContext,
  madeCards: readonly CardId[] = [],
): Change {
  taskToApprove(card);
  if (atCheckpoint(card)) throw new DomainError(`Card ${card.id} waits at a checkpoint: pass it or stop there`);
  if (taskToContinueWith(card)) throw new DomainError(`Approving card ${card.id} continues its chain`);
  const applied = card.proposal ? applyProposal(card, ctx) : { tasks: card.tasks, events: [] };
  const url = published.pullRequestUrl === undefined ? {} : { pullRequestUrl: published.pullRequestUrl };
  const rest = withoutProposal(card);
  return {
    card: { ...rest, tasks: applied.tasks, column: 'done', ...url },
    events: [
      ...applied.events,
      {
        id: ctx.nextId(),
        type: 'card.approved',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        from: 'needs_review',
        to: 'done',
        ...url,
        ...(madeCards.length === 0 ? {} : { madeCards: [...madeCards] }),
      },
    ],
  };
}

/** A fresh session a send-back starts its task in, and why. */
export interface FreshSession {
  readonly sessionId: string;
  readonly reason: FreshSessionReason;
}

/**
 * Needs review → Running. The comment goes to one task, which continues its own session with it (see
 * `inFreshSession` for a new one): the task that proposed plan edits (they are dropped), a task that failed, or
 * else the last task whose agent can change files. Tasks after it that already ran go back to pending and run again
 * once it finishes.
 */
export function rejectCard(
  card: Card,
  comment: string,
  ctx: EventContext,
  canChangeFiles: (agent: string) => boolean,
): Change {
  requireColumn(card, 'needs_review', 'reject');
  if (comment.trim() === '') throw new DomainError('A rejection needs a comment for the agent');
  const task = rejectionTarget(card, canChangeFiles);
  const from = task.status as Extract<TaskStatus, 'done' | 'failed'>;
  const base = { at: ctx.at, cardId: card.id, actor: USER, comment } as const;
  const rejectionEventId = ctx.nextId();
  const later = card.tasks.slice(card.tasks.findIndex((t) => t.id === task.id) + 1);
  const rerun = later.filter((t) => t.status === 'done' || t.status === 'failed');
  const tasks = [reopened(task), ...rerun.map(requeuedTask)];
  const rest = withoutProposal(card);
  return {
    card: { ...rest, column: 'running', tasks: tasks.reduce(replaceTask, card.tasks) },
    events: [
      {
        ...base,
        id: rejectionEventId,
        type: 'card.rejected',
        from: 'needs_review',
        to: 'running',
        returnedToTaskId: task.id,
      },
      {
        ...base,
        id: ctx.nextId(),
        type: 'task.reopened',
        taskId: task.id,
        agent: task.agent,
        from,
        to: 'running',
        sessionId: task.sessionId,
      },
      ...rerun.map((t) => requeued(card, t, rejectionEventId, ctx)),
    ],
  };
}

/**
 * The rejection with its reopened task in a fresh session in the same workspace: the task takes the new session, and
 * its `task.reopened` event names it, why, and the session it left.
 */
export function inFreshSession(rejection: Change, fresh: FreshSession): Change {
  const reopening = rejection.events.find((e) => e.type === 'task.reopened');
  if (reopening?.type !== 'task.reopened') throw new DomainError('Only a rejection can start a fresh session');
  const task = rejection.card.tasks.find((t) => t.id === reopening.taskId);
  if (!task) throw new DomainError(`Task ${reopening.taskId} is not on card ${rejection.card.id}`);
  const event = {
    ...reopening,
    sessionId: fresh.sessionId,
    fresh: fresh.reason,
    previousSessionId: reopening.sessionId,
  };
  return {
    ...rejection,
    card: { ...rejection.card, tasks: replaceTask(rejection.card.tasks, { ...task, sessionId: fresh.sessionId }) },
    events: rejection.events.map((e) => (e === reopening ? event : e)),
  };
}

/** The task back at work on the rejection, in its own workspace, without its old note or failure. */
function reopened(task: WorkedTask): Task {
  const { sessionId, worktreePath, branch } = task;
  return { ...planned(task), status: 'running', sessionId, worktreePath, ...(branch === undefined ? {} : { branch }) };
}

/**
 * A task after the reopened one, waiting to run again from the start. It keeps its branch, since that branch still
 * holds its earlier run and the task runs on it again, so a chain edit can tell it has run before.
 */
function requeuedTask(task: Task): Task {
  return { ...planned(task), status: 'pending', ...(task.branch === undefined ? {} : { branch: task.branch }) };
}

/** What a task was planned as, before it ran: kept when it runs again. */
function planned(task: Task): Omit<Task, 'status'> {
  const { id, agent, title, checkpoint } = task;
  return { id, agent, title, ...(checkpoint === undefined ? {} : { checkpoint }), ...reviewMarks(task) };
}

/** The task a rejection's comment goes to: at a checkpoint, the checkpoint's task. */
export function rejectionTarget(card: Card, canChangeFiles: (agent: string) => boolean): WorkedTask {
  const last = reviewedTask(card);
  const proposer = card.tasks.find((t) => t.id === card.proposal?.taskId);
  if (proposer) return workedTask(proposer);
  if (last.status === 'failed' || atCheckpoint(card)) return last;
  // In general work every task may write in the card's folder, so the last task takes the rejection.
  const writes = (agent: string): boolean => card.work.kind === 'general' || canChangeFiles(agent);
  // A passed checkpoint is a wall: the comment goes to a task after it.
  const after = card.tasks.slice(wallIndex(card) + 1);
  const editor = [...after].reverse().find((t) => t.status === 'done' && writes(t.agent));
  const target = editor ?? taskBeforeFinder(card, after);
  return target ? workedTask(target) : last;
}

/**
 * Before any work ran, findings are about what the tasks before their finder wrote, such as the planner's plan the
 * product reviewer checked: they go to the task that ran just before it. None when nothing ran before it.
 */
export function taskBeforeFinder(
  card: Card,
  after: readonly Task[] = card.tasks.slice(wallIndex(card) + 1),
): Task | undefined {
  const finder = findingsStopTask(card);
  if (!finder) return undefined;
  return after
    .slice(
      0,
      after.findIndex((t) => t.id === finder.id),
    )
    .reverse()
    .find((t) => t.status === 'done');
}

/** While the card waits for review: the agent a rejection would go back to. */
export function rejectsTo(card: Card, canChangeFiles: (agent: string) => boolean): string | undefined {
  return card.column === 'needs_review' && !waitsOnAnswers(card)
    ? rejectionTarget(card, canChangeFiles).agent
    : undefined;
}

/** Adds a lesson for the agent of `task`, the task the rejection reopened, to the rejection's change. */
export function withLessonRequest(rejection: Change, task: Task, comment: string, ctx: EventContext): Change {
  const lesson: Lesson = {
    id: ctx.nextId(),
    cardId: rejection.card.id,
    taskId: task.id,
    agent: task.agent,
    comment: comment.trim(),
    status: 'drafting',
    requestedAt: ctx.at,
    ...(task.handoffNote === undefined ? {} : { handoffNote: task.handoffNote }),
  };
  const { id: lessonId, cardId, taskId, agent } = lesson;
  return {
    ...rejection,
    events: [
      ...rejection.events,
      {
        id: ctx.nextId(),
        type: 'lesson.requested',
        at: ctx.at,
        actor: USER,
        cardId,
        lessonId,
        taskId,
        agent,
        comment: lesson.comment,
      },
    ],
    lessons: [...(rejection.lessons ?? []), lesson],
  };
}

function requeued(card: Card, task: Task, rejectionEventId: string, ctx: EventContext): BoardEvent {
  return {
    id: ctx.nextId(),
    type: 'task.requeued',
    at: ctx.at,
    cardId: card.id,
    actor: USER,
    taskId: task.id,
    agent: task.agent,
    from: task.status as Extract<TaskStatus, 'done' | 'failed'>,
    to: 'pending',
    rejectionEventId,
  };
}

/** GitHub refuses a pull request description over 65,536 characters; this leaves room to spare. */
export const PULL_REQUEST_BODY_LIMIT = 60_000;

const CUT_MARK = '\n\n_…cut to fit GitHub’s limit. The full text is on the card._';

/**
 * The draft pull request's title and description: the card's goal and each finished task's handoff note.
 * When that is longer than `limit`, the oldest notes are left out first; the goal and the last note always stay,
 * and are themselves cut if they alone are too long.
 */
export function pullRequestText(card: Card, limit = PULL_REQUEST_BODY_LIMIT): { title: string; body: string } {
  taskToApprove(card);
  const notes = card.tasks.flatMap((t) => (t.status === 'done' && t.handoffNote ? [{ t, note: t.handoffNote }] : []));
  const sections = notes.map(({ t, note }) => {
    const heading = notes.length > 1 ? [`# ${t.agent}: ${t.title}`] : [];
    return [
      ...heading,
      '## Done',
      note.done,
      '## Found',
      note.found,
      '## Left',
      note.left,
      '## Risks',
      note.risks,
    ].join('\n\n');
  });
  const goal = ['## Goal', card.goal.trim()].join('\n\n');
  return { title: card.title, body: fitBody(goal, sections, limit) };
}

function fitBody(goal: string, sections: string[], limit: number): string {
  for (let dropped = 0; dropped < sections.length; dropped++) {
    const left =
      dropped > 0
        ? [`_${String(dropped)} earlier handoff note(s) left out to fit GitHub’s limit. They are on the card._`]
        : [];
    const body = [goal, ...left, ...sections.slice(dropped)].join('\n\n');
    if (body.length <= limit) return body;
  }
  const body = [goal, ...sections.slice(-1)].join('\n\n');
  return body.length <= limit ? body : body.slice(0, limit - CUT_MARK.length) + CUT_MARK;
}
