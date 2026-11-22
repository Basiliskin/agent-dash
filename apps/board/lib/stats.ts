import type {
  AgentStatsView,
  ProjectStatsView,
  StatsDays,
  StatsFunnelView,
  StatsStepView,
  StatsView,
} from '@agent-board/events';

/** The periods the Stats page offers. */
export const STATS_PERIODS: readonly { days: StatsDays; label: string }[] = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
];

const NONE = '—';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Dollars to the cent, or whole dollars from $100. */
export function usd(amount: number): string {
  return `$${amount.toFixed(amount >= 100 ? 0 : 2)}`;
}

/** A share as a whole percentage; a dash when there was nothing to count. */
export function percent(share: number | undefined): string {
  return share === undefined ? NONE : `${String(Math.round(share * 100))}%`;
}

/** A length of time in minutes, hours or days, whichever reads best; a dash when there is none. */
export function span(ms: number | undefined): string {
  if (ms === undefined) return NONE;
  if (ms < HOUR) return `${String(Math.round(ms / MINUTE))} min`;
  if (ms < 48 * HOUR) return `${(ms / HOUR).toFixed(1)} h`;
  return `${(ms / (24 * HOUR)).toFixed(1)} d`;
}

/** One column of the compare table: what it sorts by, and how its cells read. */
export interface StatsColumn {
  readonly key: 'done' | 'spend' | 'perCard' | 'toDone' | 'firstTry' | 'failures' | 'open';
  readonly label: string;
  /** What it means, for the header's tooltip. */
  readonly hint: string;
  readonly value: (p: ProjectStatsView) => number | undefined;
  readonly text: (p: ProjectStatsView) => string;
}

/** The column the table is sorted by when the page opens. */
export const SPEND_COLUMN: StatsColumn = {
  key: 'spend',
  label: 'Spend',
  hint: 'What the sessions in the period cost',
  value: (p) => p.spendUsd,
  text: (p) => usd(p.spendUsd),
};

export const STATS_COLUMNS: readonly StatsColumn[] = [
  { key: 'done', label: 'Done', hint: 'Cards that reached Done', value: (p) => p.done, text: (p) => String(p.done) },
  SPEND_COLUMN,
  {
    key: 'perCard',
    label: 'Per done card',
    hint: 'What a card done in the period cost in all, on average',
    value: (p) => p.costPerDoneUsd,
    text: (p) => (p.costPerDoneUsd === undefined ? NONE : usd(p.costPerDoneUsd)),
  },
  {
    key: 'toDone',
    label: 'Ready → Done',
    hint: 'The median time from Move to Ready to Done',
    value: (p) => p.medianReadyToDoneMs,
    text: (p) => span(p.medianReadyToDoneMs),
  },
  {
    key: 'firstTry',
    label: 'First try',
    hint: 'Done cards that needed no send-back',
    value: (p) => p.firstTry,
    text: (p) => percent(p.firstTry),
  },
  {
    key: 'failures',
    label: 'Task failures',
    hint: 'Task runs that failed or were killed',
    value: (p) => p.taskFailureRate,
    text: (p) => percent(p.taskFailureRate),
  },
  {
    key: 'open',
    label: 'Open',
    hint: 'Cards on the Board now, not Done',
    value: (p) => p.open,
    text: (p) => String(p.open),
  },
];

/** The projects, highest first in the column; those with nothing to count last, in their own order. */
export function sortProjects(projects: readonly ProjectStatsView[], column: StatsColumn): ProjectStatsView[] {
  const rank = (p: ProjectStatsView) => column.value(p) ?? -Infinity;
  return [...projects].sort((a, b) => rank(b) - rank(a));
}

/** How long a cell's bar is, 0 to 100: its value against the highest among the projects. */
export function barPercent(p: ProjectStatsView, column: StatsColumn, projects: readonly ProjectStatsView[]): number {
  const max = Math.max(0, ...projects.map((row) => column.value(row) ?? 0));
  return max === 0 ? 0 : ((column.value(p) ?? 0) / max) * 100;
}

/** The project the page shows below the table: the picked one, or all of them. */
export function pickedStats(view: StatsView, projectId: string | undefined): ProjectStatsView {
  return view.projects.find((p) => p.projectId === projectId) ?? view.all;
}

/** One bar of a chart of counts: its label, count, and length against the longest, 0 to 100. */
export interface CountBar {
  readonly label: string;
  readonly count: number;
  readonly percent: number;
}

/** How far the cards made in the period got, each step against the cards made. */
export function funnelBars(funnel: StatsFunnelView): (CountBar & { share: string })[] {
  const steps: [string, number][] = [
    ['Made', funnel.created],
    ['Started', funnel.started],
    ['Reached review', funnel.reachedReview],
    ['Done', funnel.done],
    ['Merged', funnel.merged],
  ];
  return steps.map(([label, count]) => ({
    label,
    count,
    percent: funnel.created === 0 ? 0 : (count / funnel.created) * 100,
    share: funnel.created === 0 ? NONE : percent(count / funnel.created),
  }));
}

/** Done cards by their send-backs, each against the most common. */
export function sendBackBars(sendBacks: ProjectStatsView['sendBacks']): CountBar[] {
  const [none, one, two, more] = sendBacks;
  const max = Math.max(...sendBacks);
  const bars: [string, number][] = [
    ['No send-back', none],
    ['1 send-back', one],
    ['2 send-backs', two],
    ['3 or more', more],
  ];
  return bars.map(([label, count]) => ({ label, count, percent: max === 0 ? 0 : (count / max) * 100 }));
}

/** What rework cost, and its share of the spend. */
export function reworkLine(p: ProjectStatsView): string {
  if (p.reworkUsd === 0) return 'No rework: no session ran again after a send-back or ended in a failed run.';
  return `Rework (runs again after a send-back, and failed runs) cost ${usd(p.reworkUsd)}, ${percent(p.reworkUsd / p.spendUsd)} of spend.`;
}

/** One step's bar in the spend chart: its date, total and a segment per agent, heights 0 to 100 of the tallest step. */
export interface SpendColumn {
  readonly label: string;
  readonly total: number;
  readonly segments: readonly { agent: string; usd: number; percent: number; color: string }[];
}

const total = (step: StatsStepView) => step.spend.reduce((sum, x) => sum + x.usd, 0);

/** The spend chart: the agents in it by name, each with its own colour, and a bar per step. */
export function spendChart(steps: readonly StatsStepView[]): {
  agents: { agent: string; color: string }[];
  columns: SpendColumn[];
} {
  const names = [...new Set(steps.flatMap((s) => s.spend.map((x) => x.agent)))].sort();
  const color = (agent: string) => `hsl(${String((names.indexOf(agent) * 137) % 360)} 60% 45%)`;
  const max = Math.max(0, ...steps.map(total));
  return {
    agents: names.map((agent) => ({ agent, color: color(agent) })),
    columns: steps.map((s) => ({
      label: dayLabel(s.from),
      total: total(s),
      segments: s.spend.map((x) => ({ ...x, percent: max === 0 ? 0 : (x.usd / max) * 100, color: color(x.agent) })),
    })),
  };
}

/** A date as "23 Nov". */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** One agent's row in the By agent table, as it reads. */
export function agentRow(agent: AgentStatsView): {
  agent: string;
  sessions: string;
  spend: string;
  failed: string;
  session: string;
  turns: string;
} {
  return {
    agent: agent.agent,
    sessions: String(agent.sessions),
    spend: usd(agent.spendUsd),
    failed: String(agent.failed),
    session: span(agent.medianSessionMs),
    turns: agent.medianTurns === undefined ? NONE : String(Math.round(agent.medianTurns)),
  };
}
