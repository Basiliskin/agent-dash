'use client';

import { useState, type ReactElement } from 'react';
import type { SessionLineView } from '@agent-board/events';
import { SESSION_FILTERS, filterSession, sessionCounts, type SessionFilter } from '../lib/card-page';
import { SessionLine } from './session-line';

/** A task's session, live: what the agent said by default, or its tools, its errors, or every line; searchable. */
export function CardSession({
  lines,
  start = 'messages',
}: {
  lines: readonly SessionLineView[];
  /** The filter it opens on. */
  start?: SessionFilter;
}): ReactElement {
  const [filter, setFilter] = useState<SessionFilter>(start);
  const [search, setSearch] = useState('');
  const counts = sessionCounts(lines);
  const shown = filterSession(lines, filter, search);
  return (
    <section>
      <div className="session-filters">
        {SESSION_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={f.key === filter}
            onClick={() => {
              setFilter(f.key);
            }}
          >
            {f.label} <span>{counts[f.key]}</span>
          </button>
        ))}
        <input
          type="search"
          aria-label="Search the session"
          placeholder="Search the session…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
      </div>
      {shown.length === 0 ? (
        <p className="dim">Nothing here{lines.length === 0 ? ' yet' : ''}.</p>
      ) : (
        <ol className="session">
          {shown.map((line) => (
            <SessionLine key={line.id} line={line} />
          ))}
        </ol>
      )}
    </section>
  );
}
