import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { CardId, CardSummaryView } from '@agent-board/events';
import { activeTask, currentRunMs, killTask, pauseTask, requestResume } from '../domain/control.js';
import { DomainError, type Card } from '../domain/card.js';
import { askingTask } from '../domain/questions.js';
import { CardAccess } from './card-access.js';
import { toSummaryView } from './card-views.js';
import { CardStore, TaskRunner } from './ports.js';
import { TaskScheduler } from './task-scheduler.js';

export class PauseTaskCommand {
  constructor(readonly cardId: CardId) {}
}

export class ResumeTaskCommand {
  constructor(readonly cardId: CardId) {}
}

export class KillTaskCommand {
  constructor(readonly cardId: CardId) {}
}

/** The task the user is about to stop, checked before its session is touched. */
function taskToStop(card: Card, status: 'running' | 'any', action: string): string {
  const task = activeTask(card);
  if (!task || (status === 'running' && task.status !== 'running')) {
    throw new DomainError(
      `Cannot ${action} card ${card.id}: no task is ${status === 'running' ? 'running' : 'active'}`,
    );
  }
  return task.id;
}

/** Running → paused: stops the session, records how long it ran, and lets a waiting card have the slot. */
@CommandHandler(PauseTaskCommand)
export class PauseTaskHandler implements ICommandHandler<PauseTaskCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly store: CardStore,
    private readonly runner: TaskRunner,
    private readonly scheduler: TaskScheduler,
  ) {}

  async execute({ cardId }: PauseTaskCommand): Promise<CardSummaryView> {
    const taskId = taskToStop(this.cards.load(cardId), 'running', 'pause');
    await this.runner.stop(taskId);
    const ctx = this.cards.context();
    const runMs = currentRunMs(this.store.history(cardId), taskId, ctx.at);
    const card = this.cards.save(pauseTask(this.cards.load(cardId), runMs, ctx));
    this.scheduler.fill();
    return toSummaryView(card);
  }
}

/** Asks to continue a paused task; it resumes at once when a slot is free, else ahead of Ready cards. */
@CommandHandler(ResumeTaskCommand)
export class ResumeTaskHandler implements ICommandHandler<ResumeTaskCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly scheduler: TaskScheduler,
  ) {}

  execute({ cardId }: ResumeTaskCommand): Promise<CardSummaryView> {
    this.cards.save(requestResume(this.cards.load(cardId), this.cards.context()));
    this.scheduler.fill();
    return Promise.resolve(toSummaryView(this.cards.load(cardId)));
  }
}

/** Running, paused or asking → failed: stops the session for good and sends the card to Needs review. */
@CommandHandler(KillTaskCommand)
export class KillTaskHandler implements ICommandHandler<KillTaskCommand, CardSummaryView> {
  constructor(
    private readonly cards: CardAccess,
    private readonly runner: TaskRunner,
    private readonly scheduler: TaskScheduler,
  ) {}

  async execute({ cardId }: KillTaskCommand): Promise<CardSummaryView> {
    const before = this.cards.load(cardId);
    // A task waiting on answers to its questions has no session to stop.
    if (!askingTask(before)) await this.runner.stop(taskToStop(before, 'any', 'kill'));
    const card = this.cards.save(killTask(this.cards.load(cardId), this.cards.context()));
    this.scheduler.fill();
    return toSummaryView(card);
  }
}
