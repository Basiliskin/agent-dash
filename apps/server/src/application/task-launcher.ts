import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { WorkedTask } from '../domain/review.js';
import { buildTaskPrompt } from '../domain/task-prompt.js';
import { AgentCatalog, TaskRunner, Workspaces, type AgentProfile } from './ports.js';
import { TaskSession } from './task-session.js';

/** Sets up a task's worktree and runs its session, or continues a session that already ran. */
@Injectable()
export class TaskLauncher {
  constructor(
    private readonly workspaces: Workspaces,
    private readonly agents: AgentCatalog,
    private readonly runner: TaskRunner,
    private readonly session: TaskSession,
  ) {}

  /** Where the task will work. Nothing is created until `launch`. */
  plan(card: Card, task: Task, sessionId: string): Workspace {
    return { sessionId, ...this.workspaces.plan({ repoPath: card.repoPath, taskId: task.id }) };
  }

  /** Creates the worktree and starts the session. A setup failure fails the task, so the card never hangs. */
  async launch(card: Card, task: WorkedTask): Promise<void> {
    try {
      const profile = await this.agents.profile(task.agent);
      await this.workspaces.prepare({ repoPath: card.repoPath, worktreePath: task.worktreePath, branch: task.branch });
      this.start(card, task, profile, { prompt: buildTaskPrompt({ card, task, role: profile.role }), resume: false });
    } catch (error) {
      this.session.fail(card.id, `Could not start the task: ${String(error)}`);
    }
  }

  /** Continues the task's own session with `prompt` as the next input. */
  async resume(card: Card, task: WorkedTask, prompt: string): Promise<void> {
    try {
      this.start(card, task, await this.agents.profile(task.agent), { prompt, resume: true });
    } catch (error) {
      this.session.fail(card.id, `Could not resume the task: ${String(error)}`);
    }
  }

  /** Calls `listener` each time a task finishes or fails, so waiting cards can take its slot. */
  whenTaskSettles(listener: () => void): void {
    this.session.onTaskSettled(listener);
  }

  private start(card: Card, task: WorkedTask, profile: AgentProfile, input: { prompt: string; resume: boolean }): void {
    const { sessionId, worktreePath } = task;
    const { prompt, resume } = input;
    this.runner.start(
      { cardId: card.id, taskId: task.id, profile, sessionId, worktreePath, prompt, resume },
      this.session.listener(card.id, task.id, profile.maxTurns),
    );
  }
}
