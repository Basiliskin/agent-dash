// A routine due at boot makes its briefing, Run now makes another, and briefings are marked Read.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Briefing, RoutineView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { BriefingsController, RoutinesController } from './routines.controller.js';

let booted: BootedApp;
const now = new Date();
const dueNow = `${String(now.getMinutes())} ${String(now.getHours())} * * *`;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'routines-'));
  writeFileSync(join(dir, 'morning.json'), JSON.stringify({ cron: dueNow, title: 'Morning', instructions: 'Reviews' }));
  writeFileSync(join(dir, 'broken.json'), JSON.stringify({ cron: dueNow, title: 'Broken' }));
  // No tools folder, so Jira is not connected whatever files this machine has.
  booted = await bootApp({ AGENT_BOARD_ROUTINES_DIR: dir, AGENT_BOARD_TOOLS_DIR: join(dir, 'none') });
});

afterAll(async () => {
  await booted.app.close();
});

async function call(path: string, method = 'GET'): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${booted.url}${path}`, { method });
  return { status: response.status, body: await response.json() };
}

async function morning(briefings: number): Promise<RoutineView> {
  for (let i = 0; i < 200; i += 1) {
    const view = ((await call('/routines')).body as RoutineView[]).find((r) => r.name === 'morning');
    if (view?.briefings.length === briefings && view.makingSince === undefined) return view;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`morning never had ${String(briefings)} briefings`);
}

describe(`${RoutinesController.name} and ${BriefingsController.name}`, () => {
  it('makes a due briefing at start, runs a routine now, and marks briefings Read', async () => {
    const first = await morning(1);
    expect(first.monthSpendUsd).toBe(0.21);
    const [made] = first.briefings;
    expect(made).toMatchObject({ status: 'complete', needsYou: 1, costUsd: 0.21 });
    const briefing = (await call(`/briefings/${String(made?.id)}`)).body as Briefing;
    expect(briefing.needsYou[0]?.key).toBe('https://github.com/owner/repo/pull/7');
    expect(briefing.needsYou[0]?.change).toEqual({ kind: 'new' });
    expect(briefing.notConnected).toMatchObject([{ source: 'jira' }]);
    expect(briefing).not.toHaveProperty('readAt');

    const run = await call('/routines/morning/run', 'POST');
    expect(run.status).toBe(202);
    expect(run.body).toMatchObject([
      { name: 'broken', problem: 'it needs "instructions": text', briefings: [] },
      { name: 'morning', makingSince: expect.any(String) as unknown },
    ]);
    const second = (await morning(2)).briefings[0];
    expect(second).not.toHaveProperty('dueAt');
    const again = (await call(`/briefings/${String(second?.id)}`)).body as Briefing;
    expect(again.needsYou[0]?.change?.kind).toBe('still_open');

    const read = await call(`/briefings/${String(second?.id)}/read`, 'POST');
    expect(read).toMatchObject({ status: 200, body: { readAt: expect.any(String) as unknown } });
    const all = await call('/briefings/read', 'POST');
    expect(all.status).toBe(200);
    expect((all.body as RoutineView[])[1]?.briefings.every((b) => b.readAt !== undefined)).toBe(true);
  });

  it('answers 404 for an unknown routine or briefing, and 409 for a routine that cannot be used', async () => {
    expect((await call('/routines/none/run', 'POST')).status).toBe(404);
    expect((await call('/briefings/none')).status).toBe(404);
    expect((await call('/briefings/none/read', 'POST')).status).toBe(404);
    expect(await call('/routines/broken/run', 'POST')).toMatchObject({ status: 409 });
  });
});
