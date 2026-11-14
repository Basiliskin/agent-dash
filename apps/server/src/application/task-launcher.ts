import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { WorkedTask } from '../domain/review.js';
import { buildTaskPrompt } from '../domain/task-prompt.js';
import { ChainPolicy } from './chain-policy.js';
import { AgentCatalog, TaskRunner, type AgentProfile } from './ports.js';
import { TaskSession } from './task-session.js';

/**
 * Sets up a task's worktree and runs its session, or continues a session that already ran.
 * Also launches each task a chain moves on to.
 */
@Injectable()
export class TaskLauncher {
  constructor(
    private readonly policy: ChainPolicy,
    private readonly agents: AgentCatalog,
    private readonly runner: TaskRunner,
    private readonly session: TaskSession,
  ) {
    session.onTaskStarted((card, task) => {
      void this.launch(card, task);
    });
  }

  /** Where the task will work, in a new session. Nothing is created until `launch`. */
  plan(card: Card, task: Task): Workspace {
    return this.policy.workspace(card, task);
  }

  /** Creates the worktree and starts the session. A setup failure fails the task, so the card never hangs. */
  async launch(card: Card, task: WorkedTask): Promise<void> {
    try {
      const profile = await this.agents.profile(task.agent);
      await this.policy.prepare(card, task);
      if (!this.session.isRunning(card.id, task.id)) return;
      this.start(card, task, profile, { prompt: buildTaskPrompt({ card, task, role: profile.role }), resume: false });
    } catch (error) {
      await this.session.fail(card.id, `Could not start the task: ${String(error)}`);
    }
  }

  /** Continues the task's own session with `prompt` as the next input. */
  async resume(card: Card, task: WorkedTask, prompt: string): Promise<void> {
    try {
      this.start(card, task, await this.agents.profile(task.agent), { prompt, resume: true });
    } catch (error) {
      await this.session.fail(card.id, `Could not resume the task: ${String(error)}`);
    }
  }

  /** Calls `listener` each time a task finishes or fails, so waiting cards can take its slot. */
  whenTaskSettles(listener: () => void): void {
    this.session.onTaskSettled(listener);
  }

  private start(card: Card, task: WorkedTask, profile: AgentProfile, input: { prompt: string; resume: boolean }): void {
    const { sessionId, worktreePath, ranMs } = task;
    const { prompt, resume } = input;
    const used = ranMs === undefined ? {} : { usedMs: ranMs };
    this.runner.start(
      {
        cardId: card.id,
        taskId: task.id,
        profile,
        sessionId,
        worktreePath,
        work: card.work.kind,
        prompt,
        resume,
        ...used,
      },
      this.session.listener(card.id, task.id, profile.maxTurns),
    );
  }
}
