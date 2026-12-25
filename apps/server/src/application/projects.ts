import { Injectable, type OnModuleInit } from '@nestjs/common';
import type {
  BacklogCardKind,
  CardWork,
  ProjectCheck,
  ProjectFields,
  ProjectId,
  ProjectIssueSettings,
  ProjectReview,
  ProjectView,
} from '@agent-board/events';
import { DomainError } from '../domain/card.js';
import {
  archiveProject,
  assignProject,
  createProject,
  editProject,
  setProjectColor,
  setProjectCheck,
  setProjectLimit,
  setProjectIssues,
  setProjectReadyAtOnce,
  setProjectToolServers,
  setProjectReview,
  setProjectServices,
  setProjectToolchains,
  type Project,
  type ProjectChange,
} from '../domain/project.js';
import { CardAccess } from './card-access.js';
import { ProjectStore, RepoCheck } from './ports.js';

/** No project has this id. */
export class ProjectNotFoundError extends Error {
  override readonly name = 'ProjectNotFoundError';
  constructor(readonly projectId: ProjectId) {
    super(`Project ${projectId} not found`);
  }
}

/** Where a new card works and which project it belongs to. */
export interface CardPlace {
  readonly work: CardWork;
  readonly projectId?: ProjectId;
}

/** The repo the server was started with (`AGENT_BOARD_REPO`): the first project's folder. */
export class StartRepo {
  constructor(readonly path: string) {}
}

/** Makes, changes and lists projects, and places new cards in them. */
@Injectable()
export class Projects implements OnModuleInit {
  constructor(
    private readonly store: ProjectStore,
    private readonly cards: CardAccess,
    private readonly repos: RepoCheck,
    private readonly startRepo: StartRepo,
  ) {
    // A new card of a kind its project starts at once is moved to Ready in the save that makes it.
    cards.readProjectsWith((id) => this.store.get(id));
  }

  /** Before anything starts: the board has its first project, and older cards are in theirs. */
  onModuleInit(): void {
    this.ensureProjects(this.startRepo.path);
  }

  get(id: ProjectId): Project {
    const project = this.store.get(id);
    if (!project) throw new ProjectNotFoundError(id);
    return project;
  }

  /** The project, when it is active and its folder is a git repo now; refused otherwise. */
  async activeRepo(id: ProjectId): Promise<Project> {
    const project = this.get(id);
    if (project.archived) throw new DomainError(`Project ${project.name} is archived`);
    const problem = await this.repos.problem(project.folder);
    if (problem !== undefined) throw new DomainError(problem);
    return project;
  }

  /** Records a change that comes from outside this class, such as branches deleted, with its event. */
  record(change: ProjectChange): void {
    this.store.save(change);
  }

  /** The project by that name, ignoring case. */
  named(name: string): Project {
    const project = this.store.list().find((p) => sameName(p.name, name));
    if (!project) throw new DomainError(`No project named ${name}`);
    return project;
  }

  /** Why a card cannot go to the named project now: there is none by that name, or it is archived. */
  problemWith(name: string): string | undefined {
    const project = this.store.list().find((p) => sameName(p.name, name));
    if (!project) return `No project named ${name}`;
    return project.archived ? `Project ${project.name} is archived` : undefined;
  }

  /** Every project, in the order they were made, with how many cards each has. */
  views(): ProjectView[] {
    return this.store.list().map((project) => this.view(project));
  }

  /** The project as the board shows it, with how many cards it has. */
  view(project: Project): ProjectView {
    // A card deleted for good no longer counts; an archived one still does.
    const own = this.cards.all().filter((c) => c.projectId === project.id && c.away?.kind !== 'deleted');
    const openCards = own.filter((c) => c.column !== 'done').length;
    const lists = {
      toolServers: [...project.toolServers],
      toolchains: [...project.toolchains],
      services: [...project.services],
      readyAtOnce: [...project.readyAtOnce],
    };
    return { ...project, ...lists, cards: own.length, openCards };
  }

  async create(fields: ProjectFields): Promise<Project> {
    await this.check(fields);
    const change = createProject(fields, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  async edit(id: ProjectId, fields: ProjectFields): Promise<Project> {
    const project = this.get(id);
    await this.check(fields, project);
    const change = editProject(project, fields, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  archive(id: ProjectId, archived: boolean): Project {
    const change = archiveProject(this.get(id), archived, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Turns the project's issue sync on or off, or sets the chain its issue cards take; the name is checked first. */
  setIssues(id: ProjectId, issues: ProjectIssueSettings): Project {
    const change = setProjectIssues(this.get(id), issues, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Ticks the project's per-project tool servers on; `perProject` names those in `tools/` now. */
  setToolServers(id: ProjectId, ticked: readonly string[], perProject: readonly string[]): Project {
    const change = setProjectToolServers(this.get(id), ticked, perProject, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Turns the project's toolchains on or off; `known` names those in `toolchains/` now. */
  setToolchains(
    id: ProjectId,
    input: { readonly toolchains: readonly string[]; readonly buildPerTask: boolean },
    known: readonly string[],
  ): Project {
    const change = setProjectToolchains(this.get(id), input, known, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Ticks the project's services on; `known` names those in `services/` now. */
  setServices(id: ProjectId, ticked: readonly string[], known: readonly string[]): Project {
    const change = setProjectServices(this.get(id), ticked, known, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Sets the project's review steps and strictness; `reviewers` names the agents that can be a step now. */
  setReview(id: ProjectId, review: ProjectReview, reviewers: ReadonlySet<string>): Project {
    const change = setProjectReview(this.get(id), review, reviewers, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Picks which kinds of new card the project moves to Ready as soon as they are made; none turns it off. */
  setReadyAtOnce(id: ProjectId, kinds: readonly BacklogCardKind[]): Project {
    const change = setProjectReadyAtOnce(this.get(id), kinds, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Picks the project's colour, `#rrggbb`, or with `undefined` goes back to the one worked out from its id. */
  setColor(id: ProjectId, color: string | undefined): Project {
    const change = setProjectColor(this.get(id), color, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Sets how many of the project's cards may be working at once, or with `undefined` takes the limit off. */
  setLimit(id: ProjectId, limit: number | undefined): Project {
    const change = setProjectLimit(this.get(id), limit, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /** Sets the command the server runs outside the sandbox after each task that commits, or takes it off. */
  setCheck(id: ProjectId, check: ProjectCheck | undefined): Project {
    const change = setProjectCheck(this.get(id), check, this.cards.context());
    this.store.save(change);
    return change.project;
  }

  /**
   * Repo work takes the project's folder; general work keeps its own folder and only belongs to the project. With
   * no project picked, repo work joins the project for its folder, if there is one.
   */
  placeFor(work: CardWork, projectId: ProjectId | undefined): CardPlace {
    if (projectId === undefined) {
      const own = work.kind === 'repo' ? this.store.list().find((p) => p.folder === work.repoPath) : undefined;
      return own ? { work, projectId: own.id } : { work };
    }
    const project = this.get(projectId);
    if (project.archived) throw new DomainError(`Project ${project.name} is archived`);
    return { work: work.kind === 'repo' ? { kind: 'repo', repoPath: project.folder } : work, projectId };
  }

  /**
   * At start: a board with no projects gets one for the repo it was started with, and every repo card made before
   * projects joins the project for its folder, which is made when missing. A general card made from an issue before
   * projects came from the start repo's issues, so it joins that repo's project; other general cards stay outside.
   */
  ensureProjects(startRepo: string): void {
    if (this.store.list().length === 0) this.make(startRepo);
    for (const card of this.cards.all()) {
      if (card.projectId !== undefined) continue;
      const folder = card.work.kind === 'repo' ? card.work.repoPath : card.issue ? startRepo : undefined;
      if (folder === undefined) continue;
      const project = this.store.list().find((p) => p.folder === folder) ?? this.make(folder);
      this.cards.save(assignProject(card, project.id, this.cards.context()));
    }
  }

  /** A project the server makes for a folder, named after it; a taken name gets a number. */
  private make(folder: string): Project {
    const base = folder.split('/').filter(Boolean).at(-1) ?? 'project';
    const taken = (name: string) => this.store.list().some((p) => sameName(p.name, name));
    let name = base;
    for (let n = 2; taken(name); n++) name = `${base}-${String(n)}`;
    const change = createProject({ name, description: '', folder }, this.cards.context(), true);
    this.store.save(change);
    return change.project;
  }

  /** A name no other project has, and a folder that is a git repo with a commit. */
  private async check(fields: ProjectFields, self?: Project): Promise<void> {
    const clash = this.store.list().find((p) => p.id !== self?.id && sameName(p.name, fields.name.trim()));
    if (clash) throw new DomainError(`A project named ${clash.name} already exists`);
    if (fields.folder.trim() === '' || fields.folder.trim() === self?.folder) return;
    const problem = await this.repos.problem(fields.folder.trim());
    if (problem !== undefined) throw new DomainError(problem);
  }
}

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
