'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { ProjectStatsView, StatsDays, StatsView } from '@agent-board/events';
import {
  SPEND_COLUMN,
  STATS_COLUMNS,
  STATS_PERIODS,
  agentRow,
  barPercent,
  funnelBars,
  pickedStats,
  reworkLine,
  sendBackBars,
  sortProjects,
  spendChart,
  usd,
  type CountBar,
  type StatsColumn,
} from '../../lib/stats';
import { ANY_PROJECT, projectTags, type ProjectTag } from '../../lib/projects';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { usePolling, useServerError } from '../use-polling';
import './stats.css';

/**
 * The Stats page: a table comparing the projects over the period, then how cards flowed and where the money went in
 * the project picked, or in all of them. Picking a row picks the project in the sidebar, for every page.
 */
export function StatsPage(): ReactElement {
  const [days, setDays] = useState<StatsDays>(30);
  const [sortBy, setSortBy] = useState<StatsColumn>(SPEND_COLUMN);
  const shell = useShell();
  const picked = shell.project === ANY_PROJECT ? undefined : shell.project;
  const view = useStats(days);
  const period = STATS_PERIODS.find((p) => p.days === days)?.label ?? '';
  return (
    <main className="ui stats-page">
      <header className="stats-head">
        <h1>Stats</h1>
        <div className="stats-periods" role="group" aria-label="Period">
          {STATS_PERIODS.map((p) => (
            <button
              key={p.days}
              type="button"
              aria-pressed={p.days === days}
              onClick={() => {
                setDays(p.days);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <span className="dim">Last {period}</span>
      </header>
      {view.error !== undefined && <p className="error">{view.error}</p>}
      {view.stats && (
        <div className="stats-body">
          <CompareTable
            view={view.stats}
            tags={projectTags(shell.projects)}
            sortBy={sortBy}
            onSort={setSortBy}
            picked={picked}
            onPick={(projectId) => {
              shell.setProject(projectId ?? ANY_PROJECT);
            }}
          />
          <FlowAndSpend stats={pickedStats(view.stats, picked)} period={period} />
        </div>
      )}
    </main>
  );
}

/** The period's stats, read again every two seconds and whenever the period changes. */
function useStats(days: StatsDays): { stats: StatsView | undefined; error: string | undefined } {
  const [stats, setStats] = useState<StatsView>();
  const { error, fail } = useServerError();
  const load = useCallback(() => {
    serverApi.stats(days).then(setStats, fail);
  }, [days, fail]);
  usePolling(load);
  return { stats: stats?.days === days ? stats : undefined, error };
}

interface CompareProps {
  readonly view: StatsView;
  /** Each project's name and colour, for its dot and bars. */
  readonly tags: ReadonlyMap<string, ProjectTag>;
  readonly sortBy: StatsColumn;
  readonly onSort: (column: StatsColumn) => void;
  readonly picked: string | undefined;
  readonly onPick: (projectId: string | undefined) => void;
}

/** A row per project and a column per number, each with a bar; all projects together on top. */
function CompareTable({ view, tags, sortBy, onSort, picked, onPick }: CompareProps): ReactElement {
  const rows = sortProjects(view.projects, sortBy);
  const shown = pickedStats(view, picked);
  return (
    <section className="stats-panel">
      <table className="stats-compare">
        <thead>
          <tr>
            <th>Project</th>
            {STATS_COLUMNS.map((c) => (
              <th key={c.key} className="num" title={c.hint} aria-sort={c.key === sortBy.key ? 'descending' : 'none'}>
                <button
                  type="button"
                  className="stats-sort"
                  onClick={() => {
                    onSort(c);
                  }}
                >
                  {c.label}
                  {c.key === sortBy.key ? ' ▾' : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <CompareRow row={view.all} rows={[]} picked={shown === view.all} onPick={onPick} />
          {rows.map((row) => (
            <CompareRow
              key={row.projectId}
              row={row}
              rows={rows}
              color={tags.get(row.projectId ?? '')?.color}
              picked={shown === row}
              onPick={onPick}
            />
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface RowProps {
  readonly row: ProjectStatsView;
  /** The rows its bars are measured against; none for all projects together, which has no bars. */
  readonly rows: readonly ProjectStatsView[];
  /** The project's colour, for its dot and bars; none for all projects together. */
  readonly color?: string | undefined;
  readonly picked: boolean;
  readonly onPick: (projectId: string | undefined) => void;
}

function CompareRow({ row, rows, color, picked, onPick }: RowProps): ReactElement {
  return (
    <tr className={picked ? 'picked' : undefined} aria-selected={picked}>
      <td>
        <button
          type="button"
          className="stats-pick"
          onClick={() => {
            onPick(row.projectId);
          }}
        >
          {color !== undefined && <i className="project-dot" style={{ background: color }} aria-hidden />} {row.name}
        </button>
      </td>
      {STATS_COLUMNS.map((c) => (
        <td key={c.key} className="num">
          {c.text(row)}
          {rows.length > 0 && (
            <span className="stats-bar" style={{ width: `${String(barPercent(row, c, rows))}%`, background: color }} />
          )}
        </td>
      ))}
    </tr>
  );
}

/** How the picked project's cards flowed, what rework cost, and where its money went, by agent. */
function FlowAndSpend({ stats, period }: { readonly stats: ProjectStatsView; readonly period: string }): ReactElement {
  return (
    <>
      <h2>
        {stats.name} · last {period}
      </h2>
      <div className="stats-grid">
        <section className="stats-panel">
          <h3>How far cards made in the period got</h3>
          <Bars bars={funnelBars(stats.funnel).map((b) => ({ ...b, note: b.share }))} />
        </section>
        <section className="stats-panel">
          <h3>Send-backs per done card</h3>
          <Bars bars={sendBackBars(stats.sendBacks)} warnAfterFirst />
          <p className="dim">{reworkLine(stats)}</p>
        </section>
      </div>
      <SpendChart stats={stats} />
      <div className="stats-grid">
        <AgentTable stats={stats} />
        <section className="stats-panel">
          <h3>Most expensive done cards</h3>
          {stats.priciest.length === 0 ? (
            <p className="dim">No card reached Done in this period.</p>
          ) : (
            <ol className="stats-priciest">
              {stats.priciest.map((card) => (
                <li key={card.cardId}>
                  <Link href={`/cards/${card.cardId}`}>{card.title}</Link>
                  <span className="num">{usd(card.costUsd)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}

interface BarsProps {
  readonly bars: readonly (CountBar & { note?: string })[];
  /** Colour every bar after the first as a warning, as for send-backs. */
  readonly warnAfterFirst?: boolean;
}

function Bars({ bars, warnAfterFirst = false }: BarsProps): ReactElement {
  return (
    <div className="stats-bars">
      {bars.map((bar, i) => (
        <div key={bar.label} className="stats-bars-row">
          <span>{bar.label}</span>
          <span className="stats-bars-track">
            <span
              className={warnAfterFirst && i > 0 ? 'stats-bars-fill warn' : 'stats-bars-fill'}
              style={{ width: `${String(bar.percent)}%` }}
            />
          </span>
          <span className="num">{bar.count}</span>
          <span className="num dim">{bar.note ?? ''}</span>
        </div>
      ))}
    </div>
  );
}

/** Spend by agent over the period: a stacked bar per step, with a legend. */
function SpendChart({ stats }: { readonly stats: ProjectStatsView }): ReactElement {
  const chart = spendChart(stats.spendOverTime);
  return (
    <section className="stats-panel">
      <h3>Spend by agent over time · {usd(stats.spendUsd)} in all</h3>
      <div className="stats-chart">
        {chart.columns.map((column) => (
          <div key={column.label} className="stats-chart-step" title={`${column.label}: ${usd(column.total)}`}>
            <div className="stats-chart-stack">
              {column.segments.map((s) => (
                <span
                  key={s.agent}
                  title={`${s.agent} · ${column.label}: ${usd(s.usd)}`}
                  style={{ height: `${String(s.percent)}%`, background: s.color }}
                />
              ))}
            </div>
            <span className="stats-chart-label">{column.label}</span>
          </div>
        ))}
      </div>
      {chart.agents.length === 0 ? (
        <p className="dim">No session ran in this period.</p>
      ) : (
        <div className="stats-legend">
          {chart.agents.map((a) => (
            <span key={a.agent}>
              <i style={{ background: a.color }} />
              {a.agent}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function AgentTable({ stats }: { readonly stats: ProjectStatsView }): ReactElement {
  return (
    <section className="stats-panel">
      <h3>By agent</h3>
      {stats.agents.length === 0 ? (
        <p className="dim">No agent ran in this period.</p>
      ) : (
        <table className="stats-agents">
          <thead>
            <tr>
              <th>Agent</th>
              <th className="num">Sessions</th>
              <th className="num">Spend</th>
              <th className="num">Failed runs</th>
              <th className="num">Median session</th>
              <th className="num">Median turns</th>
            </tr>
          </thead>
          <tbody>
            {stats.agents.map(agentRow).map((row) => (
              <tr key={row.agent}>
                <td>
                  <Link href={`/agents#${row.agent}`}>{row.agent}</Link>
                </td>
                <td className="num">{row.sessions}</td>
                <td className="num">{row.spend}</td>
                <td className="num">{row.failed}</td>
                <td className="num">{row.session}</td>
                <td className="num">{row.turns}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
