import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { Briefing, BriefingId, BriefingSummaryView, RoutineView } from '@agent-board/events';
import { nextRun, parseCron } from '../../domain/cron.js';
import { briefingSpendUsd, monthStart } from '../../domain/routine-runs.js';
import type { Routine } from '../../domain/routines.js';
import { BriefingNotFoundError } from './briefing-commands.js';
import { RoutineCatalog, type RoutineFile } from './ports.js';
import { RoutineRecords } from './routine-runner.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetRoutinesQuery {}

export class GetBriefingQuery {
  constructor(readonly id: BriefingId) {}
}

/** Every routine by name, with its briefings, newest first; one whose file is gone stays listed for its briefings. */
@QueryHandler(GetRoutinesQuery)
export class GetRoutinesHandler implements IQueryHandler<GetRoutinesQuery, RoutineView[]> {
  constructor(
    private readonly catalog: RoutineCatalog,
    private readonly records: RoutineRecords,
  ) {}

  async execute(): Promise<RoutineView[]> {
    const files = await this.catalog.list();
    const briefings = this.records.store.briefings();
    const names = new Set([...files.map((f) => f.name), ...briefings.map((b) => b.routine)]);
    return [...names].sort().map((name) => {
      const file = files.find((f) => f.name === name) ?? { name, problem: `There is no routines/${name}.json now` };
      return this.view(
        file,
        briefings.filter((b) => b.routine === name),
      );
    });
  }

  private view(file: RoutineFile, briefings: readonly Briefing[]): RoutineView {
    const { store } = this.records;
    const since = monthStart(this.records.context().at);
    const makingSince = this.records.runOf(file.name)?.making?.startedAt;
    return {
      name: file.name,
      ...('routine' in file ? this.settings(file.routine) : { problem: file.problem }),
      ...(makingSince === undefined ? {} : { makingSince }),
      monthSpendUsd: briefingSpendUsd(store.madeSince(file.name, since)),
      briefings: briefings.map(summaryOf),
    };
  }

  private settings({
    title,
    cron,
    instructions,
    model,
    costLimitUsd,
  }: Routine): Pick<RoutineView, 'settings' | 'nextRun'> {
    const next = nextRun(parseCron(cron), new Date(this.records.context().at));
    const settings = { title, cron, instructions, model, costLimitUsd };
    return { settings, ...(next === undefined ? {} : { nextRun: next.toISOString() }) };
  }
}

@QueryHandler(GetBriefingQuery)
export class GetBriefingHandler implements IQueryHandler<GetBriefingQuery, Briefing> {
  constructor(private readonly records: RoutineRecords) {}

  execute({ id }: GetBriefingQuery): Promise<Briefing> {
    const briefing = this.records.store.briefing(id);
    return briefing === undefined ? Promise.reject(new BriefingNotFoundError(id)) : Promise.resolve(briefing);
  }
}

function summaryOf(briefing: Briefing): BriefingSummaryView {
  const { id, status, dueAt, madeAt, summary, costUsd, readAt, needsYou } = briefing;
  return {
    ...{ id, status, madeAt, summary, needsYou: needsYou.length },
    ...(dueAt === undefined ? {} : { dueAt }),
    ...(costUsd === undefined ? {} : { costUsd }),
    ...(readAt === undefined ? {} : { readAt }),
  };
}
