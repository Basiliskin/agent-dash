import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BranchFiles } from '../application/task-files.js';

const run = promisify(execFile);

/** The largest file served from a branch: far more than any page, its styles or a picture needs. */
const MAX_FILE_BYTES = 32 * 1024 * 1024;

/**
 * Reads files from a repo's local branch with `git cat-file`, as committed: no checkout, so it works once the task's
 * worktree is gone. A branch or file that is not there, or a path naming a folder, reads as nothing.
 */
export class GitBranchFiles extends BranchFiles {
  async read(repoPath: string, branch: string, path: string): Promise<Uint8Array | undefined> {
    const object = `refs/heads/${branch}:${path}`;
    const kind = await git(repoPath, ['cat-file', '-t', object]).catch(() => undefined);
    if (kind?.toString().trim() !== 'blob') return undefined;
    return git(repoPath, ['cat-file', 'blob', object]).catch(() => undefined);
  }
}

async function git(repoPath: string, args: string[]): Promise<Buffer> {
  const { stdout } = await run('git', ['-C', repoPath, ...args], { encoding: 'buffer', maxBuffer: MAX_FILE_BYTES });
  return stdout;
}
