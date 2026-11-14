import { Injectable } from '@nestjs/common';
import { parseCron } from '../domain/cron.js';
import { decideRun, skipRun } from '../domain/schedule-runs.js';
import { CardAccess } from './card-access.js';
import { NewCards } from './new-cards.js';
import { ScheduleCatalog, type Schedule } from './ports.js';
import { TaskScheduler } from './task-scheduler.js';

/**
 * Makes each schedule's card when its run is due, and moves it straight to Ready; or records the skip when the
 * schedule's previous card is not Done. Runs at start, for runs missed while the server was off, and every minute.
 */
@Injectable()
export class ScheduleRunner {
  /** Why each schedule's last run failed, by name, until one succeeds. */
  private readonly failures = new Map<string, string>();
  /** A run still going when the next tick comes; the tick waits for it instead of making the same card twice. */
  private current: Promise<void> | undefined;

  constructor(
    private readonly catalog: ScheduleCatalog,
    private readonly newCards: NewCards,
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
  ) {}

  run(): Promise<void> {
    this.current ??= this.runAll().finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async runAll(): Promise<void> {
    for (const file of await this.catalog.list()) {
      if ('schedule' in file) await this.runOne(file.schedule);
    }
    this.scheduler.fill();
  }

  /** Why the schedule's last run failed, if it did. */
  failure(name: string): string | undefined {
    return this.failures.get(name);
  }

  private async runOne(schedule: Schedule): Promise<void> {
    try {
      const now = new Date(this.cards.context().at);
      const decision = decideRun(schedule.name, parseCron(schedule.cron), this.cards.all(), now);
      if (decision.kind === 'skip') this.cards.save(skipRun(decision.openCard, decision.dueAt, this.cards.context()));
      if (decision.kind === 'run') {
        const scheduledRun = { schedule: schedule.name, dueAt: decision.dueAt };
        this.cards.save(await this.newCards.readyChange(schedule.card, { scheduledRun }));
      }
      this.failures.delete(schedule.name);
    } catch (error) {
      this.failures.set(schedule.name, (error as Error).message);
    }
  }
}
