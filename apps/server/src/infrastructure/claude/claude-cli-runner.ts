import { execFile, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { TaskRunner, type RunListener, type RunSpec } from '../../application/ports.js';
import type { FileAgentCatalog } from '../file-agent-catalog.js';
import { agentEnv, sessionArgs, sessionSettings } from './session-settings.js';

export interface ClaudeCliRunnerOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds per-task settings files and the agents' npm cache. */
  readonly dataDir: string;
  readonly agents: FileAgentCatalog;
}

/** Runs each task as a headless `claude` session and reports every stdout line, then the exit code. */
export class ClaudeCliRunner extends TaskRunner {
  constructor(private readonly options: ClaudeCliRunnerOptions) {
    super();
  }

  start(spec: RunSpec, listener: RunListener): void {
    this.spawnSession(spec, listener).catch((error: unknown) => {
      listener.onLine(JSON.stringify({ type: 'runner_error', message: String(error) }));
      listener.onExit(null);
    });
  }

  private async spawnSession(spec: RunSpec, listener: RunListener): Promise<void> {
    const { tools } = await this.options.agents.profile(spec.agent);
    const npmCache = join(this.options.dataDir, 'npm-cache');
    const settingsPath = join(this.options.dataDir, 'settings', `${spec.taskId}.json`);
    const repoPath = await gitCommonRepo(spec.worktreePath);
    await mkdir(dirname(settingsPath), { recursive: true });
    await mkdir(npmCache, { recursive: true });
    await writeFile(
      settingsPath,
      JSON.stringify(sessionSettings({ repoPath, worktreePath: spec.worktreePath, npmCache, tools })),
    );

    const child = spawn(this.options.claudeBin, sessionArgs({ ...spec, settingsPath, tools }), {
      cwd: spec.worktreePath,
      env: { ...process.env, ...agentEnv(spec.agent, npmCache) },
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let exited = false;
    const exit = (code: number | null) => {
      if (exited) return;
      exited = true;
      listener.onExit(code);
    };
    createInterface({ input: child.stdout }).on('line', (line) => {
      listener.onLine(line);
    });
    child.on('error', (error) => {
      listener.onLine(JSON.stringify({ type: 'runner_error', message: error.message }));
      exit(null);
    });
    child.on('close', (code) => {
      exit(code);
    });
  }
}

/** The main repo a worktree belongs to: the parent of its shared `.git` folder. */
async function gitCommonRepo(worktreePath: string): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: worktreePath,
  });
  return dirname(stdout.trim());
}
