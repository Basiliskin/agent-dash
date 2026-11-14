import { Injectable } from '@nestjs/common';
import type { Card, Task, Workspace } from '../domain/card.js';
import type { WorkedTask } from '../domain/review.js';
import { buildTaskPrompt } from '../domain/task-prompt.js';
import { ChainPolicy } from './chain-policy.js';
import { AgentCatalog, ProjectStore, TaskRunner, type AgentProfile } from './ports.js';
import { TaskSession } from './task-session.js';

/** What a task's session is told: its agent's profile and, for a new session, the prompt with the card's project. */
@Injectable()
export class TaskBriefs {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly projects: ProjectStore,
  ) {}

  profile(agent: string): Promise<AgentProfile> {
    return this.agents.profile(agent);
  }

  prompt(card: Card, task: Task, profile: AgentProfile): string {
    const project = card.projectId === undefined ? undefined : this.projects.get(card.projectId);
    return buildTaskPrompt({ card, task, role: profile.role, ...(project ? { project } : {}) });
  }
}

/**
 * Sets up a task's worktree and runs its session, or continues a session that already ran.
 * Also launches each task a chain moves on to.
 */
@Injectable()
export class TaskLauncher {
  constructor(
    private readonly policy: ChainPolicy,
    private readonly briefs: TaskBriefs,
    private readonly runner: TaskRunner,
    private readonly session: TaskSession,
  ) {
    session.onTaskStarted((card, task) => {
      void this.launch(card, task);
    });
    session.onFixRequested((card, task, prompt) => {
      void this.resume(card, task, prompt);
    });
  }

  /** Where the task will work, in a new session. Nothing is created until `launch`. */
  plan(card: Card, task: Task): Workspace {
    return this.policy.workspace(card, task);
  }

  /** Creates the worktree and starts the session. A setup failure fails the task, so the card never hangs. */
  async launch(card: Card, task: WorkedTask): Promise<void> {
    try {
      const profile = await this.briefs.profile(task.agent);
      await this.policy.prepare(card, task);
      if (!this.session.isRunning(card.id, task.id)) return;
      this.start(card, task, profile, { prompt: this.briefs.prompt(card, task, profile), resume: false });
    } catch (error) {
      await this.session.fail(card.id, `Could not start the task: ${String(error)}`);
    }
  }

  /** Continues the task's own session with `prompt` as the next input. */
  async resume(card: Card, task: WorkedTask, prompt: string): Promise<void> {
    try {
      this.start(card, task, await this.briefs.profile(task.agent), { prompt, resume: true });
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
