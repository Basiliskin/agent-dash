'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { tickRow, ticksToSave, toolServerRows, type ToolServerRow } from '../../lib/tool-servers';
import { serverApi } from '../server-api';
import { useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's "Tool servers" picker: every file in `tools/`. Board-wide servers are always on; per-project ones
 * have a tick box. Servers are added by hand in `tools/`, never here. Ticks apply from each task's next session.
 */
export function ProjectToolServers({ project, onSaved }: Props): ReactElement {
  const { rows, setRows, error, busy, save } = usePicker(project, onSaved);
  return (
    <section className="project-tool-servers">
      <h2>Tool servers</h2>
      <p className="hint">The servers in tools/. A per-project one is on for this project’s cards once ticked.</p>
      {rows.length === 0 && <p className="dim">No files in tools/.</p>}
      <ul>
        {rows.map((row) => (
          <ToolServerLine
            key={`${row.kind}-${row.name}`}
            row={row}
            onTick={(on) => {
              setRows(tickRow(rows, row.name, on));
            }}
          />
        ))}
      </ul>
      {error && <p className="error">{error}</p>}
      <button type="button" disabled={busy} onClick={save}>
        Save tool servers
      </button>
    </section>
  );
}

/** Loads the servers in tools/ against the project's ticks, and saves the ticks, keeping the server's reason when it refuses. */
function usePicker(project: ProjectView, onSaved: (project: ProjectView) => void) {
  const [rows, setRows] = useState<ToolServerRow[]>([]);
  const [loadError, setLoadError] = useState<string>();
  const { error, busy, run } = useSave(onSaved);
  useEffect(() => {
    serverApi.toolServers().then(
      (servers) => {
        setRows(toolServerRows(servers, project.toolServers));
      },
      (e: unknown) => {
        setLoadError(String(e));
      },
    );
  }, [project.toolServers]);
  const save = () => {
    run(() => serverApi.setProjectToolServers(project.id, ticksToSave(rows)));
  };
  return { rows, setRows, error: error ?? loadError, busy, save };
}

function ToolServerLine({ row, onTick }: { row: ToolServerRow; onTick: (on: boolean) => void }): ReactElement {
  return (
    <li className={row.kind}>
      {row.kind === 'tick' ? (
        <label>
          <input
            type="checkbox"
            checked={row.ticked}
            onChange={(e) => {
              onTick(e.target.checked);
            }}
          />
          {row.name}
        </label>
      ) : (
        <span>{row.name}</span>
      )}
      {row.kind === 'always' && <small className="dim">always on</small>}
      {row.note && <small className={row.broken ? 'error' : 'dim'}>{row.note}</small>}
    </li>
  );
}
