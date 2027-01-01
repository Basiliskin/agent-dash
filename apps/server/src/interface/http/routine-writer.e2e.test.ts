// New routine: the routine writer drafts it, a trial briefing is made from the draft, and Save writes the file.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RoutineTrialView, RoutineView, RoutineWriterReply } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
const dir = mkdtempSync(join(tmpdir(), 'routines-'));

beforeAll(async () => {
  booted = await bootApp({
    AGENT_BOARD_ROUTINES_DIR: dir,
    AGENT_BOARD_TOOLS_DIR: join(dir, 'none'),
    FAKE_CLAUDE_DRAFT_FIXTURE: 'routine-writer.json',
  });
});

afterAll(async () => {
  delete process.env['FAKE_CLAUDE_DRAFT_FIXTURE'];
  await booted.app.close();
});

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function madeTrial(id: string): Promise<RoutineTrialView> {
  for (let i = 0; i < 200; i += 1) {
    const trial = (await call('GET', `/routines/trials/${id}`)).body as RoutineTrialView;
    if (trial.briefing) return trial;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the trial was never made');
}

describe('New routine', () => {
  it('drafts, tries, saves, changes and deletes a routine', async () => {
    const asked = await call('POST', '/routines/writer', { messages: [{ from: 'user', text: 'My reviews, daily' }] });
    expect(asked.status).toBe(200);
    const { text, draft } = asked.body as RoutineWriterReply;
    expect(text).toBe('I will check at 9 on weekdays.');
    expect(draft).toMatchObject({ name: 'reviews', model: 'sonnet', costLimitUsd: 1 });

    const started = await call('POST', '/routines/trials', draft);
    expect(started.status).toBe(202);
    const { briefing } = await madeTrial((started.body as RoutineTrialView).id);
    expect(briefing).toMatchObject({ routine: 'reviews', status: 'complete', costUsd: 0.21 });
    expect((await call('GET', '/routines')).body).toEqual([]);

    const saved = await call('POST', '/routines', draft);
    expect(saved).toMatchObject({ status: 201, body: [{ name: 'reviews', settings: { title: 'Reviews' } }] });
    const file = JSON.parse(readFileSync(join(dir, 'reviews.json'), 'utf8')) as Record<string, unknown>;
    expect(Object.keys(file)).toEqual(['title', 'cron', 'instructions', 'model', 'costLimitUsd']);
    expect((await call('POST', '/routines', draft)).status).toBe(409);

    const changed = await call('PUT', '/routines/reviews', { ...file, title: 'My reviews' });
    expect((changed.body as RoutineView[])[0]?.settings?.title).toBe('My reviews');
    expect((await call('DELETE', '/routines/reviews')).body).toEqual([]);
    expect(existsSync(join(dir, 'reviews.json'))).toBe(false);
  });

  it('answers 404 for an unknown routine or trial, and 409 for a file its reader would refuse', async () => {
    const fields = { title: 'A', cron: '0 9 * * *', instructions: 'Reviews' };
    expect((await call('PUT', '/routines/none', fields)).status).toBe(404);
    expect((await call('DELETE', '/routines/none')).status).toBe(404);
    expect((await call('GET', '/routines/trials/none')).status).toBe(404);
    expect((await call('POST', '/routines', { ...fields, name: 'a', tools: ['Bash'] })).status).toBe(409);
    expect((await call('POST', '/routines', { ...fields, name: '../a' })).status).toBe(409);
    expect((await call('POST', '/routines/trials', { ...fields, name: 'a', cron: 'daily' })).status).toBe(409);
  });

  it('refuses a cost limit JSON cannot hold, leaving a working routine as it was', async () => {
    const good = { title: 'Good', cron: '0 9 * * *', instructions: 'Reviews' };
    expect((await call('POST', '/routines', { ...good, name: 'good' })).status).toBe(201);
    const body = '{"title":"T","cron":"0 9 * * *","instructions":"I","costLimitUsd":1e999}';
    const response = await fetch(`${booted.url}/routines/good`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(response.status).toBe(409);
    expect((await call('GET', '/routines')).body).toMatchObject([{ name: 'good', settings: { title: 'Good' } }]);
    expect((await call('DELETE', '/routines/good')).status).toBe(200);
  });

  it('makes one of several routines created at once with the same name, and refuses the others', async () => {
    const fields = { name: 'twin', cron: '0 9 * * *', instructions: 'Reviews' };
    const made = await Promise.all(['T1', 'T2', 'T3'].map((title) => call('POST', '/routines', { ...fields, title })));
    expect(made.map((m) => m.status).sort()).toEqual([201, 409, 409]);
    await call('DELETE', '/routines/twin');
  });

  it('refuses a name too long for a file, for a trial as for a save', async () => {
    const draft = { name: 'a'.repeat(251), title: 'A', cron: '0 9 * * *', instructions: 'Reviews' };
    for (const path of ['/routines/trials', '/routines']) {
      const refused = await call('POST', path, draft);
      expect(refused.status).toBe(409);
      expect(JSON.stringify(refused.body)).toContain('at most 250 characters');
    }
  });
});
