/** Ids, columns, statuses and the small shapes every other events module builds on. Types only. */

// ---------------------------------------------------------------------------
// Columns, statuses, ids
// ---------------------------------------------------------------------------

/** A card's column on the board: Backlog, Ready, Running, Needs review, Done. */
export type CardColumn = 'backlog' | 'ready' | 'running' | 'needs_review' | 'done';

/**
 * A task's status. Main path is pending → running → done;
 * interrupted, failed and cancelled sit beside it. `asking`: the agent asked the user questions and waits for the
 * answers, its slot free and its time limit stopped.
 */
export type TaskStatus = 'pending' | 'running' | 'paused' | 'asking' | 'done' | 'interrupted' | 'failed' | 'cancelled';

export type CardId = string;
export type TaskId = string;
export type LessonId = string;

/**
 * `drafting`: asked for, the draft is not ready yet. `proposed`: a change to the agent's instructions waits for
 * the user. `no_change`: the comment held no lesson beyond its card. `draft_failed`: the drafting session failed.
 * `accepted`: the user accepted the change and the agent's role.md was written. `discarded`: the user set it aside.
 */
export type LessonStatus = 'drafting' | 'proposed' | 'no_change' | 'draft_failed' | 'accepted' | 'discarded';

/** What the drafting session made of a rejection comment. Costs are shown on the lesson, outside the card's limit. */
export type LessonDraft =
  | {
      kind: 'proposed';
      /** The agent's role.md as it was when drafted; accepting needs the file to still read exactly this. */
      baseRole: string;
      /** The proposed new role.md. */
      role: string;
      why: string;
      /** A limit or tool problem the drafting session saw, left for the user. */
      note?: string;
      costUsd: number;
    }
  | { kind: 'no_change'; reason: string; note?: string; costUsd: number }
  | { kind: 'failed'; message: string };
export type EventId = string;
/** The name of an agent folder under `agents/`, e.g. "builder" or "reviewer". */
export type AgentName = string;
/** ISO 8601 timestamp, e.g. "2026-11-13T09:30:00.000Z". */
export type IsoTimestamp = string;

/**
 * What a card works on. Repo work changes a git repository; general work has no repo and works in a folder of its
 * own under the server's data folder.
 */
export type CardWork = { kind: 'repo'; repoPath: string } | { kind: 'general' };

/** Who caused an event. The user moves cards only from Backlog to Ready and through reviews. */
export type Actor = { kind: 'user' } | { kind: 'server' } | { kind: 'agent'; agent: AgentName; taskId: TaskId };

/** The note every task ends with. The next task cannot start until all four parts are present. */
export interface HandoffNote {
  done: string;
  found: string;
  left: string;
  risks: string;
  /** Replies the agent suggests the user might give when the card stops for review after it; at most three. */
  replies?: SuggestedReply[];
  /**
   * Blocking findings: problems, each with its proof, that must be fixed before the user's review. A note with any
   * stops the card so the work goes back to the agent that made it.
   */
  blocking?: string[];
  /**
   * Review notes: what a review step at Strict found that is not blocking. A note with any stops the card for the
   * user's review, without sending the work back.
   */
  notes?: string[];
  /** The last task of a card that sets up its project proposed the project's settings; approving applies them. */
  settings?: ProjectSettingsProposal;
}

/**
 * A project's settings as a setup card's last task proposes them: the toolchains to turn on, the services to tick, the
 * review steps every new card gets, and their strictness when it should change.
 */
export interface ProjectSettingsProposal {
  toolchains: string[];
  /** Absent when the proposal has no services line, as before services: approving leaves the project's as they are. */
  services?: string[];
  reviewSteps: string[];
  strictness?: Strictness;
}

/**
 * What a suggested reply does once sent: approve the card (at a checkpoint, pass it with the text as the note),
 * send it back with the text as the comment, or stop the card at its checkpoint with the text as the note.
 */
export type ReplyAction = 'approve' | 'send_back' | 'stop';

/** A whole reply the agent suggests, one click away on the board. */
export interface SuggestedReply {
  action: ReplyAction;
  text: string;
}

/** Why a task failed. */
export type TaskFailureReason =
  | { kind: 'turn_limit'; turns: number; limit: number }
  | { kind: 'time_limit'; elapsedMs: number; limitMs: number }
  /** The task ended without all four parts of its handoff note. */
  | { kind: 'handoff_note_incomplete'; missing: readonly (keyof HandoffNote)[] }
  /** The resumed session failed again. */
  | { kind: 'resume_failed'; message: string }
  /** The task's final message proposed plan edits that cannot apply, such as one naming a task that already ran. */
  | { kind: 'plan_edit_invalid'; message: string }
  /** The card's sessions, this one included, cost more than the card may spend. */
  | { kind: 'cost_limit'; costUsd: number; limitUsd: number }
  /** This run of the task cost more than one run of its agent's tasks may. */
  | { kind: 'task_cost_limit'; costUsd: number; limitUsd: number }
  /**
   * The user stopped the task for good. `beforeStart` when it was held for a slot and its session never started, so
   * sending it back starts it fresh.
   */
  | { kind: 'stopped_by_user'; beforeStart?: true }
  /** General work's chain ended without a non-empty REPORT.md in the card's folder. */
  | { kind: 'no_report' }
  /** The task's final message asked questions the board cannot read, such as more than three at once. */
  | { kind: 'questions_invalid'; message: string }
  /** The task's final message proposed cards the board cannot read, or from a task that is not the chain's last. */
  | { kind: 'cards_invalid'; message: string }
  /** A task resolving a pull request's conflicts ended without the base merged and committed on its branch. */
  | { kind: 'merge_unfinished'; base: string }
  /** The session exited with an error. */
  | { kind: 'session_error'; message: string; exitCode?: number };

/** A question an agent asked the user in a question round, with the answer it recommends. */
export interface Question {
  text: string;
  recommended: string;
  /** Other answers the agent thinks likely, at most two; absent when it gave none. */
  alternatives?: string[];
}

/** A question of a round with the user's answer to it. */
export interface AnsweredQuestion {
  question: string;
  answer: string;
}

/**
 * A file the user added to a card's goal, a send-back comment or a question answer, for the agents to read. Its
 * number counts across the whole card, and the text points at it as `[image 3]` or `[file 4]`.
 */
export interface Attachment {
  number: number;
  /** The file's name as the user gave it, such as "screenshot.png". */
  name: string;
  /** Its media type, such as "image/png"; a picture's starts with "image/". */
  mediaType: string;
  /** Its size in bytes. */
  size: number;
}

/** An attachment as the card holds it: one without a task came with the goal, and every task gets it. */
export interface CardAttachment extends Attachment {
  /** The task the send-back comment or answers it came with went to, or the checkpoint its note decided. */
  taskId?: TaskId;
}

/** A GitHub issue on the project's repo, or a Jira issue, as a card points at it. */
export interface IssueLink {
  /** The issue's number, or the number in a Jira issue's key. */
  number: number;
  url: string;
  /** A Jira issue's key, such as "SHOP-12"; absent for a GitHub issue. */
  key?: string;
}

/** What follows a checkpoint: the next task starts from the default branch, or builds on the checkpoint's work. */
export type CheckpointThen = 'fresh' | 'continue';

/**
 * How hard a review step holds a card. Light: only proven bugs and security holes send the work back. Normal: a
 * broken written project rule does too. Strict: as Normal, and every other note stops the card for the user's review.
 */
export type Strictness = 'light' | 'normal' | 'strict';

/** What passing or stopping at a checkpoint keeps of its work: the branch, and its link once pushed to GitHub. */
export interface CheckpointRecord {
  /** The checkpoint task's branch; absent for general work. */
  recordBranch?: string;
  /** The pushed branch on GitHub; absent when the repo is not on GitHub or the branch has no commits. */
  recordUrl?: string;
}

/** What the user decided at a checkpoint: their note, any files they added to it, and where its work is kept. */
export interface CheckpointDecided extends CheckpointRecord {
  note: string;
  /** Files the user added to the note; every task after the checkpoint reads them with it. */
  attachments?: Attachment[];
}

/** Why a card stopped for the user's review. */
export type ReviewRequestReason =
  /** The last task in the chain finished. */
  | { kind: 'chain_finished'; lastTaskId: TaskId }
  /** A task finished proposing plan edits; each edit's own event carries the details. */
  | { kind: 'plan_edit'; taskId: TaskId; planEditEventIds: EventId[] }
  /** A task was interrupted, resumed once, and failed again. */
  | { kind: 'resume_failed'; taskId: TaskId }
  /** A task failed (limit reached, session error, incomplete handoff note); the user decides what next. */
  | { kind: 'task_failed'; taskId: TaskId }
  /** A checkpoint's task finished, and tasks remain: the user tries the work before the chain goes on. */
  | { kind: 'checkpoint'; taskId: TaskId }
  /** A task's agent asked the user questions; its task waits on the answers. */
  | { kind: 'questions'; taskId: TaskId }
  /** A task finished with blocking findings in its handoff note: the work goes back before the chain goes on. */
  | { kind: 'blocking_findings'; taskId: TaskId }
  /** A review step at Strict finished with notes: the user reads them before the chain goes on. */
  | { kind: 'review_notes'; taskId: TaskId };
