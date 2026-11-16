import { Injectable } from '@nestjs/common';
import type { CardId, TaskId } from '@agent-board/events';
import { runningTask, type Card, type TaskOutcome, type TaskToolServers } from '../domain/card.js';
import { pickToolServers } from '../domain/tool-server-picks.js';
import { currentRunMs } from '../domain/control.js';
import { finishTask } from '../domain/chain.js';
import { agentCanFix } from '../domain/fix.js';
import { buildFixPrompt } from '../domain/task-prompt.js';
import { cardSpendUsd, taskRunSpendUsd, withinCostLimit, withinTaskCostLimit } from '../domain/cost.js';
import { workedTask, type WorkedTask } from '../domain/review.js';
import { summarizeSessionLine } from '../domain/session-line.js';
import { taskOutcome, type SessionExit } from '../domain/task-outcome.js';
import { CardAccess } from './card-access.js';
import { ChainPolicy } from './chain-policy.js';
import { LiveFeed, SessionLog, type RunListener } from './ports.js';

/**
 * Handles what a running task's session reports: each output line, then its exit. Ending a task may start
 * the chain's next one, which the launcher picks up through `onTaskStarted`.
 */
@Injectable()
export class TaskSession {
  private readonly settledListeners: (() => void)[] = [];
  private readonly startedListeners: ((card: Card, task: WorkedTask) => void)[] = [];
  private readonly fixListeners: ((card: Card, task: WorkedTask, prompt: string) => void)[] = [];

  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly feed: LiveFeed,
    private readonly policy: ChainPolicy,
  ) {}

  /** Reports for one task's session; `maxTurns` is the turn limit it runs with. */
  listener(cardId: CardId, taskId: TaskId, maxTurns: number): RunListener {
    return {
      onLine: (raw) => {
        this.record(cardId, taskId, raw);
      },
      onExit: (exit) => {
        void this.finish(cardId, taskId, exit, maxTurns);
      },
    };
  }

  /** Calls `listener` when ending a task started the chain's next one. */
  onTaskStarted(listener: (card: Card, task: WorkedTask) => void): void {
    this.startedListeners.push(listener);
  }

  /** Calls `listener` when a task's agent is asked to fix its final message, with the input its session continues with. */
  onFixRequested(listener: (card: Card, task: WorkedTask, prompt: string) => void): void {
    this.fixListeners.push(listener);
  }

  /** Calls `listener` after each task finishes or fails. */
  onTaskSettled(listener: () => void): void {
    this.settledListeners.push(listener);
  }

  record(cardId: CardId, taskId: TaskId, raw: string): void {
    const lines = this.log.append({
      cardId,
      taskId,
      at: this.cards.context().at,
      raw,
      summaries: summarizeSessionLine(raw),
    });
    if (lines.length > 0) this.feed.publish(cardId, { type: 'session_lines', lines });
  }

  /** Whether the task is still running: the user may have paused or killed it while its worktree was set up. */
  isRunning(cardId: CardId, taskId: TaskId): boolean {
    return this.cards.load(cardId).tasks.some((t) => t.id === taskId && t.status === 'running');
  }

  /** Records the tool servers the task's next session gets and skips, when they changed since its last session. */
  pickToolServers(cardId: CardId, taskId: TaskId, picked: TaskToolServers): void {
    const change = pickToolServers(this.cards.load(cardId), taskId, picked, this.cards.context());
    if (change.events.length > 0) this.cards.save(change);
  }

  /** Fails the running task without a session result, for example when its worktree could not be set up. */
  fail(cardId: CardId, message: string): Promise<void> {
    return this.end(cardId, { kind: 'failed', reason: { kind: 'session_error', message } });
  }

  /**
   * Ends the task from its session's exit, then checks the card's budget and the task's own cost limit as they are
   * now, so a limit the user changed while it ran applies.
   */
  async finish(cardId: CardId, taskId: TaskId, exit: SessionExit, maxTurns: number): Promise<void> {
    const outcome = taskOutcome(exit, this.log.lastResult(taskId), maxTurns);
    const card = this.cards.load(cardId);
    const lines = this.log.listForCard(cardId);
    const overCard = withinCostLimit(outcome, cardSpendUsd(lines), this.policy.costLimitUsd(card));
    const taskLimit = await this.policy.taskCostLimitUsd(runningTask(card).agent);
    const taskSpend = taskRunSpendUsd(this.cards.history(cardId), lines, taskId);
    return this.end(cardId, withinTaskCostLimit(overCard, taskSpend, taskLimit));
  }

  private async end(cardId: CardId, outcome: TaskOutcome): Promise<void> {
    const rules = await this.policy.rules(this.cards.load(cardId));
    // Loaded again after the wait, so the change applies to the card as it is now.
    const now = this.cards.load(cardId);
    const ctx = this.cards.context();
    const runMs = currentRunMs(this.cards.history(cardId), runningTask(now).id, ctx.at);
    const change = finishTask(now, outcome, ctx, { ...rules, runMs });
    const card = this.cards.save(change);
    const next = card.tasks.find((t) => t.status === 'running');
    const fix = change.events.find((e) => e.type === 'task.fix_requested');
    if (fix && next && agentCanFix(fix.reason)) {
      for (const listener of this.fixListeners) listener(card, workedTask(next), buildFixPrompt(fix.reason));
      return;
    }
    if (next) for (const listener of this.startedListeners) listener(card, workedTask(next));
    for (const listener of this.settledListeners) listener();
  }
}
