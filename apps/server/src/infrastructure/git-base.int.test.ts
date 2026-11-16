import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { defaultBranch, git, lastLines } from './git-base.js';

describe(defaultBranch.name, () => {
  it("is origin's HEAD when set, else the current branch", async () => {
    const repo = makeTestRepo();
    execFileSync('git', ['checkout', '-q', '-b', 'feature'], { cwd: repo });
    expect(await defaultBranch(repo)).toBe('feature');
    execFileSync('git', ['checkout', '-q', 'main'], { cwd: repo });
    addGitHubLikeOrigin(repo);
    execFileSync('git', ['checkout', '-q', 'feature'], { cwd: repo });
    expect(await defaultBranch(repo)).toBe('main');
  });
});

describe(git.name, () => {
  it('prints what git printed, trimmed, and rejects when git fails', async () => {
    const repo = makeTestRepo();
    expect(await git(repo, ['branch', '--show-current'])).toBe('main');
    await expect(git(repo, ['rev-parse', 'no-such-ref'])).rejects.toThrow();
  });
});

describe(lastLines.name, () => {
  it("keeps git's error lines without colour codes, or its last lines when it wrote none", () => {
    const esc = String.fromCharCode(27);
    expect(lastLines({ stderr: `hint: try again\n${esc}[31mfatal: no remote${esc}[0m\n` })).toBe('fatal: no remote');
    expect(lastLines({ stderr: 'a\nb\nc\nd\n' })).toBe('b c d');
    expect(lastLines(new Error('boom'))).toBe('Error: boom');
  });
});
