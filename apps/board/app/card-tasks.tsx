'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView, TaskView, TraceEntryView } from '@agent-board/events';
import { money } from '../lib/board';
import { failureText, prototypePath } from '../lib/card-detail';
import {
  OVERVIEW,
  initialTab,
  linesOf,
  railNote,
  taskRun,
  taskTabs,
  type TaskRun,
  type TaskTab,
} from '../lib/card-page';
import { duration } from '../lib/fleet';
import { skippedServerLine } from '../lib/tool-servers';
import { sessionAt, sessionLabel, taskSessions, type TaskSession } from '../lib/task-sessions';
import type { Run } from '../lib/timeline';
import { SessionTurns } from './session-turns';
import { ReplayView } from './replay-view';
import { OpenPrototype } from './open-prototype';

interface RailProps {
  readonly card: CardDetailView;
  readonly trace: readonly TraceEntryView[];
  readonly pane: string;
  readonly onPane: (pane: string) => void;
}

/** The card's overview, then each task of its chain with its status, run time and cost. */
export function CardRail({ card, trace, pane, onPane }: RailProps): ReactElement {
  return (
    <nav className="card-rail" aria-label="Card and its tasks">
      <button
        type="button"
        className={pane === OVERVIEW ? 'on' : ''}
        aria-current={pane === OVERVIEW}
        onClick={() => {
          onPane(OVERVIEW);
        }}
      >
        <b>Overview</b>
        <small>why · goal · timeline</small>
      </button>
      {card.tasks.map((task, i) => (
        <button
          key={task.id}
          type="button"
          className={pane === task.id ? 'on' : ''}
          aria-current={pane === task.id}
          onClick={() => {
            onPane(task.id);
          }}
        >
          <b>
            <span className={`dot ${task.status}`} />
            {i + 1}. {task.agent}
          </b>
          <span>{task.title}</span>
          <small>{railNote(task, taskRun(trace, task.id))}</small>
        </button>
      ))}
    </nav>
  );
}

interface TaskPaneProps {
  readonly card: CardDetailView;
  readonly task: TaskView;
  readonly trace: readonly TraceEntryView[];
  /** The task's runs, for the dividers in its Session tab. */
  readonly runs: readonly Run[];
  /** The run whose session to open on, from the Overview's timeline. */
  readonly focusRun?: string;
}

/** One task: its handoff note, its session, a replay once it has ended, and its details. */
export function TaskPane({ card, task, trace, runs, focusRun }: TaskPaneProps): ReactElement {
  const lines = linesOf(card, task.id);
  const tabs = taskTabs(task, lines.length);
  const [picked, setPicked] = useState<TaskTab | undefined>(focusRun === undefined ? undefined : 'session');
  const tab = picked !== undefined && tabs.some((t) => t.key === picked) ? picked : initialTab(task);
  return (
    <div className="task-pane">
      <h2 className="task-title">
        {task.agent}: {task.title}
      </h2>
      <div className="tabs" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === tab}
            onClick={() => {
              setPicked(t.key);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'handoff' && <Handoff cardId={card.id} task={task} />}
      {tab === 'session' && (
        <TaskSessions
          sessions={taskSessions(trace, lines, task.id)}
          task={task}
          runs={runs}
          focus={runs.find((r) => r.key === focusRun)}
        />
      )}
      {tab === 'replay' && <ReplayView lines={lines} />}
      {tab === 'details' && <Details task={task} run={taskRun(trace, task.id)} />}
    </div>
  );
}

interface TaskSessionsProps {
  readonly sessions: TaskSession[];
  readonly task: TaskView;
  readonly runs: readonly Run[];
  readonly focus: Run | undefined;
}

/**
 * The task's sessions, newest shown first: a send-back may start a fresh one, and each run's cost shows beside it.
 * With one session there is nothing to pick. Opened on a run, it shows that run's session and scrolls to its divider.
 */
function TaskSessions({ sessions, task, runs, focus }: TaskSessionsProps): ReactElement {
  const [picked, setPicked] = useState(() => (focus ? sessionAt(sessions, focus.startedAt)?.sessionId : undefined));
  const shown = sessions.find((s) => s.sessionId === picked) ?? sessions.at(-1);
  const latest = shown === sessions.at(-1);
  return (
    <>
      {sessions.length > 1 && (
        <div className="session-picker" role="group" aria-label="The task's sessions">
          {sessions.map((s) => (
            <button
              key={s.sessionId}
              type="button"
              aria-pressed={s === shown}
              onClick={() => {
                setPicked(s.sessionId);
              }}
            >
              {sessionLabel(s)}
            </button>
          ))}
        </div>
      )}
      <SessionTurns
        lines={shown?.lines ?? []}
        running={latest && task.status === 'running'}
        runs={runs}
        {...(focus ? { focusRun: focus.key } : {})}
      />
    </>
  );
}

/** What the task handed on: its blocking findings first, then done, found, left and risks; or why it failed. */
function Handoff({ cardId, task }: { cardId: string; task: TaskView }): ReactElement {
  const note = task.handoffNote;
  const prototype = prototypePath(cardId, task);
  return (
    <>
      {prototype && (
        <p>
          <OpenPrototype path={prototype} />
        </p>
      )}
      {task.failure && <p className="card-why tone-bad">Failed: {failureText(task.failure)}</p>}
      {task.skippedToolServers?.map((skipped) => (
        <p key={skipped.name} className="dim">
          {skippedServerLine(skipped)}
        </p>
      ))}
      {note ? (
        <dl className="handoff">
          {note.blocking && (
            <div className="blocking">
              <dt>blocking</dt>
              <dd>
                <ol>
                  {note.blocking.map((finding, i) => (
                    <li key={i} className="pre">
                      {finding}
                    </li>
                  ))}
                </ol>
              </dd>
            </div>
          )}
          {(['done', 'found', 'left', 'risks'] as const).map((part) => (
            <div key={part} className={part}>
              <dt>{part}</dt>
              <dd className="pre">{note[part]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        !task.failure && <p className="dim">No handoff note yet: the task writes one when it finishes.</p>
      )}
    </>
  );
}

function Details({ task, run }: { task: TaskView; run: TaskRun }): ReactElement {
  return (
    <dl className="details">
      <dt>Status</dt>
      <dd>{task.status}</dd>
      <dt>Branch</dt>
      <dd>{task.branch === undefined ? '—' : <code>{task.branch}</code>}</dd>
      <dt>Turns</dt>
      <dd>{run.turns}</dd>
      <dt>Run time</dt>
      <dd>{run.durationMs > 0 ? duration(run.durationMs) : '—'}</dd>
      <dt>Cost</dt>
      <dd>{money(run.costUsd)}</dd>
    </dl>
  );
}
