'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { Briefing, BriefingSummaryView, RoutineView } from '@agent-board/events';
import { briefingFacts, hasUnread, listedBriefings, monthSpend, routineTimes } from '../../lib/routines';
import { formatRunTime } from '../../lib/schedules';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { scrollToOnPhone } from '../use-phone';
import { useServerAction, type ServerAction } from '../use-server-action';
import { BriefingChips, BriefingPane } from './briefing-pane';
import './routines.css';

/**
 * Every routine with when it fires, Run now and its briefings, newest first, beside the briefing the user opened.
 * Opening one marks it Read. The routines come from the shell, which polls them for the sidebar's badge too.
 */
export function RoutinesPage(): ReactElement {
  const { routines, reload, error: readError } = useShell();
  const [opened, setOpened] = useState<Briefing>();
  const action = useServerAction(() => {
    void reload();
  });
  const error = action.error ?? readError;
  const open = (id: string) => {
    action.act(async () => {
      setOpened(await serverApi.openBriefing(id));
    });
  };
  return (
    <main className="ui routines-page">
      <header className="routines-head">
        <h1>Routines</h1>
        <small className="dim">Briefings on your work outside the board. They only read and suggest</small>
        <button
          type="button"
          disabled={action.busy || !hasUnread(routines ?? [])}
          onClick={() => {
            action.act(() => serverApi.readAllBriefings());
          }}
        >
          Mark all read
        </button>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {routines?.length === 0 && <NoRoutines />}
      {routines && routines.length > 0 && (
        <div className="routines-split">
          <div className="routines-list">
            {routines.map((routine) => (
              <Routine key={routine.name} routine={routine} opened={opened?.id} action={action} onOpen={open} />
            ))}
          </div>
          <Opened briefing={opened} />
        </div>
      )}
    </main>
  );
}

/**
 * The open briefing. Its key starts each one afresh, so nothing of the last one stays on screen. A phone scrolls to it
 * once it is drawn: before that the pane is too short to reach the top. Each opening fetches the briefing anew, so
 * opening the same one again scrolls again.
 */
function Opened({ briefing }: { readonly briefing: Briefing | undefined }): ReactElement {
  useEffect(() => {
    if (briefing) scrollToOnPhone('.routines-pane');
  }, [briefing]);
  return (
    <section className="routines-pane" aria-label="Briefing" aria-live="polite">
      {briefing ? (
        <BriefingPane key={briefing.id} briefing={briefing} />
      ) : (
        <p className="dim">Open a briefing to read it here.</p>
      )}
    </section>
  );
}

function NoRoutines(): ReactElement {
  return (
    <p className="routines-none">
      No routines yet. A routine is a file in <code>routines/</code> that you write by hand;{' '}
      <a href="/help#routines">the Routines article</a> has an example to copy.
    </p>
  );
}

interface RoutineProps {
  readonly routine: RoutineView;
  /** The id of the briefing that is open. */
  readonly opened: string | undefined;
  readonly action: ServerAction;
  readonly onOpen: (id: string) => void;
}

/** One routine: its title, when it fires, Run now, any problem with its file, and its briefings. */
function Routine({ routine, opened, action, onOpen }: RoutineProps): ReactElement {
  const [all, setAll] = useState(false);
  const { name, problem, settings, makingSince } = routine;
  const { shown, more } = listedBriefings(routine.briefings, all);
  return (
    <section className="routine">
      <div className="routine-top">
        <h2>{settings?.title ?? name}</h2>
        <button
          type="button"
          disabled={action.busy || settings === undefined || makingSince !== undefined}
          onClick={() => {
            action.act(() => serverApi.runRoutine(name));
          }}
        >
          Run now
        </button>
      </div>
      <Times routine={routine} />
      <p className="dim">{monthSpend(routine)}</p>
      {problem !== undefined && <p className="routine-problem">{problem}</p>}
      {makingSince !== undefined && (
        <p className="routine-making" role="status">
          Making a briefing, since {formatRunTime(makingSince)}
        </p>
      )}
      {shown.length === 0 && <p className="dim">No briefings yet</p>}
      <ul>
        {shown.map((b) => (
          <li key={b.id}>
            <Row briefing={b} on={b.id === opened} busy={action.busy} onOpen={onOpen} />
          </li>
        ))}
      </ul>
      {more > 0 && (
        <button
          type="button"
          className="link"
          onClick={() => {
            setAll(true);
          }}
        >
          Show {more} older
        </button>
      )}
    </section>
  );
}

function Times({ routine }: { readonly routine: RoutineView }): ReactElement | null {
  const times = routineTimes(routine);
  if (times === undefined) return null;
  return (
    <p className="routine-when" title={routine.settings?.cron}>
      {times.when}
      {times.next !== undefined && <span className="dim"> · next {times.next}</span>}
    </p>
  );
}

interface RowProps {
  readonly briefing: BriefingSummaryView;
  readonly on: boolean;
  readonly busy: boolean;
  readonly onOpen: (id: string) => void;
}

/** A briefing in a routine's list: its summary, bold with a dot while Unread, and what stands out about it. */
function Row({ briefing, on, busy, onOpen }: RowProps): ReactElement {
  const unread = briefing.readAt === undefined;
  return (
    <button
      type="button"
      className={`routine-briefing${unread ? ' unread' : ''}${on ? ' on' : ''}`}
      aria-current={on ? 'true' : undefined}
      disabled={busy}
      onClick={() => {
        onOpen(briefing.id);
      }}
    >
      <span className="routine-summary">
        {unread && <i role="img" aria-label="Unread" title="Unread" />}
        {briefing.summary}
      </span>
      <small className="dim">
        {briefingFacts(briefing)} <BriefingChips status={briefing.status} needsYou={briefing.needsYou} />
      </small>
    </button>
  );
}
