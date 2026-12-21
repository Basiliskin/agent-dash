import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentProfile, RunSpec } from '../../application/ports.js';
import type { SessionExit } from '../../domain/task-outcome.js';
import { FileAgentCatalog } from '../file-agent-catalog.js';
import { GitWorkspaces } from '../git-workspaces.js';
import { makeTestRepo } from '../../test-support/test-repo.test.js';
import { ClaudeCliRunner, defaultTmpRoot } from './claude-cli-runner.js';

const FAKE_CLAUDE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
const AGENTS = join(import.meta.dirname, '../../../../../agents');

interface Run {
  lines: string[];
  exit: SessionExit;
}

async function setup(
  profile: Partial<AgentProfile> = {},
  claudeBin = FAKE_CLAUDE,
  resume = false,
  afterResultMs = 300,
) {
  const repo = makeTestRepo();
  const workspaces = new GitWorkspaces(mkdtempSync(join(tmpdir(), 'npm-cache-')));
  const planned = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
  await workspaces.prepare(planned);
  const dataDir = mkdtempSync(join(tmpdir(), 'board-data-'));
  const runner = new ClaudeCliRunner({ claudeBin, dataDir, minuteMs: 1000, afterResultMs });
  const { name, role, tools, mcp } = await new FileAgentCatalog(AGENTS).file('builder');
  const builder = { name, role, tools, mcp };
  const { worktreePath } = planned;
  const spec: RunSpec = {
    cardId: 'c1',
    taskId: 't1',
    profile: { ...builder, maxTurns: 80, timeLimitMinutes: 45, ...profile },
    sessionId: 'session-1',
    worktreePath,
    work: 'repo',
    prompt: 'Do it',
    resume,
  };
  return { runner, spec, dataDir };
}

async function runSession(
  profile: Partial<AgentProfile> = {},
  claudeBin = FAKE_CLAUDE,
  resume = false,
): Promise<Run & { spec: RunSpec; dataDir: string }> {
  const { runner, spec, dataDir } = await setup(profile, claudeBin, resume);
  const lines: string[] = [];
  const exit = await new Promise<SessionExit>((resolve) => {
    runner.start(spec, { onLine: (line) => lines.push(line), onExit: resolve });
  });
  return { lines, exit, spec, dataDir };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeCliRunner.name, () => {
  it('reports every line the session prints, in order, then its exit code', async () => {
    const { lines, exit } = await runSession();
    expect(lines).toHaveLength(7);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ type: 'system', session_id: 'session-1' });
    expect(JSON.parse(lines.at(-1) ?? '')).toMatchObject({ type: 'result', is_error: false });
    expect(exit).toEqual({ code: 0 });
  });

  it('gives the session none of the server variables that hold secrets', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('FAKE_SECRET_TOKEN', 't0k');
    vi.stubEnv('FAKE_SECRET_OTHER', 'kept');
    const { spec, dataDir } = await setup();
    const secrets = () => Promise.resolve(new Set(['FAKE_SECRET_TOKEN']));
    const runner = new ClaudeCliRunner({ claudeBin: FAKE_CLAUDE, dataDir, afterResultMs: 300, secrets });
    await new Promise<SessionExit>((resolve) => {
      runner.start(spec, { onLine: () => undefined, onExit: resolve });
    });
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { env: Record<string, string> };
    expect(seen.env).not.toHaveProperty('FAKE_SECRET_TOKEN');
    expect(seen.env).toMatchObject({ FAKE_SECRET_OTHER: 'kept' });
  });

  it('never gives the session the password hash, even when its toolchain names it', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('AGENT_BOARD_PASSWORD_HASH', 'from-the-server');
    const { runner, spec } = await setup();
    const toolchain = { read: [], write: [], websites: [], env: { AGENT_BOARD_PASSWORD_HASH: 'from-a-file' } };
    await new Promise<SessionExit>((resolve) => {
      runner.start({ ...spec, toolchain }, { onLine: () => undefined, onExit: resolve });
    });
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { env: Record<string, string> };
    expect(seen.env).not.toHaveProperty('AGENT_BOARD_PASSWORD_HASH');
  });

  it('points a board the session starts at no env file, even when the server names one', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    vi.stubEnv('AGENT_BOARD_ENV_FILE', '/home/user/.config/agent-board/env');
    const { runner, spec } = await setup();
    const toolchain = { read: [], write: [], websites: [], env: { AGENT_BOARD_ENV_FILE: '/from/a/toolchain' } };
    await new Promise<SessionExit>((resolve) => {
      runner.start({ ...spec, toolchain }, { onLine: () => undefined, onExit: resolve });
    });
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { env: Record<string, string> };
    expect(seen.env['AGENT_BOARD_ENV_FILE']).toBe('/dev/null');
  });

  it('starts claude in the worktree with the isolation flags, a settings file and the agent’s git identity', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { spec, dataDir } = await runSession({ model: 'opus', maxTurns: 12 });
    const seen = JSON.parse(readFileSync(record, 'utf8')) as {
      args: string[];
      cwd: string;
      env: Record<string, string>;
    };

    expect(seen.cwd).toBe(spec.worktreePath);
    expect(seen.args).toContain('--strict-mcp-config');
    expect(seen.args[seen.args.indexOf('--tools') + 1]).toBe('Bash,Read,Edit,Write,Glob,Grep,TodoWrite');
    expect(seen.env).toMatchObject({
      GIT_AUTHOR_EMAIL: 'builder@agent-board.local',
      GIT_CONFIG_GLOBAL: '/dev/null',
      XDG_CONFIG_HOME: join(dataDir, 'agent-config'),
    });
    expect(seen.args[seen.args.indexOf('--session-id') + 1]).toBe('session-1');
    expect(seen.args[seen.args.indexOf('--max-turns') + 1]).toBe('12');
    expect(seen.args[seen.args.indexOf('--model') + 1]).toBe('opus');
    const settingsPath = seen.args[seen.args.indexOf('--settings') + 1] ?? '';
    expect(settingsPath).toBe(join(dataDir, 'settings', 't1.json'));
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8')) as {
      sandbox: { filesystem: { allowRead: string[] } };
    };
    expect(settings.sandbox.filesystem.allowRead[0]).toBe(spec.worktreePath);
    expect(settings.sandbox.filesystem.allowRead[1]).toMatch(/\/repo\/\.git$/);
  });

  it('passes on a non-zero exit code', async () => {
    vi.stubEnv('FAKE_CLAUDE_EXIT', '3');
    expect((await runSession()).exit).toEqual({ code: 3 });
  });

  it('reports a runner error and no exit code when claude cannot be started', async () => {
    const { lines, exit } = await runSession({}, '/no/such/claude');
    expect(exit).toEqual({ code: null });
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ type: 'runner_error' });
  });

  it('reports a runner error when the worktree is not a git checkout', async () => {
    const { runner, spec } = await setup();
    const exit = await new Promise<SessionExit>((resolve) => {
      runner.start(
        { ...spec, worktreePath: mkdtempSync(join(tmpdir(), 'not-git-')) },
        { onLine: () => undefined, onExit: resolve },
      );
    });
    expect(exit).toEqual({ code: null });
  });

  it('stops a session that runs past its agent’s time limit and says so', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { exit } = await runSession({ timeLimitMinutes: 0.2 });
    expect(exit.timedOut).toEqual({ elapsedMs: expect.any(Number) as unknown, limitMs: 200 });
  });

  it('stops a session still running after its result and reports it as a clean exit', async () => {
    vi.stubEnv('FAKE_CLAUDE_LINGER', '1');
    const { runner, spec } = await setup({ timeLimitMinutes: 10 });
    const lines: string[] = [];
    const startedAt = Date.now();
    const exit = await new Promise<SessionExit>((resolve) => {
      runner.start(spec, { onLine: (line) => lines.push(line), onExit: resolve });
    });
    expect(exit).toEqual({ code: 0 });
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(JSON.parse(lines.at(-1) ?? '')).toMatchObject({ type: 'result' });
  });

  it('reports nothing a session prints after its result', async () => {
    vi.stubEnv('FAKE_CLAUDE_FIXTURE', 'two-results.jsonl');
    const { lines, exit } = await runSession();
    expect(lines.filter((line) => line.includes('"type":"result"'))).toHaveLength(1);
    expect(lines.at(-1)).toContain('The real handoff note');
    expect(exit).toEqual({ code: 0 });
  });

  it('gives a session only the time its task has left', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { runner, spec } = await setup({ timeLimitMinutes: 10 });
    const exit = await new Promise<SessionExit>((resolve) => {
      runner.start({ ...spec, usedMs: 9_900 }, { onLine: () => undefined, onExit: resolve });
    });
    expect(exit.timedOut?.limitMs).toBe(10_000);
    expect(exit.timedOut?.elapsedMs).toBeGreaterThanOrEqual(9_900);
  });

  it('gives a running session a new time limit, counted over the time it already ran', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { runner, spec } = await setup({ timeLimitMinutes: 10 });
    const exit = await new Promise<SessionExit>((resolve) => {
      runner.start(spec, {
        onLine: () => {
          runner.retime('t1', 0.3);
        },
        onExit: resolve,
      });
    });
    expect(exit.timedOut?.limitMs).toBe(300);
    runner.retime('t1', 1);
  });

  it('stops one task’s session on request without reporting its exit, and says when there was none', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { runner, spec } = await setup();
    const exits: unknown[] = [];
    await new Promise<void>((resolve) => {
      runner.start(spec, {
        onLine: () => {
          resolve();
        },
        onExit: (exit) => exits.push(exit),
      });
    });

    expect(await runner.stop('t1')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(exits).toEqual([]);
    expect(await runner.stop('t1')).toBe(false);
  });

  it('gives an agent with skills its folder as a plugin, the Skill tool, and read access to its skills', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    await runSession({ skills: { folder: '/agents/pdf-forms', names: ['pdf-forms'] } });
    const { args } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[] };
    expect(args[args.indexOf('--plugin-dir') + 1]).toBe('/agents/pdf-forms');
    expect(args[args.indexOf('--tools') + 1]).toBe('Bash,Read,Edit,Write,Glob,Grep,TodoWrite,Skill');
    const settingsPath = args[args.indexOf('--settings') + 1] ?? '';
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8')) as {
      sandbox: { filesystem: { allowRead: string[] } };
    };
    expect(settings.sandbox.filesystem.allowRead).toContain('/agents/pdf-forms/skills');
  });

  it('gives a task the variables, folders and websites of its project’s toolchains, its git identity winning', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { runner, spec } = await setup();
    const toolchain = {
      read: ['/home/me/.cargo/bin'],
      write: ['/home/me/.cargo/registry'],
      websites: ['crates.io'],
      env: { FAKE_SECRET_TARGET: '/home/me/.cache/cargo-target', GIT_AUTHOR_NAME: 'someone' },
    };
    await new Promise<SessionExit>((resolve) => {
      runner.start({ ...spec, toolchain }, { onLine: () => undefined, onExit: resolve });
    });
    const { args, env } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; env: Record<string, string> };
    expect(env).toMatchObject({ FAKE_SECRET_TARGET: '/home/me/.cache/cargo-target', GIT_AUTHOR_NAME: 'builder' });
    const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1] ?? '', 'utf8')) as {
      sandbox: { network: { allowedDomains: string[] }; filesystem: { allowWrite: string[] } };
    };
    expect(settings.sandbox.network.allowedDomains).toContain('crates.io');
    expect(settings.sandbox.filesystem.allowWrite).toContain('/home/me/.cargo/registry');
  });

  it('gives each task a temp folder of its own, and a resumed task the one it had', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { spec, dataDir } = await setup();
    const tmpRoot = mkdtempSync(join(tmpdir(), 'tmp-root-'));
    const runner = new ClaudeCliRunner({ claudeBin: FAKE_CLAUDE, dataDir, afterResultMs: 300, tmpRoot });
    const tmpDirOf = async (run: RunSpec) => {
      await new Promise<SessionExit>((resolve) => {
        runner.start(run, { onLine: () => undefined, onExit: resolve });
      });
      return (JSON.parse(readFileSync(record, 'utf8')) as { env: Record<string, string> }).env['CLAUDE_CODE_TMPDIR'];
    };
    const first = await tmpDirOf(spec);
    const second = await tmpDirOf({ ...spec, taskId: 't2', sessionId: 'session-2' });
    const resumed = await tmpDirOf({ ...spec, resume: true });
    expect(first).toBe(join(tmpRoot, 't1'));
    expect(second).toBe(join(tmpRoot, 't2'));
    expect(resumed).toBe(first);
    expect(existsSync(first ?? '')).toBe(true);
  });

  it('opens Unix sockets in the task’s socket folder, by its real path, only when a toolchain asks', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { spec, dataDir } = await setup();
    const tmpRoot = mkdtempSync(join(tmpdir(), 'tmp-root-'));
    const runner = new ClaudeCliRunner({ claudeBin: FAKE_CLAUDE, dataDir, afterResultMs: 300, tmpRoot });
    const run = async (toolchain: NonNullable<RunSpec['toolchain']>) => {
      await new Promise<SessionExit>((resolve) => {
        runner.start({ ...spec, toolchain }, { onLine: () => undefined, onExit: resolve });
      });
      const { args, env } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[]; env: Record<string, string> };
      const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1] ?? '', 'utf8')) as {
        sandbox: { network: Record<string, unknown> };
      };
      return { network: settings.sandbox.network, socketDir: env['AGENT_BOARD_SOCKET_DIR'] };
    };
    const empty = { read: [], write: [], websites: [], env: {} };
    const opened = await run({ ...empty, unixSockets: true });
    const folder = realpathSync(join(tmpRoot, 't1', `claude-${String(process.getuid?.() ?? 0)}`));
    expect(opened).toEqual({
      network: { allowedDomains: ['registry.npmjs.org'], allowLocalBinding: true, allowUnixSockets: [folder] },
      socketDir: folder,
    });
    const closed = await run(empty);
    expect(closed).toEqual({
      network: { allowedDomains: ['registry.npmjs.org'], allowLocalBinding: true },
      socketDir: undefined,
    });
  });

  it('roots the temp folders in a short path, or in the server’s own Claude Code temp folder', () => {
    expect(defaultTmpRoot({})).toBe('/tmp/agent-board');
    expect(defaultTmpRoot({ CLAUDE_CODE_TMPDIR: '/tmp/claude-501' })).toBe('/tmp/claude-501/agent-board');
  });

  it('continues the task’s session when resuming', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    await runSession({}, FAKE_CLAUDE, true);
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[] };
    expect(seen.args[seen.args.indexOf('--resume') + 1]).toBe('session-1');
  });

  it('stops its sessions on shutdown without reporting them as exited', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { runner, spec } = await setup();
    const exits: unknown[] = [];
    const started = new Promise<void>((resolve) => {
      runner.start(spec, {
        onLine: () => {
          resolve();
        },
        onExit: (code) => exits.push(code),
      });
    });
    await started;

    runner.onApplicationShutdown();
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(exits).toEqual([]);
    runner.start(spec, { onLine: () => exits.push(-1), onExit: (code) => exits.push(code) });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(exits).toEqual([]);
    expect(existsSync(spec.worktreePath)).toBe(true);
  });
});

describe('processes a session leaves behind', () => {
  it('are stopped once it ends, even in a process group of their own', async () => {
    const pidFile = join(mkdtempSync(join(tmpdir(), 'left-')), 'pid');
    vi.stubEnv('FAKE_CLAUDE_LEAVE', pidFile);
    await runSession();
    const pid = Number(readFileSync(pidFile, 'utf8'));
    await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
  });
});

describe('a session with tool servers', () => {
  const browser = {
    name: 'browser',
    kind: 'local' as const,
    perProject: false,
    command: '/bin/browser',
    args: ['--allowed-origins', 'http://localhost:{{port}}', '--output-dir', '{{outputDir}}'],
    env: {},
    tools: ['browser_navigate'],
  };

  it('gets them in a file of its own, allows only their listed tools, and stops its app when it ends', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'record-')), 'args.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { runner, spec, dataDir } = await setup();
    const port = await freePort();
    vi.stubEnv('FAKE_CLAUDE_LISTEN', String(port));
    await new Promise<SessionExit>((resolve) => {
      runner.start({ ...spec, servers: [browser], port }, { onLine: () => undefined, onExit: resolve });
    });
    const { args } = JSON.parse(readFileSync(record, 'utf8')) as { args: string[] };
    const mcpFile = join(dataDir, 'settings', 't1.mcp.json');
    expect(args[args.indexOf('--mcp-config') + 1]).toBe(mcpFile);
    expect(JSON.parse(readFileSync(mcpFile, 'utf8'))).toEqual({
      mcpServers: {
        browser: {
          command: '/bin/browser',
          args: [
            '--allowed-origins',
            `http://localhost:${String(port)}`,
            '--output-dir',
            join(dataDir, 'tool-output', 't1'),
          ],
          env: {},
        },
      },
    });
    const settings = JSON.parse(readFileSync(join(dataDir, 'settings', 't1.json'), 'utf8')) as {
      permissions: { allow: string[] };
    };
    expect(settings.permissions.allow).toContain('mcp__browser__browser_navigate');
    await expect.poll(() => answers(port), { timeout: 5000 }).toBe(false);
  });
});

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function freePort(): Promise<number> {
  const { createServer } = await import('node:net');
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        resolve(typeof address === 'object' && address !== null ? address.port : 0);
      });
    });
  });
}

async function answers(port: number): Promise<boolean> {
  return fetch(`http://127.0.0.1:${String(port)}`).then(
    () => true,
    () => false,
  );
}
