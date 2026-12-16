import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { defaultBranch, freshStart, git, hasOrigin, lastKnownStart, lastLines } from './git-base.js';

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

describe(lastKnownStart.name, () => {
  it('is origin’s default branch as last fetched, else the repo’s current branch, without fetching', async () => {
    const repo = makeTestRepo();
    expect(await lastKnownStart(repo)).toBe('main');
    addGitHubLikeOrigin(repo);
    expect(await lastKnownStart(repo)).toBe('origin/main');
  });

  it('is the commit the repo is on when its checkout is detached and it has no origin', async () => {
    const repo = makeTestRepo();
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).toString().trim();
    execFileSync('git', ['checkout', '-q', '--detach'], { cwd: repo });
    expect(await lastKnownStart(repo)).toBe(head);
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

describe(freshStart.name, () => {
  it('never runs a program origin’s default branch names as a fetch option', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'board-hostile-'));
    const program = join(dir, 'program.sh');
    writeFileSync(program, `#!/bin/sh\ntouch ${join(dir, 'ran')}\nexit 1\n`);
    chmodSync(program, 0o755);
    const remote = makeTestRepo();
    const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' });
    run(remote, 'update-ref', `refs/heads/--upload-pack=${program}`, 'HEAD');
    run(remote, 'symbolic-ref', 'HEAD', `refs/heads/--upload-pack=${program}`);
    const repo = join(dir, 'local');
    execFileSync('git', ['clone', '-q', remote, repo], { stdio: 'ignore' });

    await freshStart(repo);

    expect(existsSync(join(dir, 'ran'))).toBe(false);
  });

  it('is origin’s default branch, fetched afresh, when origin can be reached', async () => {
    const repo = makeTestRepo();
    addGitHubLikeOrigin(repo);
    expect(await freshStart(repo)).toBe('origin/main');
  });

  it('starts from origin’s branch as last fetched when origin cannot be reached', async () => {
    const repo = makeTestRepo();
    addGitHubLikeOrigin(repo);
    execFileSync('git', ['remote', 'set-url', 'origin', join(tmpdir(), 'no-such-remote.git')], { cwd: repo });
    expect(await hasOrigin(repo)).toBe(true);
    expect(await freshStart(repo)).toBe('origin/main');
  });

  it('starts from the repo’s HEAD without an origin', async () => {
    const repo = makeTestRepo();
    expect(await hasOrigin(repo)).toBe(false);
    expect(await freshStart(repo)).toBe('HEAD');
  });

  it('starts from the repo’s HEAD when origin has never had the default branch', async () => {
    const repo = makeTestRepo();
    execFileSync('git', ['remote', 'add', 'origin', join(tmpdir(), 'no-such-remote.git')], { cwd: repo });
    expect(await freshStart(repo)).toBe('HEAD');
  });
});
