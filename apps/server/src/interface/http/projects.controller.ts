import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, UseFilters } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import type { BranchesDeletedView, ProjectBranchesView, ProjectView } from '@agent-board/events';
import { DeleteProjectBranchesCommand, GetProjectBranchesQuery } from '../../application/project-branches.js';
import {
  ArchiveProjectCommand,
  CreateProjectCommand,
  EditProjectCommand,
  GetProjectsQuery,
  SetProjectColorCommand,
  SetProjectReadyAtOnceCommand,
  SetProjectLimitCommand,
  SetProjectCheckCommand,
  SetProjectIssuesCommand,
  SetProjectToolServersCommand,
  SetProjectReviewCommand,
  SetProjectServicesCommand,
  SetProjectToolchainsCommand,
} from '../../application/project-commands.js';
import { BoardErrorFilter } from './board-error.filter.js';
import {
  parseDeleteBranchesBody,
  parseProjectBody,
  parseProjectColorBody,
  parseProjectLimitBody,
  parseProjectCheckBody,
  parseProjectIssuesBody,
  parseNamesBody,
  parseProjectReviewBody,
  parseProjectReadyAtOnceBody,
  parseProjectToolchainsBody,
} from './request-bodies.js';

/** The projects cards work on: made, changed and archived from the board. */
@Controller('projects')
@UseFilters(BoardErrorFilter)
export class ProjectsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  /** Every project, archived ones included, in the order they were made. */
  @Get()
  list(): Promise<ProjectView[]> {
    return this.queries.execute(new GetProjectsQuery());
  }

  /** A new project; refused when its name is taken or its folder is not a git repo with a commit. */
  @Post()
  create(@Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new CreateProjectCommand(parseProjectBody(body)));
  }

  /** New name, description and folder. Cards already made keep the folder they started in. */
  @Put(':id')
  edit(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new EditProjectCommand(id, parseProjectBody(body)));
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(@Param('id') id: string): Promise<ProjectView> {
    return this.commands.execute(new ArchiveProjectCommand(id, true));
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id') id: string): Promise<ProjectView> {
    return this.commands.execute(new ArchiveProjectCommand(id, false));
  }

  /** Turns the project's GitHub issues sync on or off, and sets the template or agent its issue cards take. */
  @Put(':id/issues')
  setIssues(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectIssuesCommand(id, parseProjectIssuesBody(body)));
  }

  /**
   * Ticks the project's per-project tool servers on, `{ toolServers }`; the others are off for its cards. Refused for
   * a name that is not a per-project server in `tools/`. Sessions already running keep what they started with.
   */
  @Put(':id/tool-servers')
  setToolServers(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectToolServersCommand(id, parseNamesBody(body, 'toolServers')));
  }

  /**
   * Sets the project's review steps and strictness, `{ steps: [{ agent, strictness? }], strictness }`. Refused for an
   * agent that does not review. Only cards made after it get them.
   */
  @Put(':id/review')
  setReview(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectReviewCommand(id, parseProjectReviewBody(body)));
  }

  /**
   * Turns the project's toolchains on, `{ toolchains, buildPerTask }`. Refused for a name that is not a file in
   * `toolchains/`. Sessions already running keep what they started with.
   */
  @Put(':id/toolchains')
  setToolchains(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectToolchainsCommand(id, parseProjectToolchainsBody(body)));
  }

  /** Ticks the project's services, `{ services }`. Refused for a name that is not a file in `services/`. */
  @Put(':id/services')
  setServices(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectServicesCommand(id, parseNamesBody(body, 'services')));
  }

  /**
   * Picks which kinds of new card the project moves to Ready as soon as they are made, `{ readyAtOnce: ["own",
   * "issue"] }`; an empty list turns it off. Cards already in Backlog stay there.
   */
  @Put(':id/ready-at-once')
  setReadyAtOnce(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectReadyAtOnceCommand(id, parseProjectReadyAtOnceBody(body)));
  }

  /** Picks the project's colour, `{ color: "#rrggbb" }`, or `{ color: null }` for the one worked out from its id. */
  @Put(':id/color')
  setColor(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectColorCommand(id, parseProjectColorBody(body)));
  }

  /**
   * Sets how many of the project's cards may be working at once (Running or Needs review), `{ limit: 1 }`, or
   * `{ limit: null }` for no limit. Its Ready cards wait while it is full; cards already working are never stopped.
   */
  @Put(':id/limit')
  setLimit(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectLimitCommand(id, parseProjectLimitBody(body)));
  }

  /**
   * Sets the command the server runs outside the sandbox, in a task's worktree, after each of the project's tasks that
   * commits: `{ check: { command: "npm run test:e2e", timeoutMinutes: 15 } }`, or `{ check: null }` for none. A failed
   * check is a blocking finding on the task.
   */
  @Put(':id/check')
  setCheck(@Param('id') id: string, @Body() body: unknown): Promise<ProjectView> {
    return this.commands.execute(new SetProjectCheckCommand(id, parseProjectCheckBody(body)));
  }

  /** The project's local `task/*` branches, each with whether it is safe to delete; refused for an archived project. */
  @Get(':id/branches')
  branches(@Param('id') id: string): Promise<ProjectBranchesView> {
    return this.queries.execute(new GetProjectBranchesQuery(id));
  }

  /**
   * Deletes local task branches, `{ branches, confirm }`, checked again now: kept ones are refused, and ones to check
   * first need `confirm: true`. Nothing on the remote and no worktree is touched.
   */
  @Delete(':id/branches')
  deleteBranches(@Param('id') id: string, @Body() body: unknown): Promise<BranchesDeletedView> {
    const { names, confirm } = parseDeleteBranchesBody(body);
    return this.commands.execute(new DeleteProjectBranchesCommand(id, names, confirm));
  }
}
