// Ports: what the application needs from the outside world. Infrastructure implements them.
// Abstract classes rather than interfaces, so each one is also Nest's injection token.
import type { CardId, IsoTimestamp, LiveItem, SessionLineSummary, SessionLineView, TaskId } from '@agent-board/events';
import type { Card, Change } from '../domain/card.js';

export abstract class CardStore {
  abstract get(id: CardId): Card | undefined;
  abstract list(): Card[];
  /** Writes the card's new state and appends its events in one transaction. */
  abstract save(change: Change): void;
}

export interface SessionLineInput {
  readonly cardId: CardId;
  readonly taskId: TaskId;
  readonly at: IsoTimestamp;
  readonly raw: string;
  readonly summaries: readonly SessionLineSummary[];
}

export abstract class SessionLog {
  /** Stores one raw line with its summaries and returns them as views. */
  abstract append(input: SessionLineInput): SessionLineView[];
  abstract listForCard(cardId: CardId): SessionLineView[];
  /** The last `result` entry the task's session reported, if any. */
  abstract lastResult(taskId: TaskId): SessionLineSummary | undefined;
}

export abstract class Clock {
  abstract now(): IsoTimestamp;
}

export abstract class IdGenerator {
  /** A new UUID. */
  abstract next(): string;
}

export abstract class Workspaces {
  /** Creates the task's own git worktree and branch. */
  abstract prepare(input: { repoPath: string; taskId: TaskId }): Promise<{ worktreePath: string; branch: string }>;
}

export interface RunSpec {
  readonly cardId: CardId;
  readonly taskId: TaskId;
  readonly agent: string;
  readonly sessionId: string;
  readonly worktreePath: string;
  readonly prompt: string;
}

export interface RunListener {
  onLine(raw: string): void;
  onExit(code: number | null): void;
}

export abstract class TaskRunner {
  abstract start(spec: RunSpec, listener: RunListener): void;
}

export abstract class LiveFeed {
  abstract publish(cardId: CardId, item: LiveItem): void;
  /** Returns a function that ends the subscription. */
  abstract subscribe(cardId: CardId, listener: (item: LiveItem) => void): () => void;
}

export abstract class AgentCatalog {
  /** The agent's role prompt. */
  abstract role(agent: string): Promise<string>;
}
