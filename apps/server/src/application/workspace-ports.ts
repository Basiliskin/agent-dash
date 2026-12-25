// Where repo work happens: one git worktree per task.
import type { TaskId } from '@agent-board/events';
import type { DatabaseStep, InstallStep } from './toolchain-ports.js';

export interface WorktreeSpec {
  readonly repoPath: string;
  readonly worktreePath: string;
  readonly branch: string;
  /**
   * The branch the new one starts from: the previous task's in a chain. When absent, the default branch as it is on
   * origin now, fetched first, or the repo's HEAD when it has no origin.
   */
  readonly base?: string;
  /**
   * A ref to merge into the new branch before the agent starts, such as "origin/main". Conflicts are left in the
   * worktree for the agent to resolve.
   */
  readonly merge?: string;
  /** The installs of the project's toolchains, each run when its lock file is in the worktree. */
  readonly installs?: readonly InstallStep[];
  /**
   * Set only when the task got its own databases on the project's services: the `.env` keys that point at them, and
   * the toolchains' database steps, run after the installs.
   */
  readonly services?: TaskServiceSetup;
}

/** A task's own databases, as its worktree's setup uses them. */
export interface TaskServiceSetup {
  /** The `.env` keys the services set, filled in for the task. */
  readonly env: Readonly<Record<string, string>>;
  readonly steps: readonly DatabaseStep[];
}

export abstract class Workspaces {
  /** Where the task's worktree and branch will be. Nothing is created yet. */
  abstract plan(input: { repoPath: string; taskId: TaskId }): { worktreePath: string; branch: string };
  /**
   * Creates the planned worktree and branch, ready for the agent to work in. A task that runs again
   * starts afresh: its old worktree goes and its branch restarts from `base`. Resolves to notes on setup the agent
   * should pass on, such as dependencies that could not be installed.
   */
  abstract prepare(spec: WorktreeSpec): Promise<string[]>;
  /** Removes the worktree. The branch stays. */
  abstract remove(spec: WorktreeSpec): Promise<void>;
  /**
   * Whether the worktree at `path` is there, or may be: also when the repo itself cannot be found, as on a disk that is
   * not mounted.
   */
  abstract mayExist(input: { repoPath: string; path: string }): boolean;
  /** Whether `ref` is merged into the worktree's committed HEAD. */
  abstract hasMerged(worktreePath: string, ref: string): Promise<boolean>;
  /**
   * The commits on the worktree's HEAD that `base` does not have, newest first, as "<short hash> <subject>". Without
   * `base`, the repo's default branch as last fetched from origin, or the repo's current branch when it has no origin.
   */
  abstract commits(input: { repoPath: string; worktreePath: string; base?: string }): Promise<string[]>;
}
