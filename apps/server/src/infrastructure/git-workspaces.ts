import { execFile } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import type { TaskId } from '@agent-board/events';
import { Workspaces } from '../application/ports.js';

const run = promisify(execFile);

/** Where a repo's task worktrees live: a sibling folder, so they sit outside the repo itself. */
export function worktreesDirFor(repoPath: string): string {
  return join(dirname(repoPath), `${basename(repoPath)}-worktrees`);
}

/** One git worktree per task, on its own `task/<taskId>` branch, created from the repo's current HEAD. */
export class GitWorkspaces extends Workspaces {
  async prepare(input: { repoPath: string; taskId: TaskId }): Promise<{ worktreePath: string; branch: string }> {
    const branch = `task/${input.taskId}`;
    const worktreePath = join(worktreesDirFor(input.repoPath), input.taskId);
    await run('git', ['-C', input.repoPath, 'worktree', 'add', '-b', branch, worktreePath, 'HEAD']);
    return { worktreePath, branch };
  }
}
