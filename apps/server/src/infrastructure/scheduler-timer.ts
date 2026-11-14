import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { IssueSync } from '../application/issue-sync.js';
import type { ScheduleRunner } from '../application/schedule-runner.js';
import type { TaskScheduler } from '../application/task-scheduler.js';

/**
 * Checks waiting cards again on a timer, so a hold for plan usage ends once its window resets, and makes the cards of
 * schedules whose runs are due: once at start, for runs missed while the server was off, then every minute. Each tick
 * also lets the GitHub Issues sync post its comments and, every few minutes, read the issues.
 */
export class SchedulerTimer implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly scheduler: TaskScheduler,
    private readonly schedules: ScheduleRunner,
    private readonly issues: IssueSync,
    private readonly everyMs = 60_000,
  ) {}

  onApplicationBootstrap(): void {
    void this.schedules.run();
    void this.issues.tick();
    this.timer = setInterval(() => {
      this.scheduler.fill();
      void this.schedules.run();
      void this.issues.tick();
    }, this.everyMs);
    // The timer alone never keeps the server running.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
