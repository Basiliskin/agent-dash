import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import type { TaskScheduler } from '../application/task-scheduler.js';

/** Checks waiting cards again on a timer, so a hold for plan usage ends once its window resets. */
export class SchedulerTimer implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly scheduler: TaskScheduler,
    private readonly everyMs = 60_000,
  ) {}

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.scheduler.fill();
    }, this.everyMs);
    // The timer alone never keeps the server running.
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }
}
