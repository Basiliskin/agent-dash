// The Schedules page makes, changes and deletes schedule and webhook files: each answer is the list as it now
// stands, a webhook made there gets a secret the board keeps that its call works with, and bad input is refused.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ScheduleView, WebhookView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { SchedulesController } from './schedules.controller.js';
import { SECRET_HEADER } from './webhooks.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_REPORT: '# Why' });
});

afterAll(async () => {
  await booted.app.close();
});

function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function json<T>(response: Response): Promise<T> {
  expect(response.status).toBeLessThan(300);
  return (await response.json()) as T;
}

const CARD = { title: 'Check deps', goal: 'List outdated packages', agent: 'investigator', work: 'general' };

describe(SchedulesController.name, () => {
  it('makes, changes and deletes a schedule file, answering with every schedule', async () => {
    const dir = process.env['AGENT_BOARD_SCHEDULES_DIR'] ?? '';
    const made = await json<ScheduleView[]>(
      await send('POST', '/schedules', { name: 'weekly', cron: '0 9 * * 1', ...CARD }),
    );
    expect(made).toEqual([expect.objectContaining({ name: 'weekly', cron: '0 9 * * 1', goal: CARD.goal }) as unknown]);
    expect(JSON.parse(readFileSync(join(dir, 'weekly.json'), 'utf8'))).toEqual({ cron: '0 9 * * 1', ...CARD });
    const edited = await json<ScheduleView[]>(await send('PUT', '/schedules/weekly', { cron: '0 6 * * *', ...CARD }));
    expect(edited[0]?.cron).toBe('0 6 * * *');
    expect(await json<ScheduleView[]>(await send('DELETE', '/schedules/weekly'))).toEqual([]);
    expect(existsSync(join(dir, 'weekly.json'))).toBe(false);
  });

  it('refuses a bad body, a taken or missing name, and a card that could not be made', async () => {
    await json(await send('POST', '/schedules', { name: 'taken', cron: '0 9 * * 1', ...CARD }));
    const status = async (method: string, path: string, body?: unknown) => (await send(method, path, body)).status;
    expect(await status('POST', '/schedules', { name: 'x', ...CARD })).toBe(400);
    expect(await status('POST', '/schedules', { name: 'taken', cron: '0 9 * * 1', ...CARD })).toBe(409);
    expect(await status('POST', '/schedules', { name: 'x', cron: 'daily', ...CARD })).toBe(409);
    expect(await status('POST', '/schedules', { name: 'x', cron: '0 9 * * 1', ...CARD, agent: 'ghost' })).toBe(400);
    expect(await status('PUT', '/schedules/ghost', { cron: '0 9 * * 1', ...CARD })).toBe(404);
    expect(await status('DELETE', '/schedules/ghost')).toBe(404);
  });
});

describe('webhooks made on the Schedules page', () => {
  it('get a secret the board keeps, shown on the page, that the call works with, and can be renewed', async () => {
    const [made] = await json<WebhookView[]>(await send('POST', '/webhooks', { name: 'build-failed', ...CARD }));
    expect(made).toMatchObject({ name: 'build-failed', goal: CARD.goal });
    const secret = made?.secret ?? '';
    expect(secret).toHaveLength(32);
    expect(existsSync(join(booted.dataDir, 'webhook-secrets', 'build-failed'))).toBe(true);
    expect(
      readFileSync(join(process.env['AGENT_BOARD_WEBHOOKS_DIR'] ?? '', 'build-failed.json'), 'utf8'),
    ).not.toContain(secret);
    expect((await send('POST', '/webhooks/build-failed', {}, { [SECRET_HEADER]: secret })).status).toBe(202);

    const [renewed] = await json<WebhookView[]>(await send('POST', '/webhooks/build-failed/secret'));
    expect(renewed?.secret).not.toBe(secret);
    expect((await send('POST', '/webhooks/build-failed', {}, { [SECRET_HEADER]: secret })).status).toBe(401);

    const [edited] = await json<WebhookView[]>(
      await send('PUT', '/webhooks/build-failed', { ...CARD, title: 'Broke' }),
    );
    expect([edited?.title, edited?.secret]).toEqual(['Broke', renewed?.secret]);
    expect(await json<WebhookView[]>(await send('DELETE', '/webhooks/build-failed'))).toEqual([]);
    expect(existsSync(join(booted.dataDir, 'webhook-secrets', 'build-failed'))).toBe(false);
    expect((await send('POST', '/webhooks/build-failed/secret')).status).toBe(404);
  });
});
