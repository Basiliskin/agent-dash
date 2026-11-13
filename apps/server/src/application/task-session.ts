import { Injectable } from '@nestjs/common';
import type { CardId, TaskId } from '@agent-board/events';
import { finishTask } from '../domain/card.js';
import { summarizeSessionLine } from '../domain/session-line.js';
import { taskOutcome } from '../domain/task-outcome.js';
import { CardAccess } from './card-access.js';
import { Clock, LiveFeed, SessionLog, type RunListener } from './ports.js';

/** Handles what a running task's session reports: each output line, then its exit. */
@Injectable()
export class TaskSession {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly clock: Clock,
    private readonly feed: LiveFeed,
  ) {}

  listener(cardId: CardId, taskId: TaskId): RunListener {
    return {
      onLine: (raw) => {
        this.record(cardId, taskId, raw);
      },
      onExit: (code) => {
        this.finish(cardId, taskId, code);
      },
    };
  }

  record(cardId: CardId, taskId: TaskId, raw: string): void {
    const lines = this.log.append({ cardId, taskId, at: this.clock.now(), raw, summaries: summarizeSessionLine(raw) });
    if (lines.length > 0) this.feed.publish(cardId, { type: 'session_lines', lines });
  }

  /** Fails the running task without a session result, for example when its worktree could not be set up. */
  fail(cardId: CardId, message: string): void {
    const outcome = { kind: 'failed', reason: { kind: 'session_error', message } } as const;
    this.cards.save(finishTask(this.cards.load(cardId), outcome, this.cards.context()));
  }

  finish(cardId: CardId, taskId: TaskId, exitCode: number | null): void {
    const outcome = taskOutcome(exitCode, this.log.lastResult(taskId));
    this.cards.save(finishTask(this.cards.load(cardId), outcome, this.cards.context()));
  }
}
