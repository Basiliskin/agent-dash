/** Limits: the turns, time and cost tasks run with, as the user sets them on the Settings page. Types only. */

import type { AgentName, EventId, IsoTimestamp } from './base.js';

/**
 * The limits one agent's tasks run with, as the user set them for that agent. A key left out follows the agent's
 * agent.json, else the default limits.
 */
export interface AgentLimitValues {
  /** The most turns a session may take (`--max-turns`). */
  maxTurns?: number;
  /** The most minutes a task may run, pauses left out. */
  timeLimitMinutes?: number;
  /** The most one run of a task may cost, in US dollars: from its start or send-back, fixes and answers included. */
  taskCostUsd?: number;
}

/** The default limits, as the user set them. A key left out follows the server's own default. */
export interface DefaultLimitValues extends AgentLimitValues {
  /** The most one card's sessions may cost in all, in US dollars, unless the user raised that card's own limit. */
  cardCostUsd?: number;
}

/** The user changed the default limits (no `agent`) or one agent's limits. `from` and `to` hold every key set. */
export interface LimitsSaved {
  id: EventId;
  type: 'limits.saved';
  at: IsoTimestamp;
  actor: { kind: 'user' };
  agent?: AgentName;
  from: DefaultLimitValues;
  to: DefaultLimitValues;
}

export type LimitsEvent = LimitsSaved;

/** Where a limit's value comes from: the server, the user's default, the agent's agent.json, or the user's agent setting. */
export type LimitSource = 'server' | 'default' | 'file' | 'agent';

/** One limit in force, and where it comes from. No value means no limit, which only the task cost may be. */
export interface LimitValueView {
  value?: number;
  source: LimitSource;
}

/** The limits in force for each kind of limit. */
export interface LimitsInForceView {
  maxTurns: LimitValueView;
  timeLimitMinutes: LimitValueView;
  taskCostUsd: LimitValueView;
}

/** The Settings page: the default limits and each agent's, with what the user set and what is in force. */
export interface LimitsView {
  defaults: {
    /** What the user set; a key left out follows the server. */
    set: DefaultLimitValues;
    /** What applies to an agent that sets nothing of its own, and to every card's budget. */
    inForce: LimitsInForceView & { cardCostUsd: LimitValueView };
  };
  agents: {
    name: AgentName;
    /** What the user set for this agent. */
    set: AgentLimitValues;
    inForce: LimitsInForceView;
  }[];
}
