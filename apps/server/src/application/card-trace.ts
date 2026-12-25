import type {
  AutoEvent,
  BoardEvent,
  CardEvent,
  ChainEvent,
  LessonEvent,
  PreventionEvent,
  SendBackDraftEvent,
  SessionLineView,
  TaskEvent,
  TraceEntryView,
} from '@agent-board/events';
import { usd } from '../domain/cost.js';
import { describeAutoEvent, isAutoEvent } from './auto/auto-trace.js';
import type { Card } from '../domain/card.js';
import { describePlanEdit } from '../domain/plan.js';
import { checkLine, isCheckEvent } from './check-trace.js';
import { approvedLine, proposedCardsLine, ticketMadeBy } from './ticket-views.js';
import { movedToReady, waitsLine } from './backlog-trace.js';
import { describeFailure, describeReviewReason } from './failure-text.js';
import { describeSessionGoingOn, goesOn } from './session-trace.js';

export { describeFailure } from './failure-text.js';

/**
 * A card's trace: every event, and every session's result with its turns, time and cost, in the order
 * they happened. It shows how the chain got where it is, including retries, plan edits and reruns.
 */
export function cardTrace(
  card: Card,
  events: readonly BoardEvent[],
  lines: readonly SessionLineView[],
): TraceEntryView[] {
  const results = lines.filter((line) => line.kind === 'result').map((line) => resultEntry(card, line));
  const entries = events.map((event) => eventEntry(card, event));
  // A stable sort keeps events before the result lines stamped at the same moment.
  return [...entries, ...results].sort((a, b) => a.at.localeCompare(b.at));
}

function eventEntry(card: Card, event: BoardEvent): TraceEntryView {
  const task = 'taskId' in event ? { taskId: event.taskId, agent: agentOf(card, event.taskId) } : {};
  const attachments = 'attachments' in event ? { attachments: event.attachments } : {};
  const session = 'sessionId' in event ? { sessionId: event.sessionId } : {};
  const text = describeEvent(card, event);
  return { at: event.at, type: event.type, text, ...task, ...attachments, ...session, ...sendBack(event) };
}

/** A send-back's own comment, and whether Auto sent it, so the board can show it apart from the line. */
function sendBack(event: BoardEvent): Pick<TraceEntryView, 'comment' | 'auto'> {
  if (event.type !== 'card.rejected') return {};
  return { comment: event.comment.trim(), ...(event.auto === true ? { auto: true } : {}) };
}

function resultEntry(card: Card, line: SessionLineView): TraceEntryView {
  return {
    at: line.at,
    type: 'session.result',
    text: line.isError === true ? 'Session ended with an error' : 'Session ended',
    taskId: line.taskId,
    agent: agentOf(card, line.taskId),
    ...(line.turns === undefined ? {} : { turns: line.turns }),
    ...(line.durationMs === undefined ? {} : { durationMs: line.durationMs }),
    ...(line.costUsd === undefined ? {} : { costUsd: line.costUsd }),
  };
}

function agentOf(card: Card, taskId: string): string {
  return card.tasks.find((t) => t.id === taskId)?.agent ?? '';
}

function describeEvent(card: Card, event: BoardEvent): string {
  const text = describeAnyEvent(card, event);
  // Only a decision Auto made has the `auto` key (`ByAuto`); the card switch's own event names its value `on`.
  return 'auto' in event && event.type !== 'card.questions_answered' ? `Auto: ${text}` : text;
}

function describeAnyEvent(card: Card, event: BoardEvent): string {
  if (isAutoEvent(event)) return describeAutoEvent(event);
  if (isLessonEvent(event)) return describeLessonEvent(event);
  if (isPreventionEvent(event)) return describePreventionEvent(event);
  if (isSendBackDraftEvent(event)) return describeSendBackDraftEvent(event);
  if (isCheckpointEvent(event)) return describeCheckpointEvent(event);
  if (isOwnLineEvent(event)) return (OWN_LINES[event.type] as (e: OwnLineEvent) => string)(event);
  if (isChainEvent(event)) return describeChainEvent(card, event);
  if ('taskId' in event) return describeTaskEvent(event);
  return describeCardEvent(event);
}

/** Events with a line of their own, whatever group their type is in. */
const OWN_LINES = {
  'card.questions_answered': answered,
  'task.tool_servers_picked': toolServersPicked,
  'task.service_created': serviceCreated,
  'card.discarded': () => 'Discarded: moved to Done, nothing published; the tasks not started were cancelled',
} as const;

type OwnLineEvent = Extract<BoardEvent, { type: keyof typeof OWN_LINES }>;

function isOwnLineEvent(event: BoardEvent): event is OwnLineEvent {
  return event.type in OWN_LINES;
}

function isChainEvent(event: BoardEvent): event is ChainEvent {
  return event.type.startsWith('chain.');
}

/** What a task proposed: plan edits, one per event, or the cards approving the card makes. */
function describeChainEvent(card: Card, event: ChainEvent): string {
  if (event.type === 'chain.plan_edit_proposed') {
    return `Proposed: ${describePlanEdit(card, event.edit)}. Reason: ${event.reason}`;
  }
  return proposedCardsLine(event);
}

function answered(event: Extract<BoardEvent, { type: 'card.questions_answered' }>): string {
  return `${event.auto === true ? 'Auto answered' : 'You answered'}: ${answers(event.answers)}`;
}

/** A round's answers on one line each, numbered, after their questions. */
function answers(answered: readonly { question: string; answer: string }[]): string {
  return answered.map((a, i) => `${String(i + 1)}. ${firstLine(a.question)} ${a.answer}`).join('\n');
}

const LESSON_EVENTS: ReadonlySet<BoardEvent['type']> = new Set([
  'lesson.requested',
  'lesson.drafted',
  'lesson.draft_failed',
  'lesson.accepted',
  'lesson.discarded',
  'lesson.redraft_requested',
]);

function isLessonEvent(event: BoardEvent): event is LessonEvent {
  return LESSON_EVENTS.has(event.type);
}

function describeLessonEvent(event: LessonEvent): string {
  switch (event.type) {
    case 'lesson.requested':
      return `Asked for a lesson for ${event.agent}`;
    case 'lesson.drafted':
      return event.outcome === 'proposed'
        ? `Lesson for ${event.agent} drafted: ${event.why}`
        : `No lesson for ${event.agent}: ${event.why}`;
    case 'lesson.draft_failed':
      return `Lesson for ${event.agent} could not be drafted: ${event.message}`;
    case 'lesson.accepted':
      return `Accepted the lesson: ${event.agent}'s instructions changed`;
    case 'lesson.discarded':
      return `Set aside the lesson for ${event.agent}`;
    case 'lesson.redraft_requested':
      return `Asked to draft the lesson for ${event.agent} again`;
  }
}

function isPreventionEvent(event: BoardEvent): event is PreventionEvent {
  return event.type.startsWith('prevention.');
}

function isSendBackDraftEvent(event: BoardEvent): event is SendBackDraftEvent {
  return event.type.startsWith('send_back.');
}

/** What the server did about the comment to send a failed task back with. */
function describeSendBackDraftEvent(event: SendBackDraftEvent): string {
  switch (event.type) {
    case 'send_back.draft_requested':
      return `Asked for a send-back comment for ${describeFailure(event.failure)}`;
    case 'send_back.drafted':
      return `Suggested a send-back comment (${usd(event.costUsd)}): ${event.comment}`;
    case 'send_back.draft_failed':
      return `Could not suggest a send-back comment: ${event.message}`;
  }
}

/** What the failure analysis of one of the card's failed tasks did. */
function describePreventionEvent(event: PreventionEvent): string {
  switch (event.type) {
    case 'prevention.requested':
      return `Asked for a failure analysis of ${event.agent}'s failure: ${describeFailure(event.failure)}`;
    case 'prevention.analysed': {
      const made = event.made.map((m) => m.title).join(' · ');
      const dropped = event.dropped.length === 0 ? '' : `; dropped ${String(event.dropped.length)} idea(s)`;
      return `Failure analysis made ${String(event.made.length)} prevention card(s)${made === '' ? '' : `: ${made}`}${dropped}`;
    }
    case 'prevention.failed':
      return `Failure analysis failed: ${event.message}`;
  }
}

type CheckpointEvent = Extract<BoardEvent, { type: 'card.checkpoint_passed' | 'card.stopped_at_checkpoint' }>;

function isCheckpointEvent(event: BoardEvent): event is CheckpointEvent {
  return event.type === 'card.checkpoint_passed' || event.type === 'card.stopped_at_checkpoint';
}

/** The user's decision at a checkpoint, and where the checkpoint's work is kept. */
function describeCheckpointEvent(event: CheckpointEvent): string {
  const verb = event.type === 'card.checkpoint_passed' ? 'Passed the checkpoint' : 'Stopped at the checkpoint';
  const kept = event.recordUrl ?? event.recordBranch;
  return `${verb}: ${event.note}${kept === undefined ? '' : `. Its work is kept on ${kept}`}`;
}

/**
 * Card events described by a line of their own: what the server noticed, a change the user made, and what the user
 * did to the card's pull request once it was Done.
 */
type NoteEvent = Extract<CardEvent, { type: keyof typeof NOTES }>;

/** "Edited the title: …", "Edited the goal", or both: what the user changed, and whether the first task followed. */
function editedLine(event: Extract<CardEvent, { type: 'card.edited' }>): string {
  const title = event.changed.includes('title');
  const what = title && event.changed.includes('goal') ? 'title and goal' : title ? 'title' : 'goal';
  if (!title) return `Edited the ${what}`;
  const task = event.renamedTaskId === undefined ? '' : ', and the first task took it too';
  return `Edited the ${what}: ${event.title}${task}`;
}

/** "Edited the tasks to come: planner → builder (stop after) → reviewer; added 1, removed 1". */
function chainEditedLine(event: Extract<CardEvent, { type: 'card.chain_edited' }>): string {
  const tasks = event.tasks.map((t) => `${t.agent}${t.checkpoint === undefined ? '' : ' (stop after)'}`);
  const counts = [
    ...(event.addedTaskIds.length > 0 ? [`added ${String(event.addedTaskIds.length)}`] : []),
    ...(event.removedTaskIds.length > 0 ? [`removed ${String(event.removedTaskIds.length)}`] : []),
  ];
  return `Edited the tasks to come: ${tasks.join(' → ')}${counts.length > 0 ? `; ${counts.join(', ')}` : ''}`;
}

/** Each note event's line. */
const NOTES = {
  'card.schedule_skipped': (event: Extract<CardEvent, { type: 'card.schedule_skipped' }>) =>
    `Skipped the ${event.schedule} run due ${event.dueAt}: this card is not Done yet`,
  'card.webhook_skipped': (event: Extract<CardEvent, { type: 'card.webhook_skipped' }>) =>
    `Skipped a call to webhook ${event.webhook} at ${event.calledAt}: this card is not Done yet`,
  'card.issue_changed': (event: Extract<CardEvent, { type: 'card.issue_changed' }>) =>
    `Took the issue's new title and text: ${event.title}`,
  'card.issue_left': (event: Extract<CardEvent, { type: 'card.issue_left' }>) =>
    event.reason === 'closed' ? 'The issue was closed' : `The issue lost the agent-board label`,
  'card.issue_commented': (event: Extract<CardEvent, { type: 'card.issue_commented' }>) =>
    `Commented on the issue with the pull request: ${event.commentUrl}`,
  'card.edited': (event: Extract<CardEvent, { type: 'card.edited' }>) => editedLine(event),
  'card.chain_edited': (event: Extract<CardEvent, { type: 'card.chain_edited' }>) => chainEditedLine(event),
  'card.project_assigned': () => "Joined its repo's project",
  'card.cost_limit_raised': (event: Extract<CardEvent, { type: 'card.cost_limit_raised' }>) =>
    `Raised the card's cost limit from ${usd(event.fromUsd)} to ${usd(event.toUsd)}`,
  'card.pull_request_merged': (event: Extract<CardEvent, { type: 'card.pull_request_merged' }>) =>
    `Merged pull request ${event.pullRequestUrl} into the default branch${rulesCheckOf(event)}`,
  'card.rules_check_extended': (event: Extract<CardEvent, { type: 'card.rules_check_extended' }>) =>
    `Added merged card "${event.merged.title}" (${event.merged.cardId}) to this rule check`,
  'card.branch_updated': (event: Extract<CardEvent, { type: 'card.branch_updated' }>) =>
    `Merged ${event.base} into pull request ${event.pullRequestUrl} cleanly and pushed it`,
  'card.reopened_for_conflicts': (event: Extract<CardEvent, { type: 'card.reopened_for_conflicts' }>) =>
    `Reopened: pull request ${event.pullRequestUrl} conflicts with ${event.base}, so the ${event.agent} resolves them`,
  'card.archived': () => 'Archived: moved from the Board to the Archive page',
  'card.restored': () => 'Restored from the Archive page to the Board',
  'card.deleted': (event: Extract<CardEvent, { type: 'card.deleted' }>) => `Deleted for good${deletedFrom(event)}`,
} as const;

function isNoteEvent(event: CardEvent): event is NoteEvent {
  return event.type in NOTES;
}

function describeNoteEvent(event: NoteEvent): string {
  return (NOTES[event.type] as (e: NoteEvent) => string)(event);
}

function describeCardEvent(
  event: Exclude<CardEvent, CheckpointEvent | AutoEvent | { type: 'card.questions_answered' | 'card.discarded' }>,
): string {
  if (isNoteEvent(event)) return describeNoteEvent(event);
  switch (event.type) {
    case 'card.created':
      return created(event);
    case 'card.moved_to_ready':
      return movedToReady(event);
    case 'card.started':
      return 'Started';
    case 'card.review_requested':
      return `Stopped for review: ${describeReviewReason(event.reason)}`;
    case 'card.approved':
      return approvedLine(event);
    case 'card.chain_continued':
      return `Approved ${String(event.appliedPlanEditEventIds.length)} plan edit(s); the chain continues`;
    case 'card.rejected':
      return `Rejected: ${event.comment.trim()}`;
  }
}

function created(event: Extract<BoardEvent, { type: 'card.created' }>): string {
  const from = event.template === undefined ? '' : `template ${event.template}: `;
  return `Created${madeBy(event)} with ${from}${event.tasks.map((t) => t.agent).join(' → ')}${waitsLine(event)}`;
}

/** Where the merge went for a rule check: its card, or why none. */
function rulesCheckOf(event: Extract<CardEvent, { type: 'card.pull_request_merged' }>): string {
  const outcome = event.rulesCheck;
  if (outcome === undefined) return '';
  return 'cardId' in outcome ? `; rule check card ${outcome.cardId}` : `; no rule check card: ${outcome.skipped}`;
}

/** Who made the card, when the server did. */
function madeBy(event: Extract<BoardEvent, { type: 'card.created' }>): string {
  if (event.scheduledRun) return ` by schedule ${event.scheduledRun.schedule}`;
  if (event.issue)
    return event.issue.key === undefined
      ? ` from issue #${String(event.issue.number)}`
      : ` from Jira issue ${event.issue.key}`;
  if (event.webhookCall) return ` by webhook ${event.webhookCall.webhook}`;
  if (event.prevention) return ` by a failure analysis of card ${event.prevention.cardId} (${event.prevention.key})`;
  if (event.ticket) return ticketMadeBy({ ...event, ticket: event.ticket });
  if (event.rulesCheck) return ` by a merge of card ${event.rulesCheck.merged.map((m) => m.cardId).join(', ')}`;
  return '';
}

/** Task events whose text says it all. */
const PLAIN_TASK = {
  'task.interrupted': 'Interrupted by a server restart',
  'task.paused': 'Paused by you',
  'task.resume_requested': 'Asked to resume',
  'task.held': 'Waits for a slot, or for plan usage to drop',
  'task.bumped': 'Paused to give its slot to a conflict task from To merge; resumes first',
  'task.killed': 'Stopped by you',
  'task.requeued': 'Will run again after the rework',
  'task.cancelled': 'Cancelled by an approved plan edit',
} as const;

function describeTaskEvent(
  event: Exclude<TaskEvent, CheckpointEvent | { type: 'task.tool_servers_picked' | 'task.service_created' }>,
): string {
  if (event.type === 'task.started')
    return event.branch === undefined ? 'Started in the card’s folder' : `Started on ${event.branch}`;
  if (event.type === 'task.finished') return `Finished: ${firstLine(event.handoffNote.done)}`;
  if (event.type === 'task.failed') return `Failed: ${describeFailure(event.reason)}`;
  if (event.type === 'task.fix_requested') return `Asked to fix its final message: ${describeFailure(event.reason)}`;
  if (event.type === 'task.cancelled') return cancelledLine(event);
  if (event.type === 'task.asked') return `Asked you: ${event.questions.map((q) => firstLine(q.text)).join(' · ')}`;
  if (isCheckEvent(event)) return checkLine(event);
  if (goesOn(event)) return describeSessionGoingOn(event);
  return PLAIN_TASK[event.type];
}

/** Why a task was cancelled: an approved plan edit, Stop here at a checkpoint, or Discard. */
function cancelledLine(event: Extract<TaskEvent, { type: 'task.cancelled' }>): string {
  if (event.stopEventId !== undefined) return 'Cancelled: the card stopped at the checkpoint';
  return event.discardEventId === undefined ? PLAIN_TASK[event.type] : 'Cancelled: the card was discarded';
}

/** Which tool servers a session got, and which it skipped with why: "Tool servers: playwright; skipped db: …". */
function toolServersPicked(event: Extract<TaskEvent, { type: 'task.tool_servers_picked' }>): string {
  const got = event.got.length === 0 ? 'none' : event.got.join(', ');
  const skipped = event.skipped.map((s) => `; skipped ${s.name}: ${s.reason}`).join('');
  return `Tool servers: ${got}${skipped}`;
}

/** What the server made afresh for the task on a service: "Service mysql: task_ab12… on 127.0.0.1:3306, made afresh". */
function serviceCreated(event: Extract<TaskEvent, { type: 'task.service_created' }>): string {
  return `Service ${event.service}: ${event.name} on ${event.host}:${String(event.port)}, made afresh for this run`;
}

/** The first line of a handoff note's part, without its list marker; the whole part is on the task. */
function firstLine(text: string): string {
  const line = text.split('\n').find((l) => l.trim() !== '') ?? '';
  return line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim();
}

/** Where a card was deleted from, when it was not the Board's Done list. */
function deletedFrom(event: Extract<CardEvent, { type: 'card.deleted' }>): string {
  if (event.wasArchived) return ' from the Archive page';
  return event.fromColumn === 'backlog' ? ' from Backlog' : '';
}
