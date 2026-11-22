import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StatsView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { StatsController } from './stats.controller.js';

describe(StatsController.name, () => {
  let booted: BootedApp;

  beforeAll(async () => {
    booted = await bootApp();
  });

  afterAll(async () => {
    await booted.app.close();
  });

  it('gives every project its numbers over the last 30 days unless asked for another period', async () => {
    const month = (await (await fetch(`${booted.url}/stats`)).json()) as StatsView;
    expect(month).toMatchObject({ days: 30, all: { name: 'All projects', done: 0, spendUsd: 0 } });
    expect(month.projects.length).toBeGreaterThan(0);
    expect(month.all.spendOverTime).toHaveLength(10);
    const week = (await (await fetch(`${booted.url}/stats?days=7`)).json()) as StatsView;
    expect(week.days).toBe(7);
  });

  it('refuses a period the page does not offer', async () => {
    const response = await fetch(`${booted.url}/stats?days=14`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: 'Stats cover 7, 30 or 90 days' });
  });
});
