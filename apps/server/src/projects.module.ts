import type { Provider } from '@nestjs/common';
import {
  ArchiveProjectHandler,
  CreateProjectHandler,
  EditProjectHandler,
  GetProjectsHandler,
  GetToolServersHandler,
  SetProjectColorHandler,
  SetProjectIssuesHandler,
  SetProjectOneAtATimeHandler,
  SetProjectReviewHandler,
  SetProjectToolServersHandler,
} from './application/project-commands.js';
import { Projects } from './application/projects.js';

/** Projects, for BoardModule: making, changing and listing them, and each of their settings. */
export function projectProviders(): Provider[] {
  return [
    Projects,
    CreateProjectHandler,
    EditProjectHandler,
    ArchiveProjectHandler,
    SetProjectIssuesHandler,
    SetProjectToolServersHandler,
    SetProjectColorHandler,
    SetProjectOneAtATimeHandler,
    SetProjectReviewHandler,
    GetToolServersHandler,
    GetProjectsHandler,
  ];
}
