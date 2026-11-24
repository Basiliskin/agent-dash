import { Injectable } from '@nestjs/common';
import type { CapacityView, CardId, QueuedCardView } from '@agent-board/events';
import {
  nextTask,
  runningTask,
  startCard,
  type Card,
  type Change,
  type HeldStart,
  type Task,
  type Workspace,
} from '../domain/card.js';
import { activeTask, continuePausedTask, holdForSlot } from '../domain/control.js';
import { workedTask } from '../domain/review.js';
import {
  cardsToStart,
  heldForUsage,
  mustWaitForSlot,
  queuedCards,
  runningCount,
  type SchedulingLimits,
} from '../domain/scheduling.js';
import { CardAccess } from './card-access.js';
import { buildResumePrompt } from '../domain/task-prompt.js';
import { SessionLog } from './ports.js';
import { TaskLauncher } from './task-launcher.js';

/** How many cards may run at once, and the plan usage at which new starts wait. Set from the server's config. */
export class SchedulingSettings implements SchedulingLimits {
  constructor(
    readonly maxRunning: number,
    readonly usageHold: number,
  ) {}
}

/**
 * Starts Ready cards, and resumes paused tasks the user asked to continue, when there is room: when a card is moved
 * to Ready, when a task settles or is paused, resumed or killed, and on a timer (see `SchedulerTimer`). They wait
 * while all slots are taken or plan usage is too high.
 */
@Injectable()
export class TaskScheduler {
  constructor(
    private readonly cards: CardAccess,
    private readonly log: SessionLog,
    private readonly launcher: TaskLauncher,
    private readonly settings: SchedulingSettings,
  ) {
    launcher.whenTaskSettles(() => {
      this.fill();
    });
  }

  /** Starts as many waiting cards as the limits allow. */
  fill(): void {
    const now = this.cards.context().at;
    for (const card of cardsToStart(this.cards.all(), this.settings, this.log.latestUsage(), now)) this.start(card.id);
  }

  /** Where a task the card restarts with will work; nothing is created until it starts. */
  plan(card: Card, task: Task): Workspace {
    return this.launcher.plan(card, task);
  }

  /**
   * Saves a change that restarts a card from Needs review or Done, then starts its running task as `start` says.
   * When it must wait for a slot, the task is held instead and starts ahead of Ready cards once one frees.
   */
  restart(change: Change, start: HeldStart): Card {
    const ctx = this.cards.context();
    if (mustWaitForSlot(this.cards.all(), this.settings, this.log.latestUsage(), ctx.at)) {
      return this.cards.save(holdForSlot(change, start, ctx));
    }
    const running = this.cards.save(change);
    this.run(running, start);
    return running;
  }

  capacity(): CapacityView {
    const usage = this.log.latestUsage();
    const resetsAt = usage?.fiveHourResetsAt;
    return {
      running: runningCount(this.cards.all()),
      limit: this.settings.maxRunning,
      ...(usage ? { fiveHourUtilization: usage.fiveHourUtilization } : {}),
      ...(resetsAt === undefined ? {} : { fiveHourResetsAt: resetsAt }),
      usageHold: this.settings.usageHold,
      heldForUsage: heldForUsage(usage, this.settings, this.cards.context().at),
    };
  }

  /** The Ready cards in the order they start, and what each waits for. */
  queue(): QueuedCardView[] {
    return queuedCards(this.cards.all(), this.capacity().heldForUsage);
  }

  private start(cardId: CardId): void {
    const ready = this.cards.load(cardId);
    if (ready.column === 'running') {
      // A paused task the user asked to resume continues its own session with the time it has left; a held
      // restart starts as it was asked to.
      const start = activeTask(ready)?.heldStart ?? { kind: 'resume', prompt: buildResumePrompt(ready.work.kind) };
      const { task, ...change } = continuePausedTask(ready, this.cards.context());
      this.run(this.cards.save(change), start, task);
      return;
    }
    const workspace = this.launcher.plan(ready, nextTask(ready));
    const running = this.cards.save(startCard(ready, workspace, this.cards.context()));
    this.run(running, { kind: 'launch' });
  }

  /** Starts the card's task in the background, since setting up a worktree can take a while. */
  private run(card: Card, start: HeldStart, task = workedTask(runningTask(card))): void {
    if (start.kind === 'launch') void this.launcher.launch(card, task, start.note);
    else void this.launcher.resume(card, task, start.prompt);
  }
}
