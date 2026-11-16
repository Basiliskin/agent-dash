/**
 * Prevention: when a task fails on its limits or a crash, a failure analysis reads the failed session against the
 * project's current main and makes prevention cards in Backlog. Types only.
 */
import type { AgentName, CardColumn, CardId, IsoTimestamp, TaskFailureReason, TaskId } from './base.js';
import type { EventBase, ServerActor } from './envelope.js';

/** Where a prevention card came from: the failed card and task, and the prevention key it fixes. */
export interface PreventionLink {
  cardId: CardId;
  taskId: TaskId;
  /** Short and stable, such as "checker-browser-one-origin": no two open prevention cards share one. */
  key: string;
}

/** A prevention card the analysis made. */
export interface PreventionMade {
  cardId: CardId;
  key: string;
  title: string;
}

/** An idea the analysis or the server left out, and why: a duplicate, fixed on main already, or over the cap. */
export interface DroppedIdea {
  idea: string;
  key?: string;
  why: string;
  /** The open card it duplicates. */
  duplicateOf?: CardId;
}

/** `analysing`: waiting for or in its session. `done`: its cards are made. `failed`: the session or its answer failed. */
export type FailureAnalysisStatus = 'analysing' | 'done' | 'failed';

/** What a failure analysis came to. Its cost is shown on the failed card, outside the card's limit. */
export type FailureAnalysisResult =
  | {
      kind: 'done';
      made: PreventionMade[];
      dropped: DroppedIdea[];
      costUsd: number;
      /** The branch read, such as "main", and the commit it was at. */
      base: string;
      commit: string;
    }
  | { kind: 'failed'; message: string; costUsd?: number };

interface AnalysisEvent<T extends string> extends EventBase<T, ServerActor> {
  analysisId: string;
  /** The failed task. */
  taskId: TaskId;
}

/** A task failed on its limits or a crash, so the server asked for a failure analysis. Filed under the failed card. */
export interface PreventionRequested extends AnalysisEvent<'prevention.requested'> {
  agent: AgentName;
  failure: TaskFailureReason;
}

/** The analysis answered: the prevention cards made in Backlog, and the ideas dropped and why. */
export interface PreventionAnalysed extends AnalysisEvent<'prevention.analysed'> {
  made: PreventionMade[];
  dropped: DroppedIdea[];
  costUsd: number;
  base: string;
  commit: string;
}

/** The analysis could not run, or its answer could not be read; no card was made. */
export interface PreventionFailed extends AnalysisEvent<'prevention.failed'> {
  message: string;
  costUsd?: number;
}

export type PreventionEvent = PreventionRequested | PreventionAnalysed | PreventionFailed;

/** One failure analysis on a failed card, as the card page shows it. */
export interface PreventionView {
  analysisId: string;
  taskId: TaskId;
  agent: AgentName;
  status: FailureAnalysisStatus;
  requestedAt: IsoTimestamp;
  /** The cards made, with where each is now; a deleted one is left out. */
  made: { cardId: CardId; key: string; title: string; column: CardColumn }[];
  dropped: DroppedIdea[];
  costUsd?: number;
  /** Why the analysis failed. */
  message?: string;
}

/** The failure a prevention card was made for, as its page shows it. */
export interface PreventionOriginView {
  cardId: CardId;
  cardTitle: string;
  taskId: TaskId;
  key: string;
}
