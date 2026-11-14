'use client';

import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import type { FleetTaskView, FleetView } from '@agent-board/events';
import { byUrgency, duration, queueNote, troubles } from '../../lib/fleet';

interface LanesProps {
  readonly fleet: FleetView;
  readonly picked: string | undefined;
  readonly onPick: (taskId: string) => void;
}

/** The tasks in lanes: Running in its slots, Paused, and the Ready cards up next with what each waits for. */
export function FleetLanes({ fleet, picked, onPick }: LanesProps): ReactElement {
  const ordered = byUrgency(fleet.tasks, fleet.cardCostLimitUsd);
  const running = ordered.filter((t) => t.status === 'running');
  const paused = ordered.filter((t) => t.status === 'paused');
  const free = Math.max(0, fleet.capacity.limit - running.length);
  const now = new Date();
  const pick = (t: FleetTaskView) => (
    <Pick key={t.taskId} task={t} costLimitUsd={fleet.cardCostLimitUsd} on={t.taskId === picked} onPick={onPick} />
  );
  return (
    <nav className="fleet-lanes">
      <Lane title={`Running · ${String(running.length)} of ${String(fleet.capacity.limit)} slots`}>
        {running.map(pick)}
        {Array.from({ length: free }, (_, i) => (
          <div key={i} className="fleet-free">
            free slot
          </div>
        ))}
      </Lane>
      <Lane title={`Paused · ${String(paused.length)}`}>{paused.map(pick)}</Lane>
      <Lane title={`Up next from Ready · ${String(fleet.queue.length)}`}>
        {fleet.queue.map((card) => (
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
  readonly costLimitUsd: number;
  readonly on: boolean;
  readonly onPick: (taskId: string) => void;
}

/** One task in a lane: its card, agent, run time and latest tool call, and its worst trouble. */
function Pick({ task, costLimitUsd, on, onPick }: PickProps): ReactElement {
  const [trouble] = troubles(task, costLimitUsd);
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
