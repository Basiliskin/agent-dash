import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { interruptTask, resumeTask } from '../domain/recovery.js';
import { buildResumePrompt } from '../domain/task-prompt.js';
import { CardAccess } from './card-access.js';
import { TaskLauncher } from './task-launcher.js';
import { TaskScheduler } from './task-scheduler.js';

/**
 * When the server starts, any task still marked running lost its session in the restart.
 * Each one is resumed once in the same session; one that was already resumed fails.
 * Then cards waiting in Ready get any free slots.
 */
@Injectable()
export class TaskRecovery implements OnApplicationBootstrap {
  constructor(
    private readonly cards: CardAccess,
    private readonly launcher: TaskLauncher,
    private readonly scheduler: TaskScheduler,
  ) {}

  onApplicationBootstrap(): void {
    for (const card of this.cards.all()) {
      if (card.column === 'running' && card.tasks.some((t) => t.status === 'running')) this.recover(card.id);
    }
    this.scheduler.fill();
  }

  private recover(cardId: string): void {
    const interrupted = this.cards.save(interruptTask(this.cards.load(cardId), this.cards.context()));
    if (interrupted.column !== 'running') return;
    const { task, ...change } = resumeTask(interrupted, this.cards.context());
    void this.launcher.resume(this.cards.save(change), task, buildResumePrompt(interrupted.work.kind));
  }
}
