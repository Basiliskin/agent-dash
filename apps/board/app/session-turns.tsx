'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { SessionLineView } from '@agent-board/events';
import {
  clockTime,
  plural,
  sessionTotals,
  sessionTurns,
  toolUseTime,
  turnMeta,
  type ToolUse,
  type Turn,
} from '../lib/session-turns';

/** The current time, once a second, so a waiting tool use counts up. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return now;
}

function ToolUseRow({ use, now }: { readonly use: ToolUse; readonly now: number }): ReactElement {
  return (
    <li className={use.isError ? 'error' : undefined}>
      <details>
        <summary>
          {use.waiting ? <span className="pulse" /> : <span className="tick">{use.isError ? '✕' : '✓'}</span>}
          <span className="tool-label">{use.label}</span>
          <span className="tool-summary">{use.summary}</span>
          <span className="dim tool-time">{toolUseTime(use, now)}</span>
        </summary>
        <pre>{use.call}</pre>
        {use.output !== undefined && <pre className="tool-output">{use.output}</pre>}
      </details>
    </li>
  );
}

function ToolUses({ turn, now }: { readonly turn: Turn; readonly now: number }): ReactElement | null {
  if (turn.toolUses.length === 0) return null;
  return (
    <ol className="tool-uses">
      {turn.toolUses.map((use) => (
        <ToolUseRow key={use.id} use={use} now={now} />
      ))}
    </ol>
  );
}

function Meta({ turn }: { readonly turn: Turn }): ReactElement {
  return (
    <span className={`turn-meta ${turn.errors > 0 ? 'has-errors' : ''}`}>
      {clockTime(turn.start)} · {turnMeta(turn)}
    </span>
  );
}

/** The newest turn, open and pinned above the rest while the pane scrolls. */
function LatestTurn({
  turn,
  running,
  now,
}: {
  readonly turn: Turn;
  readonly running: boolean;
  readonly now: number;
}): ReactElement {
  return (
    <div className="turn latest">
      <div className="turn-head">
        {running && <span className="pulse" />}
        <b>{running ? 'This turn' : 'Last turn'}</b>
        <Meta turn={turn} />
      </div>
      {turn.said && <p className="said">{turn.said.text}</p>}
      <ToolUses turn={turn} now={now} />
    </div>
  );
}

function EarlierTurn({ turn, now }: { readonly turn: Turn; readonly now: number }): ReactElement {
  const { said } = turn;
  return (
    <details className="turn">
      <summary>
        <span className="said-line">{said ? said.firstLine : <i className="dim">Before the agent spoke</i>}</span>
        <Meta turn={turn} />
      </summary>
      {said && said.text !== said.firstLine && <p className="said">{said.text}</p>}
      <ToolUses turn={turn} now={now} />
    </details>
  );
}

/**
 * A task's session as turns, newest first: what the agent said and the tools it ran after. The newest turn stays
 * open at the top; earlier ones fold to a line and each tool use opens on its own.
 */
export function SessionTurns({
  lines,
  running,
}: {
  readonly lines: readonly SessionLineView[];
  readonly running: boolean;
}): ReactElement {
  const now = useNow();
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [search, setSearch] = useState('');
  const totals = sessionTotals(lines);
  const [latest, ...earlier] = sessionTurns(lines, { errorsOnly, search });
  return (
    <section className="session-turns">
      <div className="session-filters">
        <button
          type="button"
          aria-pressed={errorsOnly}
          onClick={() => {
            setErrorsOnly(!errorsOnly);
          }}
        >
          Only errors <span>{totals.errors}</span>
        </button>
        <span className="dim">
          {plural(totals.turns, 'turn')} · {plural(totals.tools, 'tool')}
        </span>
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
      {latest ? (
        <LatestTurn turn={latest} running={running} now={now} />
      ) : (
        <p className="dim">Nothing here{lines.length === 0 ? ' yet' : ''}.</p>
      )}
      {earlier.map((turn) => (
        <EarlierTurn key={turn.id} turn={turn} now={now} />
      ))}
    </section>
  );
}
