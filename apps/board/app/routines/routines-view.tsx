'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { Briefing, BriefingSummaryView, RoutineView } from '@agent-board/events';
import { briefingFacts, hasUnread, listedBriefings, monthSpend, routineTimes } from '../../lib/routines';
import { routineForm, type RoutineForm } from '../../lib/routine-form';
import { formatRunTime } from '../../lib/schedules';
import { ConfirmButton } from '../confirm-button';
import { serverApi } from '../server-api';
import { useShell } from '../shell-data';
import { scrollToOnPhone } from '../use-phone';
import { useServerAction, type ServerAction } from '../use-server-action';
import { BriefingChips, BriefingPane } from './briefing-pane';
import { ChangeRoutine } from './routine-form';
import { RoutineWriter } from './routine-writer';
import './routines.css';

/** What stands beside the routines: the open briefing, New routine, or the form of the routine being changed. */
type Pane = 'briefing' | 'new' | RoutineForm;

interface Panes {
  readonly pane: Pane;
  /** New routine was opened and not saved or discarded: it is kept while another pane shows. */
  readonly writing: boolean;
  readonly show: (pane: Pane) => void;
  readonly closeWriter: () => void;
}

function usePanes(): Panes {
  const [pane, setPane] = useState<Pane>('briefing');
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    if (pane !== 'briefing') scrollToOnPhone('.routines-pane:not([hidden])');
  }, [pane]);
  const show = (next: Pane) => {
    if (next === 'new') setWriting(true);
    setPane(next);
  };
  const closeWriter = () => {
    setWriting(false);
    setPane('briefing');
  };
  return { pane, writing, show, closeWriter };
}

/**
 * Every routine with when it fires, Run now and its briefings, newest first, beside the briefing the user opened, New
 * routine or a routine's form. Opening a briefing marks it Read. The routines come from the shell, which polls them for
 * the sidebar's badge too.
 */
export function RoutinesPage(): ReactElement {
  const { routines, reload, error: readError } = useShell();
  const [opened, setOpened] = useState<Briefing>();
  const panes = usePanes();
  const refresh = () => {
    void reload();
  };
  const action = useServerAction(refresh);
  const error = action.error ?? readError;
  const open = (id: string) => {
    action.act(async () => {
      setOpened(await serverApi.openBriefing(id));
      panes.show('briefing');
    });
  };
  const listed = routines !== undefined && (routines.length > 0 || panes.writing);
  return (
    <main className="ui routines-page">
      <Head unread={hasUnread(routines ?? [])} action={action} panes={panes} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {routines && !listed && <NoRoutines />}
      {listed && (
        <div className="routines-split">
          <div className="routines-list">
            {routines.map((routine) => (
              <Routine
                key={routine.name}
                routine={routine}
                opened={opened?.id}
                action={action}
                onOpen={open}
                onChange={panes.show}
              />
            ))}
          </div>
          {panes.pane === 'briefing' && <Opened briefing={opened} />}
          <EditPanes panes={panes} onSaved={refresh} />
        </div>
      )}
    </main>
  );
}

interface HeadProps {
  readonly unread: boolean;
  readonly action: ServerAction;
  readonly panes: Panes;
}

function Head({ unread, action, panes }: HeadProps): ReactElement {
  return (
    <header className="routines-head">
      <h1>Routines</h1>
      <small className="dim">Briefings on your work outside the board. They only read and suggest</small>
      <button
        type="button"
        disabled={action.busy || !unread}
        onClick={() => {
          action.act(() => serverApi.readAllBriefings());
        }}
      >
        Mark all read
      </button>
      <button
        type="button"
        className="primary"
        disabled={panes.pane === 'new'}
        onClick={() => {
          panes.show('new');
        }}
      >
        {panes.writing && panes.pane !== 'new' ? 'Back to new routine' : 'New routine'}
      </button>
    </header>
  );
}

/** The form of the routine being changed, and New routine, which stays hidden while another pane shows. */
function EditPanes({ panes, onSaved }: { readonly panes: Panes; readonly onSaved: () => void }): ReactElement {
  const { pane, writing, show, closeWriter } = panes;
  const closeForm = () => {
    show('briefing');
  };
  return (
    <>
      {typeof pane === 'object' && (
        <section className="routines-pane" aria-label={`Change ${pane.name}`}>
          <ChangeRoutine
            key={pane.name}
            start={pane}
            onSaved={() => {
              closeForm();
              onSaved();
            }}
            onClose={closeForm}
          />
        </section>
      )}
      {writing && (
        <section className="routines-pane" aria-label="New routine" hidden={pane !== 'new'}>
          <RoutineWriter
            onSaved={() => {
              closeWriter();
              onSaved();
            }}
            onClose={closeWriter}
          />
        </section>
      )}
    </>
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
      No routines yet. Click New routine and say what to watch; <a href="/help#routines">the Routines article</a> says
      what one can do.
    </p>
  );
}

interface RoutineProps {
  readonly routine: RoutineView;
  /** The id of the briefing that is open. */
  readonly opened: string | undefined;
  readonly action: ServerAction;
  readonly onOpen: (id: string) => void;
  readonly onChange: (form: RoutineForm) => void;
}

/** One routine: its title, when it fires, Run now, Change and Delete, any problem with its file, and its briefings. */
function Routine({ routine, opened, action, onOpen, onChange }: RoutineProps): ReactElement {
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
      {!routine.gone && <FileActions routine={routine} action={action} onChange={onChange} />}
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

/** Change and Delete for the routine's file; one that cannot be read can only be deleted here. */
function FileActions(props: Pick<RoutineProps, 'routine' | 'action' | 'onChange'>): ReactElement {
  const { routine, action, onChange } = props;
  const form = routineForm(routine);
  return (
    <div className="routine-file">
      {form && (
        <button
          type="button"
          disabled={action.busy}
          onClick={() => {
            onChange(form);
          }}
        >
          Change
        </button>
      )}
      <ConfirmButton
        label="Delete"
        ask={`Delete routines/${routine.name}.json? Its briefings stay.`}
        busy={action.busy}
        onYes={() => {
          action.act(() => serverApi.deleteRoutine(routine.name), { toast: `Deleted ${routine.name}` });
        }}
      />
    </div>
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
