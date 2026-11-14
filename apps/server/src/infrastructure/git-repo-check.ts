import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';
import { RepoCheck } from '../application/ports.js';

const run = promisify(execFile);

/** A project's folder must be the top of a git repository on this machine, with at least one commit. */
export class GitRepoCheck extends RepoCheck {
  async problem(folder: string): Promise<string | undefined> {
    if (!isAbsolute(folder)) return 'The folder must be a full path, starting with /';
    const isFolder = await stat(folder).then(
      (s) => s.isDirectory(),
      () => false,
    );
    if (!isFolder) return `No folder at ${folder}`;
    const top = await git(folder, ['rev-parse', '--show-toplevel']);
    if (top === undefined) return `${folder} is not a git repository`;
    // git answers with the real path, so /tmp and /private/tmp on a Mac compare equal.
    if ((await realpath(top)) !== (await realpath(folder)))
      return `${folder} is inside the git repository at ${top}; pick ${top}`;
    if ((await git(folder, ['rev-parse', '--verify', '--quiet', 'HEAD'])) === undefined) {
      return `${folder} has no commits yet; make a first commit`;
    }
    return undefined;
  }
}

async function git(folder: string, args: string[]): Promise<string | undefined> {
  return run('git', ['-C', folder, ...args]).then(
    ({ stdout }) => stdout.trim(),
    () => undefined,
  );
}
