import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileToolServerCatalog } from './file-tool-server-catalog.js';

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'tools-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

const server = (fields: object) => JSON.stringify({ command: 'srv', tools: ['open'], ...fields });

describe(FileToolServerCatalog.name, () => {
  it('reads each server with its command, arguments, tools and secrets, sorted by name', async () => {
    const dir = folder({
      'browser.json': server({ command: 'node_modules/.bin/srv', args: ['--a'], env: { KEY: 'BROWSER_KEY' } }),
      'abs.json': server({ command: '/usr/bin/srv' }),
      'notes.txt': 'not a server',
      'Bad Name.json': server({}),
    });
    const catalog = new FileToolServerCatalog(dir, '/board', { BROWSER_KEY: 's3cret' });
    expect(await catalog.list()).toEqual([
      { name: 'abs', server: { name: 'abs', command: '/usr/bin/srv', args: [], env: {}, tools: ['open'] } },
      {
        name: 'browser',
        server: {
          name: 'browser',
          command: '/board/node_modules/.bin/srv',
          args: ['--a'],
          env: { KEY: 's3cret' },
          tools: ['open'],
        },
      },
    ]);
  });

  it('lists a file it cannot use with why, and nothing when the folder is missing', async () => {
    const dir = folder({
      'a.json': '{ nope',
      'b.json': JSON.stringify({ tools: ['open'] }),
      'c.json': server({ args: 'x' }),
      'd.json': server({ tools: [] }),
      'e.json': server({ env: ['KEY'] }),
      'f.json': server({ env: { KEY: 'UNSET_VAR' } }),
      'g.json': '"just text"',
    });
    const problems = (await new FileToolServerCatalog(dir, '/board', {}).list()).map((f) =>
      'problem' in f ? f.problem : 'usable',
    );
    expect(problems).toEqual([
      expect.stringContaining('it is not JSON') as string,
      'it needs "command": the program to run',
      '"args" must be a list of text',
      'it needs "tools": the tools agents may call',
      '"env" must map each variable to the server environment variable holding its value',
      "its variable KEY needs UNSET_VAR set in the server's environment",
      'it needs "command": the program to run',
    ]);
    expect(await new FileToolServerCatalog(join(dir, 'missing'), '/board', {}).list()).toEqual([]);
  });

  it('reads the Playwright server committed in this repo, holding its browser to the task’s port', async () => {
    const tools = join(import.meta.dirname, '../../../../tools');
    const [playwright] = await new FileToolServerCatalog(tools, '/board', {}).list();
    expect(playwright).toMatchObject({
      name: 'playwright',
      server: { command: '/board/node_modules/.bin/playwright-mcp' },
    });
    const args = playwright && 'server' in playwright ? playwright.server.args : [];
    expect(args).toContain('http://localhost:{{port}};http://127.0.0.1:{{port}}');
    expect(args).toContain('--isolated');
  });
});
