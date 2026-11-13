import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import { buildTaskPrompt } from '../domain/task-prompt.js';
import { AgentCatalog, TaskRunner, Workspaces } from './ports.js';
import { TaskSession } from './task-session.js';

export interface PreparedTask {
  readonly workspace: Workspace;
  readonly prompt: string;
}

/** Gets a task's worktree and prompt ready, then starts its session. */
@Injectable()
export class TaskLauncher {
  constructor(
    private readonly workspaces: Workspaces,
    private readonly agents: AgentCatalog,
    private readonly runner: TaskRunner,
    private readonly session: TaskSession,
  ) {}

  async prepare(card: Card, task: Task, sessionId: string): Promise<PreparedTask> {
    const role = await this.agents.role(task.agent);
    const { worktreePath, branch } = await this.workspaces.prepare({ repoPath: card.repoPath, taskId: task.id });
    return { workspace: { sessionId, worktreePath, branch }, prompt: buildTaskPrompt({ card, task, role }) };
  }

  run(card: Card, task: Task, prepared: PreparedTask): void {
    const { sessionId, worktreePath } = prepared.workspace;
    this.runner.start(
      { cardId: card.id, taskId: task.id, agent: task.agent, sessionId, worktreePath, prompt: prepared.prompt },
      this.session.listener(card.id, task.id),
    );
  }
}
