// A schedule due at boot makes its card straight in Ready, and the board lists schedules with their next run.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, ScheduleView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
const now = new Date();
const dueNow = `${String(now.getMinutes())} ${String(now.getHours())} * * *`;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'schedules-'));
  const card = { title: 'Daily notes', goal: 'Write the day’s notes', agent: 'builder', work: 'general' };
  writeFileSync(join(dir, 'daily.json'), JSON.stringify({ cron: dueNow, ...card }));
  writeFileSync(join(dir, 'broken.json'), JSON.stringify({ cron: dueNow }));
  booted = await bootApp({ AGENT_BOARD_SCHEDULES_DIR: dir, FAKE_CLAUDE_REPORT: '# Notes' });
});

afterAll(async () => {
  await booted.app.close();
});

async function get<T>(path: string): Promise<T> {
  return (await (await fetch(`${booted.url}${path}`)).json()) as T;
}

async function scheduledCard(): Promise<CardDetailView> {
  for (let i = 0; i < 200; i += 1) {
    const id = (await get<CardSummaryView[]>('/cards')).find((c) => c.title === 'Daily notes')?.id;
    if (id !== undefined) {
      const card = await get<CardDetailView>(`/cards/${id}`);
      if (card.column === 'needs_review') return card;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the schedule never made its card');
}

describe('schedules', () => {
  it('makes a due schedule’s card at start, runs it without a move to Ready, and lists the schedules', async () => {
    const card = await scheduledCard();
    expect(card).toMatchObject({ schedule: 'daily', work: 'general' });
    const trace = await get<{ text: string }[]>(`/cards/${card.id}/trace`);
    expect(trace.map((e) => e.text).slice(0, 3)).toEqual([
      'Created by schedule daily with builder',
      'Moved to Ready',
      'Started',
    ]);

    const schedules = await get<ScheduleView[]>('/schedules');
    expect(schedules).toEqual([
      {
        name: 'broken',
        cron: '',
        title: '',
        goal: '',
        work: 'repo',
        nextRuns: [],
        cards: [],
        problem: 'schedules/broken.json: needs "title": a line of text',
      },
      expect.objectContaining({
        name: 'daily',
        cron: dueNow,
        cards: [expect.objectContaining({ cardId: card.id }) as unknown],
        nextRuns: expect.arrayContaining([expect.any(String)]) as unknown,
      }),
    ]);
  });
});
