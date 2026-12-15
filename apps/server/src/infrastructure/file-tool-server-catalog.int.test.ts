import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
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
  it('never gives a server the password hash, whichever field names it', async () => {
    const dir = folder({
      'local.json': server({ env: { FOO: 'AGENT_BOARD_PASSWORD_HASH' } }),
      'remote.json': JSON.stringify({
        url: 'https://x.example/mcp',
        type: 'http',
        tools: ['open'],
        headers: { 'X-Key': 'AGENT_BOARD_PASSWORD_HASH' },
      }),
      'basic.json': JSON.stringify({
        url: 'https://x.example/mcp',
        type: 'http',
        tools: ['open'],
        basicAuth: { user: 'USER', token: 'AGENT_BOARD_PASSWORD_HASH' },
      }),
    });
    const hash = 'scrypt:32768:8:1:SECRET';
    const catalog = new FileToolServerCatalog(dir, '/board', { AGENT_BOARD_PASSWORD_HASH: hash, USER: 'me' });
    const files = await catalog.list();
    expect(JSON.stringify(files)).not.toContain('SECRET');
    expect(files).toEqual([
      { name: 'basic', problem: "its part token cannot be the board's password hash" },
      { name: 'local', problem: "its variable FOO cannot be the board's password hash" },
      { name: 'remote', problem: "its header X-Key cannot be the board's password hash" },
    ]);
  });

  it('reads each server with its command, arguments, tools and secrets, sorted by name', async () => {
    const dir = folder({
      'browser.json': server({ command: 'node_modules/.bin/srv', args: ['--a'], env: { KEY: 'BROWSER_KEY' } }),
      'abs.json': server({ command: '/usr/bin/srv' }),
      'notes.txt': 'not a server',
      'Bad Name.json': server({}),
    });
    const catalog = new FileToolServerCatalog(dir, '/board', { BROWSER_KEY: 's3cret' });
    expect(await catalog.list()).toEqual([
      {
        name: 'abs',
        server: {
          name: 'abs',
          kind: 'local',
          perProject: false,
          command: '/usr/bin/srv',
          args: [],
          env: {},
          tools: ['open'],
        },
      },
      {
        name: 'browser',
        server: {
          name: 'browser',
          kind: 'local',
          perProject: false,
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
      'it needs "command" (the program to run) or "url" (the server to reach)',
      '"args" must be a list of text',
      'it needs "tools": the tools agents may call',
      '"env" must map each variable to the server environment variable holding its value',
      "its variable KEY needs UNSET_VAR set in the server's environment",
      'it needs "tools": the tools agents may call',
    ]);
    expect(await new FileToolServerCatalog(join(dir, 'missing'), '/board', {}).list()).toEqual([]);
  });

  it("lists a server whose check fails with the check's output, and runs it from the board's folder", async () => {
    const board = folder({ 'ready.mjs': '' });
    const dir = folder({
      'broken.json': server({
        check: ['node', '-e', "console.log('Install it: npx playwright install chromium'); process.exit(1)"],
        perProject: true,
      }),
      'quiet.json': server({ check: ['node', '-e', 'process.exit(3)'] }),
      'ready.json': server({
        check: ['node', '-e', "process.exit(require('node:fs').existsSync('ready.mjs') ? 0 : 1)"],
      }),
      'wrong.json': server({ check: 'node -v' }),
    });
    const files = await new FileToolServerCatalog(dir, board, {}).list();
    expect(files).toEqual([
      { name: 'broken', problem: 'Install it: npx playwright install chromium', perProject: true },
      { name: 'quiet', problem: expect.stringContaining('its check failed') as string },
      { name: 'ready', server: expect.objectContaining({ name: 'ready', kind: 'local' }) as object },
      { name: 'wrong', problem: '"check" must be a list of text: the command to run and its arguments' },
    ]);
  });

  it('reads a remote server with its headers from the environment, and marks per-project servers', async () => {
    const dir = folder({
      'docs.json': JSON.stringify({
        url: 'https://mcp.example.com/mcp',
        type: 'http',
        headers: { Authorization: 'DOCS_TOKEN' },
        tools: ['search'],
        perProject: true,
      }),
      'local.json': server({ perProject: true }),
    });
    const catalog = new FileToolServerCatalog(dir, '/board', { DOCS_TOKEN: 'Bearer t0k' });
    expect(await catalog.list()).toEqual([
      {
        name: 'docs',
        server: {
          name: 'docs',
          kind: 'remote',
          perProject: true,
          type: 'http',
          url: 'https://mcp.example.com/mcp',
          headers: { Authorization: 'Bearer t0k' },
          tools: ['search'],
        },
      },
      { name: 'local', server: expect.objectContaining({ kind: 'local', perProject: true }) as object },
    ]);
  });

  it('sends an email and token named by two variables as a Basic Authorization header', async () => {
    const dir = folder({
      'atlassian.json': JSON.stringify({
        url: 'https://mcp.atlassian.com/v1/mcp',
        type: 'http',
        basicAuth: { user: 'JIRA_EMAIL', token: 'JIRA_API_TOKEN' },
        tools: ['getJiraIssue'],
      }),
      'bad.json': JSON.stringify({
        url: 'https://x.dev',
        type: 'http',
        basicAuth: { user: 'JIRA_EMAIL' },
        tools: ['a'],
      }),
    });
    const env = { JIRA_EMAIL: 'me@acme.com', JIRA_API_TOKEN: 's3cret' };
    const [atlassian, bad] = await new FileToolServerCatalog(dir, '/board', env).list();
    const basic = `Basic ${Buffer.from('me@acme.com:s3cret').toString('base64')}`;
    expect(atlassian).toMatchObject({ server: { headers: { Authorization: basic } } });
    expect(bad).toMatchObject({
      problem: '"basicAuth" must name the variables holding its "user" and its "token", and nothing else',
    });
  });

  it('lists a remote server it cannot use with why, still saying when it is per-project', async () => {
    const remote = (fields: object) =>
      JSON.stringify({ url: 'https://x.dev/mcp', type: 'sse', tools: ['a'], ...fields });
    const dir = folder({
      'a.json': remote({ command: 'srv' }),
      'b.json': remote({ type: 'ws' }),
      'c.json': remote({ url: 'ftp://x.dev' }),
      'd.json': remote({ url: 'not a url' }),
      'e.json': remote({ env: {} }),
      'f.json': remote({ headers: { Authorization: 'UNSET_TOKEN' }, perProject: true }),
      'g.json': remote({ headers: 'Bearer x' }),
      'h.json': remote({ perProject: 'yes' }),
    });
    const files = await new FileToolServerCatalog(dir, '/board', {}).list();
    expect(files.map((f) => ('problem' in f ? f.problem : 'usable'))).toEqual([
      'it has both "command" and "url": a server is run here or reached at a URL, not both',
      '"type" must be "http" or "sse" for a server at a URL',
      '"url" must be an http or https address',
      '"url" must be an http or https address',
      '"args" and "env" are for a server run here, not one at a URL',
      "its header Authorization needs UNSET_TOKEN set in the server's environment",
      '"headers" must map each header to the server environment variable holding its value',
      '"perProject" must be true or false',
    ]);
    expect(files.find((f) => f.name === 'f')).toMatchObject({ perProject: true });
    expect(files.find((f) => f.name === 'a')).not.toHaveProperty('perProject');
  });

  it('reads the Playwright server committed in this repo, holding its browser to the task’s port', async () => {
    const tools = join(import.meta.dirname, '../../../../tools');
    const board = fakePlaywrightBoard(tools);
    writeFileSync(join(board, 'chrome'), '');
    const playwright = (await new FileToolServerCatalog(tools, board, {}).list()).find((t) => t.name === 'playwright');
    expect(playwright).toMatchObject({
      name: 'playwright',
      server: { command: join(board, 'node_modules/.bin/playwright-mcp'), perProject: false },
    });
    const args =
      playwright && 'server' in playwright && playwright.server.kind === 'local' ? playwright.server.args : [];
    expect(args).toContain('http://localhost:{{port}};http://127.0.0.1:{{port}}');
    expect(args).toContain('--isolated');
  });

  it('lists the committed Playwright server with the install command while its browser is missing', async () => {
    const tools = join(import.meta.dirname, '../../../../tools');
    const board = fakePlaywrightBoard(tools);
    const playwright = (await new FileToolServerCatalog(tools, board, {}).list()).find((t) => t.name === 'playwright');
    expect(playwright).toEqual({
      name: 'playwright',
      problem: expect.stringContaining('run: npx playwright install chromium') as string,
    });
    expect(playwright).toMatchObject({ problem: expect.stringContaining(join(board, 'chrome')) as string });
  });
});

/** A board folder with the real browser check and a Playwright, under playwright-mcp, whose browser is `<board>/chrome`. */
function fakePlaywrightBoard(tools: string): string {
  const board = mkdtempSync(join(tmpdir(), 'board-'));
  mkdirSync(join(board, 'tools'));
  copyFileSync(join(tools, 'playwright-browser.mjs'), join(board, 'tools/playwright-browser.mjs'));
  mkdirSync(join(board, 'node_modules/@playwright/mcp'), { recursive: true });
  mkdirSync(join(board, 'node_modules/playwright'));
  writeFileSync(
    join(board, 'node_modules/playwright/index.js'),
    "module.exports = { chromium: { executablePath: () => require('node:path').join(__dirname, '../../chrome') } };",
  );
  return board;
}
