import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { ProjectFields, ProjectId, ProjectIssueSettings, ProjectView } from '@agent-board/events';
import { ChainPicker } from './new-cards.js';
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

/** The user turns a project's GitHub issues sync on or off, or picks the chain its issue cards take. */
export class SetProjectIssuesCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly issues: ProjectIssueSettings,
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

@CommandHandler(SetProjectIssuesCommand)
export class SetProjectIssuesHandler implements ICommandHandler<SetProjectIssuesCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly chains: ChainPicker,
  ) {}

  /** Refuses a chain that is neither a template nor an agent, before anything is recorded. */
  async execute(command: SetProjectIssuesCommand): Promise<ProjectView> {
    await this.chains.check(command.issues.chain.trim());
    return this.projects.view(this.projects.setIssues(command.projectId, command.issues));
  }
}

@QueryHandler(GetProjectsQuery)
export class GetProjectsHandler implements IQueryHandler<GetProjectsQuery, ProjectView[]> {
  constructor(private readonly projects: Projects) {}

  execute(): Promise<ProjectView[]> {
    return Promise.resolve(this.projects.views());
  }
}
