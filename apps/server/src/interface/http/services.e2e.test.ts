// Services end to end: the Projects page lists every file in services/, a project ticks the ones it uses, and a restore
// brings the ticks back, or leaves them alone when the backup is older than services.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BackupFile, ProjectView, RestorePreviewView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

const ADMIN = 'e2e-admin-login';
const REDIS = { description: 'Redis', host: '127.0.0.1', port: 6380, drop: ['x', '{{task}}'], env: { P: '{{task}}' } };

let booted: BootedApp;
/** Every answer's text, to check the admin login is in none. */
const answers: string[] = [];

beforeAll(async () => {
  const services = mkdtempSync(join(tmpdir(), 'board-services-'));
  const admin = { variable: 'E2E_DB_ADMIN', as: 'DB_PWD' };
  writeFileSync(join(services, 'mysql.json'), JSON.stringify({ ...REDIS, description: 'MySQL', admin }));
  writeFileSync(join(services, 'odd.json'), JSON.stringify({ ...REDIS, admin, port: 'x' }));
  writeFileSync(join(services, 'redis.json'), JSON.stringify(REDIS));
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0', AGENT_BOARD_SERVICES_DIR: services, E2E_DB_ADMIN: ADMIN });
});

afterAll(async () => {
  await booted.app.close();
});

async function send(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  answers.push(text);
  return { status: response.status, body: JSON.parse(text) as unknown };
}

const project = async () => ((await send('GET', '/projects')).body as ProjectView[])[0];

describe('services', () => {
  it('lists every file in services/, with why one cannot be used', async () => {
    expect((await send('GET', '/services')).body).toEqual([
      { name: 'mysql', description: 'MySQL' },
      { name: 'odd', problem: 'it needs "port": a whole number from 1 to 65535' },
      { name: 'redis', description: 'Redis' },
    ]);
  });

  it('ticks a project’s services, refusing an unknown one (409), no change (409) and a bad body (400)', async () => {
    const before = await project();
    expect(before?.services).toEqual([]);
    const path = `/projects/${String(before?.id)}/services`;
    expect((await send('PUT', path, { services: ['redis', 'mysql'] })).body).toMatchObject({
      services: ['mysql', 'redis'],
    });
    expect((await send('PUT', path, { services: ['mysql', 'redis'] })).status).toBe(409);
    expect((await send('PUT', path, { services: ['postgres'] })).status).toBe(409);
    expect((await send('PUT', path, { services: 'mysql' })).status).toBe(400);
    expect((await send('PUT', '/projects/missing/services', { services: [] })).status).toBe(404);
    expect((await project())?.services).toEqual(['mysql', 'redis']);
  });

  it('restores the ticks a backup holds, and leaves them alone for a backup older than services', async () => {
    const picks = { settings: false, projects: true, schedules: false, webhooks: false, secrets: false };
    const file = (await send('POST', '/backup', { picks })).body as BackupFile;
    const saved = file.projects?.[0];
    expect(saved?.services).toEqual(['mysql', 'redis']);
    const mine = await project();
    const take = [{ key: `project:${String(mine?.name).toLowerCase()}` }];
    await send('PUT', `/projects/${String(mine?.id)}/services`, { services: ['redis'] });

    const old = { ...file, projects: [{ ...saved, services: undefined, description: 'From before services' }] };
    expect((await send('POST', '/restore', { file: old, take })).body).toMatchObject({ failed: [] });
    expect(await project()).toMatchObject({ description: 'From before services', services: ['redis'] });
    const preview = (await send('POST', '/restore/preview', { file: old })).body as RestorePreviewView;
    expect(preview.items.map((item) => item.kind)).toEqual(['same']);

    expect((await send('POST', '/restore', { file, take })).body).toMatchObject({ failed: [] });
    expect((await project())?.services).toEqual(['mysql', 'redis']);
  });

  it('never answers with the admin login', () => {
    expect(answers.length).toBeGreaterThan(10);
    expect(answers.join()).not.toContain(ADMIN);
  });
});
