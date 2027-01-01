import { Injectable } from '@nestjs/common';
import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { BriefingId, RoutineTrialView } from '@agent-board/events';
import { trialMade } from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import { BriefingMaker } from './briefing-maker.js';
import { RoutineRecords } from './routine-records.js';

/** The server is not making this trial and does not hold it: it was cut off by a restart, or is an old one. */
export class TrialNotFoundError extends Error {
  override readonly name = 'TrialNotFoundError';
  constructor() {
    super('The trial briefing was lost, most likely because the board restarted. Make it again.');
  }
}

/** How many trials are held for the page to fetch; older ones are only in the event log. */
const HELD = 20;

/**
 * Makes trial briefings from drafts, each in the background, and holds them for the page. No routine has them: each is
 * recorded as its event alone, for what it cost.
 */
@Injectable()
export class RoutineTrials {
  private readonly trials = new Map<BriefingId, RoutineTrialView>();

  constructor(
    private readonly maker: BriefingMaker,
    private readonly records: RoutineRecords,
  ) {}

  /** Starts a trial and gives its id at once. */
  start(routine: Routine): BriefingId {
    const { at, nextId } = this.records.context();
    const id = nextId();
    this.trials.set(id, { id });
    for (const old of [...this.trials.keys()].slice(0, -HELD)) this.trials.delete(old);
    void this.make(routine, id, at).catch(() => {
      // It could not be recorded, so the page is told it was lost.
      this.trials.delete(id);
    });
    return id;
  }

  view(id: BriefingId): RoutineTrialView {
    const trial = this.trials.get(id);
    if (trial === undefined) throw new TrialNotFoundError();
    return trial;
  }

  private async make(routine: Routine, id: BriefingId, startedAt: string): Promise<void> {
    const { title, instructions } = routine;
    const briefing = await this.maker.make(routine, { briefingId: id, title, instructions, startedAt });
    this.records.store.save(trialMade(briefing, this.records.context()));
    if (this.trials.has(id)) this.trials.set(id, { id, briefing });
  }
}

/** A trial, with its briefing once it is made. */
export class GetRoutineTrialQuery {
  constructor(readonly id: BriefingId) {}
}

@QueryHandler(GetRoutineTrialQuery)
export class GetRoutineTrialHandler implements IQueryHandler<GetRoutineTrialQuery, RoutineTrialView> {
  constructor(private readonly trials: RoutineTrials) {}

  // eslint-disable-next-line @typescript-eslint/require-await -- async, so a lost trial rejects
  async execute({ id }: GetRoutineTrialQuery): Promise<RoutineTrialView> {
    return this.trials.view(id);
  }
}
