import type { AutoSettingSaved, BoardEvent, EventId, ReviewRequestReason, TaskId } from '@agent-board/events';
import { SERVER, USER, type Card, type Change, type EventContext, type Task } from './card.js';
import { atCheckpoint } from './checkpoint.js';
import { DomainError } from './domain-error.js';

/** How many times Auto sends one failed task back before it leaves the task to the user. */
export const AUTO_SEND_BACKS = 2;

/** How long Auto's reply waits, with Undo, before the server sends it. */
export const AUTO_WAIT_MS = 5000;

/** What Auto sends: the same command the user's own button would. */
export type AutoReply =
  | { readonly kind: 'answer'; readonly answers: readonly string[] }
  | { readonly kind: 'approve' }
  | { readonly kind: 'send_back'; readonly comment: string }
  | { readonly kind: 'update_from_main' }
  | { readonly kind: 'merge' };

/**
 * What Auto does at the card's stop: send a reply, wait for something it needs (the send-back draft), or leave the
 * stop to the user and say why. `stop` is the id of the event that made the card stop.
 */
export type AutoDecision =
  | { readonly kind: 'reply'; readonly stop: EventId; readonly reply: AutoReply; readonly words: string }
  | { readonly kind: 'wait'; readonly stop: EventId; readonly why: string }
  | { readonly kind: 'hold'; readonly stop: EventId; readonly why: string }
  | { readonly kind: 'merge_waits'; readonly why: string }
  | { readonly kind: 'none' };

/** What a pull request's checks on GitHub add up to: all passed (or there are none), one still running, or one failed. */
export type ChecksState = 'passing' | 'pending' | 'failing';

/** An open pull request as GitHub last said: whether it can merge into its base, and its checks. */
export interface PullRequestFacts {
  readonly mergeable: 'clean' | 'conflicts' | 'unknown';
  readonly checks: ChecksState;
}

/** What Auto's decision is worked out from, besides the card. */
export interface AutoFacts {
  /** Auto is on for the card: its own switch, else Settings. */
  readonly on: boolean;
  readonly history: readonly BoardEvent[];
  /** The card spent its budget, so the server refuses send-backs, answers and conflict tasks. */
  readonly overCostLimit: boolean;
  /** The Done card's open pull request as GitHub last said; absent until GitHub has answered. */
  readonly pullRequest?: PullRequestFacts;
  /** Why GitHub could not be read about the pull request the last time it was asked, until it answers again. */
  readonly pullRequestUnread?: string;
}

/** Whether Auto answers the card's stops: its own switch when the user set one, else the one in Settings. */
export function autoOn(card: Card, setting: boolean): boolean {
  return card.auto ?? setting;
}

/** What Auto does with the card now: Auto merge first, then Auto. Cards that do not wait on anyone get nothing. */
export function decideAuto(card: Card, facts: AutoFacts): AutoDecision {
  const merge = decideMerge(card, facts);
  if (merge !== undefined) return merge;
  const stop = currentStop(card, facts);
  if (stop === undefined) return { kind: 'none' };
  const hold = (why: string): AutoDecision => ({ kind: 'hold', stop: stop.id, why });
  if (!facts.on) return hold('Auto is off for this card');
  const left = leftToUser(facts.history, stop.id);
  if (left !== undefined) return hold(left);
  if (stop.reason === undefined) {
    if (facts.overCostLimit) return hold('Over its cost limit, so the server refuses a task to resolve the conflicts');
    return { kind: 'reply', stop: stop.id, reply: { kind: 'update_from_main' }, words: 'Update from main' };
  }
  const { reason } = stop;
  if (reason.kind === 'blocking_findings') return sendFindingsBack(card, stop.id, reason.taskId, facts);
  return replyTo(card, { stop: stop.id, reason }, facts);
}

/** The stop the card waits at: its newest review request, or a Done card's pull request that conflicts. */
function currentStop(card: Card, facts: AutoFacts): { id: EventId; reason?: ReviewRequestReason } | undefined {
  if (card.away !== undefined) return undefined;
  if (card.column === 'needs_review') {
    const requested = newest(facts.history, 'card.review_requested');
    return requested && { id: requested.id, reason: requested.reason };
  }
  if (!hasOpenPullRequest(card) || facts.pullRequest?.mergeable !== 'conflicts') return undefined;
  const approved = newest(facts.history, 'card.approved');
  return approved && { id: approved.id };
}

/**
 * Auto merge, which works whether Auto is on or not: a Done card with it on merges its open pull request once GitHub
 * says it can merge and every check passed. A pull request that conflicts is left to Auto's Update from main when Auto
 * is on. While GitHub cannot be read it waits, whatever GitHub said before. The merge answers the card's newest
 * approval, so a conflict fix approved again merges too.
 */
function decideMerge(card: Card, facts: AutoFacts): AutoDecision | undefined {
  if (card.autoMerge !== true || !hasOpenPullRequest(card)) return undefined;
  const approved = newest(facts.history, 'card.approved');
  if (approved === undefined) return undefined;
  const waits = (why: string): AutoDecision => ({ kind: 'merge_waits', why });
  // An answer GitHub could not give again since does not count: the card says why and waits.
  if (facts.pullRequestUnread !== undefined) return waits(`GitHub could not be read: ${facts.pullRequestUnread}`);
  const pr = facts.pullRequest;
  if (pr === undefined) return waits('Waiting for GitHub to say whether it can merge');
  if (pr.mergeable === 'conflicts') {
    return facts.on ? undefined : waits('It conflicts with its base: Update from main first');
  }
  const why = notReadyYet(pr);
  if (why !== undefined) return waits(why);
  return { kind: 'reply', stop: approved.id, reply: { kind: 'merge' }, words: 'Merge the pull request' };
}

/** Why a pull request that does not conflict cannot merge yet: GitHub is still working it out, or its checks. */
function notReadyYet(pr: PullRequestFacts): string | undefined {
  if (pr.mergeable === 'unknown') return 'GitHub is still working out whether it can merge';
  if (pr.checks === 'failing') return 'A check failed';
  if (pr.checks === 'pending') return 'Checks are still running';
  return undefined;
}

/** A Done card on the Board whose pull request was not merged from the Board: Auto watches it for conflicts. */
export function hasOpenPullRequest(card: Card): boolean {
  const open = card.pullRequestUrl !== undefined && card.pullRequestMergedAt === undefined;
  return card.column === 'done' && card.work.kind === 'repo' && card.away === undefined && open;
}

/**
 * Why the user took this stop back from Auto: they pressed Undo, or Auto's reply failed. Auto merge's merge answers
 * the same approval as Auto's conflict step, but an Undo or failure of the merge turns off only Auto merge, so Auto
 * still resolves the card's conflicts.
 */
function leftToUser(history: readonly BoardEvent[], stop: EventId): string | undefined {
  for (const event of history) {
    if (event.type !== 'card.auto_undone' && event.type !== 'card.auto_failed') continue;
    if (event.stopEventId !== stop || event.merge === true) continue;
    return event.type === 'card.auto_undone' ? 'You pressed Undo' : `Auto’s reply failed: ${event.message}`;
  }
  return undefined;
}

/**
 * Why Auto merge is off for a card whose pull request is still open, when GitHub refused its merge and the user has
 * not set the switch since: GitHub's message. Otherwise nothing.
 */
export function autoMergeStopped(card: Card, history: readonly BoardEvent[]): string | undefined {
  if (card.autoMerge === true || !hasOpenPullRequest(card)) return undefined;
  let message: string | undefined;
  for (const event of history) {
    if (event.type === 'card.auto_merge_set') message = undefined;
    if (event.type === 'card.auto_failed' && event.merge === true) message = event.message;
  }
  return message;
}

/** The stops Auto always leaves to the user, and why. */
const HOLDS: Record<'checkpoint' | 'review_notes', string> = {
  checkpoint: 'Checkpoints stop for you, even with Auto on',
  review_notes: 'A strict review’s notes stop for you, even with Auto on',
};

function isHeld(reason: ReviewRequestReason): reason is Extract<ReviewRequestReason, { kind: keyof typeof HOLDS }> {
  return reason.kind in HOLDS;
}

function replyTo(
  card: Card,
  at: { stop: EventId; reason: Exclude<ReviewRequestReason, { kind: 'blocking_findings' }> },
  facts: AutoFacts,
): AutoDecision {
  const { stop, reason } = at;
  const hold = (why: string): AutoDecision => ({ kind: 'hold', stop, why });
  const reply = (r: AutoReply, words: string): AutoDecision => ({ kind: 'reply', stop, reply: r, words });
  if (atCheckpoint(card)) return hold(HOLDS.checkpoint);
  if (isHeld(reason)) return hold(HOLDS[reason.kind]);
  switch (reason.kind) {
    case 'questions':
      return answer(card, { stop, reason }, facts);
    case 'plan_edit':
      return cancelsATask(card)
        ? hold('Plan edits that cancel a task stop for you, even with Auto on')
        : reply({ kind: 'approve' }, 'Apply the plan edits');
    case 'chain_finished':
      return reply(
        { kind: 'approve' },
        card.pullRequestUrl === undefined ? 'Approve' : 'Approve and update the pull request',
      );
    case 'task_failed':
    case 'resume_failed':
      return sendBack(card, { stop, reason }, facts);
  }
}

/**
 * Blocking findings go back as a send-back, with the findings as the comment, a few times at most for the same task:
 * the work goes to the agent that made it, and the task that found them checks again after it.
 */
function sendFindingsBack(card: Card, stop: EventId, taskId: TaskId, facts: AutoFacts): AutoDecision {
  const task = card.tasks.find((t) => t.id === taskId);
  const findings = task?.handoffNote?.blocking;
  if (task === undefined || findings === undefined)
    return { kind: 'hold', stop, why: 'The blocking findings are gone' };
  const sent = findingsSentBack(facts.history, task);
  const why = findingsLeftToUser(card, task.agent, sent, facts.overCostLimit);
  if (why !== undefined) return { kind: 'hold', stop, why };
  const reply: AutoReply = { kind: 'send_back', comment: findingsComment(task.agent, findings) };
  const words = `Send the work back for ${task.agent}’s blocking findings (${String(sent + 1)} of ${String(AUTO_SEND_BACKS)})`;
  return { kind: 'reply', stop, reply, words };
}

/** Why Auto leaves blocking findings to the user: a checkpoint, the cost limit, or sent back enough already. */
function findingsLeftToUser(card: Card, agent: string, sent: number, over: boolean): string | undefined {
  if (atCheckpoint(card)) return 'Checkpoints stop for you, even with Auto on';
  if (over) return 'Over its cost limit, so the server refuses a send-back';
  if (sent < AUTO_SEND_BACKS) return undefined;
  return `Auto sent the work back for ${agent}’s blocking findings ${String(sent)} times already`;
}

/** The send-back comment for a task's blocking findings, numbered as the agent wrote them. */
export function findingsComment(agent: string, findings: readonly string[]): string {
  const list = findings.map((finding, i) => `${String(i + 1)}. ${finding}`);
  return [`The ${agent} found problems that must be fixed before review:`, '', ...list].join('\n');
}

/** How many times Auto sent the work back for this task's blocking findings: rejections answering its stops. */
function findingsSentBack(history: readonly BoardEvent[], task: Task): number {
  let stopOnTask = false;
  let sent = 0;
  for (const event of history) {
    if (event.type === 'card.review_requested') {
      stopOnTask = event.reason.kind === 'blocking_findings' && event.reason.taskId === task.id;
    } else if (event.type === 'card.rejected' && event.auto === true && stopOnTask) {
      sent += 1;
    }
  }
  return sent;
}

/**
 * A cancel skips an agent the user picked, so Auto leaves it to them. A checkpoint task cancelling
 * every task after it is not at a checkpoint, so without this it would reach To merge unasked.
 * A split cancels the task it replaces but puts tasks in its place, so it still applies.
 */
function cancelsATask(card: Card): boolean {
  return card.proposal?.edits.some((p) => p.edit.kind === 'cancel_task') === true;
}

/** An asking task gets every answer its agent recommended. */
function answer(
  card: Card,
  at: { stop: EventId; reason: Extract<ReviewRequestReason, { kind: 'questions' }> },
  facts: AutoFacts,
): AutoDecision {
  const { stop, reason } = at;
  if (facts.overCostLimit) return { kind: 'hold', stop, why: 'Over its cost limit, so the server refuses answers' };
  const questions = card.tasks.find((t) => t.id === reason.taskId)?.questions ?? [];
  const reply: AutoReply = { kind: 'answer', answers: questions.map((q) => q.recommended) };
  return { kind: 'reply', stop, reply, words: 'Send the recommended answers' };
}

/** The board's own send-back for a failure, when the server could not write a draft. */
const FALLBACK_COMMENT: Record<'task_failed' | 'resume_failed', string> = {
  task_failed: 'Keep going from where you stopped',
  resume_failed: 'Start again from what is already in the worktree',
};

/** A failed task goes back to its agent with the send-back draft, a few times at most. */
function sendBack(
  card: Card,
  at: { stop: EventId; reason: Extract<ReviewRequestReason, { kind: 'task_failed' | 'resume_failed' }> },
  facts: AutoFacts,
): AutoDecision {
  const { stop, reason } = at;
  const hold = (why: string): AutoDecision => ({ kind: 'hold', stop, why });
  const task = card.tasks.find((t) => t.id === reason.taskId);
  if (task === undefined || task.failure?.kind === 'stopped_by_user') return hold('You stopped this task');
  if (facts.overCostLimit) return hold('Over its cost limit, so the server refuses a send-back');
  const sent = autoSendBacks(facts.history, task);
  if (sent >= AUTO_SEND_BACKS) return hold(`Auto sent ${task.agent} back ${String(sent)} times already`);
  const draft = task.sendBackDraft;
  if (draft?.status === 'drafting') return { kind: 'wait', stop, why: 'Waiting for the send-back draft' };
  const comment = draft?.status === 'written' ? draft.comment : FALLBACK_COMMENT[reason.kind];
  const words = `Send ${task.agent} back (${String(sent + 1)} of ${String(AUTO_SEND_BACKS)}): ${comment}`;
  return { kind: 'reply', stop, reply: { kind: 'send_back', comment }, words };
}

/** How many times Auto sent this task back. */
function autoSendBacks(history: readonly BoardEvent[], task: Task): number {
  return history.filter((e) => e.type === 'card.rejected' && e.auto === true && e.returnedToTaskId === task.id).length;
}

function newest<T extends BoardEvent['type']>(
  history: readonly BoardEvent[],
  type: T,
): Extract<BoardEvent, { type: T }> | undefined {
  return history.filter((e): e is Extract<BoardEvent, { type: T }> => e.type === type).at(-1);
}

/** The events a user's decision records, which say so when Auto made the decision. */
const DECISIONS: ReadonlySet<BoardEvent['type']> = new Set([
  'card.approved',
  'card.chain_continued',
  'card.rejected',
  'card.questions_answered',
  'card.reopened_for_conflicts',
  'card.branch_updated',
  'card.pull_request_merged',
]);

/** The change with every decision in it marked as Auto's, when `auto` is set; as it is otherwise. */
export function byAuto(change: Change, auto: boolean): Change {
  if (!auto) return change;
  return { ...change, events: change.events.map((e) => (DECISIONS.has(e.type) ? { ...e, auto: true } : e)) };
}

/** The user sets the card's own Auto switch, or with `null` makes it follow Settings again. */
export function setCardAuto(card: Card, auto: boolean | null, ctx: EventContext): Change {
  if (card.away?.kind === 'deleted') throw new DomainError(`Card ${card.id} was deleted`);
  const rest: { -readonly [K in keyof Card]: Card[K] } = { ...card };
  delete rest.auto;
  return {
    card: auto === null ? rest : { ...rest, auto },
    events: [{ id: ctx.nextId(), type: 'card.auto_set', at: ctx.at, cardId: card.id, actor: USER, on: auto }],
  };
}

/**
 * The user turns the card's Auto merge on or off. General work opens no pull request, so it has none; a merged pull
 * request has nothing left to merge.
 */
export function setCardAutoMerge(card: Card, on: boolean, ctx: EventContext): Change {
  if (card.away?.kind === 'deleted') throw new DomainError(`Card ${card.id} was deleted`);
  if (card.work.kind === 'general') throw new DomainError('General work opens no pull request to merge');
  if (card.pullRequestMergedAt !== undefined) throw new DomainError('Its pull request is merged already');
  return {
    card: withAutoMerge(card, on),
    events: [{ id: ctx.nextId(), type: 'card.auto_merge_set', at: ctx.at, cardId: card.id, actor: USER, on }],
  };
}

function withAutoMerge(card: Card, on: boolean): Card {
  const rest: { -readonly [K in keyof Card]: Card[K] } = { ...card };
  delete rest.autoMerge;
  return on ? { ...rest, autoMerge: true } : rest;
}

/** The reply Auto was about to send, or sent: the stop it answers, in words, and whether it was Auto merge's. */
export interface AutoStop {
  readonly id: EventId;
  readonly words: string;
  readonly merge?: boolean;
}

/** The card after its reply was undone or failed: Auto merge turns off when the reply was its merge. */
function afterStop(card: Card, stop: AutoStop): Pick<Change, 'card'> & { merge?: true } {
  return stop.merge === true ? { card: withAutoMerge(card, false), merge: true } : { card };
}

/**
 * The user pressed Undo on Auto's reply: the stop waits for them. Undo on Auto merge's merge turns Auto merge off for
 * the card, so it stays the user's until they turn it on again.
 */
export function undoAutoReply(card: Card, stop: AutoStop, ctx: EventContext): Change {
  const { card: after, ...merge } = afterStop(card, stop);
  return {
    card: after,
    events: [
      {
        id: ctx.nextId(),
        type: 'card.auto_undone',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        stopEventId: stop.id,
        reply: stop.words,
        ...merge,
      },
    ],
  };
}

/** Auto's reply was refused or failed: the stop waits for the user, who sees why. A failed merge turns Auto merge off. */
export function autoReplyFailed(card: Card, stop: AutoStop, message: string, ctx: EventContext): Change {
  const { card: after, ...merge } = afterStop(card, stop);
  return {
    card: after,
    events: [
      {
        id: ctx.nextId(),
        type: 'card.auto_failed',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        stopEventId: stop.id,
        reply: stop.words,
        message,
        ...merge,
      },
    ],
  };
}

/** The user turns Auto on or off in Settings. */
export function saveAutoSetting(from: boolean, to: boolean, ctx: EventContext): AutoSettingSaved {
  return { id: ctx.nextId(), type: 'settings.auto_saved', at: ctx.at, actor: USER, from, to };
}
