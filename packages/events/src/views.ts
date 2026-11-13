/** Shapes the server's REST and live endpoints return to the board. */
import type {
  AgentName,
  CardColumn,
  CardId,
  HandoffNote,
  IsoTimestamp,
  TaskFailureReason,
  TaskId,
  TaskStatus,
} from './base.js';
import type { SessionLineSummary } from './session.js';

export interface CardSummaryView {
  id: CardId;
  title: string;
  column: CardColumn;
}

export interface TaskView {
  id: TaskId;
  agent: AgentName;
  title: string;
  status: TaskStatus;
  branch?: string;
  handoffNote?: HandoffNote;
  failure?: TaskFailureReason;
}

/** One summary entry of a stored session line. `id` is unique and sorts in arrival order. */
export interface SessionLineView extends SessionLineSummary {
  id: string;
  taskId: TaskId;
  at: IsoTimestamp;
}

export interface CardDetailView extends CardSummaryView {
  goal: string;
  repoPath: string;
  /** The draft pull request the server opened when the user approved the card. */
  pullRequestUrl?: string;
  tasks: TaskView[];
  sessionLines: SessionLineView[];
}

/** What the live endpoint pushes for one card. */
export type LiveItem =
  { type: 'session_lines'; lines: SessionLineView[] } | { type: 'card_changed'; column: CardColumn };
