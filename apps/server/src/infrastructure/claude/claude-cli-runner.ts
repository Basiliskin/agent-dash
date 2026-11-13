import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { OnApplicationShutdown } from '@nestjs/common';
import { TaskRunner, type RunListener, type RunSpec } from '../../application/ports.js';
import type { SessionExit } from '../../domain/task-outcome.js';
import { agentEnv, sessionArgs, sessionSettings } from './session-settings.js';

export interface ClaudeCliRunnerOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds per-task settings files and the agents' npm cache and config folder. */
  readonly dataDir: string;
  /** The length of a minute for agents' time limits; tests shorten it. */
  readonly minuteMs?: number;
}

/**
 * Runs each task as a headless `claude` session and reports every stdout line, then how it exited.
 * A session still running at its agent's time limit is stopped and reported as timed out.
 * When the server shuts down it stops its sessions without reporting them as exited, so they stay
 * running in the store and are resumed when the server starts again.
 */
export class ClaudeCliRunner extends TaskRunner implements OnApplicationShutdown {
  private readonly sessions = new Set<ChildProcess>();
  private stopping = false;

  constructor(private readonly options: ClaudeCliRunnerOptions) {
    super();
  }

  start(spec: RunSpec, listener: RunListener): void {
    this.spawnSession(spec, listener).catch((error: unknown) => {
      listener.onLine(JSON.stringify({ type: 'runner_error', message: String(error) }));
      listener.onExit({ code: null });
    });
  }

  onApplicationShutdown(): void {
    this.stopping = true;
    for (const child of this.sessions) {
      // Detached sessions lead their own process group, so this stops the tools they started too.
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
    }
  }

  private async spawnSession(spec: RunSpec, listener: RunListener): Promise<void> {
    const { name, tools, maxTurns, model } = spec.profile;
    const folders = await this.folders();
    const settingsPath = join(this.options.dataDir, 'settings', `${spec.taskId}.json`);
    const repoPath = await gitCommonRepo(spec.worktreePath);
    await mkdir(dirname(settingsPath), { recursive: true });
    await writeFile(
      settingsPath,
      JSON.stringify(sessionSettings({ repoPath, worktreePath: spec.worktreePath, tools, ...folders })),
    );
    if (this.stopping) return;
    const args = sessionArgs({ ...spec, settingsPath, tools, maxTurns, ...(model === undefined ? {} : { model }) });
    const child = spawn(this.options.claudeBin, args, {
      cwd: spec.worktreePath,
      env: { ...process.env, ...agentEnv(name, folders) },
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    this.sessions.add(child);
    this.report(child, listener, spec.profile.timeLimitMinutes * (this.options.minuteMs ?? 60_000));
  }

  private report(child: ChildProcess, listener: RunListener, limitMs: number): void {
    const startedAt = Date.now();
    let timedOut: SessionExit['timedOut'];
    const timer = setTimeout(() => {
      timedOut = { elapsedMs: Date.now() - startedAt, limitMs };
      if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
    }, limitMs);
    let exited = false;
    const exit = (code: number | null) => {
      clearTimeout(timer);
      this.sessions.delete(child);
      if (exited || this.stopping) return;
      exited = true;
      listener.onExit({ code, ...(timedOut ? { timedOut } : {}) });
    };
    if (child.stdout)
      createInterface({ input: child.stdout }).on('line', (line) => {
        listener.onLine(line);
      });
    child.on('error', (error) => {
      if (!this.stopping) listener.onLine(JSON.stringify({ type: 'runner_error', message: error.message }));
      exit(null);
    });
    child.on('close', exit);
  }

  private async folders(): Promise<{ npmCache: string; configHome: string }> {
    const folders = {
      npmCache: join(this.options.dataDir, 'npm-cache'),
      configHome: join(this.options.dataDir, 'agent-config'),
    };
    await mkdir(folders.npmCache, { recursive: true });
    await mkdir(folders.configHome, { recursive: true });
    return folders;
  }
}

/** The main repo a worktree belongs to: the parent of its shared `.git` folder. */
async function gitCommonRepo(worktreePath: string): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: worktreePath,
  });
  return dirname(stdout.trim());
}
