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

/** One task of a card's chain, in the order the chain runs them. */
export interface ChainStepView {
  taskId: TaskId;
  agent: AgentName;
  status: TaskStatus;
}

export interface CardSummaryView {
  id: CardId;
  title: string;
  column: CardColumn;
  chain: ChainStepView[];
}

export interface TaskView {
  id: TaskId;
  agent: AgentName;
  title: string;
  status: TaskStatus;
  branch?: string;
  handoffNote?: HandoffNote;
  failure?: TaskFailureReason;
  /** A paused task the user asked to resume, waiting for a free slot. */
  resumeRequested?: true;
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
  /** Plan edits the last task proposed, waiting for the user's review. */
  proposal?: ProposalView;
  sessionLines: SessionLineView[];
}

/** Plan edits a task proposed, each described in words with the agent's reason. */
export interface ProposalView {
  taskId: TaskId;
  agent: AgentName;
  edits: { description: string; reason: string }[];
}

/** One chain template: the agents a new card's tasks get, in order. */
export interface TemplateView {
  name: string;
  summary: string;
  tasks: { agent: AgentName; title: string }[];
}

/** One line of a card's trace: how the card got where it is, read from its events. */
export interface TraceEntryView {
  at: IsoTimestamp;
  /** The event type, such as "task.finished". */
  type: string;
  /** What happened, in words. */
  text: string;
  taskId?: TaskId;
  agent?: AgentName;
  /** For a task's run that ended: turns, minutes and the dollar estimate its session reported. */
  turns?: number;
  durationMs?: number;
  costUsd?: number;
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
