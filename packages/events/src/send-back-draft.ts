/**
 * Send-back drafts: when a task fails, the server writes the comment the user would send back to its agent, from
 * the failed session and the earlier tasks' handoff notes. The board puts it in the comment box. Types only.
 */
import type { AgentName, IsoTimestamp, TaskFailureReason, TaskId } from './base.js';
import type { EventBase, ServerActor } from './envelope.js';

/**
 * A failed task's send-back draft. `drafting`: its session has not answered yet. `written`: the comment is ready.
 * `failed`: the session failed or its answer could not be read. Its cost is outside the card's limit.
 */
export type SendBackDraft =
  | { id: string; status: 'drafting'; requestedAt: IsoTimestamp }
  | { id: string; status: 'written'; requestedAt: IsoTimestamp; comment: string; costUsd: number }
  | { id: string; status: 'failed'; requestedAt: IsoTimestamp; message: string; costUsd?: number };

interface DraftEvent<T extends string> extends EventBase<T, ServerActor> {
  draftId: string;
  /** The failed task the comment would go back to. */
  taskId: TaskId;
}

/** A task failed in a way the user can send back, so the server asked for a send-back draft. */
export interface SendBackDraftRequested extends DraftEvent<'send_back.draft_requested'> {
  agent: AgentName;
  failure: TaskFailureReason;
}

/**
 * The drafting session wrote the comment. Recorded also when the task was sent back or failed again before it
 * answered; the card then keeps no draft from it.
 */
export interface SendBackDrafted extends DraftEvent<'send_back.drafted'> {
  comment: string;
  costUsd: number;
}

/** The drafting session failed or its answer could not be read; the comment box stays empty. */
export interface SendBackDraftFailed extends DraftEvent<'send_back.draft_failed'> {
  message: string;
  costUsd?: number;
}

export type SendBackDraftEvent = SendBackDraftRequested | SendBackDrafted | SendBackDraftFailed;
