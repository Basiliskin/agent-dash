import { describe, expect, it } from 'vitest';
import type { ScheduleRunner } from '../application/schedule-runner.js';
import type { TaskScheduler } from '../application/task-scheduler.js';
import { SchedulerTimer } from './scheduler-timer.js';

describe(SchedulerTimer.name, () => {
  it('runs due schedules at start and on every tick, and starts waiting cards on every tick, until shutdown', async () => {
    let fills = 0;
    let runs = 0;
    const scheduler = { fill: () => (fills += 1) } as unknown as TaskScheduler;
    const schedules = { run: () => Promise.resolve((runs += 1)) } as unknown as ScheduleRunner;
    const timer = new SchedulerTimer(scheduler, schedules, 20);

    timer.onApplicationBootstrap();
    await new Promise((resolve) => setTimeout(resolve, 75));
    timer.onApplicationShutdown();
    const seen = fills;
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(seen).toBeGreaterThanOrEqual(2);
    expect(fills).toBe(seen);
    expect(runs).toBe(seen + 1);
  });
});
