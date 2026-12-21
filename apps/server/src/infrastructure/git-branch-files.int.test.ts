import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeTestRepo } from '../test-support/test-repo.test.js';
import { GitBranchFiles } from './git-branch-files.js';

const files = new GitBranchFiles();

function gitIn(repo: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: repo });
}

/** A repo whose `task/p` branch commits a page and a picture; the checkout goes back to main with neither. */
function repoWithPrototype(): string {
  const repo = makeTestRepo();
  gitIn(repo, 'checkout', '-q', '-b', 'task/p');
  mkdirSync(join(repo, 'apps/x'), { recursive: true });
  writeFileSync(join(repo, 'apps/x/demo.html'), '<p>demo</p>');
  writeFileSync(join(repo, 'apps/x/dot.png'), Buffer.from([0x89, 0x50, 0x00, 0xff]));
  gitIn(repo, 'add', '.');
  gitIn(repo, 'commit', '-q', '-m', 'prototype');
  gitIn(repo, 'checkout', '-q', 'main');
  return repo;
}

describe(GitBranchFiles.name, () => {
  it('reads a file as the branch holds it, bytes and all, though the checkout is on another branch', async () => {
    const repo = repoWithPrototype();
    const page = await files.read(repo, 'task/p', 'apps/x/demo.html');
    expect(Buffer.from(page ?? []).toString('utf8')).toBe('<p>demo</p>');
    expect([...((await files.read(repo, 'task/p', 'apps/x/dot.png')) ?? [])]).toEqual([0x89, 0x50, 0x00, 0xff]);
  });

  it('reads nothing for a missing file or branch, or a folder', async () => {
    const repo = repoWithPrototype();
    expect(await files.read(repo, 'task/p', 'apps/x/gone.css')).toBeUndefined();
    expect(await files.read(repo, 'task/none', 'apps/x/demo.html')).toBeUndefined();
    expect(await files.read(repo, 'task/p', 'apps/x')).toBeUndefined();
  });
});
