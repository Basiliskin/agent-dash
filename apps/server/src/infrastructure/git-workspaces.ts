import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { TaskId } from '@agent-board/events';
import { Workspaces, type WorktreeSpec } from '../application/ports.js';

const run = promisify(execFile);

/** Where a repo's task worktrees live: a sibling folder, so they sit outside the repo itself. */
export function worktreesDirFor(repoPath: string): string {
  return join(dirname(repoPath), `${basename(repoPath)}-worktrees`);
}

/**
 * One git worktree per task, on its own `task/<taskId>` branch from the previous task's branch, or the
 * repo's current HEAD for a chain's first task.
 * Node projects get their dependencies installed before the agent starts, from the shared npm cache.
 */
export class GitWorkspaces extends Workspaces {
  constructor(private readonly npmCache: string) {
    super();
  }

  plan(input: { repoPath: string; taskId: TaskId }): { worktreePath: string; branch: string } {
    return { worktreePath: join(worktreesDirFor(input.repoPath), input.taskId), branch: `task/${input.taskId}` };
  }

  async prepare(spec: WorktreeSpec): Promise<void> {
    if (existsSync(spec.worktreePath)) await this.remove(spec);
    await run('git', [
      '-C',
      spec.repoPath,
      'worktree',
      'add',
      '-B',
      spec.branch,
      spec.worktreePath,
      spec.base ?? 'HEAD',
    ]);
    const conflicted = spec.merge === undefined ? [] : await startMerge(spec.worktreePath, spec.merge);
    // A lock file left with conflict markers cannot install; the agent installs once it has resolved it.
    if (existsSync(join(spec.worktreePath, 'package-lock.json')) && !conflicted.includes('package-lock.json')) {
      await run('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund', '--cache', this.npmCache], {
        cwd: spec.worktreePath,
        env: withoutNpmSettings(process.env),
      });
    }
  }

  async remove(spec: WorktreeSpec): Promise<void> {
    await run('git', ['-C', spec.repoPath, 'worktree', 'remove', '--force', spec.worktreePath]);
  }

  async hasMerged(worktreePath: string, ref: string): Promise<boolean> {
    return run('git', ['-C', worktreePath, 'merge-base', '--is-ancestor', ref, 'HEAD']).then(
      () => true,
      () => false,
    );
  }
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
