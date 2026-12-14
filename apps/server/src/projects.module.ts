import type { Provider } from '@nestjs/common';
import {
  ArchiveProjectHandler,
  CreateProjectHandler,
  EditProjectHandler,
  GetProjectsHandler,
  GetToolServersHandler,
  SetProjectColorHandler,
  SetProjectIssuesHandler,
  SetProjectReadyAtOnceHandler,
  SetProjectReviewHandler,
  SetProjectToolServersHandler,
} from './application/project-commands.js';
import { Projects, StartRepo } from './application/projects.js';
import type { ServerConfig } from './infrastructure/config.js';

/** Projects, made from the repo the server was started with first, and the commands that make and change them. */
export function projectProviders(config: symbol): Provider[] {
  return [
    { provide: StartRepo, useFactory: (c: ServerConfig) => new StartRepo(c.defaultRepoPath), inject: [config] },
    Projects,
    CreateProjectHandler,
    EditProjectHandler,
    ArchiveProjectHandler,
    SetProjectIssuesHandler,
    SetProjectToolServersHandler,
    SetProjectColorHandler,
    SetProjectReadyAtOnceHandler,
    SetProjectReviewHandler,
    GetToolServersHandler,
    GetProjectsHandler,
  ];
}
