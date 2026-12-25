import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type {
  BacklogCardKind,
  ProjectFields,
  ProjectId,
  ProjectIssueSettings,
  ProjectReview,
  ProjectView,
  ServiceView,
  ToolchainView,
  ToolServerView,
} from '@agent-board/events';
import { ChainPicker } from './new-cards.js';
import { AgentCatalog } from './ports.js';
import { ToolchainCatalog } from './toolchain-ports.js';
import { toolchainViews } from './toolchains.js';
import { ToolServerCatalog } from './tool-server-ports.js';
import { Projects } from './projects.js';
import { ServiceCatalog } from './service-ports.js';
import { serviceViews } from './services.js';
import { TaskScheduler } from './task-scheduler.js';
import { toolServerViews } from './tool-servers.js';
import { projectCheck } from '../domain/project-check.js';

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

/** The user turns a project's issue sync on or off, picks the chain its issue cards take, or picks a Jira project. */
export class SetProjectIssuesCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly issues: ProjectIssueSettings,
  ) {}
}

/** The user ticks a project's per-project tool servers on; the rest are off for its cards. */
export class SetProjectToolServersCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly toolServers: readonly string[],
  ) {}
}

/** The user turns a project's toolchains on or off, and picks whether each task builds in its own folder. */
export class SetProjectToolchainsCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly input: { readonly toolchains: readonly string[]; readonly buildPerTask: boolean },
  ) {}
}

/** The user ticks a project's services on; the rest are off for its cards. */
export class SetProjectServicesCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly services: readonly string[],
  ) {}
}

/** The user sets the review steps every new repo card of a project gets, and how strict they are. */
export class SetProjectReviewCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly review: ProjectReview,
  ) {}
}

/** The user picks which kinds of new card a project moves from Backlog to Ready as soon as they are made. */
export class SetProjectReadyAtOnceCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly kinds: readonly BacklogCardKind[],
  ) {}
}

/** The user picks a project's colour, `#rrggbb`, or `undefined` for the one the board works out from its id. */
export class SetProjectColorCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly color: string | undefined,
  ) {}
}

/** The user sets how many of a project's cards may be working at once, or `undefined` for no limit. */
export class SetProjectLimitCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly limit: number | undefined,
  ) {}
}

/**
 * The user sets the command the server runs outside the sandbox after each of a project's tasks that commits, with
 * its time limit in minutes (15 unless given), or `undefined` for none.
 */
export class SetProjectCheckCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly check: { command: string; timeoutMinutes?: number } | undefined,
  ) {}
}

/** Every file in `tools/`, for the Projects page's picker. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetToolServersQuery {}

/** Every file in `toolchains/`, for the Projects page's picker. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetToolchainsQuery {}

/** Every file in `services/`, for the Projects page's picker. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetServicesQuery {}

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

@CommandHandler(SetProjectToolServersCommand)
export class SetProjectToolServersHandler implements ICommandHandler<SetProjectToolServersCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly toolServers: ToolServerCatalog,
  ) {}

  /** Refuses a name that is not a per-project server in `tools/` now, before anything is recorded. */
  async execute(command: SetProjectToolServersCommand): Promise<ProjectView> {
    const perProject = toolServerViews(await this.toolServers.list()).filter((s) => s.perProject);
    const names = perProject.map((s) => s.name);
    return this.projects.view(this.projects.setToolServers(command.projectId, command.toolServers, names));
  }
}

@CommandHandler(SetProjectToolchainsCommand)
export class SetProjectToolchainsHandler implements ICommandHandler<SetProjectToolchainsCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly toolchains: ToolchainCatalog,
  ) {}

  /** Refuses a name that is not a file in `toolchains/` now, before anything is recorded. */
  async execute(command: SetProjectToolchainsCommand): Promise<ProjectView> {
    const known = (await this.toolchains.list()).map((file) => file.name);
    return this.projects.view(this.projects.setToolchains(command.projectId, command.input, known));
  }
}

@CommandHandler(SetProjectServicesCommand)
export class SetProjectServicesHandler implements ICommandHandler<SetProjectServicesCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly services: ServiceCatalog,
  ) {}

  /** Refuses a name that is not a file in `services/` now, before anything is recorded. */
  async execute(command: SetProjectServicesCommand): Promise<ProjectView> {
    const known = (await this.services.list()).map((file) => file.name);
    return this.projects.view(this.projects.setServices(command.projectId, command.services, known));
  }
}

@CommandHandler(SetProjectReviewCommand)
export class SetProjectReviewHandler implements ICommandHandler<SetProjectReviewCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly agents: AgentCatalog,
  ) {}

  /** Refuses a step whose agent is not one that reviews, as the agents' folders say now, before anything is recorded. */
  async execute(command: SetProjectReviewCommand): Promise<ProjectView> {
    const reviewers = new Set((await this.agents.list()).filter((a) => a.reviews === true).map((a) => a.name));
    return this.projects.view(this.projects.setReview(command.projectId, command.review, reviewers));
  }
}

@CommandHandler(SetProjectColorCommand)
export class SetProjectColorHandler implements ICommandHandler<SetProjectColorCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  execute(command: SetProjectColorCommand): Promise<ProjectView> {
    return Promise.resolve(this.projects.view(this.projects.setColor(command.projectId, command.color)));
  }
}

@CommandHandler(SetProjectReadyAtOnceCommand)
export class SetProjectReadyAtOnceHandler implements ICommandHandler<SetProjectReadyAtOnceCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  execute(command: SetProjectReadyAtOnceCommand): Promise<ProjectView> {
    return Promise.resolve(this.projects.view(this.projects.setReadyAtOnce(command.projectId, command.kinds)));
  }
}

@CommandHandler(SetProjectLimitCommand)
export class SetProjectLimitHandler implements ICommandHandler<SetProjectLimitCommand, ProjectView> {
  constructor(
    private readonly projects: Projects,
    private readonly scheduler: TaskScheduler,
  ) {}

  /** A higher limit, or none, lets the project's waiting Ready cards start at once. */
  execute(command: SetProjectLimitCommand): Promise<ProjectView> {
    const project = this.projects.setLimit(command.projectId, command.limit);
    this.scheduler.fill();
    return Promise.resolve(this.projects.view(project));
  }
}

@CommandHandler(SetProjectCheckCommand)
export class SetProjectCheckHandler implements ICommandHandler<SetProjectCheckCommand, ProjectView> {
  constructor(private readonly projects: Projects) {}

  execute(command: SetProjectCheckCommand): Promise<ProjectView> {
    const check = command.check === undefined ? undefined : projectCheck(command.check);
    return Promise.resolve(this.projects.view(this.projects.setCheck(command.projectId, check)));
  }
}

@QueryHandler(GetToolServersQuery)
export class GetToolServersHandler implements IQueryHandler<GetToolServersQuery, ToolServerView[]> {
  constructor(private readonly toolServers: ToolServerCatalog) {}

  async execute(): Promise<ToolServerView[]> {
    return toolServerViews(await this.toolServers.list());
  }
}

@QueryHandler(GetToolchainsQuery)
export class GetToolchainsHandler implements IQueryHandler<GetToolchainsQuery, ToolchainView[]> {
  constructor(private readonly toolchains: ToolchainCatalog) {}

  async execute(): Promise<ToolchainView[]> {
    return toolchainViews(await this.toolchains.list());
  }
}

@QueryHandler(GetServicesQuery)
export class GetServicesHandler implements IQueryHandler<GetServicesQuery, ServiceView[]> {
  constructor(private readonly services: ServiceCatalog) {}

  async execute(): Promise<ServiceView[]> {
    return serviceViews(await this.services.list());
  }
}

@QueryHandler(GetProjectsQuery)
export class GetProjectsHandler implements IQueryHandler<GetProjectsQuery, ProjectView[]> {
  constructor(private readonly projects: Projects) {}

  execute(): Promise<ProjectView[]> {
    return Promise.resolve(this.projects.views());
  }
}
