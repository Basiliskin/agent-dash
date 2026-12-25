// A task's database end to end, on a service whose "databases" are files: made before the task, dropped when its card is
// approved, and swept at the next start when the drop failed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, ProjectView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
let server: Server;

afterEach(async () => {
  await booted.app.close();
  await new Promise((resolve) => server.close(resolve));
});

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.status).toBeLessThan(300);
  return (await response.json()) as T;
}

/** A services folder with one service that keeps each database as a file in `databases`. */
async function fileService(databases: string): Promise<string> {
  server = createServer((socket) => socket.end());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const services = mkdtempSync(join(tmpdir(), 'board-services-'));
  const sh = (script: string) => ['/bin/sh', '-c', script, 'sh', `${databases}/{{task}}`];
  const service = {
    host: '127.0.0.1',
    port: (server.address() as AddressInfo).port,
    create: sh('echo made > "$1"'),
    drop: sh(`cd "${databases}" && rm -f "$1"`),
    list: ['ls', databases],
    env: { DB_DATABASE: '{{task}}' },
  };
  writeFileSync(join(services, 'files.json'), JSON.stringify(service));
  return services;
}

const lines = async (cardId: string) => JSON.stringify(await call('GET', `/cards/${cardId}/trace`));

describe('the cleanup of a task’s databases', () => {
  it('approves a card whose drop fails, and drops what is left at the next start', async () => {
    const databases = join(mkdtempSync(join(tmpdir(), 'board-dbs-')), 'dbs');
    const away = `${databases}-away`;
    mkdirSync(databases);
    const env = { FAKE_CLAUDE_DELAY_MS: '0', AGENT_BOARD_SERVICES_DIR: await fileService(databases) };
    booted = await bootApp(env);
    const [project] = await call<ProjectView[]>('GET', '/projects');
    await call('PUT', `/projects/${String(project?.id)}/services`, { services: ['files'] });

    const run = async () => {
      const tasks = [{ agent: 'builder', title: 'Build' }];
      const { id } = await call<{ id: string }>('POST', '/cards', { title: 'T', goal: 'G', tasks });
      await call('POST', `/cards/${id}/ready`);
      await vi.waitFor(
        async () => {
          expect((await call<CardDetailView>('GET', `/cards/${id}`)).column).toBe('needs_review');
        },
        { timeout: 15_000, interval: 50 },
      );
      return id;
    };
    const approved = await run();
    expect(readdirSync(databases)).toHaveLength(1);
    await call('POST', `/cards/${approved}/approve`, { withoutChanges: true });
    expect(readdirSync(databases)).toEqual([]);
    expect(await lines(approved)).toContain('Service files: dropped task_');

    const failing = await run();
    writeFileSync(join(databases, 'shop'), '');
    renameSync(databases, away);
    expect(await call('POST', `/cards/${failing}/approve`, { withoutChanges: true })).toMatchObject({ column: 'done' });
    expect(await lines(failing)).toMatch(/Service files: could not drop task_\w+ on 127\.0\.0\.1:\d+: exit code \d+, /);
    renameSync(away, databases);
    expect(readdirSync(databases)).toHaveLength(2);

    const { dataDir, repo } = booted;
    await booted.app.close();
    booted = await bootApp({ ...env, AGENT_BOARD_DATA_DIR: dataDir, AGENT_BOARD_REPO: repo });
    await vi.waitFor(
      () => {
        expect(readdirSync(databases)).toEqual(['shop']);
      },
      { timeout: 5_000 },
    );
    await vi.waitFor(async () => {
      expect(await lines(failing)).toContain('Service files: dropped task_');
    });
  }, 60_000);
});
