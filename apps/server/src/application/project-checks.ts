import { Injectable } from '@nestjs/common';
import type { ProjectCheck } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';
import type { Project } from '../domain/project.js';
import { baseBranch } from '../domain/chain.js';
import type { CheckRun } from '../domain/project-check.js';
import { ProjectStore, Workspaces } from './ports.js';
import { ToolchainCatalog } from './toolchain-ports.js';
import { projectToolchains, toolchainAccess } from './toolchains.js';

/** One run of a project's check: the command, where it runs, its time limit and the variables it gets. */
export interface CheckSpec {
  readonly worktreePath: string;
  readonly command: string;
  readonly timeoutMs: number;
  /** The variables of the project's toolchains, beside the environment an install gets. */
  readonly env: Readonly<Record<string, string>>;
}

/** Runs a project's check outside the sandbox. Resolves to what it did, a failure included; it never rejects. */
export abstract class CheckRunner {
  abstract run(spec: CheckSpec): Promise<CheckRun>;
}

/**
 * The project's check, run by the server after a task's session ends: which tasks it runs for, and the line they wait
 * in, one check at a time across the whole board, since a repo's tests often hold fixed ports.
 */
@Injectable()
export class ProjectChecks {
  private line: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly projects: ProjectStore,
    private readonly toolchainFiles: ToolchainCatalog,
    private readonly workspaces: Workspaces,
    private readonly runner: CheckRunner,
  ) {}

  /** The check of the card's project, read now; none for general work or a project without one. */
  checkOf(card: Card): ProjectCheck | undefined {
    return this.checked(card)?.check;
  }

  /**
   * The check to run before the task finishes: the project's, when the task's branch has commits its base lacks.
   * None when the task committed nothing, as a checker or reviewer that changed no files.
   */
  async specFor(card: Card, task: Task): Promise<CheckSpec | undefined> {
    const checked = this.checked(card);
    if (checked === undefined || task.worktreePath === undefined) return undefined;
    const { check, project, repoPath } = checked;
    const base = baseBranch(card, task);
    const commits = await this.workspaces.commits({
      repoPath,
      worktreePath: task.worktreePath,
      ...(base === undefined ? {} : { base }),
    });
    if (commits.length === 0) return undefined;
    return {
      worktreePath: task.worktreePath,
      command: check.command,
      timeoutMs: check.timeoutMinutes * 60_000,
      env: await this.toolchainEnv(project, task.worktreePath),
    };
  }

  /** Runs the check once every check ahead of it has run. A runner that throws counts as a failed check. */
  run(spec: CheckSpec): Promise<CheckRun> {
    const turn = this.line.then(() => this.runner.run(spec)).catch((error: unknown) => notRun(spec, error));
    this.line = turn;
    return turn;
  }

  /**
   * The card's project and its check, read now, with the repo the card works on, when its tasks are checked: repo
   * work in a project with a check. General work has no branch to check.
   */
  private checked(card: Card): { check: ProjectCheck; project: Project; repoPath: string } | undefined {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    if (project?.check === undefined || card.work.kind !== 'repo') return undefined;
    return { check: project.check, project, repoPath: card.work.repoPath };
  }

  /** The variables of the project's toolchains; none when a toolchain's file cannot be read now. */
  private async toolchainEnv(project: Project, worktreePath: string): Promise<Readonly<Record<string, string>>> {
    if (project.toolchains.length === 0) return {};
    try {
      const list = projectToolchains(await this.toolchainFiles.list(), project.toolchains);
      return toolchainAccess(list, project.buildPerTask, worktreePath).env;
    } catch {
      return {};
    }
  }
}

function notRun(spec: CheckSpec, error: unknown): CheckRun {
  const message = String(error);
  return {
    command: spec.command,
    passed: false,
    exitCode: null,
    durationMs: 0,
    output: `The check could not run: ${message}`,
  };
}
