'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';
import { OUTCOME_LABEL, formatRunTime, outcome, span, timeline, type Source } from '../../lib/schedules';
import { Axis, Track } from './schedules-timeline';

const KIND_LABEL: Record<Source['kind'], string> = { schedule: 'Schedule', webhook: 'Webhook', issues: 'Issues' };

/** The picked source: when it runs, what stops it, what it makes, its timeline, next runs and the cards it made. */
export function SourceDetail({ source, now }: { readonly source: Source; readonly now: Date }): ReactElement {
  const line = timeline(now);
  return (
    <>
      <span className="chip">{KIND_LABEL[source.kind]}</span>
      <h2 className="schedules-title">{source.name}</h2>
      <p className="schedules-when">{source.when}</p>
      {source.cron !== undefined && source.cron !== source.when && <code className="dim">{source.cron}</code>}
      {source.problems.map((p) => (
        <p key={p.text} className="schedules-problem">
          {p.url ? <a href={p.url}>{p.text}</a> : p.text}
        </p>
      ))}
      {source.makes && <p>Makes {source.makes}</p>}
      {source.detail && <pre className="schedules-pre">{source.detail}</pre>}
      {(source.cards.length > 0 || source.nextRuns.length > 0) && (
        <div className="schedules-week schedules-week-one">
          <Axis line={line} now={now} />
          <Track source={source} line={line} now={now} />
        </div>
      )}
      {source.nextRuns.length > 0 && (
        <>
          <h3>Next runs</h3>
          <ul className="schedules-next">
            {source.nextRuns.slice(0, 5).map((n) => (
              <li key={n}>
                {formatRunTime(n)} <small className="dim">in {span(Date.parse(n) - now.getTime())}</small>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Cards it made</h3>
      <MadeList source={source} now={now} />
    </>
  );
}

/** Every card the source made, newest first, with how it went and how long ago. */
function MadeList({ source, now }: { readonly source: Source; readonly now: Date }): ReactElement {
  const { cards } = source;
  return cards.length === 0 ? (
    <p className="dim">It has not made a card yet.</p>
  ) : (
    <ul className="schedules-made">
      {cards.map((c) => (
        <li key={c.cardId}>
          <i className={`schedules-dot ${outcome(c)}`} />
          <Link href={`/cards/${c.cardId}`}>{c.title}</Link>
          <span className={`schedules-outcome ${outcome(c)}`}>{OUTCOME_LABEL[outcome(c)]}</span>
          <small className="dim">{c.at ? `${span(now.getTime() - Date.parse(c.at))} ago` : ''}</small>
        </li>
      ))}
    </ul>
  );
}
