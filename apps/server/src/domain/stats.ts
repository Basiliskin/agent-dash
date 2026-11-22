import type {
  AgentStatsView,
  BoardEvent,
  IsoTimestamp,
  ProjectStatsView,
  SessionLineView,
  StatsDays,
  StatsStepView,
  StatsView,
} from '@agent-board/events';
import type { Card } from './card.js';
import type { Project } from './project.js';

const DAY_MS = 86_400_000;
const STEPS: Record<StatsDays, number> = { 7: 7, 30: 10, 90: 15 };
const PRICIEST = 5;

/** One card with every event it has and its sessions' `result` lines: what the stats are read from. */
export interface CardRecord {
  readonly card: Card;
  readonly events: readonly BoardEvent[];
  readonly results: readonly SessionLineView[];
}

interface Period {
  readonly from: number;
  readonly to: number;
}

/** One card, read once: when it reached each step, what it cost, and its sessions and task-run ends in the period. */
interface CardFacts {
  readonly record: CardRecord;
  readonly createdAt?: number;
  readonly doneAt?: number;
  readonly readyAt?: number;
  readonly started: boolean;
  readonly reachedReview: boolean;
  readonly sendBacks: number;
  readonly costUsd: number;
  readonly sessions: readonly Session[];
  readonly runEnds: readonly RunEnd[];
}

interface Session {
  readonly agent: string;
  readonly at: number;
  readonly usd: number;
  readonly ms?: number;
  readonly turns?: number;
  readonly rework: boolean;
}

interface RunEnd {
  readonly agent: string;
  readonly failed: boolean;
}

/**
 * Each project's numbers over the `days` before `now`, and every card's together. Deleted and archived cards count:
 * what they did and cost still happened.
 */
export function stats(
  records: readonly CardRecord[],
  projects: readonly Project[],
  days: StatsDays,
  now: IsoTimestamp,
): StatsView {
  const to = Date.parse(now);
  const period = { from: to - days * DAY_MS, to };
  const facts = records.map((record) => cardFacts(record, period));
  const of = (name: string, cards: readonly CardFacts[]) => projectStats(name, cards, period, STEPS[days]);
  const shown = projects.flatMap((project) => {
    const own = facts.filter((f) => f.record.card.projectId === project.id);
    const view = { projectId: project.id, ...of(project.name, own) };
    return project.archived && !active(view) ? [] : [view];
  });
  return {
    days,
    from: new Date(period.from).toISOString(),
    to: now,
    all: of('All projects', facts),
    projects: shown,
  };
}

/** Whether anything happened in the project in the period. */
function active(view: ProjectStatsView): boolean {
  return view.done > 0 || view.funnel.created > 0 || view.agents.length > 0;
}

const DONE_TYPES: ReadonlySet<BoardEvent['type']> = new Set(['card.approved', 'card.stopped_at_checkpoint']);
const RUN_END_TYPES: ReadonlySet<BoardEvent['type']> = new Set(['task.finished', 'task.failed', 'task.killed']);
const RERUN_TYPES: ReadonlySet<BoardEvent['type']> = new Set(['task.reopened', 'task.requeued']);

function cardFacts(record: CardRecord, period: Period): CardFacts {
  const { card, events, results } = record;
  const firstAt = (match: (e: BoardEvent) => boolean) => {
    const found = events.find(match);
    return found === undefined ? undefined : Date.parse(found.at);
  };
  const createdAt = firstAt((e) => e.type === 'card.created');
  const doneAt = firstAt((e) => DONE_TYPES.has(e.type));
  const readyAt = firstAt((e) => e.type === 'card.moved_to_ready');
  const agents = new Map(card.tasks.map((t) => [t.id, t.agent]));
  const sessions = results.flatMap((r): Session[] => {
    const at = Date.parse(r.at);
    const agent = agents.get(r.taskId);
    if (agent === undefined || !within(at, period)) return [];
    return [
      {
        agent,
        at,
        usd: r.costUsd ?? 0,
        ...(r.durationMs === undefined ? {} : { ms: r.durationMs }),
        ...(r.turns === undefined ? {} : { turns: r.turns }),
        rework: isRework(r, events),
      },
    ];
  });
  const runEnds = events.flatMap((e): RunEnd[] =>
    RUN_END_TYPES.has(e.type) && 'agent' in e && within(Date.parse(e.at), period)
      ? [{ agent: e.agent, failed: e.type !== 'task.finished' }]
      : [],
  );
  return {
    record,
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(doneAt === undefined ? {} : { doneAt }),
    ...(readyAt === undefined ? {} : { readyAt }),
    started: events.some((e) => e.type === 'card.started'),
    reachedReview: events.some((e) => e.type === 'card.review_requested'),
    sendBacks: events.filter((e) => e.type === 'card.rejected' && (doneAt === undefined || Date.parse(e.at) < doneAt))
      .length,
    costUsd: results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0),
    sessions,
    runEnds,
  };
}

/**
 * A session is rework when its task ran again after a send-back before it (reopened, or requeued behind the reopened
 * one), or when the run it belongs to ended failed.
 */
function isRework(result: SessionLineView, events: readonly BoardEvent[]): boolean {
  const own = events.filter((e) => 'taskId' in e && e.taskId === result.taskId);
  if (own.some((e) => RERUN_TYPES.has(e.type) && e.at <= result.at)) return true;
  const end = own.find((e) => RUN_END_TYPES.has(e.type) && e.at >= result.at);
  return end !== undefined && end.type !== 'task.finished';
}

function within(at: number | undefined, period: Period): boolean {
  return at !== undefined && at >= period.from && at < period.to;
}

function projectStats(name: string, cards: readonly CardFacts[], period: Period, steps: number): ProjectStatsView {
  const done = cards.filter((c): c is CardFacts & { doneAt: number } => within(c.doneAt, period));
  const made = cards.filter((c) => within(c.createdAt, period));
  const sessions = cards.flatMap((c) => c.sessions);
  const runEnds = cards.flatMap((c) => c.runEnds);
  const spendUsd = sum(sessions.map((s) => s.usd));
  const doneCosts = done.map((c) => c.costUsd);
  const toDone = done.flatMap((c) => (c.readyAt === undefined ? [] : [c.doneAt - c.readyAt]));
  const costPerDoneUsd = mean(doneCosts);
  const medianReadyToDoneMs = median(toDone);
  const firstTry = share(done.filter((c) => c.sendBacks === 0).length, done.length);
  const taskFailureRate = share(runEnds.filter((r) => r.failed).length, runEnds.length);
  return {
    name,
    done: done.length,
    spendUsd,
    ...(costPerDoneUsd === undefined ? {} : { costPerDoneUsd }),
    ...(medianReadyToDoneMs === undefined ? {} : { medianReadyToDoneMs }),
    ...(firstTry === undefined ? {} : { firstTry }),
    ...(taskFailureRate === undefined ? {} : { taskFailureRate }),
    open: cards.filter((c) => c.record.card.column !== 'done' && c.record.card.away === undefined).length,
    funnel: {
      created: made.length,
      started: made.filter((c) => c.started).length,
      reachedReview: made.filter((c) => c.reachedReview).length,
      done: made.filter((c) => c.doneAt !== undefined).length,
      merged: made.filter((c) => c.record.card.pullRequestMergedAt !== undefined).length,
    },
    sendBacks: [0, 1, 2, 3].map((n) => done.filter((c) => Math.min(c.sendBacks, 3) === n).length) as [
      number,
      number,
      number,
      number,
    ],
    reworkUsd: sum(sessions.filter((s) => s.rework).map((s) => s.usd)),
    spendOverTime: spendSteps(sessions, period, steps),
    agents: agentStats(sessions, runEnds),
    priciest: [...done]
      .sort((a, b) => b.costUsd - a.costUsd)
      .slice(0, PRICIEST)
      .map((c) => ({ cardId: c.record.card.id, title: c.record.card.title, costUsd: c.costUsd })),
  };
}

function spendSteps(sessions: readonly Session[], period: Period, steps: number): StatsStepView[] {
  const width = (period.to - period.from) / steps;
  return Array.from({ length: steps }, (_, i) => {
    const step = { from: period.from + i * width, to: period.from + (i + 1) * width };
    const byAgent = new Map<string, number>();
    for (const s of sessions.filter((s) => within(s.at, step))) {
      byAgent.set(s.agent, (byAgent.get(s.agent) ?? 0) + s.usd);
    }
    return {
      from: new Date(step.from).toISOString(),
      spend: [...byAgent].map(([agent, usd]) => ({ agent, usd })).sort((a, b) => a.agent.localeCompare(b.agent)),
    };
  });
}

function agentStats(sessions: readonly Session[], runEnds: readonly RunEnd[]): AgentStatsView[] {
  const names = new Set([...sessions.map((s) => s.agent), ...runEnds.map((r) => r.agent)]);
  return [...names]
    .map((agent) => {
      const own = sessions.filter((s) => s.agent === agent);
      const medianSessionMs = median(own.flatMap((s) => (s.ms === undefined ? [] : [s.ms])));
      const medianTurns = median(own.flatMap((s) => (s.turns === undefined ? [] : [s.turns])));
      return {
        agent,
        sessions: own.length,
        spendUsd: sum(own.map((s) => s.usd)),
        failed: runEnds.filter((r) => r.agent === agent && r.failed).length,
        ...(medianSessionMs === undefined ? {} : { medianSessionMs }),
        ...(medianTurns === undefined ? {} : { medianTurns }),
      };
    })
    .sort((a, b) => b.spendUsd - a.spendUsd || a.agent.localeCompare(b.agent));
}

function sum(values: readonly number[]): number {
  return values.reduce((total, v) => total + v, 0);
}

function mean(values: readonly number[]): number | undefined {
  return values.length === 0 ? undefined : sum(values) / values.length;
}

function share(part: number, whole: number): number | undefined {
  return whole === 0 ? undefined : part / whole;
}

/** The middle value, or the mean of the two middle ones. */
export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const [lower, upper] = [sorted[Math.floor((sorted.length - 1) / 2)], sorted[Math.floor(sorted.length / 2)]] as [
    number,
    number,
  ];
  return (lower + upper) / 2;
}
