import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import type { OnApplicationShutdown } from '@nestjs/common';
import type { TaskId } from '@agent-board/events';
import { TaskRunner, type RunListener, type RunSpec } from '../../application/ports.js';
import type { SessionExit } from '../../domain/task-outcome.js';
import { stopListeners } from '../file-task-ports.js';
import { SESSION_VARIABLE, stopSessionProcesses } from '../task-processes.js';
import {
  NO_SERVERS,
  agentEnv,
  mcpConfig,
  sessionArgs,
  sessionSettings,
  sessionTools,
  socketFolder,
} from './session-settings.js';
import { attachmentFolder } from '../data-dir-attachment-files.js';
import { withoutSecrets, type SecretVariables } from '../secret-variables.js';
import { withoutPasswordHash } from '../../domain/remote-access.js';

export interface ClaudeCliRunnerOptions {
  /** The `claude` executable; tests point this at the fake. */
  readonly claudeBin: string;
  /** Holds per-task settings files and the agents' npm cache and config folder. */
  readonly dataDir: string;
  /** The length of a minute for agents' time limits; tests shorten it. */
  readonly minuteMs?: number;
  /** How long a session may keep running after its `result` before it is stopped; default 5 seconds. */
  readonly afterResultMs?: number;
  /** The server variables holding secrets, which a session never gets. */
  readonly secrets?: SecretVariables;
  /** Where each task's own temp folder goes; default {@link defaultTmpRoot}. */
  readonly tmpRoot?: string;
}

/**
 * A short root for the tasks' temp folders, because tools put Unix sockets under `$TMPDIR` and a socket's path may
 * be at most about 100 bytes: `/tmp/agent-board`, not `os.tmpdir()`, which is long on macOS. A server that itself
 * runs in a Claude Code sandbox may write only under its own temp folder, so the root goes there instead.
 */
export function defaultTmpRoot(env: NodeJS.ProcessEnv = process.env): string {
  return join(env['CLAUDE_CODE_TMPDIR'] ?? '/tmp', 'agent-board');
}

/** A running session, and whether its exit should be reported. */
interface Session {
  readonly child: ChildProcess;
  readonly exited: Promise<void>;
  silenced: boolean;
  /** The session's own mark in its processes' environment, by which they are stopped once it ends. */
  readonly mark: string;
  /** The task's own port, whose app is stopped once the session ends. */
  readonly port?: number;
  /** Sets the session's time limit anew, in milliseconds of the task's running time. */
  retime?: (limitMs: number) => void;
}

/**
 * Runs each task as a headless `claude` session and reports every stdout line, then how it exited.
 * A session still running at its agent's time limit is stopped and reported as timed out.
 * A session's first `result` line ends it: `claude -p` stays alive while a background task the agent
 * started is running, and starts a new turn on each of its notifications. So the runner reports no
 * line after that `result`, and stops a session still running shortly after it as one that exited cleanly.
 * When the server shuts down it stops its sessions without reporting them as exited, so they stay
 * running in the store and are resumed when the server starts again. `stop` does the same for one task.
 */
export class ClaudeCliRunner extends TaskRunner implements OnApplicationShutdown {
  private readonly sessions = new Map<TaskId, Session>();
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

  async stop(taskId: TaskId): Promise<boolean> {
    const session = this.sessions.get(taskId);
    if (!session) return false;
    session.silenced = true;
    killGroup(session.child);
    await session.exited;
    return true;
  }

  retime(taskId: TaskId, timeLimitMinutes: number): void {
    this.sessions.get(taskId)?.retime?.(timeLimitMinutes * (this.options.minuteMs ?? 60_000));
  }

  onApplicationShutdown(): void {
    this.stopping = true;
    for (const { child } of this.sessions.values()) killGroup(child);
  }

  private async spawnSession(spec: RunSpec, listener: RunListener): Promise<void> {
    const { name, maxTurns, model, skills } = spec.profile;
    const tools = sessionTools(spec.profile.tools, spec.work, skills !== undefined);
    const folders = await this.folders();
    const tmpDir = await this.tmpDir(spec.taskId);
    const sockets = await socketDir(spec, tmpDir);
    const settingsPath = await this.settingsFile(spec, tools, { ...folders, ...sockets });
    const mcp = await this.mcpFile(spec);
    const mark = `${spec.taskId}/${randomUUID()}`;
    const own = agentEnv(name, { ...folders, tmpDir, ...(sockets && { socketDir: sockets.unixSocketDir }) });
    const env = await this.sessionEnv({ ...spec.toolchain?.env, ...own, [SESSION_VARIABLE]: mark });
    if (this.stopping) return;
    const options = {
      ...{ settingsPath, mcpConfig: mcp, tools, maxTurns },
      ...(model === undefined ? {} : { model }),
      ...(skills === undefined ? {} : { pluginDir: skills.folder }),
    };
    const args = sessionArgs({ ...spec, ...options });
    const child = spawn(this.options.claudeBin, args, {
      cwd: spec.worktreePath,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const session: Session = {
      child,
      exited: new Promise((resolve) =>
        child.once('close', () => {
          resolve();
        }),
      ),
      silenced: false,
      mark,
      ...(spec.port === undefined ? {} : { port: spec.port }),
    };
    this.sessions.set(spec.taskId, session);
    const limitMs = spec.profile.timeLimitMinutes * (this.options.minuteMs ?? 60_000);
    this.report(spec.taskId, session, listener, { limitMs, usedMs: spec.usedMs ?? 0 });
  }

  /** The server's environment without its secrets, with the agent's own variables over it, and never the password hash. */
  private async sessionEnv(own: Record<string, string>): Promise<NodeJS.ProcessEnv> {
    const secrets = (await this.options.secrets?.()) ?? new Set<string>();
    return withoutPasswordHash({ ...withoutSecrets(process.env, secrets), ...own });
  }

  private report(
    taskId: TaskId,
    session: Session,
    listener: RunListener,
    time: { limitMs: number; usedMs: number },
  ): void {
    const { child } = session;
    const clock = timeLimit(child, time);
    session.retime = clock.retime;
    let resultSeen = false;
    let afterResult: NodeJS.Timeout | undefined;
    let stoppedAfterResult = false;
    let exited = false;
    const exit = (code: number | null) => {
      clock.clear();
      clearTimeout(afterResult);
      if (session.port !== undefined) void stopListeners(session.port);
      void stopSessionProcesses(session.mark);
      if (this.sessions.get(taskId) === session) this.sessions.delete(taskId);
      if (exited || this.stopping || session.silenced) return;
      exited = true;
      listener.onExit({ code: stoppedAfterResult ? 0 : code, ...(clock.timedOut ? { timedOut: clock.timedOut } : {}) });
    };
    if (child.stdout)
      createInterface({ input: child.stdout }).on('line', (line) => {
        if (resultSeen) return;
        listener.onLine(line);
        if (!isResult(line)) return;
        resultSeen = true;
        afterResult = setTimeout(() => {
          stoppedAfterResult = true;
          killGroup(child);
        }, this.options.afterResultMs ?? 5_000);
      });
    child.on('error', (error) => {
      if (!this.stopping) listener.onLine(JSON.stringify({ type: 'runner_error', message: error.message }));
      exit(null);
    });
    child.on('close', exit);
  }

  /** The session's sandbox and permission rules, in a file of the task's own: its path. */
  private async settingsFile(
    spec: RunSpec,
    tools: string[],
    folders: { npmCache: string; configHome: string; unixSocketDir?: string },
  ): Promise<string> {
    const { skills } = spec.profile;
    const settingsPath = join(this.options.dataDir, 'settings', `${spec.taskId}.json`);
    const repo = spec.work === 'repo' ? { repoPath: await gitCommonRepo(spec.worktreePath) } : {};
    await mkdir(dirname(settingsPath), { recursive: true });
    const settings = sessionSettings({
      ...{ ...repo, worktreePath: spec.worktreePath, tools, servers: spec.servers ?? [], ...folders },
      attachments: attachmentFolder(this.options.dataDir, spec.cardId),
      ...(skills === undefined ? {} : { skills: join(skills.folder, 'skills') }),
      ...(spec.toolchain === undefined ? {} : { toolchain: spec.toolchain }),
    });
    await writeFile(settingsPath, JSON.stringify(settings));
    return settingsPath;
  }

  /** The session's tool servers in a file of their own, or none; their files go in a folder of the task's. */
  private async mcpFile(spec: RunSpec): Promise<string> {
    const servers = spec.servers ?? [];
    if (servers.length === 0) return NO_SERVERS;
    const outputDir = join(this.options.dataDir, 'tool-output', spec.taskId);
    const file = join(this.options.dataDir, 'settings', `${spec.taskId}.mcp.json`);
    await mkdir(outputDir, { recursive: true });
    const port = spec.port === undefined ? {} : { port: spec.port };
    await writeFile(file, mcpConfig(servers, { ...port, outputDir }));
    return file;
  }

  /** The task's own temp folder, keyed by its id, so a resumed or sent-back task finds the one it had. */
  private async tmpDir(taskId: TaskId): Promise<string> {
    const folder = join(this.options.tmpRoot ?? defaultTmpRoot(), taskId);
    await mkdir(folder, { recursive: true });
    return folder;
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

/**
 * The task's socket folder, made and with its real path (the sandbox matches real paths, and on macOS `/tmp` is
 * `/private/tmp`), when one of its toolchains opens Unix sockets; nothing otherwise.
 */
async function socketDir(spec: RunSpec, tmpDir: string): Promise<{ unixSocketDir: string } | undefined> {
  if (spec.toolchain?.unixSockets !== true) return undefined;
  const folder = socketFolder(tmpDir, process.getuid?.() ?? 0);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  return { unixSocketDir: await realpath(folder) };
}

/**
 * The session's time limit: stops its process group once the task's running time reaches the limit. `retime` sets a
 * new limit, still counted from the time the task ran before this session.
 */
function timeLimit(
  child: ChildProcess,
  time: { limitMs: number; usedMs: number },
): { retime: (limitMs: number) => void; clear: () => void; readonly timedOut: SessionExit['timedOut'] } {
  const startedAt = Date.now();
  let timedOut: SessionExit['timedOut'];
  const arm = (limitMs: number) =>
    setTimeout(
      () => {
        timedOut = { elapsedMs: time.usedMs + Date.now() - startedAt, limitMs };
        killGroup(child);
      },
      Math.max(0, limitMs - time.usedMs - (Date.now() - startedAt)),
    );
  let timer = arm(time.limitMs);
  return {
    retime: (limitMs) => {
      clearTimeout(timer);
      timer = arm(limitMs);
    },
    clear: () => {
      clearTimeout(timer);
    },
    get timedOut() {
      return timedOut;
    },
  };
}

/** Whether a stream-json line is the session's final `result`. */
function isResult(line: string): boolean {
  try {
    return (JSON.parse(line) as { type?: unknown }).type === 'result';
  } catch {
    return false;
  }
}

/** Detached sessions lead their own process group, so this stops the tools they started too. */
function killGroup(child: ChildProcess): void {
  if (child.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
}

/** The main repo a worktree belongs to: the parent of its shared `.git` folder. */
async function gitCommonRepo(worktreePath: string): Promise<string> {
  const { stdout } = await promisify(execFile)('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: worktreePath,
  });
  return dirname(stdout.trim());
}
