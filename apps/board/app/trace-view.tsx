'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { TraceEntryView } from '@agent-board/events';
import { sessionStats, totalCost, traceTime } from '../lib/trace';
import { serverApi } from './server-api';

/** How the chain got where it is: every event and session result, reloaded whenever the card changes. */
export function TraceView({ id, version }: { id: string; version: string }): ReactElement {
  const [trace, setTrace] = useState<TraceEntryView[]>([]);
  const [error, setError] = useState<string>();

  useEffect(() => {
    serverApi.trace(id).then(setTrace, (e: unknown) => {
      setError(String(e));
    });
  }, [id, version]);

  const cost = totalCost(trace);
  return (
    <section className="trace">
      <h2>Trace{cost === undefined ? '' : ` · $${cost.toFixed(2)}`}</h2>
      {error && <p className="error">{error}</p>}
      <ol>
        {trace.map((entry, i) => (
          <li key={`${entry.at}-${String(i)}`} className={entry.type === 'session.result' ? 'quiet' : ''}>
            <time dateTime={entry.at}>{traceTime(entry)}</time>
            <span className="label">{entry.agent ?? ''}</span>
            <span className="text">{entry.text}</span>
            {sessionStats(entry) && <span className="stats">{sessionStats(entry)}</span>}
          </li>
        ))}
      </ol>
    </section>
  );
}
