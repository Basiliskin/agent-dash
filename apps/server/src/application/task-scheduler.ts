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
import { activeTask, bumpTask, continuePausedTask, currentRunMs, holdForSlot } from '../domain/control.js';
import { workedTask } from '../domain/review.js';
import {
  cardToBump,
  cardsToStart,
  heldForUsage,
  mustWaitForSlot,
  queuedCards,
  runningCount,
  type ProjectLimits,
  type SchedulingLimits,
} from '../domain/scheduling.js';
import { CardAccess } from './card-access.js';
import { buildResumePrompt } from '../domain/task-prompt.js';
import { ProjectStore, SessionLog } from './ports.js';
import { TaskLauncher } from './task-launcher.js';

/**
 * How many cards may run at once and the plan usage at which new starts wait, set from the server's config, and each
 * project's limit on its working cards, read from its settings each time.
 */
export class SchedulingSettings implements SchedulingLimits {
  constructor(
    readonly maxRunning: number,
    readonly usageHold: number,
    private readonly projectStore: ProjectStore,
  ) {}

  get projects(): ProjectLimits {
    const limited = this.projectStore.list().flatMap((p) => (p.limit === undefined ? [] : [[p.id, p.limit] as const]));
    return new Map(limited);
  }
}

/**
 * Starts Ready cards, and resumes paused tasks the user asked to continue, when there is room: when a card is moved
 * to Ready (by its project's Backlog setting too), when a task settles or is paused, resumed or killed, when a
 * project's limit changes, and on a timer (see `SchedulerTimer`). They wait while all slots are taken or plan usage is
 * too high, and a Ready card also while its project has as many working cards as its limit.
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
    // A card its project moved to Ready as it was made starts at once when a slot is free.
    cards.onSaved((change) => {
      if (change.events.some((e) => e.type === 'card.moved_to_ready' && e.byProject === true)) this.fill();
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
    return this.startNow(change, start);
  }

  private startNow(change: Change, start: HeldStart): Card {
    const running = this.cards.save(change);
    this.run(running, start);
    return running;
  }

  /** Stops the card's running session and pauses its task, queued to resume first, for card `byCardId`. */
  private async bump(card: Card, byCardId: CardId): Promise<void> {
    const taskId = runningTask(card).id;
    await this.launcher.stop(taskId);
    const ctx = this.cards.context();
    const now = this.cards.load(card.id);
    // The task may have settled while its session was stopping; then there is nothing left to pause.
    const task = activeTask(now);
    if (task?.id !== taskId || task.status !== 'running') return;
    this.cards.save(bumpTask(now, currentRunMs(this.cards.history(card.id), taskId, ctx.at), byCardId, ctx));
  }

  /**
   * Like `restart`, for a card in To merge reopened with a conflict task, which goes ahead of every other card: it
   * takes a free slot even when paused tasks wait for one, and with none free the server pauses the running task
   * least far through its chain (bumps it) to make room. That task resumes first once a slot frees. The conflict task
   * is held only while plan usage holds new starts, or when every running card is itself resolving conflicts.
   */
  async restartFirst(change: Change, start: HeldStart): Promise<Card> {
    const ctx = this.cards.context();
    const cards = this.cards.all();
    const usageHolds = heldForUsage(this.log.latestUsage(), this.settings, ctx.at);
    if (!usageHolds && runningCount(cards) < this.settings.maxRunning) return this.startNow(change, start);
    const victim = usageHolds ? undefined : cardToBump(cards);
    if (!victim) return this.cards.save(holdForSlot(change, start, ctx));
    await this.bump(victim, change.card.id);
    return this.startNow(change, start);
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
    return queuedCards(this.cards.all(), this.capacity().heldForUsage, this.settings.projects);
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
    else if (start.kind === 'fresh') void this.launcher.fresh(card, task, start.brief);
    else void this.launcher.resume(card, task, start.prompt);
  }
}
