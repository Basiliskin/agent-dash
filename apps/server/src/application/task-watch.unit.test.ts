import { describe, expect, it } from 'vitest';
import type { SessionLineSummary } from '@agent-board/events';
import { createCard, moveCardToReady } from '../domain/card.js';
import { pauseTask, requestResume } from '../domain/control.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { StuckSettings, TaskWatch } from './task-watch.js';

/** A card whose builder task the scheduler started at 10:00. */
async function running(app: FakeApp, title = 'A'): Promise<string> {
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const card = app.cards.save(
    createCard({ title, goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
  );
  app.cards.save(moveCardToReady(card, app.cards.context()));
  app.scheduler.fill();
  await settle();
  return card.id;
}

function say(app: FakeApp, cardId: string, at: string, ...summaries: SessionLineSummary[]): void {
  const taskId = app.store.get(cardId)?.tasks[0]?.id ?? '';
  app.log.append({ cardId, taskId, at, raw: '', summaries });
}

const ls: SessionLineSummary = { kind: 'tool_call', toolName: 'Bash', text: 'ls' };

describe(TaskWatch.name, () => {
  it('lists a running task with its run time, turns, card cost and quiet time', async () => {
    const app = fakeApp();
    const id = await running(app);
    await running(app, 'Waiting'); // starts too: the fake allows two
    app.cards.save(
      createCard(
        { title: 'Idle', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'B' }] },
        app.cards.context(),
      ),
    );
    say(app, id, '2026-11-13T10:01:00.000Z', { kind: 'assistant_text', text: 'Looking' }, ls);
    say(app, id, '2026-11-13T10:02:00.000Z', { kind: 'result', text: 'ok', costUsd: 0.25 });
    app.clock.at = '2026-11-13T10:03:00.000Z';

    const [row] = app.watch.fleet();

    expect(row).toEqual({
      cardId: id,
      cardTitle: 'A',
      taskId: app.store.get(id)?.tasks[0]?.id,
      agent: 'builder',
      status: 'running',
      runMs: 180_000,
      turns: 1,
      cardCostUsd: 0.25,
      cardCostLimitUsd: 5,
      quietMs: 60_000,
      taskTitle: 'Build',
      step: 1,
      steps: 1,
      now: 'ls',
      said: 'Looking',
    });
    expect(app.watch.fleet()).toHaveLength(2);
    expect(app.watch.glance(app.cards.load(id))).toEqual({ runMs: 180_000, now: 'ls' });
    const idle = app.store.list().find((c) => c.title === 'Idle');
    expect(idle && app.watch.glance(idle)).toEqual({});
  });

  it('flags a task that has been quiet too long, or repeats one tool call', async () => {
    const app = fakeApp();
    const quiet = await running(app, 'Quiet');
    const looping = await running(app, 'Looping');
    say(app, looping, '2026-11-13T10:01:00.000Z', ls);
    say(app, looping, '2026-11-13T10:02:00.000Z', ls);
    say(app, looping, '2026-11-13T10:03:00.000Z', ls);
    app.clock.at = '2026-11-13T10:05:00.000Z';

    expect(app.watch.fleet().map((r) => r.stuck)).toEqual(['quiet', 'looping']);
    expect(app.watch.glance(app.cards.load(quiet)).flag).toBe('looks_stuck');
  });

  it('shows a paused task with the time it ran, never as stuck, and whether it waits to resume', async () => {
    const app = fakeApp();
    const id = await running(app);
    app.clock.at = '2026-11-13T11:00:00.000Z';
    const paused = app.cards.save(pauseTask(app.cards.load(id), 90_000, app.cards.context()));

    expect(app.watch.fleet()[0]).toMatchObject({ status: 'paused', runMs: 90_000, quietMs: 0 });
    expect(app.watch.fleet()[0]).not.toHaveProperty('stuck');
    expect(app.watch.glance(paused)).toEqual({ runMs: 90_000, flag: 'paused' });

    app.cards.save(requestResume(paused, app.cards.context()));
    expect(app.watch.fleet()[0]?.resumeRequested).toBe(true);
  });

  it('takes its limits from the stuck settings', () => {
    const settings = new StuckSettings(5, 3);
    expect([settings.quietMinutes, settings.repeats]).toEqual([5, 3]);
  });
});
