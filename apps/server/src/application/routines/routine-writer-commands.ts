import { Injectable } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { RoutineTrialView, RoutineWriterMessage, RoutineWriterReply } from '@agent-board/events';
import { DomainError } from '../../domain/domain-error.js';
import { routineDeleted, routineSaved } from '../../domain/routine-runs.js';
import {
  buildRoutineWriterPrompt,
  readRoutineWriterReply,
  type RoutineWriterInput,
} from '../../domain/routine-writer.js';
import { checkRoutine } from '../../domain/routines.js';
import { AgentCatalog } from '../ports.js';
import { RoutineCatalog, RoutineWriterSession } from './ports.js';
import { RoutineRecords } from './routine-records.js';
import { RoutineNotFoundError } from './routine-runner.js';
import { RoutineSources } from './routine-sources.js';
import { RoutineTrials } from './routine-trials.js';

/** The agent folder the routine writer's role comes from. */
const ROUTINE_WRITER = 'routine-writer';

/** What a routine's file would hold, not checked yet. */
type RoutineFields = Readonly<Record<string, unknown>>;

/** Makes `routines/<name>.json`, or changes the one there (`created` false). */
export class SaveRoutineCommand {
  constructor(
    readonly name: string,
    readonly fields: RoutineFields,
    readonly created: boolean,
  ) {}
}

/** Deletes a routine's file. Its briefings stay. */
export class DeleteRoutineCommand {
  constructor(readonly name: string) {}
}

/** Starts a trial briefing from a draft that is not saved. Answers at once, with its id. */
export class TryRoutineCommand {
  constructor(
    readonly name: string,
    readonly fields: RoutineFields,
  ) {}
}

/** Asks the routine writer for its next message, from the whole talk so far and the draft on the page. */
export class AskRoutineWriterCommand {
  constructor(
    readonly messages: readonly RoutineWriterMessage[],
    readonly draft?: RoutineFields,
  ) {}
}

/** The file is written first and then its event, as a schedule's is. */
@CommandHandler(SaveRoutineCommand)
export class SaveRoutineHandler implements ICommandHandler<SaveRoutineCommand, void> {
  constructor(
    private readonly catalog: RoutineCatalog,
    private readonly records: RoutineRecords,
  ) {}

  async execute({ name, fields, created }: SaveRoutineCommand): Promise<void> {
    const file = (await this.catalog.list()).find((f) => f.name === name);
    if (!created && file === undefined) throw new RoutineNotFoundError(name);
    const routine = checkRoutine(name, fields);
    if (!created) await this.catalog.save(routine);
    // The write itself finds a taken name, so of two made at once with one name, only the first is.
    else if (!(await this.catalog.create(routine))) throw new DomainError(`There is already a routine named ${name}`);
    const was = file !== undefined && 'routine' in file ? file.routine.cron : undefined;
    const { store } = this.records;
    store.save(routineSaved({ routine, was, created }, this.records.runOf(name), this.records.context()));
  }
}

@CommandHandler(DeleteRoutineCommand)
export class DeleteRoutineHandler implements ICommandHandler<DeleteRoutineCommand, void> {
  constructor(
    private readonly catalog: RoutineCatalog,
    private readonly records: RoutineRecords,
  ) {}

  async execute({ name }: DeleteRoutineCommand): Promise<void> {
    if (!(await this.catalog.list()).some((f) => f.name === name)) throw new RoutineNotFoundError(name);
    await this.catalog.remove(name);
    this.records.store.save(routineDeleted(name, this.records.context()));
  }
}

@CommandHandler(TryRoutineCommand)
export class TryRoutineHandler implements ICommandHandler<TryRoutineCommand, RoutineTrialView> {
  constructor(private readonly trials: RoutineTrials) {}

  // eslint-disable-next-line @typescript-eslint/require-await -- async, so a refused draft rejects
  async execute({ name, fields }: TryRoutineCommand): Promise<RoutineTrialView> {
    return { id: this.trials.start(checkRoutine(name, fields)) };
  }
}

/** One turn of the routine writer, told its role from its folder under `agents/`. */
@Injectable()
export class RoutineWriterTurn {
  constructor(
    private readonly agents: AgentCatalog,
    private readonly writer: RoutineWriterSession,
  ) {}

  async take(input: Omit<RoutineWriterInput, 'role'>): Promise<RoutineWriterReply> {
    const { role, model } = await this.agents.profile(ROUTINE_WRITER);
    const prompt = buildRoutineWriterPrompt({ ...input, role });
    const { text, costUsd } = await this.writer.answer(prompt, model).catch((error: unknown) => {
      throw new DomainError(`The routine writer could not answer: ${(error as Error).message}`);
    });
    return { ...readRoutineWriterReply(text), costUsd };
  }
}

@CommandHandler(AskRoutineWriterCommand)
export class AskRoutineWriterHandler implements ICommandHandler<AskRoutineWriterCommand, RoutineWriterReply> {
  constructor(
    private readonly turn: RoutineWriterTurn,
    private readonly sources: RoutineSources,
    private readonly catalog: RoutineCatalog,
    private readonly records: RoutineRecords,
  ) {}

  async execute({ messages, draft }: AskRoutineWriterCommand): Promise<RoutineWriterReply> {
    const [{ sources }, files] = await Promise.all([this.sources.check(), this.catalog.list()]);
    return this.turn.take({
      messages,
      sources,
      ...(draft === undefined ? {} : { draft }),
      taken: files.map((f) => f.name),
      now: new Date(this.records.context().at),
    });
  }
}
