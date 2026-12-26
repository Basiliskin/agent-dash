import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import { baseBranch } from '../domain/chain.js';
import { taskThatMustChange } from '../domain/no-changes.js';
import { branchOf, type WorkedTask } from '../domain/review.js';
import { BuildFolderCleanup } from './build-folder-cleanup.js';
import { WorkFolders, Workspaces } from './ports.js';
import type { Service } from './service-ports.js';
import { TaskServices } from './task-services.js';
import type { DatabaseStep, InstallStep } from './toolchain-ports.js';

/** The services a task's project ticked, and the database steps of its toolchains. */
export interface ServiceStart {
  readonly services: readonly Service[];
  readonly steps: readonly DatabaseStep[];
}

/**
 * Where a card's tasks work. Repo work gives each task its own worktree, on a branch from the previous task's
 * work. General work has one folder per card, shared by every task, with no git.
 */
@Injectable()
export class WorkPlaces {
  constructor(
    private readonly workspaces: Workspaces,
    private readonly folders: WorkFolders,
    private readonly builds: BuildFolderCleanup,
    private readonly services: TaskServices,
  ) {}

  /** Where the task will work, in the given session. Nothing is created until `prepare`. */
  plan(card: Card, task: Task, sessionId: string): Workspace {
    if (card.work.kind === 'general') return { sessionId, worktreePath: this.folders.pathFor(card.id) };
    return { sessionId, ...this.workspaces.plan({ repoPath: card.work.repoPath, taskId: task.id }) };
  }

  /**
   * Creates the task's worktree, or makes sure the card's folder is there; a rerun works on top of what is in it.
   * Resolves to notes on the worktree's setup for the agent to pass on. `installs` are the project's toolchains';
   * with `services`, a repo task first gets its own databases on them, and its worktree a `.env` pointing there and
   * the database steps; one that fails rejects before any worktree is made. A task stopped before every service was
   * made gets no worktree at all: its `.env` would still name the repo's own database, which the steps would migrate
   * and seed. A general card has no `.env`, so none.
   */
  async prepare(
    card: Card,
    task: WorkedTask,
    installs: readonly InstallStep[] = [],
    services?: ServiceStart,
  ): Promise<string[]> {
    if (card.work.kind === 'general') {
      await this.folders.create(card.id);
      return [];
    }
    const base = baseBranch(card, task);
    let databases = {};
    if (services !== undefined) {
      const env = await this.services.prepare(card, task, services.services);
      if (env === undefined) return [];
      databases = { services: { env, steps: services.steps } };
    }
    return this.workspaces.prepare({
      repoPath: card.work.repoPath,
      worktreePath: task.worktreePath,
      branch: branchOf(task),
      ...(base === undefined ? {} : { base }),
      ...(task.updatesFrom === undefined ? {} : { merge: `origin/${task.updatesFrom}` }),
      ...(installs.length === 0 ? {} : { installs }),
      ...databases,
    });
  }

  /**
   * The commits on the task's branch that its base does not have, newest first, one line each: the previous task's
   * branch, or the default branch for a chain's first task. Nothing for general work, which has no git.
   */
  commits(card: Card, task: WorkedTask): Promise<string[] | undefined> {
    if (card.work.kind === 'general') return Promise.resolve(undefined);
    const base = baseBranch(card, task);
    return this.workspaces.commits({
      repoPath: card.work.repoPath,
      worktreePath: task.worktreePath,
      ...(base === undefined ? {} : { base }),
    });
  }

  /**
   * Whether approving the card would publish an empty branch: its agents committed nothing beyond the default branch.
   * False when git cannot tell, as when the worktree is gone, so such a card can still be approved.
   */
  async madeNoChanges(card: Card): Promise<boolean> {
    const task = taskThatMustChange(card);
    if (task === undefined || card.work.kind !== 'repo') return false;
    return this.workspaces.commits({ repoPath: card.work.repoPath, worktreePath: task.worktreePath }).then(
      (commits) => commits.length === 0,
      () => false,
    );
  }

  /**
   * For a card whose running task resolves its pull request's conflicts: whether that task committed the merge of
   * the base. Nothing for any other card, which has no merge to check.
   */
  async baseMerged(card: Card): Promise<boolean | undefined> {
    const task = card.tasks.find((t) => t.status === 'running');
    if (task?.updatesFrom === undefined || task.worktreePath === undefined) return undefined;
    return this.workspaces.hasMerged(task.worktreePath, `origin/${task.updatesFrom}`);
  }

  /**
   * Removes the worktree of every task that ran. The work stays in the branches, so a worktree that cannot be
   * removed is only clutter, not an error. A general card's folder always stays. Then, in the background, deletes the
   * project's builds those worktrees left in a toolchain's shared build folder, named from them before they go. What
   * the tasks kept on services goes last: a crash in between leaves databases with no worktree, which the start sweeps.
   */
  async removeWorktrees(card: Card): Promise<void> {
    if (card.work.kind !== 'repo') return;
    const { repoPath } = card.work;
    const removals = card.tasks.flatMap((t) =>
      t.worktreePath && t.branch ? [{ repoPath, worktreePath: t.worktreePath, branch: t.branch }] : [],
    );
    await this.builds.aroundRemoval(card, async () => {
      await Promise.all(removals.map((spec) => this.workspaces.remove(spec).catch(() => undefined)));
    });
    await this.services.dropFor(card);
  }

  /** While a shared build folder of the card's project is cleaned, resolves once it is done; nothing otherwise. */
  buildFolderOpen(card: Card): Promise<void> | undefined {
    return this.builds.whenOpen(card);
  }

  /** Whether a general card's folder holds a non-empty REPORT.md. Repo work has no report. */
  async reportWritten(card: Card): Promise<boolean> {
    return card.work.kind === 'general' && (await this.folders.hasReport(card.id));
  }
}
