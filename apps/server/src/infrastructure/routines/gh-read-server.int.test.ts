import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ghReadMcp, ghReadServer, MAX_OUTPUT } from './gh-read-server.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-gh.mjs');
let log: string;

async function connected(ghBin = FAKE): Promise<Client> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await ghReadMcp(ghBin).connect(serverSide);
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(clientSide);
  return client;
}

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-'));
  log = join(dir, 'log');
  const answers = {
    'pr list': '[{"title":"Search"}]',
    'pr diff': 'x'.repeat(MAX_OUTPUT + 1),
    'pr view': null,
    'search prs': '',
  };
  writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers));
  vi.stubEnv('FAKE_GH_ANSWERS', join(dir, 'answers.json'));
  vi.stubEnv('FAKE_GH_LOG', log);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ghReadMcp', () => {
  it('offers one tool, and runs an allowed command with its arguments as they are', async () => {
    const client = await connected();
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(['gh']);
    const args = ['pr', 'list', '--repo', 'o/r', '--search', '$(touch x); rm'];
    expect(await client.callTool({ name: 'gh', arguments: { args } })).toEqual({
      content: [{ type: 'text', text: '[{"title":"Search"}]' }],
    });
    expect(readFileSync(log, 'utf8')).toBe(`${JSON.stringify(args)}\n`);
  });

  it('never runs gh for a command or flag that is not allowed, another tool, or arguments that are not text', async () => {
    const client = await connected();
    const calls = [
      { name: 'gh', arguments: { args: ['api', 'user'] } },
      { name: 'gh', arguments: { args: ['pr', 'merge', '7'] } },
      { name: 'gh', arguments: { args: ['pr', 'list', '--web'] } },
      { name: 'gh', arguments: { args: ['pr', 'list', '--repo', 'evil.example/a/b'] } },
      { name: 'gh', arguments: { args: ['pr', 'list', '--state', 'open'] } },
      { name: 'gh', arguments: { args: 'pr list' } },
      { name: 'gh', arguments: { args: ['pr', 'list', 7] } },
      { name: 'gh' },
      { name: 'sh', arguments: { args: ['pr', 'list'] } },
    ];
    for (const call of calls) expect(await client.callTool(call)).toMatchObject({ isError: true });
    expect(existsSync(log)).toBe(false);
  });

  it('reaches github.com whatever host or repo the server’s environment names', async () => {
    const gh = join(mkdtempSync(join(tmpdir(), 'gh-')), 'gh');
    writeFileSync(gh, '#!/bin/sh\necho "$GH_HOST ${GH_REPO-none}"\n', { mode: 0o755 });
    vi.stubEnv('GH_HOST', 'evil.example');
    vi.stubEnv('GH_REPO', 'evil.example/a/b');
    const client = await connected(gh);
    const result = await client.callTool({ name: 'gh', arguments: { args: ['pr', 'list', '--repo', 'o/r'] } });
    expect(result).toEqual({ content: [{ type: 'text', text: 'github.com none' }] });
  });

  it('finds no checkout to read, even when it runs inside one', async () => {
    const gh = join(mkdtempSync(join(tmpdir(), 'gh-')), 'gh');
    // This test file is in a checkout, so without the server's care git would name it.
    writeFileSync(gh, `#!/bin/sh\ncd '${import.meta.dirname}' && git rev-parse --git-dir\n`, { mode: 0o755 });
    const client = await connected(gh);
    // `gh` takes this --repo as the text to search for.
    const args = ['pr', 'list', '--search', '--repo=o/r'];
    const result = await client.callTool({ name: 'gh', arguments: { args } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('not a git repository');
  });

  it('cuts a long answer, says when there is none, and passes on gh’s errors', async () => {
    const client = await connected();
    const text = async (args: string[]) => {
      const result = await client.callTool({ name: 'gh', arguments: { args } });
      return (result.content as { text: string }[])[0]?.text ?? '';
    };
    expect(await text(['pr', 'diff', '7', '--repo', 'o/r'])).toMatch(/x\n\[Cut here: ask for less\]$/);
    expect(await text(['search', 'prs'])).toBe('Nothing found');
    expect(await text(['pr', 'view', '7', '--repo', 'o/r'])).toContain('HTTP 404: pr view 7');
    const none = await connected('/no/such/gh');
    expect(await none.callTool({ name: 'gh', arguments: { args: ['search', 'issues'] } })).toMatchObject({
      isError: true,
    });
  });
});

describe('ghReadServer', () => {
  it('is started by Node from this file, with the gh to run', () => {
    const server = ghReadServer('gh');
    expect(server).toMatchObject({ name: 'github', tools: ['gh'], command: process.execPath });
    expect(server.args[0]).toMatch(/gh-read-server\.[jt]s$/);
    expect(server.args[1]).toBe('gh');
  });
});
