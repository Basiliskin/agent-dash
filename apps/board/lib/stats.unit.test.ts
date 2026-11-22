import { describe, expect, it } from 'vitest';
import type { ProjectStatsView, StatsView } from '@agent-board/events';
import {
  SPEND_COLUMN,
  STATS_COLUMNS,
  STATS_PERIODS,
  agentRow,
  barPercent,
  dayLabel,
  funnelBars,
  percent,
  pickedStats,
  reworkLine,
  sendBackBars,
  sortProjects,
  span,
  spendChart,
  usd,
  type StatsColumn,
} from './stats';

const HOUR = 3_600_000;

function project(name: string, fields: Partial<ProjectStatsView> = {}): ProjectStatsView {
  return {
    projectId: name,
    name,
    done: 0,
    spendUsd: 0,
    open: 0,
    funnel: { created: 0, started: 0, reachedReview: 0, done: 0, merged: 0 },
    sendBacks: [0, 0, 0, 0],
    reworkUsd: 0,
    spendOverTime: [],
    agents: [],
    priciest: [],
    ...fields,
  };
}

function column(key: StatsColumn['key']): StatsColumn {
  const found = STATS_COLUMNS.find((c) => c.key === key);
  if (found === undefined) throw new Error(`no column ${key}`);
  return found;
}

const full = project('agent-dash', {
  done: 4,
  spendUsd: 12.5,
  costPerDoneUsd: 3.125,
  medianReadyToDoneMs: 3 * HOUR,
  firstTry: 0.75,
  taskFailureRate: 0.1,
  open: 2,
});
const empty = project('recipes');

describe('formatting', () => {
  it('shows dollars to the cent, and whole dollars from $100', () => {
    expect(usd(0)).toBe('$0.00');
    expect(usd(3.456)).toBe('$3.46');
    expect(usd(120.4)).toBe('$120');
  });

  it('shows shares as percentages, and a dash for nothing counted', () => {
    expect(percent(0.756)).toBe('76%');
    expect(percent(undefined)).toBe('—');
  });

  it('shows time in minutes, hours or days', () => {
    expect(span(undefined)).toBe('—');
    expect(span(45 * 60_000)).toBe('45 min');
    expect(span(3.25 * HOUR)).toBe('3.3 h');
    expect(span(60 * HOUR)).toBe('2.5 d');
  });

  it('shows a date as day and month', () => {
    expect(dayLabel('2026-11-23T12:00:00.000Z')).toBe('23 Nov');
  });

  it('offers 7, 30 and 90 days', () => {
    expect(STATS_PERIODS.map((p) => p.days)).toEqual([7, 30, 90]);
  });
});

describe('the compare table', () => {
  it('reads every column of a project, with dashes where there was nothing to count', () => {
    expect(STATS_COLUMNS.map((c) => c.text(full))).toEqual(['4', '$12.50', '$3.13', '3.0 h', '75%', '10%', '2']);
    expect(STATS_COLUMNS.map((c) => c.text(empty))).toEqual(['0', '$0.00', '—', '—', '—', '—', '0']);
  });

  it('sorts highest first, with projects that have nothing to count last', () => {
    const low = project('cli', { taskFailureRate: 0.05 });
    expect(sortProjects([empty, low, full], column('failures')).map((p) => p.name)).toEqual([
      'agent-dash',
      'cli',
      'recipes',
    ]);
    expect(STATS_COLUMNS.map((c) => c.value(full))).toEqual([4, 12.5, 3.125, 3 * HOUR, 0.75, 0.1, 2]);
  });

  it('opens sorted by spend, one of its columns', () => {
    expect(STATS_COLUMNS).toContain(SPEND_COLUMN);
    expect(sortProjects([empty, full], SPEND_COLUMN)[0]).toBe(full);
  });

  it('sizes each bar against the highest in its column', () => {
    const half = project('cli', { spendUsd: 6.25 });
    expect(barPercent(half, column('spend'), [full, half, empty])).toBe(50);
    expect(barPercent(empty, column('perCard'), [full, empty])).toBe(0);
    expect(barPercent(empty, column('perCard'), [empty])).toBe(0);
  });
});

describe('pickedStats', () => {
  const view = { all: project('All projects', { projectId: undefined } as never), projects: [full] } as StatsView;

  it('shows the picked project, or all of them when none or an unknown one is picked', () => {
    expect(pickedStats(view, 'agent-dash')).toBe(full);
    expect(pickedStats(view, undefined)).toBe(view.all);
    expect(pickedStats(view, 'gone')).toBe(view.all);
  });
});

describe('flow', () => {
  it('follows cards made in the period against how many were made', () => {
    expect(funnelBars({ created: 4, started: 4, reachedReview: 3, done: 2, merged: 1 })).toEqual([
      { label: 'Made', count: 4, percent: 100, share: '100%' },
      { label: 'Started', count: 4, percent: 100, share: '100%' },
      { label: 'Reached review', count: 3, percent: 75, share: '75%' },
      { label: 'Done', count: 2, percent: 50, share: '50%' },
      { label: 'Merged', count: 1, percent: 25, share: '25%' },
    ]);
    expect(funnelBars(empty.funnel)[0]).toEqual({ label: 'Made', count: 0, percent: 0, share: '—' });
  });

  it('counts done cards by send-backs against the most common', () => {
    expect(sendBackBars([4, 2, 0, 1]).map((b) => [b.label, b.count, b.percent])).toEqual([
      ['No send-back', 4, 100],
      ['1 send-back', 2, 50],
      ['2 send-backs', 0, 0],
      ['3 or more', 1, 25],
    ]);
    expect(sendBackBars([0, 0, 0, 0]).every((b) => b.percent === 0)).toBe(true);
  });

  it('says what rework cost and its share of spend', () => {
    expect(reworkLine(project('a', { spendUsd: 10, reworkUsd: 2.5 }))).toBe(
      'Rework (runs again after a send-back, and failed runs) cost $2.50, 25% of spend.',
    );
    expect(reworkLine(empty)).toBe('No rework: no session ran again after a send-back or ended in a failed run.');
  });
});

describe('spendChart', () => {
  it('stacks each step by agent against the tallest step, an agent keeping its colour', () => {
    const chart = spendChart([
      { from: '2026-11-23T12:00:00.000Z', spend: [{ agent: 'reviewer', usd: 1 }] },
      {
        from: '2026-11-24T12:00:00.000Z',
        spend: [
          { agent: 'builder', usd: 3 },
          { agent: 'reviewer', usd: 1 },
        ],
      },
      { from: '2026-11-25T12:00:00.000Z', spend: [] },
    ]);
    expect(chart.agents.map((a) => a.agent)).toEqual(['builder', 'reviewer']);
    const reviewer = chart.agents[1]?.color;
    expect(chart.columns.map((c) => [c.label, c.total])).toEqual([
      ['23 Nov', 1],
      ['24 Nov', 4],
      ['25 Nov', 0],
    ]);
    expect(chart.columns[1]?.segments.map((s) => s.percent)).toEqual([75, 25]);
    expect(chart.columns[0]?.segments[0]?.color).toBe(reviewer);
    expect(chart.agents[0]?.color).not.toBe(reviewer);
  });

  it('draws nothing for a period without spend', () => {
    expect(spendChart([{ from: '2026-11-23T12:00:00.000Z', spend: [{ agent: 'builder', usd: 0 }] }]).columns).toEqual([
      { label: '23 Nov', total: 0, segments: [{ agent: 'builder', usd: 0, percent: 0, color: 'hsl(0 60% 45%)' }] },
    ]);
  });
});

describe('agentRow', () => {
  it('reads one agent, with dashes for medians it has none of', () => {
    expect(
      agentRow({
        agent: 'builder',
        sessions: 3,
        spendUsd: 2,
        failed: 1,
        medianSessionMs: 6 * 60_000,
        medianTurns: 12.5,
      }),
    ).toEqual({ agent: 'builder', sessions: '3', spend: '$2.00', failed: '1', session: '6 min', turns: '13' });
    expect(agentRow({ agent: 'checker', sessions: 0, spendUsd: 0, failed: 1 })).toMatchObject({
      session: '—',
      turns: '—',
    });
  });
});
