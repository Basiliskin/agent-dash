'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { toolchainRows, toolchainsToSave, turnToolchain, type ToolchainRow } from '../../lib/toolchains';
import { serverApi } from '../server-api';
import { TickBox, useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's "Toolchains" picker: every file in `toolchains/`, each with a tick box, and whether each task builds
 * in its own folder. Toolchains are added by hand in `toolchains/`, never here. They apply from each task's next session.
 */
export function ProjectToolchains({ project, onSaved }: Props): ReactElement {
  const { rows, setRows, perTask, setPerTask, error, busy, save } = usePicker(project, onSaved);
  return (
    <section className="project-toolchains">
      <h2>Toolchains</h2>
      <p className="hint">The languages this project’s agents may build and test with, from toolchains/.</p>
      {rows.length === 0 && <p className="dim">No files in toolchains/.</p>}
      <ul>
        {rows.map((row) => (
          <ToolchainLine
            key={`${row.kind}-${row.name}`}
            row={row}
            onTick={(on) => {
              setRows(turnToolchain(rows, row.name, on));
            }}
          />
        ))}
      </ul>
      <TickBox on={perTask} onTick={setPerTask}>
        Build folder per task
        <small className="dim">Faster when cards run at once, but each task takes its own disk space.</small>
      </TickBox>
      {error && <p className="error">{error}</p>}
      <button type="button" disabled={busy} onClick={save}>
        Save toolchains
      </button>
    </section>
  );
}

/** Loads the files in toolchains/ against the project's choice, and saves it, keeping the server's reason when it refuses. */
function usePicker(project: ProjectView, onSaved: (project: ProjectView) => void) {
  const [rows, setRows] = useState<ToolchainRow[]>([]);
  const [perTask, setPerTask] = useState(project.buildPerTask);
  const [loadError, setLoadError] = useState<string>();
  const { error, busy, run } = useSave(onSaved);
  useEffect(() => {
    serverApi.toolchains().then(
      (files) => {
        setRows(toolchainRows(files, project.toolchains));
      },
      (e: unknown) => {
        setLoadError(String(e));
      },
    );
  }, [project.toolchains]);
  const save = () => {
    run(() => serverApi.setProjectToolchains(project.id, toolchainsToSave(rows), perTask));
  };
  return { rows, setRows, perTask, setPerTask, error: error ?? loadError, busy, save };
}

function ToolchainLine({ row, onTick }: { row: ToolchainRow; onTick: (on: boolean) => void }): ReactElement {
  return (
    <li className={row.kind}>
      {row.kind === 'file' ? (
        <TickBox on={row.on} onTick={onTick}>
          {row.name}
        </TickBox>
      ) : (
        <span>{row.name}</span>
      )}
      {row.note && <small className={row.broken ? 'error' : 'dim'}>{row.note}</small>}
    </li>
  );
}
