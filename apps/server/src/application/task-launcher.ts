import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { WorkedTask } from '../domain/review.js';
import { buildTaskPrompt } from '../domain/task-prompt.js';
import { AgentCatalog, TaskRunner, Workspaces } from './ports.js';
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
      const role = await this.agents.role(task.agent);
      await this.workspaces.prepare({ repoPath: card.repoPath, worktreePath: task.worktreePath, branch: task.branch });
      this.start(card, task, buildTaskPrompt({ card, task, role }), false);
    } catch (error) {
      this.session.fail(card.id, `Could not start the task: ${String(error)}`);
    }
  }

  /** Continues the task's own session with `prompt` as the next input. */
  resume(card: Card, task: WorkedTask, prompt: string): void {
    this.start(card, task, prompt, true);
  }

  private start(card: Card, task: WorkedTask, prompt: string, resume: boolean): void {
    const { sessionId, worktreePath } = task;
    this.runner.start(
      { cardId: card.id, taskId: task.id, agent: task.agent, sessionId, worktreePath, prompt, resume },
      this.session.listener(card.id, task.id),
    );
  }
}
