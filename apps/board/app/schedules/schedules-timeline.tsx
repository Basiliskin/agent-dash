'use client';

import type { ReactElement } from 'react';
import type { MadeCardView } from '@agent-board/events';
import {
  OUTCOME_LABEL,
  formatRunTime,
  outcome,
  place,
  span,
  timeline,
  type Source,
  type Timeline,
} from '../../lib/schedules';

const at = (percent: number) => ({ left: `${String(percent)}%` });

/** The cards a source made, oldest to newest, a dot each coloured by how it went. */
export function Dots({
  cards,
  max = 10,
}: {
  readonly cards: readonly MadeCardView[];
  readonly max?: number;
}): ReactElement {
  if (cards.length === 0) return <small className="dim">no cards yet</small>;
  return (
    <span className="schedules-dots">
      {cards
        .slice(0, max)
        .reverse()
        .map((c) => (
          <i key={c.cardId} className={outcome(c)} title={`${c.title} · ${OUTCOME_LABEL[outcome(c)]}`} />
        ))}
    </span>
  );
}

/** The day labels over a timeline, with a line at now. */
export function Axis({ line, now }: { readonly line: Timeline; readonly now: Date }): ReactElement {
  return (
    <div className="schedules-axis">
      {line.days.map((d) => (
        <span key={d.label} style={at(d.percent)}>
          {d.label}
        </span>
      ))}
      <NowLine line={line} now={now} />
    </div>
  );
}

function NowLine({ line, now }: { readonly line: Timeline; readonly now: Date }): ReactElement {
  return <i className="schedules-now" style={at(place(now.toISOString(), line) ?? 0)} />;
}

/** One source on the timeline: the cards it made as coloured dots, the runs to come as rings. */
export function Track({
  source,
  line,
  now,
}: {
  readonly source: Source;
  readonly line: Timeline;
  readonly now: Date;
}): ReactElement {
  return (
    <div className="schedules-track">
      <NowLine line={line} now={now} />
      {source.cards.map((c) => {
        const percent = place(c.at, line);
        return percent === undefined ? null : (
          <i
            key={c.cardId}
            className={`schedules-run ${outcome(c)}`}
            style={at(percent)}
            title={`${c.title} · ${OUTCOME_LABEL[outcome(c)]} · ${formatRunTime(c.at)}`}
          />
        );
      })}
      {source.nextRuns.map((n) => {
        const percent = place(n, line);
        return percent === undefined ? null : (
          <i key={n} className="schedules-run next" style={at(percent)} title={`Next: ${formatRunTime(n)}`} />
        );
      })}
    </div>
  );
}

interface AllProps {
  readonly sources: readonly Source[];
  readonly picked: string | undefined;
  readonly now: Date;
  readonly onPick: (key: string) => void;
}

/** Every schedule on one timeline, a row each; a click on a row picks it. */
export function AllSchedules({ sources, picked, now, onPick }: AllProps): ReactElement | null {
  const schedules = sources.filter((s) => s.kind === 'schedule');
  if (schedules.length === 0) return null;
  const line = timeline(now);
  return (
    <section className="schedules-week">
      <Axis line={line} now={now} />
      {schedules.map((s) => {
        const [next] = s.nextRuns;
        return (
          <button
            key={s.key}
            type="button"
            className={`schedules-row${s.key === picked ? ' on' : ''}${s.problems.length > 0 ? ' bad' : ''}`}
            onClick={() => {
              onPick(s.key);
            }}
          >
            <span className="schedules-row-name">
              <b>{s.name}</b>
              <small className="dim">{s.when}</small>
            </span>
            <Track source={s} line={line} now={now} />
            <small className="schedules-row-next">
              {next === undefined ? 'never' : `in ${span(Date.parse(next) - now.getTime())}`}
            </small>
          </button>
        );
      })}
    </section>
  );
}
