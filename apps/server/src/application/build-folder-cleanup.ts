import { Injectable } from '@nestjs/common';
import type { ProjectId } from '@agent-board/events';
import { buildFolderCleaned, projectBusy } from '../domain/build-folder.js';
import type { Card } from '../domain/card.js';
import { CardAccess } from './card-access.js';
import { ProjectStore } from './ports.js';
import {
  BuildFolders,
  ToolchainCatalog,
  type Toolchain,
  type ToolchainBuildFolder,
  type ToolchainFile,
} from './toolchain-ports.js';
import { projectToolchains, sharedBuildFolders } from './toolchains.js';

/** One shared build folder to clean, with the names the repo's own builds go by in it. */
interface Cleaning {
  readonly toolchain: string;
  readonly buildFolder: ToolchainBuildFolder;
  readonly names: readonly string[];
}

/**
 * Deletes a project's own builds from its toolchains' shared build folders once a card's worktrees are gone: the
 * build tool keys them on the worktree's path, so no task uses them again. Their names are read from the repo and
 * from the card's worktrees before those go, so a target only the card's branch adds is cleaned too. It skips a
 * project with a task running, whose build tool may be writing there, and the project's next approval or stop
 * catches up. While it deletes, the project's tasks wait to start.
 */
@Injectable()
export class BuildFolderCleanup {
  /** The cleanup running for each project. */
  private readonly running = new Map<ProjectId, Promise<void>>();

  constructor(
    private readonly cards: CardAccess,
    private readonly projects: ProjectStore,
    private readonly toolchains: ToolchainCatalog,
    private readonly folders: BuildFolders,
  ) {}

  /**
   * While a cleanup of the card's project runs: a promise that resolves once it is done, so its task does not build
   * while files go. Nothing when none runs, so a task need not wait at all.
   */
  whenOpen(card: Card): Promise<void> | undefined {
    return card.projectId === undefined ? undefined : this.running.get(card.projectId);
  }

  /**
   * Reads what to clean while the card's worktrees are still there, runs `remove`, which removes them, then starts the
   * cleanup in the background. Rejects only as `remove` does: a cleanup that cannot run leaves only disk space behind,
   * and the next one catches up.
   */
  async aroundRemoval(card: Card, remove: () => Promise<void>): Promise<void> {
    const cleanings = await this.read(card).catch(() => []);
    await remove();
    if (cleanings.length > 0) this.start(card, cleanings);
  }

  /** Starts the cleanup unless one of the project's runs already, or a task of the project runs. */
  private start(card: Card, cleanings: readonly Cleaning[]): void {
    const { projectId } = card;
    if (projectId === undefined || this.running.has(projectId)) return;
    if (projectBusy(this.cards.all(), projectId)) return;
    const run = this.clean(card, projectId, cleanings)
      .catch(() => undefined)
      .finally(() => this.running.delete(projectId));
    this.running.set(projectId, run);
  }

  /**
   * For each shared build folder of the card's project, the names its own builds go by, from the repo and every
   * worktree the card's tasks worked in. A checkout that cannot be read adds no names; a folder none can be read for,
   * or whose build tool is not known, is left alone.
   */
  private async read(card: Card): Promise<Cleaning[]> {
    if (card.work.kind !== 'repo' || card.projectId === undefined) return [];
    const project = this.projects.get(card.projectId);
    if (!project || project.toolchains.length === 0) return [];
    const toolchains = usable(await this.toolchains.list(), project.toolchains);
    const checkouts = unique([card.work.repoPath, ...card.tasks.flatMap((t) => t.worktreePath ?? [])]);
    const cleanings: Cleaning[] = [];
    for (const { toolchain, buildFolder } of sharedBuildFolders(toolchains, project.buildPerTask)) {
      const reads = await Promise.all(
        checkouts.map((checkout) => this.folders.ownNames({ checkout, buildFolder }).catch(() => undefined)),
      );
      const known = reads.filter((names) => names !== undefined);
      if (known.length > 0) cleanings.push({ toolchain, buildFolder, names: unique(known.flat()) });
    }
    return cleanings;
  }

  private async clean(card: Card, projectId: ProjectId, cleanings: readonly Cleaning[]): Promise<void> {
    for (const { toolchain, buildFolder, names } of cleanings) {
      const cleaned = await this.folders.clean({ buildFolder, names }).catch(() => undefined);
      const project = this.projects.get(projectId);
      if (cleaned === undefined || cleaned.files === 0 || !project) continue;
      const record = { toolchain, folder: buildFolder.shared, ...cleaned };
      this.projects.save(buildFolderCleaned(project, card.id, record, this.cards.context()));
    }
  }
}

/** The project's toolchains, or none when one of them cannot be used: a task of the project would not start either. */
function usable(files: readonly ToolchainFile[], turnedOn: readonly string[]): Toolchain[] {
  try {
    return projectToolchains(files, turnedOn);
  } catch {
    return [];
  }
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
