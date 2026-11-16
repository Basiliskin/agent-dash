import type { Provider } from '@nestjs/common';
import { TaskBranches } from './application/branches/ports.js';
import {
  DeleteProjectBranchesHandler,
  GetProjectBranchesHandler,
  ProjectBranches,
} from './application/project-branches.js';
import { GitTaskBranches } from './infrastructure/git-task-branches.js';

/** A project's task branches, for BoardModule: listing them on Projects and deleting the ones the user picks. */
export function branchProviders(): Provider[] {
  return [
    { provide: TaskBranches, useClass: GitTaskBranches },
    ProjectBranches,
    GetProjectBranchesHandler,
    DeleteProjectBranchesHandler,
  ];
}
