import type { IsoTimestamp } from './base.js';

/**
 * Session events: what a task's Claude Code session printed, one stream-json line at a time.
 * The raw line is stored verbatim; a line is summarised into zero or more readable entries.
 */

export type SessionLineKind =
  | 'init'
  | 'assistant_text'
  | 'tool_call'
  | 'tool_result'
  | 'permission_denied'
  | 'rate_limit'
  | 'result'
  | 'other'
  | 'unparsed';

/** One readable entry pulled out of a raw stream-json line. */
export interface SessionLineSummary {
  kind: SessionLineKind;
  /** What a person reads: the agent's words, the tool and its input, a result. */
  text: string;
  toolName?: string;
  isError?: boolean;
  /** rate_limit entries: share of the plan's five-hour window used, 0 to 1. */
  fiveHourUtilization?: number;
  /** rate_limit entries: when the five-hour window resets. */
  fiveHourResetsAt?: IsoTimestamp;
  /** rate_limit entries: share of the plan's weekly window used, 0 to 1. */
  sevenDayUtilization?: number;
  /** rate_limit entries: when the weekly window resets. */
  sevenDayResetsAt?: IsoTimestamp;
  /** result entries: Claude Code's cost estimate in dollars. */
  costUsd?: number;
  /** result entries: number of turns the session took. */
  turns?: number;
  /** result entries: how long the session ran, in milliseconds. */
  durationMs?: number;
  /** result entries: the session stopped because it reached its turn limit. */
  hitTurnLimit?: boolean;
}
