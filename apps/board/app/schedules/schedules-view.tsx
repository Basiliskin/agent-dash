'use client';

import { useCallback, useState, type ReactElement } from 'react';
import { KINDS, pickedSource, sources, span, type Kind, type Source } from '../../lib/schedules';
import { SERVER_URL, serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';
import { SourceDetail } from './source-detail';
import { AllSchedules, Dots } from './schedules-timeline';
import './schedules.css';

/**
 * What makes cards without the user: every schedule on a timeline across the top, then the schedules, webhooks and
 * GitHub issues listed with those in trouble first, and the picked one in detail. The board only reads their files.
 */
export function SchedulesPage(): ReactElement {
  const [all, setAll] = useState<Source[]>();
  const [picked, setPicked] = useState<string>();
  const { error, fail, clear } = useServerError();
  const refresh = useCallback(() => {
    Promise.all([serverApi.schedules(), serverApi.webhooks(), serverApi.issues()]).then(
      ([schedules, webhooks, issues]) => {
        setAll(sources(schedules, webhooks, issues, SERVER_URL));
        clear();
      },
      fail,
    );
  }, [clear, fail]);
  usePolling(refresh);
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
      {all && <AllSchedules sources={all} picked={source?.key} now={now} onPick={setPicked} />}
      {all && (
        <div className="schedules-split">
          <nav className="schedules-rail">
            {KINDS.map((kind) => {
              const listed = all.filter((s) => s.kind === kind.kind);
              return (
                <section key={kind.kind}>
                  <h2>{kind.title}</h2>
                  {listed.map((s) => (
                    <Pick key={s.key} source={s} on={s === source} now={now} onPick={setPicked} />
                  ))}
                  <HowToAdd kind={kind} open={listed.length === 0} />
                </section>
              );
            })}
          </nav>
          <section className="schedules-pane">{source && <SourceDetail source={source} now={now} />}</section>
        </div>
      )}
    </main>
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
  readonly on: boolean;
  readonly now: Date;
  readonly onPick: (key: string) => void;
}

/** One source in the list: when it runs and its next run, then its first problem or its latest cards. */
function Pick({ source, on, now, onPick }: PickProps): ReactElement {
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
      <b>{source.name}</b>
      <small className="dim">
        {source.when}
        {next !== undefined && <> · next in {span(Date.parse(next) - now.getTime())}</>}
      </small>
      {problem ? <small className="bad">{problem.text}</small> : <Dots cards={source.cards} />}
    </button>
  );
}
