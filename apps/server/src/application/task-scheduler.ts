import { Injectable } from '@nestjs/common';
import type { CapacityView, CardId, QueuedCardView } from '@agent-board/events';
import { nextTask, runningTask, startCard } from '../domain/card.js';
import { continuePausedTask } from '../domain/control.js';
import { workedTask } from '../domain/review.js';
import { cardsToStart, heldForUsage, queuedCards, runningCount, type SchedulingLimits } from '../domain/scheduling.js';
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
      // A paused task the user asked to resume: it continues its own session with the time it has left.
      const { task, ...change } = continuePausedTask(ready, this.cards.context());
      void this.launcher.resume(this.cards.save(change), task, buildResumePrompt(ready.work.kind));
      return;
    }
    const workspace = this.launcher.plan(ready, nextTask(ready));
    const running = this.cards.save(startCard(ready, workspace, this.cards.context()));
    // Setting up the worktree can take a while, so it runs in the background.
    void this.launcher.launch(running, workedTask(runningTask(running)));
  }
}
