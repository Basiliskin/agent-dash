// Toolchains end to end: the Projects page lists every file in toolchains/, and a project turns the ones it uses on,
// with its build folder choice.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectView, ToolchainView } from '@agent-board/events';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  const toolchains = mkdtempSync(join(tmpdir(), 'board-toolchains-'));
  writeFileSync(join(toolchains, 'rust.json'), JSON.stringify({ description: 'Rust', read: ['~/.cargo/bin'] }));
  writeFileSync(join(toolchains, 'wide.json'), JSON.stringify({ read: ['~/'] }));
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '0', AGENT_BOARD_TOOLCHAINS_DIR: toolchains });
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

describe('toolchains', () => {
  it('lists every file in toolchains/, with why one cannot be used', async () => {
    expect(await json<ToolchainView[]>(await send('GET', '/toolchains'))).toEqual([
      { name: 'rust', description: 'Rust' },
      { name: 'wide', problem: '"read" has ~/, which holds the whole home folder: name the folders the tools use' },
    ]);
  });

  it('turns a project’s toolchains on, refusing an unknown one (409), no change (409) and a bad body (400)', async () => {
    const [project] = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(project).toMatchObject({ toolchains: [], buildPerTask: false });
    const path = `/projects/${String(project?.id)}/toolchains`;
    const set = await send('PUT', path, { toolchains: ['rust'], buildPerTask: true });
    expect(await json<ProjectView>(set)).toMatchObject({ toolchains: ['rust'], buildPerTask: true });
    expect((await send('PUT', path, { toolchains: ['rust'], buildPerTask: true })).status).toBe(409);
    expect((await send('PUT', path, { toolchains: ['go'], buildPerTask: true })).status).toBe(409);
    expect((await send('PUT', path, { toolchains: 'rust' })).status).toBe(400);
    expect((await send('PUT', '/projects/missing/toolchains', { toolchains: [], buildPerTask: false })).status).toBe(
      404,
    );
    const [saved] = await json<ProjectView[]>(await send('GET', '/projects'));
    expect(saved).toMatchObject({ toolchains: ['rust'], buildPerTask: true });
  });
});
