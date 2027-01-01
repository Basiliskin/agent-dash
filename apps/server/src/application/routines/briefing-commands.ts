import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { Briefing, BriefingId } from '@agent-board/events';
import { readBriefings } from '../../domain/routine-runs.js';
import { RoutineRecords } from './routine-records.js';
import { RoutineRunner } from './routine-runner.js';

/** No briefing has this id. */
export class BriefingNotFoundError extends Error {
  override readonly name = 'BriefingNotFoundError';
  constructor(id: BriefingId) {
    super(`There is no briefing ${id}`);
  }
}

/** Run now: makes a routine's briefing without waiting for its time. */
export class RunRoutineCommand {
  constructor(readonly name: string) {}
}

/** Marks one briefing Read; one already Read stays as it is. Answers with the briefing. */
export class ReadBriefingCommand {
  constructor(readonly id: BriefingId) {}
}

/** Marks every briefing Read. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a command without parameters is still its own type for the bus
export class ReadAllBriefingsCommand {}

@CommandHandler(RunRoutineCommand)
export class RunRoutineHandler implements ICommandHandler<RunRoutineCommand, void> {
  constructor(private readonly runner: RoutineRunner) {}

  execute({ name }: RunRoutineCommand): Promise<void> {
    return this.runner.runNow(name);
  }
}

@CommandHandler(ReadBriefingCommand)
export class ReadBriefingHandler implements ICommandHandler<ReadBriefingCommand, Briefing> {
  constructor(private readonly records: RoutineRecords) {}

  execute({ id }: ReadBriefingCommand): Promise<Briefing> {
    const briefing = this.records.store.briefing(id);
    if (briefing === undefined) return Promise.reject(new BriefingNotFoundError(id));
    const change = readBriefings([briefing], this.records.context());
    this.records.store.save(change);
    return Promise.resolve(change.briefings?.[0] ?? briefing);
  }
}

@CommandHandler(ReadAllBriefingsCommand)
export class ReadAllBriefingsHandler implements ICommandHandler<ReadAllBriefingsCommand, void> {
  constructor(private readonly records: RoutineRecords) {}

  execute(): Promise<void> {
    this.records.store.save(readBriefings(this.records.store.briefings(), this.records.context()));
    return Promise.resolve();
  }
}
