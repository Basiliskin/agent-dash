import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { ScheduleView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { nextRun, parseCron } from '../domain/cron.js';
import { CardAccess } from './card-access.js';
import { ScheduleCatalog, type Schedule } from './ports.js';
import { ScheduleRunner } from './schedule-runner.js';

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetSchedulesQuery {}

/** Every schedule file, with its next run, its newest card and anything stopping it. */
@QueryHandler(GetSchedulesQuery)
export class GetSchedulesHandler implements IQueryHandler<GetSchedulesQuery, ScheduleView[]> {
  constructor(
    private readonly catalog: ScheduleCatalog,
    private readonly cards: CardAccess,
    private readonly runner: ScheduleRunner,
  ) {}

  async execute(): Promise<ScheduleView[]> {
    const now = new Date(this.cards.context().at);
    const cards = this.cards.all();
    return (await this.catalog.list()).map((file) =>
      'schedule' in file
        ? this.view(file.schedule, cards, now)
        : { name: file.name, cron: '', title: '', work: 'repo', problem: file.problem },
    );
  }

  private view(schedule: Schedule, cards: readonly Card[], now: Date): ScheduleView {
    const { card } = schedule;
    const last = cards.filter((c) => c.schedule?.name === schedule.name).at(-1);
    const failure = this.runner.failure(schedule.name);
    const view: ScheduleView = {
      name: schedule.name,
      cron: schedule.cron,
      title: card.title,
      work: card.work.kind,
      ...(card.template === undefined ? {} : { template: card.template }),
      ...(card.agent === undefined ? {} : { agent: card.agent }),
      ...(last ? { lastCardId: last.id } : {}),
    };
    try {
      const next = nextRun(parseCron(schedule.cron), now);
      return {
        ...view,
        ...(next ? { nextRunAt: next.toISOString() } : {}),
        ...(failure === undefined ? {} : { problem: failure }),
      };
    } catch (error) {
      return { ...view, problem: (error as Error).message };
    }
  }
}
