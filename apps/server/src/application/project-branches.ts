import { Injectable } from '@nestjs/common';
import { CommandHandler, QueryHandler, type ICommandHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { BranchesDeletedView, DeletedBranch, ProjectBranchesView, ProjectId } from '@agent-board/events';
import { branchesDeleted, branchView, checkDeletion } from '../domain/branches.js';
import { DomainError } from '../domain/card.js';
import { TaskBranches } from './branches/ports.js';
import { CardAccess } from './card-access.js';
import { Projects } from './projects.js';

/** A project's task branches, with whether each is safe to delete. */
export class GetProjectBranchesQuery {
  constructor(readonly projectId: ProjectId) {}
}

/** The user deletes task branches of a project; `confirmed` lets branches to check first go too. */
export class DeleteProjectBranchesCommand {
  constructor(
    readonly projectId: ProjectId,
    readonly names: readonly string[],
    readonly confirmed: boolean,
  ) {}
}

/** Reads a project's task branches and deletes them, judging each from git and the cards as they are now. */
@Injectable()
export class ProjectBranches {
  constructor(
    private readonly projects: Projects,
    private readonly cards: CardAccess,
    private readonly git: TaskBranches,
  ) {}

  async view(projectId: ProjectId): Promise<ProjectBranchesView> {
    const project = await this.projects.activeRepo(projectId);
    const read = await this.git.read(project.folder);
    const cards = this.cards.all();
    return {
      projectId,
      base: read.base,
      branchesBytes: read.branchesBytes,
      gitBytes: read.gitBytes,
      branches: read.branches.map((facts) => branchView(facts, cards, read.base)),
    };
  }

  /**
   * Checks the request against a fresh read, then runs `git branch -D` on each branch in turn and records the ones
   * deleted, with their tips, in one event. When git refuses one midway, those already deleted are still recorded.
   */
  async delete(projectId: ProjectId, names: readonly string[], confirmed: boolean): Promise<BranchesDeletedView> {
    const project = await this.projects.activeRepo(projectId);
    const read = await this.git.read(project.folder);
    const cards = this.cards.all();
    checkDeletion(
      names,
      read.branches.map((facts) => branchView(facts, cards, read.base)),
      confirmed,
    );
    const deleted: DeletedBranch[] = [];
    let failure: string | undefined;
    // Only branches the fresh read has, each once, in the order git listed them.
    for (const { name, sha } of read.branches.filter((b) => names.includes(b.name))) {
      try {
        await this.git.delete(project.folder, name);
        deleted.push({ name, sha });
      } catch (error) {
        failure = error instanceof Error ? error.message : 'git could not delete it';
        break;
      }
    }
    if (deleted.length > 0) this.projects.record(branchesDeleted(project, deleted, this.cards.context()));
    if (failure !== undefined) throw new DomainError(failure);
    return { deleted };
  }
}

@QueryHandler(GetProjectBranchesQuery)
export class GetProjectBranchesHandler implements IQueryHandler<GetProjectBranchesQuery, ProjectBranchesView> {
  constructor(private readonly branches: ProjectBranches) {}

  execute(query: GetProjectBranchesQuery): Promise<ProjectBranchesView> {
    return this.branches.view(query.projectId);
  }
}

@CommandHandler(DeleteProjectBranchesCommand)
export class DeleteProjectBranchesHandler implements ICommandHandler<
  DeleteProjectBranchesCommand,
  BranchesDeletedView
> {
  constructor(private readonly branches: ProjectBranches) {}

  execute(command: DeleteProjectBranchesCommand): Promise<BranchesDeletedView> {
    return this.branches.delete(command.projectId, command.names, command.confirmed);
  }
}
