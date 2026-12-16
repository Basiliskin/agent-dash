import type { Provider } from '@nestjs/common';
import {
  ArchiveProjectHandler,
  CreateProjectHandler,
  EditProjectHandler,
  GetProjectsHandler,
  GetToolServersHandler,
  SetProjectColorHandler,
  SetProjectIssuesHandler,
  SetProjectLimitHandler,
  SetProjectReadyAtOnceHandler,
  SetProjectReviewHandler,
  SetProjectToolServersHandler,
} from './application/project-commands.js';
import { Projects } from './application/projects.js';

/** Projects for BoardModule: making, changing and listing them, and their settings on the Projects page. */
export function projectProviders(): Provider[] {
  return [
    Projects,
    CreateProjectHandler,
    EditProjectHandler,
    ArchiveProjectHandler,
    SetProjectIssuesHandler,
    SetProjectToolServersHandler,
    SetProjectColorHandler,
    SetProjectLimitHandler,
    SetProjectReadyAtOnceHandler,
    SetProjectReviewHandler,
    GetToolServersHandler,
    GetProjectsHandler,
  ];
}
