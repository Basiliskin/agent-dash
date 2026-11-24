'use client';

import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import type { FleetTaskView, FleetView } from '@agent-board/events';
import { byUrgency, duration, otherRunningLine, queueNote, troubles, type ProjectFleet } from '../../lib/fleet';

interface LanesProps {
  readonly fleet: FleetView;
  /** The tasks and queue of the project picked in the sidebar; slots count every project's. */
  readonly kept: ProjectFleet;
  readonly picked: string | undefined;
  readonly onPick: (taskId: string) => void;
}

/** The tasks in lanes: Running in its slots, Paused, and the Ready cards up next with what each waits for. */
export function FleetLanes({ fleet, kept, picked, onPick }: LanesProps): ReactElement {
  const ordered = byUrgency(kept.tasks);
  const running = ordered.filter((t) => t.status === 'running');
  const paused = ordered.filter((t) => t.status === 'paused');
  const busy = running.length + kept.otherRunning;
  const free = Math.max(0, fleet.capacity.limit - busy);
  const others = otherRunningLine(kept.otherRunning);
  const now = new Date();
  const pick = (t: FleetTaskView) => <Pick key={t.taskId} task={t} on={t.taskId === picked} onPick={onPick} />;
  return (
    <nav className="fleet-lanes">
      <Lane title={`Running · ${String(busy)} of ${String(fleet.capacity.limit)} slots`}>
        {running.map(pick)}
        {others !== undefined && <div className="fleet-free">{others}</div>}
        {Array.from({ length: free }, (_, i) => (
          <div key={i} className="fleet-free">
            free slot
          </div>
        ))}
      </Lane>
      <Lane title={`Paused · ${String(paused.length)}`}>{paused.map(pick)}</Lane>
      <Lane title={`Up next from Ready · ${String(kept.queue.length)}`}>
        {kept.queue.map((card) => (
          <Link key={card.cardId} className="fleet-queued" href={`/cards/${card.cardId}`}>
            {card.cardTitle}
            <small className="dim">{queueNote(card, now)}</small>
          </Link>
        ))}
      </Lane>
    </nav>
  );
}

function Lane({ title, children }: { readonly title: string; readonly children: ReactNode }): ReactElement {
  return (
    <section className="fleet-lane">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

interface PickProps {
  readonly task: FleetTaskView;
  readonly on: boolean;
  readonly onPick: (taskId: string) => void;
}

/** One task in a lane: its card, agent, run time and latest tool call, and its worst trouble. */
function Pick({ task, on, onPick }: PickProps): ReactElement {
  const [trouble] = troubles(task);
  return (
    <button
      type="button"
      className={`fleet-pick${on ? ' on' : ''}${trouble ? ` ${trouble.tone}` : ''}`}
      onClick={() => {
        onPick(task.taskId);
      }}
    >
      <b>
        <span className={`fleet-dot ${task.status}`} />
        {task.cardTitle}
      </b>
      <small className="dim">
        {task.agent} · {duration(task.runMs)}
        {task.now !== undefined && <> · {task.now}</>}
      </small>
      {trouble && <small className={trouble.tone}>{trouble.text}</small>}
    </button>
  );
}
