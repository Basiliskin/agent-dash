import { Injectable } from '@nestjs/common';
import type { BriefingId, IsoTimestamp } from '@agent-board/events';
import { DomainError } from '../../domain/domain-error.js';
import { cutOffBriefing } from '../../domain/briefing.js';
import {
  briefingMade,
  decideRoutine,
  skipBriefing,
  startBriefing,
  type BriefingStart,
} from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import { BriefingMaker } from './briefing-maker.js';
import { RoutineCatalog } from './ports.js';
import { RoutineRecords } from './routine-records.js';

/** There is no routine file by that name. */
export class RoutineNotFoundError extends Error {
  override readonly name = 'RoutineNotFoundError';
  constructor(routine: string) {
    super(`There is no routine named ${routine}`);
  }
}

/**
 * Makes each routine's briefing when its time comes, or records the skip while its previous one is still being made.
 * Runs at start, for times missed while the server was off, and every minute, as schedules do. Briefings are made
 * outside the slots, each in the background, so a tick never waits for one.
 */
@Injectable()
export class RoutineRunner {
  /** The briefings this server is making; one the store says is being made and is not here was cut off. */
  private readonly making = new Set<BriefingId>();

  constructor(
    private readonly catalog: RoutineCatalog,
    private readonly records: RoutineRecords,
    private readonly maker: BriefingMaker,
  ) {}

  /** Starts every briefing that is due. Resolves once they are started; never rejects. */
  async run(): Promise<void> {
    try {
      this.endCutOff();
      for (const file of await this.catalog.list()) if ('routine' in file) this.runDue(file.routine);
    } catch {
      // Nothing was recorded, so the next tick finds the same times due and tries again.
    }
  }

  /** Starts a briefing now, whatever the routine's time. */
  async runNow(name: string): Promise<void> {
    const file = (await this.catalog.list()).find((f) => f.name === name);
    if (file === undefined) throw new RoutineNotFoundError(name);
    if ('problem' in file) throw new DomainError(`routines/${name}.json cannot be used: ${file.problem}`);
    this.start(file.routine);
  }

  private runDue(routine: Routine): void {
    const ctx = this.records.context();
    const run = this.records.runOf(routine.name);
    const decision = decideRoutine(routine, run, new Date(ctx.at));
    if (decision.kind === 'run') this.start(routine, decision.dueAt);
    if (decision.kind === 'skip' && run !== undefined) {
      this.records.store.save(skipBriefing(run, decision.dueAt, ctx));
    }
  }

  private start(routine: Routine, dueAt?: IsoTimestamp): void {
    const { start, ...change } = startBriefing(
      routine,
      this.records.runOf(routine.name),
      dueAt,
      this.records.context(),
    );
    this.records.store.save(change);
    this.making.add(start.briefingId);
    void this.make(routine, start)
      .catch(() => {
        // The briefing could not be recorded: the next tick finds it cut off, and records it as Failed.
      })
      .finally(() => this.making.delete(start.briefingId));
  }

  private async make(routine: Routine, start: BriefingStart): Promise<void> {
    const briefing = await this.maker.make(routine, start);
    // Read again: a time may have been skipped while the briefing was made.
    const run = this.records.runOf(routine.name);
    if (run !== undefined) this.records.store.save(briefingMade(run, briefing, this.records.context()));
  }

  /** Records a Failed briefing for each one that was being made when the server stopped. */
  private endCutOff(): void {
    for (const run of this.records.store.runs()) {
      if (run.making === undefined || this.making.has(run.making.briefingId)) continue;
      const ctx = this.records.context();
      this.records.store.save(briefingMade(run, cutOffBriefing(run.routine, run.making, ctx.at), ctx));
    }
  }
}
