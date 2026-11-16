import { TaskBranches, type TaskBranchesRead } from '../application/branches/ports.js';
import { TASK_BRANCH_PREFIX, type BranchFacts } from '../domain/branches.js';
import { DomainError } from '../domain/card.js';
import { git, lastLines } from './git-base.js';

/** Branches read at once; each takes a few git calls. */
const AT_ONCE = 8;

/** A local branch as `for-each-ref` lists it. */
interface Ref {
  readonly name: string;
  readonly sha: string;
  readonly lastCommitAt: string;
  readonly worktree: string;
}

/**
 * Reads and deletes a repo's local `task/*` branches with git. Remote-tracking refs are read as they are: nothing
 * fetches, and nothing is pushed or deleted on a remote.
 */
export class GitTaskBranches extends TaskBranches {
  async read(repoPath: string): Promise<TaskBranchesRead> {
    const base = await baseBranch(repoPath);
    const onOrigin = await exists(repoPath, `refs/remotes/origin/${base}`);
    const baseRef = onOrigin ? `refs/remotes/origin/${base}` : `refs/heads/${base}`;
    const refs = await localTaskRefs(repoPath);
    const origin = await originTaskRefs(repoPath);
    const branches: BranchFacts[] = [];
    for (let i = 0; i < refs.length; i += AT_ONCE) {
      const batch = refs.slice(i, i + AT_ONCE).map((ref) => facts(repoPath, ref, baseRef, origin));
      branches.push(...(await Promise.all(batch)));
    }
    return {
      base,
      branches,
      branchesBytes: refs.length === 0 ? 0 : await branchesBytes(repoPath),
      gitBytes: await gitBytes(repoPath),
    };
  }

  async delete(repoPath: string, name: string): Promise<void> {
    if (!name.startsWith(TASK_BRANCH_PREFIX)) throw new Error(`Only task branches can be deleted, not ${name}`);
    await git(repoPath, ['branch', '-D', name]).catch((error: unknown) => {
      throw new Error(`Could not delete ${name}: ${lastLines(error)}`);
    });
  }
}

/**
 * The branch task branches are compared with: the one `origin/HEAD` points at, else `main` or `master`, locally or on
 * origin. Never the checked-out branch, which may be a feature branch or a detached HEAD.
 */
async function baseBranch(repoPath: string): Promise<string> {
  const head = await git(repoPath, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '');
  if (head) return head.replace(/^origin\//, '');
  for (const name of ['main', 'master']) {
    if ((await exists(repoPath, `refs/heads/${name}`)) || (await exists(repoPath, `refs/remotes/origin/${name}`))) {
      return name;
    }
  }
  throw new DomainError(
    'Cannot tell which branch to compare task branches with: origin has no HEAD and there is no main or master branch. Run `git remote set-head origin --auto` in the project folder.',
  );
}

async function exists(repoPath: string, ref: string): Promise<boolean> {
  return git(repoPath, ['rev-parse', '--verify', '--quiet', ref]).then(
    () => true,
    () => false,
  );
}

function lines(text: string): string[] {
  return text.split('\n').filter((line) => line !== '');
}

async function localTaskRefs(repoPath: string): Promise<Ref[]> {
  const format = '%(refname:lstrip=2)%00%(objectname)%00%(committerdate:iso-strict)%00%(worktreepath)';
  const out = await git(repoPath, ['for-each-ref', `--format=${format}`, `refs/heads/${TASK_BRANCH_PREFIX}`]);
  return lines(out).map((line) => {
    const [name = '', sha = '', lastCommitAt = '', worktree = ''] = line.split('\0');
    return { name, sha, lastCommitAt, worktree };
  });
}

/** origin's task branches as last fetched, by name, with their tips. */
async function originTaskRefs(repoPath: string): Promise<Map<string, string>> {
  const format = '%(refname:lstrip=3)%00%(objectname)';
  const out = await git(repoPath, ['for-each-ref', `--format=${format}`, `refs/remotes/origin/${TASK_BRANCH_PREFIX}`]);
  return new Map(lines(out).map((line) => line.split('\0') as [string, string]));
}

async function facts(repoPath: string, ref: Ref, baseRef: string, origin: Map<string, string>): Promise<BranchFacts> {
  const ahead = Number(await git(repoPath, ['rev-list', '--count', `${baseRef}..${ref.sha}`]));
  const cherry = ahead === 0 ? '' : await git(repoPath, ['cherry', baseRef, ref.sha]);
  const containing = await git(repoPath, [
    'for-each-ref',
    '--contains',
    ref.sha,
    '--format=%(refname:lstrip=2)',
    `refs/heads/${TASK_BRANCH_PREFIX}`,
  ]);
  return {
    name: ref.name,
    sha: ref.sha,
    lastCommitAt: ref.lastCommitAt,
    checkedOut: ref.worktree !== '',
    ahead,
    inBase: !lines(cherry).some((line) => line.startsWith('+')),
    onOrigin: await originHas(repoPath, ref, origin.get(ref.name)),
    containedBy: lines(containing).filter((name) => name !== ref.name),
  };
}

/** Whether origin's branch of the same name holds the local tip. */
async function originHas(repoPath: string, ref: Ref, originSha: string | undefined): Promise<boolean> {
  if (originSha === undefined) return false;
  if (originSha === ref.sha) return true;
  return git(repoPath, ['merge-base', '--is-ancestor', ref.sha, originSha]).then(
    () => true,
    () => false,
  );
}

/** What the objects reachable only from task branches take: those no other branch, remote or tag holds. */
async function branchesBytes(repoPath: string): Promise<number> {
  const out = await git(repoPath, [
    'rev-list',
    '--objects',
    '--disk-usage',
    `--branches=${TASK_BRANCH_PREFIX}*`,
    '--not',
    `--exclude=${TASK_BRANCH_PREFIX}*`,
    '--branches',
    '--remotes',
    '--tags',
  ]);
  return Number(out);
}

/** The loose and packed objects of the whole repo, from `git count-objects -v` (which counts in KiB). */
async function gitBytes(repoPath: string): Promise<number> {
  const pairs = lines(await git(repoPath, ['count-objects', '-v'])).map((line) => line.split(': ') as [string, string]);
  const counts = new Map(pairs);
  return (Number(counts.get('size') ?? 0) + Number(counts.get('size-pack') ?? 0)) * 1024;
}
