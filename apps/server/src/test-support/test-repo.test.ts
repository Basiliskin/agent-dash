// A throwaway git repo for integration and e2e tests. Not a test suite itself.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** A repo with one commit holding a README and `files`. */
export function makeTestRepo(files: Record<string, string> = {}): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'board-repo-')));
  const repo = join(root, 'repo');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  writeFileSync(join(repo, 'README.md'), '# test repo\n');
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), content);
  }
  git('add', '.');
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'init');
  return repo;
}

/** Gives the repo an `origin` that looks like GitHub: a bare repo under a `github.com/` folder. */
export function addGitHubLikeOrigin(repo: string): string {
  const remote = join(realpathSync(mkdtempSync(join(tmpdir(), 'board-remote-'))), 'github.com', 'owner', 'repo.git');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: repo });
  execFileSync('git', ['push', '-q', 'origin', 'main'], { cwd: repo });
  execFileSync('git', ['remote', 'set-head', 'origin', 'main'], { cwd: repo });
  return remote;
}
