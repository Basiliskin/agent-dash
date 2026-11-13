import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunSpec } from '../../application/ports.js';
import { FileAgentCatalog } from '../file-agent-catalog.js';
import { GitWorkspaces } from '../git-workspaces.js';
import { makeTestRepo } from '../../test-support/test-repo.test.js';
import { ClaudeCliRunner } from './claude-cli-runner.js';

const FAKE_CLAUDE = join(import.meta.dirname, '../../test-support/fake-claude.mjs');
const AGENTS = join(import.meta.dirname, '../../../../../agents');

interface Run {
  lines: string[];
  code: number | null;
}

async function setup(agent = 'builder', claudeBin = FAKE_CLAUDE, resume = false) {
  const repo = makeTestRepo();
  const workspaces = new GitWorkspaces(mkdtempSync(join(tmpdir(), 'npm-cache-')));
  const planned = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
  await workspaces.prepare(planned);
  const dataDir = mkdtempSync(join(tmpdir(), 'board-data-'));
  const runner = new ClaudeCliRunner({ claudeBin, dataDir, agents: new FileAgentCatalog(AGENTS) });
  const { worktreePath } = planned;
  const spec: RunSpec = {
    cardId: 'c1',
    taskId: 't1',
    agent,
    sessionId: 'session-1',
    worktreePath,
    prompt: 'Do it',
    resume,
  };
  return { runner, spec, dataDir };
}

async function runSession(
  agent = 'builder',
  claudeBin = FAKE_CLAUDE,
  resume = false,
): Promise<Run & { spec: RunSpec; dataDir: string }> {
  const { runner, spec, dataDir } = await setup(agent, claudeBin, resume);
  const lines: string[] = [];
  const code = await new Promise<number | null>((resolve) => {
    runner.start(spec, { onLine: (line) => lines.push(line), onExit: resolve });
  });
  return { lines, code, spec, dataDir };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(ClaudeCliRunner.name, () => {
  it('reports every line the session prints, in order, then its exit code', async () => {
    const { lines, code } = await runSession();
    expect(lines).toHaveLength(7);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ type: 'system', session_id: 'session-1' });
    expect(JSON.parse(lines.at(-1) ?? '')).toMatchObject({ type: 'result', is_error: false });
    expect(code).toBe(0);
  });

  it('starts claude in the worktree with the isolation flags, a settings file and the agent’s git identity', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    const { spec, dataDir } = await runSession();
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
    expect((await runSession()).code).toBe(3);
  });

  it('reports a runner error and no exit code when claude cannot be started', async () => {
    const { lines, code } = await runSession('builder', '/no/such/claude');
    expect(code).toBeNull();
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ type: 'runner_error' });
  });

  it('reports a runner error when the agent cannot be read', async () => {
    const { lines, code } = await runSession('ghost');
    expect(code).toBeNull();
    expect(lines[0]).toContain('runner_error');
  });

  it('continues the task’s session when resuming', async () => {
    const record = join(mkdtempSync(join(tmpdir(), 'rec-')), 'record.json');
    vi.stubEnv('FAKE_CLAUDE_RECORD', record);
    await runSession('builder', FAKE_CLAUDE, true);
    const seen = JSON.parse(readFileSync(record, 'utf8')) as { args: string[] };
    expect(seen.args[seen.args.indexOf('--resume') + 1]).toBe('session-1');
  });

  it('stops its sessions on shutdown without reporting them as exited', async () => {
    vi.stubEnv('FAKE_CLAUDE_HANG', '1');
    const { runner, spec } = await setup();
    const exits: (number | null)[] = [];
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
