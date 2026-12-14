'use client';

import { useCallback, useState, type ReactElement } from 'react';
import { pickedProjectTag, projectTagsByName, type ProjectTag } from '../../lib/projects';
import { KINDS, keepsSource, pickedSource, sources, span, type Kind, type Source } from '../../lib/schedules';
import { newTriggerForm, type TriggerForm } from '../../lib/trigger-form';
import { useHashPick } from '../use-hash-pick';
import { WEBHOOK_SERVER_URL, serverApi } from '../server-api';
import { ProjectPill } from '../project-pill';
import { useShell } from '../shell-data';
import { scrollToOnPhone } from '../use-phone';
import { usePolling, useServerError } from '../use-polling';
import { SourceDetail } from './source-detail';
import { SourceActions } from './source-actions';
import { TriggerFormPane } from './trigger-form';
import { AllSchedules, Dots } from './schedules-timeline';
import './schedules.css';

/**
 * What makes cards without the user: every schedule on a timeline across the top, then the schedules, webhooks and
 * GitHub issues listed with those in trouble first, and the picked one in detail, where the user changes it. Schedules
 * and webhooks are files in the board's repo, which the server writes for the page. Only the sources of the project
 * picked in the sidebar show.
 */
export function SchedulesPage(): ReactElement {
  const { all, tags, error, refresh } = useShownSources();
  const { picked, show, editing, setEditing } = usePickedSource();
  const source = all && pickedSource(all, picked);
  const trouble = all?.filter((s) => s.problems.length > 0).length ?? 0;
  const now = new Date();
  return (
    <main className="ui schedules-page">
      <header className="schedules-head">
        <h1>Schedules</h1>
        <small className="dim">What makes cards without you: schedules, webhooks and GitHub issues</small>
        {trouble > 0 && <span className="chip tone-bad">{trouble} need a look</span>}
      </header>
      {error && <p className="error">{error}</p>}
      {all && <AllSchedules sources={all} picked={source?.key} now={now} onPick={show} />}
      {all && (
        <div className="schedules-split">
          <Rail
            all={all}
            tags={tags}
            picked={editing ? undefined : source}
            now={now}
            onPick={(key) => {
              setEditing(undefined);
              show(key);
            }}
            onNew={(kind) => {
              setEditing({ form: newTriggerForm(kind), created: true });
              scrollToOnPhone('.schedules-pane');
            }}
          />
          <Pane
            source={source}
            editing={editing}
            now={now}
            onEdit={setEditing}
            onDone={(kind, name) => {
              if (name !== undefined) show(`${kind}:${name}`);
              setEditing(undefined);
              refresh();
            }}
            onChanged={refresh}
          />
        </div>
      )}
    </main>
  );
}

/**
 * The picked source and the form open on it, if any; a jump to `#schedule:<name>` picks that one. `show` picks one
 * and, on a phone, where the list stands above it, scrolls down to it.
 */
function usePickedSource() {
  const [picked, setPicked] = useState<string>();
  const [editing, setEditing] = useState<Editing>();
  const pickFromHash = useCallback((key: string) => {
    setEditing(undefined);
    setPicked(key);
  }, []);
  useHashPick(pickFromHash);
  const show = (key: string) => {
    setPicked(key);
    scrollToOnPhone('.schedules-pane');
  };
  return { picked, show, editing, setEditing };
}

/** The sources of the project picked in the sidebar, with each project's name and colour by its name. */
function useShownSources() {
  const shell = useShell();
  const { all, error, refresh } = useSources();
  const projectName = pickedProjectTag(shell.projects, shell.project)?.name;
  return {
    all: all?.filter((s) => keepsSource(s, projectName)),
    tags: projectTagsByName(shell.projects),
    error,
    refresh,
  };
}

/** Every source, read again every few seconds and after each change. */
function useSources(): { all: Source[] | undefined; error: string | undefined; refresh: () => void } {
  const [all, setAll] = useState<Source[]>();
  const { error, fail, clear } = useServerError();
  const refresh = useCallback(() => {
    Promise.all([serverApi.schedules(), serverApi.webhooks(), serverApi.issues()]).then(
      ([schedules, webhooks, issues]) => {
        setAll(sources(schedules, webhooks, issues, WEBHOOK_SERVER_URL));
        clear();
      },
      fail,
    );
  }, [clear, fail]);
  usePolling(refresh);
  return { all, error, refresh };
}

interface Editing {
  readonly form: TriggerForm;
  readonly created: boolean;
}

interface PaneProps {
  readonly source: Source | undefined;
  readonly editing: Editing | undefined;
  readonly now: Date;
  readonly onEdit: (editing: Editing) => void;
  readonly onDone: (kind: TriggerForm['kind'], name: string | undefined) => void;
  readonly onChanged: () => void;
}

/** The form while a file is being made or changed; otherwise the picked source, with what can be done to it. */
function Pane({ source, editing, now, onEdit, onDone, onChanged }: PaneProps): ReactElement {
  if (editing) {
    return (
      <section className="schedules-pane">
        <TriggerFormPane
          key={`${editing.form.kind}:${editing.form.name}:${String(editing.created)}`}
          start={editing.form}
          created={editing.created}
          onDone={(name) => {
            onDone(editing.form.kind, name);
          }}
        />
      </section>
    );
  }
  return (
    <section className="schedules-pane">
      {source && (
        <>
          <SourceActions
            key={source.key}
            source={source}
            onEdit={(form) => {
              onEdit({ form, created: false });
            }}
            onChanged={onChanged}
          />
          <SourceDetail source={source} now={now} />
        </>
      )}
    </section>
  );
}

interface RailProps {
  readonly all: readonly Source[];
  /** Each project's name and colour, by its name in lower case. */
  readonly tags: ReadonlyMap<string, ProjectTag>;
  readonly picked: Source | undefined;
  readonly now: Date;
  readonly onPick: (key: string) => void;
  readonly onNew: (kind: TriggerForm['kind']) => void;
}

/** Each kind's sources, a button to make a schedule or webhook, and how to add one. */
function Rail({ all, tags, picked, now, onPick, onNew }: RailProps): ReactElement {
  return (
    <nav className="schedules-rail">
      {KINDS.map((kind) => {
        const listed = all.filter((s) => s.kind === kind.kind);
        const made = kind.kind === 'issues' ? undefined : kind.kind;
        return (
          <section key={kind.kind}>
            <h2>{kind.title}</h2>
            {listed.map((s) => (
              <Pick
                key={s.key}
                source={s}
                tag={tags.get(s.project?.toLowerCase() ?? '')}
                on={s === picked}
                now={now}
                onPick={onPick}
              />
            ))}
            {made && (
              <button
                type="button"
                className="trigger-new"
                onClick={() => {
                  onNew(made);
                }}
              >
                New {made}
              </button>
            )}
            <HowToAdd kind={kind} open={listed.length === 0} />
          </section>
        );
      })}
    </nav>
  );
}

/** How to add a source of this kind, open while there is none. */
function HowToAdd({ kind, open }: { readonly kind: Kind; readonly open: boolean }): ReactElement {
  return (
    <details className="schedules-how" open={open}>
      <summary>{open ? 'None yet. How to add one' : 'How to add one'}</summary>
      <p>{kind.how}</p>
      {kind.example !== undefined && <pre>{kind.example}</pre>}
    </details>
  );
}

interface PickProps {
  readonly source: Source;
  /** The project its cards go to, when its file names one the board has. */
  readonly tag: ProjectTag | undefined;
  readonly on: boolean;
  readonly now: Date;
  readonly onPick: (key: string) => void;
}

/** One source in the list: when it runs and its next run, then its first problem or its latest cards. */
function Pick({ source, tag, on, now, onPick }: PickProps): ReactElement {
  const [problem] = source.problems;
  const [next] = source.nextRuns;
  return (
    <button
      type="button"
      className={`schedules-pick${on ? ' on' : ''}${problem ? ' bad' : ''}`}
      onClick={() => {
        onPick(source.key);
      }}
    >
      <b>
        {source.name} {tag !== undefined && source.kind !== 'issues' && <ProjectPill tag={tag} />}
      </b>
      <small className="dim">
        {source.when}
        {next !== undefined && <> · next in {span(Date.parse(next) - now.getTime())}</>}
      </small>
      {problem ? <small className="bad">{problem.text}</small> : <Dots cards={source.cards} />}
    </button>
  );
}
