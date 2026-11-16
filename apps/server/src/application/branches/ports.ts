// The port for a project's task branches; infrastructure implements it.
import type { BranchFacts } from '../../domain/branches.js';

/** What git says of a repo's task branches now. */
export interface TaskBranchesRead {
  /** The branch they are compared with, such as "main". */
  readonly base: string;
  readonly branches: readonly BranchFacts[];
  /** What the objects only task branches hold take on disk. */
  readonly branchesBytes: number;
  /** What the repo's whole `.git` object store takes. */
  readonly gitBytes: number;
}

/** A repo's local `task/*` branches: read fresh, and deleted one at a time. Nothing here touches a remote. */
export abstract class TaskBranches {
  abstract read(repoPath: string): Promise<TaskBranchesRead>;
  /** `git branch -D` on one local task branch. It never removes a worktree, and git refuses a checked-out branch. */
  abstract delete(repoPath: string, name: string): Promise<void>;
}
