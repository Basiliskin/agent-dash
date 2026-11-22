/** The Stats page: each project's numbers over a period, worked out from the event log. Types only. */

import type { AgentName, CardId, IsoTimestamp } from './base.js';
import type { ProjectId } from './projects.js';

/** How many days back the Stats page looks. */
export type StatsDays = 7 | 30 | 90;

/** Every project's numbers over the period, and all of them together. */
export interface StatsView {
  days: StatsDays;
  from: IsoTimestamp;
  to: IsoTimestamp;
  /** Every card, whatever its project, including cards in none. */
  all: ProjectStatsView;
  /** One per project, in the order they were made. An archived project only when something happened in it. */
  projects: ProjectStatsView[];
}

/** One project's numbers over the period. Shares are 0 to 1; numbers with nothing to count are absent. */
export interface ProjectStatsView {
  /** Absent for all projects together. */
  projectId?: ProjectId;
  name: string;
  /** Cards that first reached Done in the period. */
  done: number;
  /** What the sessions that ended in the period cost, in US dollars. */
  spendUsd: number;
  /** The average whole cost of the cards done in the period, every session they ever ran included. */
  costPerDoneUsd?: number;
  /** The median time from Move to Ready to Done, over the cards done in the period. */
  medianReadyToDoneMs?: number;
  /** The share of cards done in the period that reached Done without a send-back. */
  firstTry?: number;
  /** The share of task runs that ended in the period by failing or being killed. */
  taskFailureRate?: number;
  /** Cards on the Board now that are not Done, whatever the period. */
  open: number;
  /** How far the cards made in the period got, by now. */
  funnel: StatsFunnelView;
  /** Cards done in the period by their send-backs: none, one, two, three or more. */
  sendBacks: [number, number, number, number];
  /** What sessions in the period cost that ran again after a send-back, or ended in a failed run. */
  reworkUsd: number;
  /** The period in equal steps, oldest first, with what each agent's sessions cost in each. */
  spendOverTime: StatsStepView[];
  /** The agents whose sessions ran or whose tasks failed in the period, the most spent first. */
  agents: AgentStatsView[];
  /** The cards done in the period that cost the most in all, the most first; at most five. */
  priciest: PriceyCardView[];
}

/** How many of the cards made in the period started, reached Needs review, reached Done and had their pull request merged. */
export interface StatsFunnelView {
  created: number;
  started: number;
  reachedReview: number;
  done: number;
  merged: number;
}

/** One step of the period, from `from` to the next step's start. */
export interface StatsStepView {
  from: IsoTimestamp;
  /** Only agents that spent something in the step. */
  spend: { agent: AgentName; usd: number }[];
}

/** One agent's sessions in the period. */
export interface AgentStatsView {
  agent: AgentName;
  /** Sessions that ended in the period. */
  sessions: number;
  spendUsd: number;
  /** Its task runs that failed or were killed in the period. */
  failed: number;
  medianSessionMs?: number;
  medianTurns?: number;
}

/** A card and what all its sessions cost. */
export interface PriceyCardView {
  cardId: CardId;
  title: string;
  costUsd: number;
}
