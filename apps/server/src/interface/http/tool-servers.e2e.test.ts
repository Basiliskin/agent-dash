// Tool servers end to end: the Projects page's picker lists every file in tools/, and a project ticks its
// per-project servers on.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectView, ToolServerView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  const tools = mkdtempSync(join(tmpdir(), 'board-tools-'));
  const db = { url: 'https://db.dev/mcp', type: 'http', headers: { Authorization: 'E2E_DB_TOKEN' }, tools: ['query'] };
  writeFileSync(join(tools, 'db.json'), JSON.stringify({ ...db, perProject: true }));
  writeFileSync(join(tools, 'browser.json'), JSON.stringify({ command: 'srv', tools: ['open'] }));
  writeFileSync(join(tools, 'vault.json'), JSON.stringify({ ...db, perProject: true, headers: { A: 'E2E_UNSET' } }));
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0', AGENT_BOARD_TOOLS_DIR: tools, E2E_DB_TOKEN: 'Bearer t' });
});

afterAll(async () => {
  await booted.app.close();
});

const send = (method: string, path: string, body?: unknown) =>
  fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async <T>(response: Response): Promise<T> => (await response.json()) as T;

describe('tool servers', () => {
  it('lists every file in tools/, per-project or always on, with why one cannot be used', async () => {
    expect(await json<ToolServerView[]>(await send('GET', '/tool-servers'))).toEqual([
      { name: 'browser', perProject: false },
      { name: 'db', perProject: true, remote: true },
      { name: 'vault', perProject: true, problem: "its header A needs E2E_UNSET set in the server's environment" },
    ]);
  });

  it('ticks a project’s per-project servers on, refusing a board-wide one (409) and a bad body (400)', async () => {
    const [project] = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(project?.toolServers).toEqual([]);
    const path = `/projects/${String(project?.id)}/tool-servers`;
    const set = await send('PUT', path, { toolServers: ['vault', 'db'] });
    expect((await json<ProjectView>(set)).toolServers).toEqual(['db', 'vault']);
    expect((await send('PUT', path, { toolServers: ['browser'] })).status).toBe(409);
    expect((await send('PUT', path, { toolServers: 'db' })).status).toBe(400);
    expect((await send('PUT', '/projects/missing/tool-servers', { toolServers: [] })).status).toBe(404);
    const [saved] = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(saved?.toolServers).toEqual(['db', 'vault']);
  });
});
