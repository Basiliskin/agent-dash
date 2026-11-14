import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeTestRepo } from '../test-support/test-repo.test.js';
import { GitRepoCheck } from './git-repo-check.js';

const check = new GitRepoCheck();

describe(GitRepoCheck.name, () => {
  it('accepts the top folder of a git repo with a commit', async () => {
    expect(await check.problem(makeTestRepo())).toBeUndefined();
  });

  it('says why any other folder cannot be a project’s', async () => {
    const plain = mkdtempSync(join(tmpdir(), 'board-plain-'));
    expect(await check.problem('code/shop')).toBe('The folder must be a full path, starting with /');
    expect(await check.problem(join(plain, 'missing'))).toBe(`No folder at ${join(plain, 'missing')}`);
    expect(await check.problem(plain)).toBe(`${plain} is not a git repository`);

    const repo = makeTestRepo();
    mkdirSync(join(repo, 'src'));
    expect(await check.problem(join(repo, 'src'))).toBe(
      `${join(repo, 'src')} is inside the git repository at ${repo}; pick ${repo}`,
    );

    const fresh = join(realpathSync(plain), 'fresh');
    execFileSync('git', ['init', '-q', fresh]);
    expect(await check.problem(fresh)).toBe(`${fresh} has no commits yet; make a first commit`);
  });
});
