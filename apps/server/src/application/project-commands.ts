import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { ProjectFields, ProjectId, ProjectView } from '@agent-board/events';
import { Projects } from './projects.js';

/** The user makes a project: a name, a description for the agents, and the repo's folder. */
export class CreateProjectCommand {
  constructor(readonly fields: ProjectFields) {}
}

/** The user changes a project. */
export class EditProjectCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly fields: ProjectFields,
  ) {}
}

/** The user archives a project, or brings it back (`archived` false). */
export class ArchiveProjectCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly archived: boolean,
  ) {}
}

/** Every project with its card counts. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetProjectsQuery {}

@CommandHandler(CreateProjectCommand)
export class CreateProjectHandler implements ICommandHandler<CreateProjectCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  async execute(command: CreateProjectCommand): Promise<ProjectView> {
    return this.projects.view(await this.projects.create(command.fields));
  }
}

@CommandHandler(EditProjectCommand)
export class EditProjectHandler implements ICommandHandler<EditProjectCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  async execute(command: EditProjectCommand): Promise<ProjectView> {
    return this.projects.view(await this.projects.edit(command.projectId, command.fields));
  }
}

@CommandHandler(ArchiveProjectCommand)
export class ArchiveProjectHandler implements ICommandHandler<ArchiveProjectCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  execute(command: ArchiveProjectCommand): Promise<ProjectView> {
    return Promise.resolve(this.projects.view(this.projects.archive(command.projectId, command.archived)));
  }
}

@QueryHandler(GetProjectsQuery)
export class GetProjectsHandler implements IQueryHandler<GetProjectsQuery, ProjectView[]> {
  constructor(private readonly projects: Projects) {}

  execute(): Promise<ProjectView[]> {
    return Promise.resolve(this.projects.views());
  }
}
