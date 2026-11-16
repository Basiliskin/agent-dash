/** Agents as the user makes them on the Agents page. Types only. */

import type { EventId, IsoTimestamp } from './base.js';

/**
 * The user made `agents/<name>/` from a skill folder: its role.md, its agent.json, and the skill copied to
 * `agents/<name>/skills/<skill>/`. The files' contents are in the folder, not the event.
 */
export interface AgentCreated {
  id: EventId;
  type: 'agent.created';
  at: IsoTimestamp;
  /** The agent's folder name. */
  name: string;
  actor: { kind: 'user' };
  tools: string[];
  maxTurns: number;
  timeLimitMinutes: number;
  model?: string;
  /** The skill folder it was made from, under `skills/`. */
  skill: string;
  /** The skill's files, by their path inside the skill's folder. */
  files: string[];
}

export type AgentEvent = AgentCreated;
