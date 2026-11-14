'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { FleetTaskView, FleetView } from '@agent-board/events';
import { capacityLine } from '../../lib/capacity';
import { fleetActions, fleetRow } from '../../lib/fleet';
import { serverApi } from '../server-api';

const REFRESH_MS = 2000;

/** Every running and paused task, refreshed every two seconds, with Pause, Resume and Kill. */
export function FleetPage(): ReactElement {
  const [fleet, setFleet] = useState<FleetView>();
  const [error, setError] = useState<string>();
  const refresh = () => {
    serverApi.fleet().then(
      (next) => {
        setFleet(next);
        setError(undefined);
      },
      (e: unknown) => {
        setError(String(e));
      },
    );
  };

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, []);

  const act = (call: Promise<unknown>) => {
    call.then(refresh, (e: unknown) => {
      setError(String(e));
    });
  };

  return (
    <main className="fleet">
      <nav className="top-nav">
        <Link href="/">← Board</Link>
        <Link href="/agents">Agents</Link>
        <Link href="/schedules">Schedules</Link>
        {fleet && <span className="capacity">{capacityLine(fleet.capacity)}</span>}
      </nav>
      <h1>Fleet</h1>
      {error && <p className="error">{error}</p>}
      {fleet?.tasks.length === 0 && <p className="hint">No task is running or paused.</p>}
      {fleet && fleet.tasks.length > 0 && <FleetTable tasks={fleet.tasks} act={act} />}
    </main>
  );
}

function FleetTable({
  tasks,
  act,
}: {
  tasks: readonly FleetTaskView[];
  act: (call: Promise<unknown>) => void;
}): ReactElement {
  return (
    <table>
      <thead>
        <tr>
          <th>Card</th>
          <th>Agent</th>
          <th>Status</th>
          <th>Run time</th>
          <th>Turns</th>
          <th>Card cost</th>
          <th>Last event</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {tasks.map((task) => (
          <FleetRowView key={task.taskId} task={task} act={act} />
        ))}
      </tbody>
    </table>
  );
}

function FleetRowView({ task, act }: { task: FleetTaskView; act: (call: Promise<unknown>) => void }): ReactElement {
  const row = fleetRow(task);
  const { canPause, canResume } = fleetActions(task);
  return (
    <tr className={row.stuck ? 'stuck' : undefined}>
      <td>
        <Link href={`/cards/${task.cardId}`}>{task.cardTitle}</Link>
      </td>
      <td>{task.agent}</td>
      <td>
        {row.status}
        {row.stuck && <span className="badge stuck-badge">{row.stuck}</span>}
      </td>
      <td>{row.runTime}</td>
      <td>{row.turns}</td>
      <td>{row.cost}</td>
      <td>{row.lastEvent}</td>
      <td className="fleet-actions">
        {canPause && (
          <button
            onClick={() => {
              act(serverApi.pause(task.cardId));
            }}
          >
            Pause
          </button>
        )}
        {canResume && (
          <button
            onClick={() => {
              act(serverApi.resume(task.cardId));
            }}
          >
            Resume
          </button>
        )}
        <button
          onClick={() => {
            act(serverApi.kill(task.cardId));
          }}
        >
          Kill
        </button>
      </td>
    </tr>
  );
}
