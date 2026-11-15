import type { BoardEvent, PlanEdit, TaskFailureReason } from '@agent-board/events';
import {
  SERVER,
  failed,
  failureReason,
  replaceTask,
  requireColumn,
  reviewRequested,
  runningTask,
  taskStarted,
  type Card,
  type Change,
  type EventContext,
  type Settled,
  type Task,
  type TaskOutcome,
  type Workspace,
} from './card.js';
import { checkpointThen } from './checkpoint.js';
import { requestFix } from './fix.js';
import { parseHandoffNote } from './handoff-note.js';
import { readPlanEdits } from './plan-edits.js';
import { resolvePlanEdits } from './plan.js';
import { askQuestions, readQuestions } from './questions.js';

/** What the chain asks of the world outside the domain when a task ends. */
export interface ChainRules {
  /** Whether an agent with this name exists, for plan edits that add tasks. */
  readonly isAgent: (name: string) => boolean;
  /** Where the next task will work. Asked only when the chain moves on to it. */
  readonly workspaceFor: (task: Task) => Workspace;
  /** For general work: whether the card's folder holds a non-empty REPORT.md. */
  readonly reportWritten: boolean;
  /**
   * For a task resolving a pull request's conflicts: whether its branch holds the base, merged and committed. False
   * fails the task; absent for every other task.
   */
  readonly baseMerged?: boolean;
  /** How long the task's current run lasted, which a task that asks questions adds to its running time. */
  readonly runMs?: number;
}

/**
 * Ends the card's running task. A task whose agent asked questions waits on the user's answers, and the card stops
 * for them. A failed task stops the card for review, unless its agent can fix the failure and
 * has not been asked to yet in this run: then the task keeps running and the server asks it to. A finished task with plan edits
 * stops it too, with the edits as a proposal, and so does a finished checkpoint. Otherwise the next pending task
 * starts, or, at the end of the chain, the card goes to Needs review.
 */
export function finishTask(card: Card, outcome: TaskOutcome, ctx: EventContext, rules: ChainRules): Change {
  requireColumn(card, 'running', 'finish a task of');
  const task = runningTask(card);
  const ending = settle(card, outcome, { ...rules, ctx });
  const settled = ending.settled;
  const tasks = replaceTask(card.tasks, settled.task);
  const events = [settled.event(card.id, ctx)];
  if (settled.task.status === 'failed') {
    const fix = settled.task.failure && requestFix(card, task, settled.task.failure, ctx);
    if (fix) return { card: { ...card, tasks: replaceTask(card.tasks, fix.task) }, events: [fix.event] };
    return stop({ ...card, tasks }, events, failureReason(settled.task), ctx);
  }
  if (settled.task.status === 'asking') {
    return stop({ ...card, tasks }, events, { kind: 'questions', taskId: task.id }, ctx);
  }
  if (ending.edits.length > 0) return propose({ card: { ...card, tasks }, events }, settled.task, ending.edits, ctx);
  const next = tasks.find((t) => t.status === 'pending');
  if (!next) return stop({ ...card, tasks }, events, { kind: 'chain_finished', lastTaskId: task.id }, ctx);
  if (task.checkpoint !== undefined)
    return stop({ ...card, tasks }, events, { kind: 'checkpoint', taskId: task.id }, ctx);
  const workspace = rules.workspaceFor(next);
  return {
    card: { ...card, tasks: replaceTask(tasks, { ...next, status: 'running', ...workspace }) },
    events: [...events, taskStarted(card.id, next, workspace, ctx)],
  };
}

interface Ending {
  readonly settled: Settled;
  readonly edits: readonly { edit: PlanEdit; reason: string }[];
}

function settle(card: Card, outcome: TaskOutcome, rules: ChainRules & { ctx: EventContext }): Ending {
  const task = runningTask(card);
  const ctx = rules.ctx;
  const fail = (reason: TaskFailureReason): Ending => ({ settled: failed(task, reason), edits: [] });
  if (outcome.kind === 'failed') return fail(outcome.reason);
  const asking = asked(task, outcome.resultText, rules.runMs);
  if (asking) return asking;
  const read = readPlanEdits(outcome.resultText);
  if (!read.ok) return fail({ kind: 'plan_edit_invalid', message: read.message });
  const note = parseHandoffNote(read.rest);
  if (!note.ok) return fail({ kind: 'handoff_note_incomplete', missing: note.missing });
  const resolved = resolvePlanEdits(card, read.edits, {
    proposer: task.id,
    isAgent: rules.isAgent,
    nextId: ctx.nextId,
  });
  if (!resolved.ok) return fail({ kind: 'plan_edit_invalid', message: resolved.message });
  const missing = missingWork(card, task, resolved.edits.length, rules);
  if (missing) return fail(missing);
  return {
    settled: {
      task: { ...task, status: 'done', handoffNote: note.note },
      event: (cardId, c) => ({
        id: c.nextId(),
        type: 'task.finished',
        at: c.at,
        cardId,
        actor: SERVER,
        taskId: task.id,
        agent: task.agent,
        from: 'running',
        to: 'done',
        handoffNote: note.note,
      }),
    },
    edits: resolved.edits.map((edit, i) => ({ edit, reason: String(read.edits[i]?.reason) })),
  };
}

/**
 * The task waiting on answers when its final message asks the user questions, or failed when the board cannot read
 * them. Nothing when it asks none: then the message ends the task as usual.
 */
function asked(task: Task, resultText: string, runMs = 0): Ending | undefined {
  const read = readQuestions(resultText);
  if (!read.ok) return { settled: failed(task, { kind: 'questions_invalid', message: read.message }), edits: [] };
  return read.questions.length > 0 ? { settled: askQuestions(task, read.questions, runMs), edits: [] } : undefined;
}

/**
 * What a task that read well still left undone: for general work, the report a chain ends with; for a task
 * resolving a pull request's conflicts, the merge. Nothing when the task is complete.
 */
function missingWork(card: Card, task: Task, edits: number, rules: ChainRules): TaskFailureReason | undefined {
  if (endsChain(card, task, edits) && card.work.kind === 'general' && !rules.reportWritten)
    return { kind: 'no_report' };
  if (task.updatesFrom !== undefined && rules.baseMerged === false) {
    return { kind: 'merge_unfinished', base: task.updatesFrom };
  }
  return undefined;
}

/** Whether finishing `task` with no plan edits ends the chain: no other task is waiting to run. */
function endsChain(card: Card, task: Task, edits: number): boolean {
  return edits === 0 && !card.tasks.some((t) => t.id !== task.id && t.status === 'pending');
}

function stop(
  card: Card,
  events: readonly BoardEvent[],
  reason: Parameters<typeof reviewRequested>[1],
  ctx: EventContext,
): Change {
  return { card: { ...card, column: 'needs_review' }, events: [...events, reviewRequested(card.id, reason, ctx)] };
}

function propose(change: Change, task: Task, edits: Ending['edits'], ctx: EventContext): Change {
  const { card, events } = change;
  const actor = { kind: 'agent', agent: task.agent, taskId: task.id } as const;
  const proposed = edits.map(({ edit, reason }) => ({ eventId: ctx.nextId(), edit, reason }));
  const proposalEvents: BoardEvent[] = proposed.map(({ eventId, edit, reason }) => ({
    id: eventId,
    type: 'chain.plan_edit_proposed',
    at: ctx.at,
    cardId: card.id,
    actor,
    edit,
    reason,
  }));
  const withProposal: Card = { ...card, proposal: { taskId: task.id, agent: task.agent, edits: proposed } };
  return stop(
    withProposal,
    [...events, ...proposalEvents],
    { kind: 'plan_edit', taskId: task.id, planEditEventIds: proposed.map((p) => p.eventId) },
    ctx,
  );
}

/**
 * The branch a task's worktree starts from: that of the last finished task before it, if any. After a fresh
 * checkpoint there is none, so the task starts from the default branch.
 */
export function baseBranch(card: Card, task: Task): string | undefined {
  const before = card.tasks.slice(
    0,
    card.tasks.findIndex((t) => t.id === task.id),
  );
  const last = before.reverse().find((t) => t.status === 'done');
  // A task resolving conflicts works on the approved branch, whatever checkpoint came before it.
  if (task.updatesFrom !== undefined) return last?.branch;
  return last && checkpointThen(card, last) === 'fresh' ? undefined : last?.branch;
}
