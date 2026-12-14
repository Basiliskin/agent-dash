/** Agents as the board shows them on the Agents page and in the chain composer. Types only. */
import type { AgentName, CardId, CheckpointThen, IsoTimestamp, TaskId, TaskStatus } from './base.js';

/** One agent, as the board shows it. The board makes new agents from skills but never edits one that exists. */
export interface AgentView {
  name: AgentName;
  /** The first line of the agent's role. */
  summary: string;
  /** The agent's whole role.md. */
  role: string;
  /** How the agent's tasks went, over every card. */
  record: AgentRecordView;
  /** The agent's latest tasks, newest first. */
  runs: AgentRunView[];
  tools: string[];
  /** Whether the agent may search and read the web. */
  web: boolean;
  model?: string;
  maxTurns: number;
  timeLimitMinutes: number;
  /** The most one run of the agent's tasks may cost, in US dollars; no limit when absent. */
  taskCostUsd?: number;
  /** The tool servers the agent's sessions get, each with why it cannot be used when its file has a problem. */
  servers: { name: string; problem?: string }[];
  /** The skills its sessions get, kept in its folder; absent when it has none. */
  skills?: string[];
  /** Set when the card stops after this agent's tasks by default, and how the next task starts then. */
  checkpoint?: CheckpointThen;
  /** Set when its tasks report findings at the card's strictness, so it can be one of a project's review steps. */
  reviews?: true;
}

/** How an agent's tasks went: how many ran, finished and failed, how often the user sent one back, and the cost. */
export interface AgentRecordView {
  tasks: number;
  done: number;
  failed: number;
  sentBack: number;
  costUsd: number;
}

/** One task an agent ran, with how it stands and what its sessions reported. */
export interface AgentRunView {
  cardId: CardId;
  cardTitle: string;
  taskId: TaskId;
  title: string;
  status: TaskStatus;
  /** When the task last changed. */
  at: IsoTimestamp;
  turns: number;
  costUsd: number;
  /** How many times the user sent this task back. */
  sentBack: number;
}
