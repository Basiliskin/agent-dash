import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { GitWorkspaces, withoutNpmSettings, worktreesDirFor } from './git-workspaces.js';

const cache = mkdtempSync(join(tmpdir(), 'npm-cache-'));

function planned(repo: string) {
  const workspaces = new GitWorkspaces(cache);
  return { workspaces, spec: { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) } };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

/**
 * A repo whose branch `side` changed `file` one way while main changed a.txt another: a.txt makes them conflict.
 * Git makes the merge commits as a tester.
 */
function divergedRepo(file: string, files: Record<string, string> = {}): string {
  const repo = makeTestRepo({ 'a.txt': 'one\n', ...files });
  for (const who of ['AUTHOR', 'COMMITTER']) {
    vi.stubEnv(`GIT_${who}_NAME`, 't');
    vi.stubEnv(`GIT_${who}_EMAIL`, 't@example.com');
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('checkout', '-q', '-b', 'side');
  writeFileSync(join(repo, file), 'side\n');
  git('add', '.');
  git('commit', '-qm', 'side');
  git('checkout', '-q', 'main');
  writeFileSync(join(repo, 'a.txt'), 'main\n');
  git('commit', '-qam', 'main');
  return repo;
}

describe('GitWorkspaces merging a base in', () => {
  it('commits a clean merge before the agent starts', async () => {
    const { workspaces, spec } = planned(divergedRepo('b.txt'));
    await workspaces.prepare({ ...spec, base: 'main', merge: 'side' });
    expect(readFileSync(join(spec.worktreePath, 'b.txt'), 'utf8')).toBe('side\n');
    expect(await workspaces.hasMerged(spec.worktreePath, 'side')).toBe(true);
  });

  it('leaves conflicts in the worktree for the agent, uncommitted', async () => {
    const { workspaces, spec } = planned(divergedRepo('a.txt'));
    await workspaces.prepare({ ...spec, base: 'main', merge: 'side' });
    expect(readFileSync(join(spec.worktreePath, 'a.txt'), 'utf8')).toContain('<<<<<<<');
    expect(await workspaces.hasMerged(spec.worktreePath, 'side')).toBe(false);
  });

  it('skips installing when the lock file itself conflicts', async () => {
    const { workspaces, spec } = planned(divergedRepo('package-lock.json', { 'package-lock.json': 'one\n' }));
    writeFileSync(join(spec.repoPath, 'package-lock.json'), 'main lock\n');
    execFileSync('git', ['commit', '-qam', 'lock on main'], { cwd: spec.repoPath, stdio: 'ignore' });
    await workspaces.prepare({ ...spec, base: 'main', merge: 'side' });
    expect(existsSync(join(spec.worktreePath, 'node_modules'))).toBe(false);
  });

  it('fails when git cannot merge for another reason than conflicts', async () => {
    const { workspaces, spec } = planned(divergedRepo('b.txt'));
    await expect(workspaces.prepare({ ...spec, base: 'main', merge: 'no-such-ref' })).rejects.toThrow();
  });
});

describe(GitWorkspaces.name, () => {
  it('plans a worktree beside the repo on the task’s own branch', () => {
    expect(new GitWorkspaces(cache).plan({ repoPath: '/a/repo', taskId: 't1' })).toEqual({
      worktreePath: '/a/repo-worktrees/t1',
      branch: 'task/t1',
    });
    expect(worktreesDirFor('/a/repo')).toBe('/a/repo-worktrees');
  });

  it('says a worktree may exist when it is there, or when its repo cannot be found', () => {
    const { workspaces, spec } = planned(makeTestRepo());
    const { repoPath, worktreePath: path } = spec;
    expect(workspaces.mayExist({ repoPath, path: repoPath })).toBe(true);
    expect(workspaces.mayExist({ repoPath, path })).toBe(false);
    expect(workspaces.mayExist({ repoPath: '/not/mounted', path })).toBe(true);
  });

  it('creates the planned worktree on its branch, and removes it while keeping the branch', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);

    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'README.md'))).toBe(true);
    const current = execFileSync('git', ['branch', '--show-current'], { cwd: spec.worktreePath, encoding: 'utf8' });
    expect(current.trim()).toBe('task/t1');
    expect(existsSync(join(spec.worktreePath, 'node_modules'))).toBe(false);

    await workspaces.remove(spec);
    expect(existsSync(spec.worktreePath)).toBe(false);
    expect(execFileSync('git', ['branch', '--list', 'task/t1'], { cwd: repo, encoding: 'utf8' })).toContain('task/t1');
  });

  it('installs the dependencies of a Node project before the agent starts', async () => {
    const repo = makeTestRepo({
      'package.json': JSON.stringify({ name: 'x', version: '1.0.0', dependencies: { dep: 'file:dep' } }),
      'package-lock.json': JSON.stringify({
        name: 'x',
        version: '1.0.0',
        lockfileVersion: 3,
        requires: true,
        packages: {
          '': { name: 'x', version: '1.0.0', dependencies: { dep: 'file:dep' } },
          dep: { version: '1.0.0' },
          'node_modules/dep': { resolved: 'dep', link: true },
        },
      }),
      'dep/package.json': JSON.stringify({ name: 'dep', version: '1.0.0' }),
    });
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'node_modules', 'dep', 'package.json'))).toBe(true);
  });

  it('runs the install without the server variables that hold secrets', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'bin-'));
    writeFileSync(join(bin, 'yarn'), '#!/bin/sh\n/usr/bin/env > seen-env\n');
    chmodSync(join(bin, 'yarn'), 0o755);
    vi.stubEnv('BOARD_SECRET', 't0k');
    vi.stubEnv('BOARD_PLAIN', 'kept');
    const workspaces = new GitWorkspaces(cache, bin, () => Promise.resolve(new Set(['BOARD_SECRET'])));
    const repo = makeTestRepo({ 'package.json': '{}', 'yarn.lock': '' });
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
    await workspaces.prepare(spec);
    const seen = readFileSync(join(spec.worktreePath, 'seen-env'), 'utf8');
    expect(seen).toContain('BOARD_PLAIN=kept');
    expect(seen).not.toContain('BOARD_SECRET');
    vi.unstubAllEnvs();
  });

  it('installs with the package manager the lock file names, and only notes one that is not installed', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'bin-'));
    const workspaces = new GitWorkspaces(cache, bin);
    const pnpmRepo = makeTestRepo({ 'package.json': '{}', 'pnpm-lock.yaml': '' });
    const pnpmSpec = { repoPath: pnpmRepo, ...workspaces.plan({ repoPath: pnpmRepo, taskId: 't1' }) };
    await expect(workspaces.prepare(pnpmSpec)).resolves.toEqual([
      'pnpm-lock.yaml found but pnpm is not installed; dependencies were not installed.',
    ]);
    writeFileSync(join(bin, 'yarn'), '#!/bin/sh\necho "$@" > ran-yarn\n');
    chmodSync(join(bin, 'yarn'), 0o755);
    const yarnRepo = makeTestRepo({ 'package.json': '{}', 'yarn.lock': '' });
    const yarnSpec = { repoPath: yarnRepo, ...workspaces.plan({ repoPath: yarnRepo, taskId: 't1' }) };
    await expect(workspaces.prepare(yarnSpec)).resolves.toEqual([]);
    expect(readFileSync(join(yarnSpec.worktreePath, 'ran-yarn'), 'utf8')).toBe('install\n');
    writeFileSync(join(bin, 'bun'), '#!/bin/sh\nexit 3\n');
    chmodSync(join(bin, 'bun'), 0o755);
    for (const lock of ['bun.lock', 'bun.lockb']) {
      const bunRepo = makeTestRepo({ 'package.json': '{}', [lock]: '' });
      const bunSpec = { repoPath: bunRepo, ...workspaces.plan({ repoPath: bunRepo, taskId: 't1' }) };
      await expect(workspaces.prepare(bunSpec)).rejects.toThrow();
    }
  });

  it('runs each toolchain’s install whose lock file is there, with its variables, after the npm one', async () => {
    const bin = mkdtempSync(join(tmpdir(), 'bin-'));
    writeFileSync(join(bin, 'cargo'), '#!/bin/sh\necho "$@ $RUST_FLAG" > ran-cargo\n');
    writeFileSync(join(bin, 'uv'), '#!/bin/sh\necho "lock is broken" >&2\nexit 2\n');
    chmodSync(join(bin, 'cargo'), 0o755);
    chmodSync(join(bin, 'uv'), 0o755);
    const workspaces = new GitWorkspaces(cache, bin);
    const repo = makeTestRepo({ 'Cargo.lock': '', 'uv.lock': '' });
    const step = (toolchain: string, lock: string, command: string, env: Record<string, string> = {}) => ({
      toolchain,
      lock,
      command,
      args: ['fetch'],
      env,
    });
    const spec = {
      repoPath: repo,
      ...workspaces.plan({ repoPath: repo, taskId: 't1' }),
      installs: [
        step('rust', 'Cargo.lock', 'cargo', { RUST_FLAG: 'on' }),
        step('python-uv', 'uv.lock', 'uv'),
        step('go', 'go.sum', 'go'),
        step('dart', 'Cargo.lock', 'dart-not-here'),
      ],
    };
    await expect(workspaces.prepare(spec)).resolves.toEqual([
      "`uv fetch` failed, so uv.lock's dependencies may be missing: lock is broken",
      "Cargo.lock found but dart-not-here is not installed; the dart toolchain's install did not run.",
    ]);
    expect(readFileSync(join(spec.worktreePath, 'ran-cargo'), 'utf8')).toBe('fetch on\n');
  });

  it('copies the repo’s git-ignored .env files into the worktree, but none from node_modules', async () => {
    const repo = makeTestRepo({ '.gitignore': '.env\n.env.local\nnode_modules/\n', '.env.example': 'A=example\n' });
    writeFileSync(join(repo, '.env'), 'A=1\n');
    mkdirSync(join(repo, 'packages', 'x'), { recursive: true });
    writeFileSync(join(repo, 'packages', 'x', '.env.local'), 'B=2\n');
    mkdirSync(join(repo, 'node_modules', 'dep'), { recursive: true });
    writeFileSync(join(repo, 'node_modules', 'dep', '.env'), 'C=3\n');
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    expect(readFileSync(join(spec.worktreePath, '.env'), 'utf8')).toBe('A=1\n');
    expect(readFileSync(join(spec.worktreePath, 'packages', 'x', '.env.local'), 'utf8')).toBe('B=2\n');
    expect(readFileSync(join(spec.worktreePath, '.env.example'), 'utf8')).toBe('A=example\n');
    expect(existsSync(join(spec.worktreePath, 'node_modules'))).toBe(false);
    expect(execFileSync('git', ['status', '--porcelain'], { cwd: spec.worktreePath, encoding: 'utf8' })).toBe('');
  });

  it('keeps the settings of the npm that started the server out of the install', () => {
    expect(withoutNpmSettings({ PATH: '/bin', npm_config_allow_scripts: 'x', NPM_TOKEN: 't' })).toEqual({
      PATH: '/bin',
    });
  });

  it('starts a chain’s next task from the previous task’s branch', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    commitFile(spec.worktreePath, 'first.txt');
    const next = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't2' }), base: spec.branch };
    await workspaces.prepare(next);
    expect(existsSync(join(next.worktreePath, 'first.txt'))).toBe(true);
  });

  it('starts a task that runs again afresh, from its new base', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    commitFile(spec.worktreePath, 'old-run.txt');
    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'old-run.txt'))).toBe(false);
    expect(execFileSync('git', ['branch', '--show-current'], { cwd: spec.worktreePath, encoding: 'utf8' }).trim()).toBe(
      'task/t1',
    );
  });

  it('fails when the task’s branch is checked out in another worktree', async () => {
    const repo = makeTestRepo();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    await expect(workspaces.prepare({ ...spec, worktreePath: `${spec.worktreePath}-2` })).rejects.toThrow();
  });
});

/** A repo with an origin that has a commit, `merged.txt`, the local copy has not pulled yet. */
function repoBehindOrigin(): { repo: string; remote: string } {
  const repo = makeTestRepo();
  const remote = addGitHubLikeOrigin(repo);
  const other = join(mkdtempSync(join(tmpdir(), 'board-clone-')), 'clone');
  execFileSync('git', ['clone', '-q', remote, other]);
  commitFile(other, 'merged.txt');
  execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: other });
  return { repo, remote };
}

describe('GitWorkspaces starting a chain’s first task', () => {
  it('starts from the default branch fresh from origin, with work merged there the local copy lacks', async () => {
    const { repo } = repoBehindOrigin();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    expect(existsSync(join(spec.worktreePath, 'merged.txt'))).toBe(true);
    expect(existsSync(join(repo, 'merged.txt'))).toBe(false);
    // No upstream: git exits 1 for a setting that is not there.
    expect(() => execFileSync('git', ['config', '--get', 'branch.task/t1.merge'], { cwd: repo })).toThrow();
  });
});

describe('GitWorkspaces listing a task’s commits', () => {
  it('never reads a branch name from the repo as an option to git log', async () => {
    const out = mkdtempSync(join(tmpdir(), 'board-out-'));
    const trap = `--output=${join(out, 'x')}`;
    const remote = makeTestRepo();
    const run = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' });
    run(remote, 'update-ref', `refs/heads/${trap}`, 'HEAD');
    run(remote, 'symbolic-ref', 'HEAD', `refs/heads/${trap}`);
    const repo = join(mkdtempSync(join(tmpdir(), 'board-clone-')), 'local');
    execFileSync('git', ['clone', '-q', remote, repo], { stdio: 'ignore' });
    // origin/HEAD still names the branch, which origin no longer has: the base is the bare, hostile name.
    run(repo, 'update-ref', '-d', `refs/remotes/origin/${trap}`);
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare({ ...spec, base: 'HEAD' });

    await workspaces.commits(spec).catch(() => []);

    expect(readdirSync(out)).toEqual([]);
  });

  it('lists the commits on the task’s branch that its base lacks, newest first', async () => {
    const { workspaces, spec } = planned(makeTestRepo());
    await workspaces.prepare(spec);
    expect(await workspaces.commits({ ...spec, base: 'main' })).toEqual([]);
    commitFile(spec.worktreePath, 'one.txt');
    commitFile(spec.worktreePath, 'two.txt');
    const commits = await workspaces.commits({ ...spec, base: 'main' });
    expect(commits.map((c) => c.replace(/^\w+ /, ''))).toEqual(['two.txt', 'one.txt']);
    // With no origin, a first task's commits count from the repo's current branch.
    expect(await workspaces.commits(spec)).toEqual(commits);
  });

  it('counts a first task’s commits from origin’s default branch when the repo has one', async () => {
    const { repo } = repoBehindOrigin();
    const { workspaces, spec } = planned(repo);
    await workspaces.prepare(spec);
    commitFile(spec.worktreePath, 'mine.txt');
    expect((await workspaces.commits(spec)).map((c) => c.replace(/^\w+ /, ''))).toEqual(['mine.txt']);
  });
});

function commitFile(dir: string, name: string): void {
  writeFileSync(join(dir, name), 'x');
  execFileSync('git', ['add', name], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', name], { cwd: dir });
}

describe('GitWorkspaces for a task with its own databases', () => {
  /** A `php` that logs each run's arguments and DB_DATABASE, and fails `migrate` when `FAIL_MIGRATE` is in `.env`. */
  function fakePhp(): string {
    const bin = mkdtempSync(join(tmpdir(), 'bin-'));
    writeFileSync(
      join(bin, 'php'),
      [
        '#!/bin/sh',
        'echo "$@ $STEP_FLAG" >> ran-php',
        'echo "$DB_HOST $DB_DATABASE [$DB_URL]" > php-env',
        'if /usr/bin/grep -q SLOW_PHP .env; then /bin/sleep 20; fi',
        'if [ "$2" = migrate ] && /usr/bin/grep -q FAIL_MIGRATE .env; then echo "SQLSTATE: Access denied" >&2; exit 1; fi',
      ].join('\n'),
    );
    chmodSync(join(bin, 'php'), 0o755);
    return bin;
  }
  const migrate = {
    toolchain: 'php-composer',
    when: 'artisan',
    newEnv: { command: 'php', args: ['artisan', 'key:generate'] },
    command: 'php',
    args: ['artisan', 'migrate'],
    env: { STEP_FLAG: 'on' },
  };
  const keys = { DB_HOST: '127.0.0.1', DB_DATABASE: 'task_ab', DB_PASSWORD: 'pw' };

  async function prepared(
    files: Record<string, string>,
    repoEnv?: string,
    bin = fakePhp(),
    env: Record<string, string> = keys,
  ) {
    const workspaces = new GitWorkspaces(cache, bin);
    const repo = makeTestRepo({ '.gitignore': '.env\n', ...files });
    if (repoEnv !== undefined) writeFileSync(join(repo, '.env'), repoEnv);
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
    const notes = await workspaces.prepare({ ...spec, services: { env, steps: [migrate] } });
    const read = (name: string) => readFileSync(join(spec.worktreePath, name), 'utf8');
    return { notes, read, worktree: spec.worktreePath };
  }

  it('rewrites the copied .env’s keys, keeps its others, and migrates without a new key', async () => {
    const { notes, read } = await prepared({ artisan: '' }, 'APP_KEY=base64:x\nDB_HOST=localhost\n');
    expect(notes).toEqual([]);
    expect(read('.env')).toBe('APP_KEY=base64:x\nDB_HOST=127.0.0.1\nDB_DATABASE=task_ab\nDB_PASSWORD=pw\n');
    expect(read('ran-php')).toBe('artisan migrate on\n');
  });

  it('makes .env from .env.example when the repo has none, and generates its key first', async () => {
    const { notes, read } = await prepared({ artisan: '', '.env.example': 'APP_KEY=\n# DB_HOST=127.0.0.1\n' });
    expect(notes).toEqual([]);
    expect(read('.env')).toBe('APP_KEY=\nDB_HOST=127.0.0.1\nDB_DATABASE=task_ab\nDB_PASSWORD=pw\n');
    expect(read('ran-php')).toBe('artisan key:generate on\nartisan migrate on\n');
  });

  it('makes .env from the keys alone with neither, and runs no step without the toolchain’s file', async () => {
    const { notes, read, worktree } = await prepared({ 'a.txt': '' });
    expect(notes).toEqual([]);
    expect(read('.env')).toBe('DB_HOST=127.0.0.1\nDB_DATABASE=task_ab\nDB_PASSWORD=pw\n');
    expect(existsSync(join(worktree, 'ran-php'))).toBe(false);
  });

  it('tells the agent a migrate that failed, or a php that is not installed', async () => {
    const failed = await prepared({ artisan: '' }, 'FAIL_MIGRATE=1\n');
    expect(failed.notes).toEqual([
      "`php artisan migrate` failed, so the task's database may be empty: SQLSTATE: Access denied",
    ]);
    const missing = await prepared({ artisan: '' }, 'A=1\n', mkdtempSync(join(tmpdir(), 'bin-')));
    expect(missing.notes).toEqual([
      "artisan found but php is not installed; the php-composer toolchain's database steps did not run.",
    ]);
  });

  it('gives the steps the task’s own keys over those the server was started with', async () => {
    vi.stubEnv('DB_HOST', 'the-users-own');
    vi.stubEnv('DB_DATABASE', 'shop');
    vi.stubEnv('DB_URL', 'mysql://me@db/shop');
    const { read } = await prepared({ artisan: '' }, 'A=1\n', fakePhp(), { ...keys, DB_URL: '' });
    expect(read('php-env')).toBe('127.0.0.1 task_ab []\n');
  });

  it('stops the database steps at their time limit, tells the agent, and runs none after', async () => {
    const workspaces = new GitWorkspaces(cache, fakePhp(), undefined, 600);
    const repo = makeTestRepo({ '.gitignore': '.env\n', artisan: '', '.env.example': 'SLOW_PHP=1\n' });
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
    const notes = await workspaces.prepare({ ...spec, services: { env: keys, steps: [migrate] } });
    expect(notes).toEqual([
      "`php artisan key:generate` was stopped at the database steps' 0.01-minute limit, so the task's database may be incomplete.",
    ]);
    expect(readFileSync(join(spec.worktreePath, 'ran-php'), 'utf8')).toBe('artisan key:generate on\n');
  });

  it.each([
    ['with a .env of the repo’s own', 'MINE=1\n', 'MINE=1\n'],
    ['with none', undefined, ''],
  ])('never writes nor reads through a .env link that leads out of the worktree, %s', async (_, repoEnv, kept) => {
    const outside = join(mkdtempSync(join(tmpdir(), 'outside-')), 'secret');
    writeFileSync(outside, 'SECRET=1\n');
    const repo = makeTestRepo({ 'a.txt': '' });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    git('checkout', '-q', '-b', 'side');
    symlinkSync(outside, join(repo, '.env'));
    git('add', '.env');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'link');
    git('checkout', '-q', 'main');
    writeFileSync(join(repo, '.git/info/exclude'), '.env\n');
    if (repoEnv !== undefined) writeFileSync(join(repo, '.env'), repoEnv);
    const workspaces = new GitWorkspaces(cache, fakePhp());
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }), base: 'side' };
    await workspaces.prepare({ ...spec, services: { env: { A: '1' }, steps: [] } });
    expect(readFileSync(outside, 'utf8')).toBe('SECRET=1\n');
    const env = join(spec.worktreePath, '.env');
    expect(readFileSync(env, 'utf8')).toBe(`${kept}A=1\n`);
    expect(lstatSync(env).isFile()).toBe(true);
    expect(lstatSync(env).mode & 0o777).toBe(0o600);
  });

  it('never copies a nested .env through a folder link that leads out of the worktree', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'outside-'));
    writeFileSync(join(outside, '.env'), 'USER_FILE=keep\n');
    const repo = makeTestRepo({ 'web/a.txt': '', 'app/a.txt': '' });
    const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
    git('checkout', '-q', '-b', 'agent');
    git('rm', '-rq', 'web');
    symlinkSync(outside, join(repo, 'web'));
    git('add', 'web');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'link');
    git('checkout', '-q', 'main');
    writeFileSync(join(repo, '.git/info/exclude'), '.env\n');
    mkdirSync(join(repo, 'web/sub'));
    writeFileSync(join(repo, 'web/.env'), 'REPO_SECRET=1\n');
    writeFileSync(join(repo, 'web/sub/.env'), 'REPO_SECRET=2\n');
    writeFileSync(join(repo, 'app/.env'), 'APP=1\n');
    const workspaces = new GitWorkspaces(cache, '/usr/bin:/bin', () => Promise.resolve(new Set()));
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }), base: 'agent' };
    await workspaces.prepare(spec);
    expect(readFileSync(join(outside, '.env'), 'utf8')).toBe('USER_FILE=keep\n');
    expect(readdirSync(outside)).toEqual(['.env']);
    expect(readFileSync(join(spec.worktreePath, 'app/.env'), 'utf8')).toBe('APP=1\n');
  });

  it('warns the agent when git does not ignore the .env that holds the password', async () => {
    const workspaces = new GitWorkspaces(cache, fakePhp());
    const repo = makeTestRepo({ 'a.txt': '' });
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
    const notes = await workspaces.prepare({ ...spec, services: { env: keys, steps: [] } });
    expect(notes).toEqual([
      "The worktree's .env holds this task's database password and git does not ignore it: never commit it.",
    ]);
  });

  it('leaves the copied .env alone, and runs no step, for a task with no databases', async () => {
    const workspaces = new GitWorkspaces(cache, fakePhp());
    const repo = makeTestRepo({ '.gitignore': '.env\n', artisan: '' });
    writeFileSync(join(repo, '.env'), 'DB_HOST=localhost\n');
    const spec = { repoPath: repo, ...workspaces.plan({ repoPath: repo, taskId: 't1' }) };
    await workspaces.prepare(spec);
    expect(readFileSync(join(spec.worktreePath, '.env'), 'utf8')).toBe('DB_HOST=localhost\n');
    expect(existsSync(join(spec.worktreePath, 'ran-php'))).toBe(false);
  });
});
