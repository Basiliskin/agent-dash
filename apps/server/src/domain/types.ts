// Records the board keeps beside a card (types only), saved with its changes: lessons and failure analyses.
import type {
  AgentName,
  CardId,
  FailureAnalysisResult,
  FailureAnalysisStatus,
  HandoffNote,
  IsoTimestamp,
  LessonDraft,
  LessonId,
  LessonStatus,
  SkippedToolServer,
  TaskFailureReason,
  TaskId,
} from '@agent-board/events';

/** A proposed change to one agent's instructions, drafted from a rejection comment. */
export interface Lesson {
  readonly id: LessonId;
  readonly cardId: CardId;
  /** The task the rejection reopened; the lesson is for its agent. */
  readonly taskId: TaskId;
  readonly agent: string;
  readonly comment: string;
  readonly status: LessonStatus;
  readonly requestedAt: IsoTimestamp;
  /** The reopened task's handoff note as it was when rejected; reopening clears it from the task. */
  readonly handoffNote?: HandoffNote;
  readonly draft?: LessonDraft;
}

/** A read of one failed task's session against the project's current main, for prevention cards. */
export interface FailureAnalysis {
  readonly id: string;
  /** The failed card and task. A task gets one analysis, however often it fails. */
  readonly cardId: CardId;
  readonly taskId: TaskId;
  readonly agent: AgentName;
  readonly failure: TaskFailureReason;
  readonly status: FailureAnalysisStatus;
  readonly requestedAt: IsoTimestamp;
  readonly result?: FailureAnalysisResult;
}

/** What a task's latest session was given of the tool servers its agent names. */
export interface TaskToolServers {
  readonly got: readonly string[];
  readonly skipped: readonly SkippedToolServer[];
}
