import type {
  BoardEvent,
  CheckpointThen,
  HandoffNote,
  PlanEdit,
  ProposedCard,
  TaskFailureReason,
} from '@agent-board/events';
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
import { checkRan, withCheckFinding, type CheckRun } from './project-check.js';
import { requestFix } from './fix.js';
import { parseHandoffNote } from './handoff-note.js';
import { readPlanEdits } from './plan-edits.js';
import { CHECK_AGAIN_REASON, checksAgain, resolvePlanEdits } from './plan.js';
import { askQuestions, readQuestions } from './questions.js';
import { findingsStop } from './review-steps.js';
import { maxCards, proposeCards, readCards, type CardsKind } from './ticket-cards.js';

/** What the chain asks of the world outside the domain when a task ends. */
export interface ChainRules {
  /** Whether an agent with this name exists, for plan edits that add tasks. */
  readonly isAgent: (name: string) => boolean;
  /** The checkpoint a task a plan edit adds for this agent gets; none for every agent when absent. */
  readonly checkpointOf?: (agent: string) => CheckpointThen | undefined;
  /** Whether a chain template with this name exists, for the cards a task proposes; none does when absent. */
  readonly isTemplate?: (name: string) => boolean;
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
  /**
   * Whether the agent can change files. Plan edits that add work behind the chain's checks get those checks again;
   * no checks are added when absent.
   */
  readonly changesFiles?: (agent: string) => boolean;
  /** What the agent's proposed cards are: findings, which are fewer and wait in Backlog, or tickets when absent. */
  readonly cardsKind?: (agent: string) => CardsKind;
  /**
   * What the project's check did, run by the server after the session ended because the task would finish. A failed
   * check is a blocking finding in the task's note; absent when no check ran.
   */
  readonly check?: CheckRun;
}

/**
 * Ends the card's running task. A task whose agent asked questions waits on the user's answers, and the card stops
 * for them. A failed task stops the card for review, unless its agent can fix the failure and
 * has not been asked to yet in this run: then the task keeps running and the server asks it to. A finished task with plan edits
 * stops it too, with the edits as a proposal, and so does a task whose note has blocking findings, a strict review
 * step's task whose note has notes for the user, and a finished
 * checkpoint. A project check that failed is a blocking finding too, and sets the task's plan edits and cards aside.
 * A last task that proposed cards ends
 * the chain with them waiting on the card. Otherwise the next pending task
 * starts, or, at the end of the chain, the card goes to Needs review.
 */
export function finishTask(card: Card, outcome: TaskOutcome, ctx: EventContext, rules: ChainRules): Change {
  requireColumn(card, 'running', 'finish a task of');
  const task = runningTask(card);
  const ending = settle(card, outcome, { ...rules, ctx });
  const settled = ending.settled;
  const tasks = replaceTask(card.tasks, settled.task);
  const events = [...checkEvents(card.id, settled, rules.check, ctx), settled.event(card.id, ctx)];
  if (settled.task.status === 'failed') {
    const fix = settled.task.failure && requestFix(card, task, settled.task.failure, ctx);
    if (fix) return { card: { ...card, tasks: replaceTask(card.tasks, fix.task) }, events: [fix.event] };
    return stop({ ...card, tasks }, events, failureReason(settled.task), ctx);
  }
  if (settled.task.status === 'asking') {
    return stop({ ...card, tasks }, events, { kind: 'questions', taskId: task.id }, ctx);
  }
  if (ending.edits.length > 0) return propose({ card: { ...card, tasks }, events }, settled.task, ending.edits, ctx);
  const found = findingsStop(card, settled.task);
  if (found) return stop({ ...card, tasks }, events, found, ctx);
  const next = tasks.find((t) => t.status === 'pending');
  if (!next) return endChain({ card: { ...card, tasks }, events }, task, ending.cards, { ctx, rules });
  if (task.checkpoint !== undefined)
    return stop({ ...card, tasks }, events, { kind: 'checkpoint', taskId: task.id }, ctx);
  const workspace = rules.workspaceFor(next);
  return {
    card: { ...card, tasks: replaceTask(tasks, { ...next, status: 'running', ...workspace }) },
    events: [...events, taskStarted(card.id, next, workspace, ctx)],
  };
}

/** What the project's check did, recorded before the task finishes; nothing when none ran or the task did not finish. */
function checkEvents(
  cardId: Card['id'],
  settled: Settled,
  check: CheckRun | undefined,
  ctx: EventContext,
): BoardEvent[] {
  return check !== undefined && settled.task.status === 'done' ? [checkRan(cardId, settled.task, check, ctx)] : [];
}

interface Ending {
  readonly settled: Settled;
  readonly edits: readonly { edit: PlanEdit; reason: string; byBoard?: true }[];
  /** The cards a last task proposed; none for every other task. */
  readonly cards: readonly ProposedCard[];
}

function settle(card: Card, outcome: TaskOutcome, rules: ChainRules & { ctx: EventContext }): Ending {
  const task = runningTask(card);
  const ctx = rules.ctx;
  const fail = (reason: TaskFailureReason): Ending => ({ settled: failed(task, reason), edits: [], cards: [] });
  if (outcome.kind === 'failed') return fail(outcome.reason);
  const asking = asked(task, outcome.resultText, rules.runMs);
  if (asking) return asking;
  const proposed = proposedCards(outcome.resultText, task, rules);
  if (!proposed.ok) return fail({ kind: 'cards_invalid', message: proposed.message });
  const read = readPlanEdits(proposed.rest);
  if (!read.ok) return fail({ kind: 'plan_edit_invalid', message: read.message });
  const misplaced = misplacedCards(card, task, proposed.cards.length, read.edits.length);
  if (misplaced) return fail({ kind: 'cards_invalid', message: misplaced });
  const note = readNote(read.rest, proposed.cards.length, read.edits.length);
  if (!note.ok) return fail(note.reason);
  const resolved = resolvePlanEdits(card, read.edits, {
    proposer: task.id,
    isAgent: rules.isAgent,
    checkpointOf: rules.checkpointOf,
    nextId: ctx.nextId,
  });
  if (!resolved.ok) return fail({ kind: 'plan_edit_invalid', message: resolved.message });
  const missing = missingWork(card, task, resolved.edits.length, rules);
  if (missing) return fail(missing);
  const edits = [
    ...resolved.edits.map((edit, i) => ({ edit, reason: String(read.edits[i]?.reason) })),
    ...againChecks(card, resolved.edits, rules),
  ];
  return checked(finished(task, note.note, edits, proposed.cards), rules.check);
}

/** The task done with its note, the plan edits it proposed and the cards it proposed. */
function finished(task: Task, handoffNote: HandoffNote, edits: Ending['edits'], cards: Ending['cards']): Ending {
  return {
    settled: {
      task: { ...task, status: 'done', handoffNote },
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
        handoffNote,
      }),
    },
    edits,
    cards,
  };
}

/**
 * The done task after the project's check: a failed check is a blocking finding in its note, and goes alone as
 * blocking findings do, so its plan edits and cards are set aside until the work is fixed.
 */
function checked(ending: Ending, check: CheckRun | undefined): Ending {
  const { task } = ending.settled;
  if (check === undefined || check.passed || task.handoffNote === undefined) return ending;
  return finished(task, withCheckFinding(task.handoffNote, check), [], []);
}

/** The chain's checks, added again by the board when the agent's edits put new work behind them. */
function againChecks(
  card: Card,
  edits: readonly PlanEdit[],
  rules: ChainRules & { ctx: EventContext },
): Ending['edits'] {
  if (!rules.changesFiles) return [];
  const checks = checksAgain(card, edits, {
    changesFiles: rules.changesFiles,
    checkpointOf: rules.checkpointOf,
    nextId: rules.ctx.nextId,
  });
  return checks.map((edit) => ({ edit, reason: CHECK_AGAIN_REASON, byBoard: true }));
}

/** The cards the task's final message proposes, as many as its agent's kind of cards allows. */
function proposedCards(text: string, task: Task, rules: ChainRules): ReturnType<typeof readCards> {
  const kind = rules.cardsKind?.(task.agent) ?? 'tickets';
  return readCards(text, rules.isTemplate ?? (() => false), maxCards(kind));
}

/**
 * The task's handoff note, or why it fails. Blocking findings send the work back, so a task with any may not also
 * propose cards or plan edits: it would be unclear which comes first.
 */
function readNote(
  text: string,
  cards: number,
  edits: number,
): { ok: true; note: HandoffNote } | { ok: false; reason: TaskFailureReason } {
  const note = parseHandoffNote(text);
  if (!note.ok) return { ok: false, reason: { kind: 'handoff_note_incomplete', missing: note.missing } };
  if (note.note.blocking === undefined || cards + edits === 0) return note;
  const message = `Blocking findings go alone: leave the ${cards > 0 ? 'cards' : 'plan edits'} out until the findings are fixed`;
  return { ok: false, reason: { kind: cards > 0 ? 'cards_invalid' : 'plan_edit_invalid', message } };
}

/** Why a task may not propose its cards: only the chain's last task may, and not with plan edits. */
function misplacedCards(card: Card, task: Task, cards: number, edits: number): string | undefined {
  if (cards === 0) return undefined;
  if (edits > 0) return 'Cards and plan edits cannot go in one message; propose the cards from the last task';
  return endsChain(card, task, 0) ? undefined : 'Only the last task of the chain can propose cards';
}

/**
 * The task waiting on answers when its final message asks the user questions, or failed when the board cannot read
 * them. Nothing when it asks none: then the message ends the task as usual.
 */
function asked(task: Task, resultText: string, runMs = 0): Ending | undefined {
  const read = readQuestions(resultText);
  if (!read.ok) {
    return { settled: failed(task, { kind: 'questions_invalid', message: read.message }), edits: [], cards: [] };
  }
  if (read.questions.length === 0) return undefined;
  return { settled: askQuestions(task, read.questions, runMs), edits: [], cards: [] };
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

/** The chain's last task finished: the card stops for review, with any cards the task proposed waiting on it. */
function endChain(
  change: Change,
  task: Task,
  cards: Ending['cards'],
  { ctx, rules }: { ctx: EventContext; rules: ChainRules },
): Change {
  const kind = rules.cardsKind?.(task.agent) ?? 'tickets';
  const proposed = cards.length > 0 ? proposeCards(change.card, task, { cards, kind }, ctx) : undefined;
  const events = [...change.events, ...(proposed?.events ?? [])];
  return stop(proposed?.card ?? change.card, events, { kind: 'chain_finished', lastTaskId: task.id }, ctx);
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
  const proposed = edits.map(({ edit, reason, byBoard }) => ({ eventId: ctx.nextId(), edit, reason, byBoard }));
  const proposalEvents: BoardEvent[] = proposed.map(({ eventId, edit, reason, byBoard }) => ({
    id: eventId,
    type: 'chain.plan_edit_proposed',
    at: ctx.at,
    cardId: card.id,
    actor,
    edit,
    reason,
    ...(byBoard ? { byBoard } : {}),
  }));
  const kept = proposed.map(({ eventId, edit, reason }) => ({ eventId, edit, reason }));
  const withProposal: Card = { ...card, proposal: { taskId: task.id, agent: task.agent, edits: kept } };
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
