import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, sep } from 'node:path';
import { promisify } from 'node:util';
import type { TaskId } from '@agent-board/events';
import { Workspaces, type WorktreeSpec } from '../application/ports.js';
import type { TaskServiceSetup } from '../application/workspace-ports.js';
import type { DatabaseStep, InstallStep } from '../application/toolchain-ports.js';
import { withEnvKeys } from '../domain/env-file.js';
import { freshStart, git, lastKnownStart } from './git-base.js';
import { runLimited } from './limited-command.js';
import { withoutSecrets, type SecretVariables } from './secret-variables.js';
import { withoutPasswordHash } from '../domain/remote-access.js';

const run = promisify(execFile);

/** How long a task's database steps may take, all together. */
const DATABASE_STEPS_MS = 10 * 60_000;

/** Where a repo's task worktrees live: a sibling folder, so they sit outside the repo itself. */
export function worktreesDirFor(repoPath: string): string {
  return join(dirname(repoPath), `${basename(repoPath)}-worktrees`);
}

/** How a lock file's dependencies install, in the order the lock files are looked for. */
const INSTALLS: readonly { lock: string; tool: string; args: (npmCache: string) => string[] }[] = [
  {
    lock: 'package-lock.json',
    tool: 'npm',
    args: (c) => ['ci', '--prefer-offline', '--no-audit', '--no-fund', '--cache', c],
  },
  { lock: 'pnpm-lock.yaml', tool: 'pnpm', args: () => ['install', '--frozen-lockfile'] },
  { lock: 'bun.lock', tool: 'bun', args: () => ['install', '--frozen-lockfile'] },
  { lock: 'bun.lockb', tool: 'bun', args: () => ['install', '--frozen-lockfile'] },
  // Yarn 1 and Yarn 2+ take different flags for a frozen lock file, so neither is given.
  { lock: 'yarn.lock', tool: 'yarn', args: () => ['install'] },
];

/**
 * One git worktree per task, on its own `task/<taskId>` branch from the previous task's branch, or for a chain's
 * first task from the default branch fresh from origin (the repo's HEAD without one). The branch tracks nothing.
 * The repo's git-ignored `.env*` files are copied in, and Node projects get their dependencies installed with the
 * package manager their lock file names, npm from the shared npm cache, before the agent starts. Then each install
 * of the project's toolchains runs whose lock file is there, such as `cargo fetch` for `Cargo.lock`. A task with its
 * own databases gets a `.env` pointing at them, and then the toolchains' database steps, such as `php artisan migrate`.
 */
export class GitWorkspaces extends Workspaces {
  constructor(
    private readonly npmCache: string,
    /** Where installs look for their package manager, in place of the server's own PATH. */
    private readonly installPath?: string,
    /** The server variables holding secrets, which an install, running the project's own scripts, never gets. */
    private readonly secrets?: SecretVariables,
    /** How long a task's database steps may take, all together, before they are stopped. */
    private readonly databaseStepsMs = DATABASE_STEPS_MS,
  ) {
    super();
  }

  plan(input: { repoPath: string; taskId: TaskId }): { worktreePath: string; branch: string } {
    return { worktreePath: join(worktreesDirFor(input.repoPath), input.taskId), branch: `task/${input.taskId}` };
  }

  async prepare(spec: WorktreeSpec): Promise<string[]> {
    if (existsSync(spec.worktreePath)) await this.remove(spec);
    await run('git', [
      '-C',
      spec.repoPath,
      'worktree',
      'add',
      '--no-track',
      '-B',
      spec.branch,
      spec.worktreePath,
      spec.base ?? (await freshStart(spec.repoPath)),
    ]);
    const conflicted = spec.merge === undefined ? [] : await startMerge(spec.worktreePath, spec.merge);
    await copyEnvFiles(spec.repoPath, spec.worktreePath);
    const env = spec.services === undefined ? undefined : await writeServiceEnv(spec.worktreePath, spec.services.env);
    const notes = await this.install(spec.worktreePath, conflicted);
    for (const step of spec.installs ?? [])
      notes.push(...(await this.toolchainInstall(spec.worktreePath, step, conflicted)));
    if (spec.services !== undefined && env !== undefined)
      notes.push(...(await this.databaseSteps(spec.worktreePath, spec.services, env, conflicted)));
    return notes;
  }

  /**
   * The database steps of a task with its own databases, after a warning when git does not ignore its `.env`. They
   * share one time limit, and get the services' keys as variables too: a program reads those before its `.env`, so a
   * `DB_HOST` the server itself was started with cannot send a migrate to another database.
   */
  private async databaseSteps(
    worktreePath: string,
    services: TaskServiceSetup,
    env: { fresh: boolean; ignored: boolean },
    conflicted: readonly string[],
  ): Promise<string[]> {
    const notes = env.ignored ? [] : [UNIGNORED_ENV];
    const until = Date.now() + this.databaseStepsMs;
    for (const step of services.steps) {
      const own = { ...step, env: { ...step.env, ...services.env } };
      notes.push(...(await this.databaseStep(worktreePath, own, { freshEnv: env.fresh, until }, conflicted)));
    }
    return notes;
  }

  /**
   * Runs a toolchain's database steps when its file is in the worktree: its step for a new `.env` first, when the
   * `.env` was made from `.env.example`, then its migrate. Like an install, it never fails the task: the agent is told
   * what went wrong, and the first step that fails, or is still running at `until`, stops the rest.
   */
  private async databaseStep(
    worktreePath: string,
    step: DatabaseStep,
    { freshEnv, until }: { freshEnv: boolean; until: number },
    conflicted: readonly string[],
  ): Promise<string[]> {
    if (!existsSync(join(worktreePath, step.when)) || conflicted.includes(step.when)) return [];
    const commands = [...(freshEnv && step.newEnv ? [step.newEnv] : []), step];
    for (const { command, args } of commands) {
      const env = withoutPasswordHash({ ...(await this.env()), ...step.env });
      const ran = await runLimited(command, args, { cwd: worktreePath, env, timeoutMs: until - Date.now() });
      if (ran === 'missing') {
        return [
          `${step.when} found but ${command} is not installed; the ${step.toolchain} toolchain's database steps did not run.`,
        ];
      }
      const shown = [command, ...args].join(' ');
      if (ran === 'timed-out') {
        const limit = `${String(this.databaseStepsMs / 60_000)}-minute limit`;
        return [`\`${shown}\` was stopped at the database steps' ${limit}, so the task's database may be incomplete.`];
      }
      if (ran !== 'ran') {
        return [`\`${shown}\` failed, so the task's database may be empty: ${lastThree(ran.failed)}`];
      }
    }
    return [];
  }

  /** Runs one step in the worktree with the install environment: whether it ran, was missing, or failed and why. */
  private async runStep(
    worktreePath: string,
    command: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
  ): Promise<'ran' | 'missing' | { failed: string }> {
    try {
      await run(command, [...args], { cwd: worktreePath, env: withoutPasswordHash({ ...(await this.env()), ...env }) });
      return 'ran';
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : { failed: lastLines(error) };
    }
  }

  /**
   * Runs one toolchain's install, with its variables, when its lock file is in the worktree and has no conflict.
   * It never fails the task: the agent is told what went wrong, as it cannot install from inside the sandbox.
   */
  private async toolchainInstall(
    worktreePath: string,
    step: InstallStep,
    conflicted: readonly string[],
  ): Promise<string[]> {
    if (!existsSync(join(worktreePath, step.lock)) || conflicted.includes(step.lock)) return [];
    const ran = await this.runStep(worktreePath, step.command, step.args, step.env);
    if (ran === 'ran') return [];
    if (ran === 'missing') {
      return [
        `${step.lock} found but ${step.command} is not installed; the ${step.toolchain} toolchain's install did not run.`,
      ];
    }
    const shown = [step.command, ...step.args].join(' ');
    return [`\`${shown}\` failed, so ${step.lock}'s dependencies may be missing: ${ran.failed}`];
  }

  /**
   * The server's environment for an install: no secrets, no npm settings, no password hash, and the install PATH when
   * one is set.
   */
  private async env(): Promise<NodeJS.ProcessEnv> {
    const env = withoutPasswordHash(
      withoutNpmSettings(withoutSecrets(process.env, (await this.secrets?.()) ?? new Set())),
    );
    return this.installPath === undefined ? env : { ...env, PATH: this.installPath };
  }

  /**
   * Installs the dependencies, with notes for the agent when its package manager is missing. A lock file left with
   * conflict markers cannot install; the agent installs once it has resolved it. Any other failure throws.
   */
  private async install(worktreePath: string, conflicted: readonly string[]): Promise<string[]> {
    const found = INSTALLS.find(({ lock }) => existsSync(join(worktreePath, lock)));
    if (!found || conflicted.includes(found.lock)) return [];
    try {
      await run(found.tool, found.args(this.npmCache), { cwd: worktreePath, env: await this.env() });
      return [];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return [`${found.lock} found but ${found.tool} is not installed; dependencies were not installed.`];
    }
  }

  async remove(spec: WorktreeSpec): Promise<void> {
    await run('git', ['-C', spec.repoPath, 'worktree', 'remove', '--force', spec.worktreePath]);
  }

  mayExist({ repoPath, path }: { repoPath: string; path: string }): boolean {
    return existsSync(path) || !existsSync(repoPath);
  }

  async commits(input: { repoPath: string; worktreePath: string; base?: string }): Promise<string[]> {
    const base = input.base ?? (await lastKnownStart(input.repoPath));
    // The base may be a branch name read from the repo, such as "--output=…": never let git read it as an option.
    const range = `${base}..HEAD`;
    const log = await git(input.worktreePath, ['log', '--no-decorate', '--format=%h %s', '--end-of-options', range]);
    return log === '' ? [] : log.split('\n');
  }

  async hasMerged(worktreePath: string, ref: string): Promise<boolean> {
    return run('git', ['-C', worktreePath, 'merge-base', '--is-ancestor', ref, 'HEAD']).then(
      () => true,
      () => false,
    );
  }
}

/**
 * Copies the repo's git-ignored `.env*` files, from any folder but `node_modules`, to the same place in the worktree,
 * so the work runs as it does in the repo. Being ignored, they can never be committed from it. A file whose folder in
 * the worktree is, or is under, a link the branch has that leads out of the worktree is not copied: copying it would
 * replace a file outside.
 */
async function copyEnvFiles(repoPath: string, worktreePath: string): Promise<void> {
  const { stdout } = await run(
    'git',
    ['-C', repoPath, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  const envFiles = stdout
    .split('\0')
    .filter((path) => basename(path).startsWith('.env') && !path.endsWith('/'))
    .filter((path) => !path.split('/').includes('node_modules'));
  const root = await realpath(worktreePath);
  for (const path of envFiles) {
    const to = join(worktreePath, path);
    // Its nearest folder there already: mkdir would make the rest through a link in it, wherever that leads.
    if (!(await isWithin(root, await nearestThere(dirname(to))))) continue;
    await mkdir(dirname(to), { recursive: true });
    // Not through a link the branch has there: it could lead out of the worktree.
    await rm(to, { force: true });
    await copyFile(join(repoPath, path), to);
  }
}

/** What the agent is told when the task's `.env`, which holds its database password, could be committed. */
const UNIGNORED_ENV =
  "The worktree's .env holds this task's database password and git does not ignore it: never commit it.";

/**
 * Points the worktree's `.env` at the task's own databases: the copied one with the services' keys set, or, when the
 * repo has none, one made from `.env.example`, or from nothing. Tells whether it was made, and whether git ignores it.
 * It is always a new file of the worktree's own, that only the user can read: a branch could have a link there, and
 * writing through it would change a file outside.
 */
async function writeServiceEnv(
  worktreePath: string,
  keys: Readonly<Record<string, string>>,
): Promise<{ fresh: boolean; ignored: boolean }> {
  const env = join(worktreePath, '.env');
  const copied = await textWithin(worktreePath, '.env');
  const text = copied ?? (await textWithin(worktreePath, '.env.example')) ?? '';
  await rm(env, { force: true });
  await writeFile(env, withEnvKeys(text, keys), { mode: 0o600, flag: 'wx' });
  const ignored = await run('git', ['-C', worktreePath, 'check-ignore', '-q', '.env']).then(
    () => true,
    () => false,
  );
  return { fresh: copied === undefined, ignored };
}

/** The text of a file of the worktree; nothing when it is missing, or is a link that leads out of the worktree. */
async function textWithin(worktreePath: string, name: string): Promise<string | undefined> {
  const path = join(worktreePath, name);
  if (!existsSync(path) || !(await isWithin(await realpath(worktreePath), path))) return undefined;
  return readFile(path, 'utf8');
}

/** Whether `path`, links followed, is the folder `root` (itself without links) or inside it; a broken link is not. */
async function isWithin(root: string, path: string): Promise<boolean> {
  const real = await realpath(path).catch(() => undefined);
  return real === root || real?.startsWith(root + sep) === true;
}

/** `path`, or its nearest parent that is there, a link or not. */
async function nearestThere(path: string): Promise<string> {
  let there = path;
  while (
    !(await lstat(there).then(
      () => true,
      () => false,
    ))
  )
    there = dirname(there);
  return there;
}

/**
 * Merges `ref` into the worktree's branch, committing it when it merges cleanly. Conflicts stay in the worktree:
 * the files with conflicts, for the agent to resolve. Any other failure throws.
 */
async function startMerge(worktreePath: string, ref: string): Promise<string[]> {
  const git = (...args: string[]) => run('git', ['-C', worktreePath, ...args]);
  try {
    await git('merge', '--no-edit', '--no-verify', ref);
    return [];
  } catch (error) {
    const { stdout } = await git('diff', '--name-only', '--diff-filter=U');
    const conflicted = stdout.split('\n').filter(Boolean);
    if (conflicted.length === 0) throw error;
    return conflicted;
  }
}

/**
 * The environment minus the settings npm passes to the scripts it runs. When the server itself was started by
 * `npm run`, those would leak into the worktree's install and override the project's own .npmrc.
 */
export function withoutNpmSettings(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^npm_/i.test(key)));
}

/** The last few lines a failed command wrote, or its message: enough for the agent to say what went wrong. */
function lastLines(error: unknown): string {
  const { stderr, message } = error as { stderr?: string; message: string };
  const text = typeof stderr === 'string' && stderr.trim() !== '' ? stderr : message;
  return lastThree(text);
}

function lastThree(text: string): string {
  return text.trim().split('\n').slice(-3).join(' / ');
}
