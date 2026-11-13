import { Injectable } from '@nestjs/common';
import type { CardId, TaskId } from '@agent-board/events';
import { finishTask } from '../domain/card.js';
import { summarizeSessionLine } from '../domain/session-line.js';
import { taskOutcome, type SessionExit } from '../domain/task-outcome.js';
import { CardAccess } from './card-access.js';
import { Clock, LiveFeed, SessionLog, type RunListener } from './ports.js';

/** Handles what a running task's session reports: each output line, then its exit. */
@Injectable()
export class TaskSession {
  private readonly settledListeners: (() => void)[] = [];

  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly clock: Clock,
    private readonly feed: LiveFeed,
  ) {}

  /** Reports for one task's session; `maxTurns` is the turn limit it runs with. */
  listener(cardId: CardId, taskId: TaskId, maxTurns: number): RunListener {
    return {
      onLine: (raw) => {
        this.record(cardId, taskId, raw);
      },
      onExit: (exit) => {
        this.finish(cardId, taskId, exit, maxTurns);
      },
    };
  }

  /** Calls `listener` after each task finishes or fails. */
  onTaskSettled(listener: () => void): void {
    this.settledListeners.push(listener);
  }

  record(cardId: CardId, taskId: TaskId, raw: string): void {
    const lines = this.log.append({ cardId, taskId, at: this.clock.now(), raw, summaries: summarizeSessionLine(raw) });
    if (lines.length > 0) this.feed.publish(cardId, { type: 'session_lines', lines });
  }

  /** Fails the running task without a session result, for example when its worktree could not be set up. */
  fail(cardId: CardId, message: string): void {
    const outcome = { kind: 'failed', reason: { kind: 'session_error', message } } as const;
    this.cards.save(finishTask(this.cards.load(cardId), outcome, this.cards.context()));
    this.settled();
  }

  finish(cardId: CardId, taskId: TaskId, exit: SessionExit, maxTurns: number): void {
    const outcome = taskOutcome(exit, this.log.lastResult(taskId), maxTurns);
    this.cards.save(finishTask(this.cards.load(cardId), outcome, this.cards.context()));
    this.settled();
  }

  private settled(): void {
    for (const listener of this.settledListeners) listener();
  }
}
