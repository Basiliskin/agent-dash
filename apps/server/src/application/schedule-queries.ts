import { QueryHandler, type IQueryHandler } from '@nestjs/cqrs';
import type { ScheduleView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { nextRun, parseCron, runsWithin } from '../domain/cron.js';
import { CardAccess } from './card-access.js';
import { madeCards, specView } from './made-cards.js';
import { ScheduleCatalog, type Schedule } from './ports.js';
import { NewCards } from './new-cards.js';
import { ScheduleRunner } from './schedule-runner.js';

/** How far ahead a schedule lists its runs, and at most how many. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RUNS = 50;

// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- a query without parameters is still its own type for the bus
export class GetSchedulesQuery {}

/** Every schedule file, with its next run, its newest card and anything stopping it. */
@QueryHandler(GetSchedulesQuery)
export class GetSchedulesHandler implements IQueryHandler<GetSchedulesQuery, ScheduleView[]> {
  constructor(
    private readonly catalog: ScheduleCatalog,
    private readonly cards: CardAccess,
    private readonly runner: ScheduleRunner,
    private readonly newCards: NewCards,
  ) {}

  async execute(): Promise<ScheduleView[]> {
    const now = new Date(this.cards.context().at);
    const cards = this.cards.all();
    return (await this.catalog.list()).map((file) =>
      'schedule' in file
        ? this.view(file.schedule, cards, now)
        : {
            name: file.name,
            cron: '',
            title: '',
            goal: '',
            work: 'repo',
            nextRuns: [],
            cards: [],
            problem: file.problem,
          },
    );
  }

  private view(schedule: Schedule, cards: readonly Card[], now: Date): ScheduleView {
    const { card } = schedule;
    const made = cards.filter((c) => c.schedule?.name === schedule.name);
    const failure = this.newCards.specProblem(card) ?? this.runner.failure(schedule.name);
    const view: ScheduleView = {
      name: schedule.name,
      cron: schedule.cron,
      ...specView(card),
      nextRuns: [],
      cards: madeCards(made, (id) => this.cards.history(id)),
    };
    try {
      const cron = parseCron(schedule.cron);
      const week = runsWithin(cron, now, new Date(now.getTime() + WEEK_MS), MAX_RUNS);
      const runs = week.length > 0 ? week : [nextRun(cron, now)].filter((d) => d !== undefined);
      return {
        ...view,
        nextRuns: runs.map((d) => d.toISOString()),
        ...(failure === undefined ? {} : { problem: failure }),
      };
    } catch (error) {
      return { ...view, problem: (error as Error).message };
    }
  }
}
