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
  /** The agent of the card's task (one per card until chains arrive). */
  agent: AgentName;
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

/** One agent, as the board shows it. The board reads agents and never edits them. */
export interface AgentView {
  name: AgentName;
  /** The first line of the agent's role. */
  summary: string;
  tools: string[];
  /** Whether the agent may search and read the web. */
  web: boolean;
  model?: string;
  maxTurns: number;
  timeLimitMinutes: number;
}

/** How many tasks run now, how many may, and whether plan usage holds new starts. */
export interface CapacityView {
  running: number;
  limit: number;
  fiveHourUtilization?: number;
  /** New tasks wait in Ready until plan usage drops or the window resets. */
  heldForUsage: boolean;
}
