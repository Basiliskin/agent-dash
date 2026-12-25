'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { fileRows, tickFile, type FileRow, type PickFile, type PickFolder } from '../../lib/file-picks';
import { serverApi } from '../server-api';
import { TickBox, useSave } from './project-pane';

/** What a picker of files needs: its project, and what to do once it is saved. */
export interface PickerProps {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

const LOAD: Record<PickFolder, () => Promise<PickFile[]>> = {
  toolchains: () => serverApi.toolchains(),
  services: () => serverApi.services(),
};

/** A picker's lines, what went wrong loading or saving, and `run`, which saves with the call it is given. */
interface FilePicker {
  readonly rows: readonly FileRow[];
  readonly setRows: (rows: FileRow[]) => void;
  readonly error: string | undefined;
  readonly busy: boolean;
  readonly run: ReturnType<typeof useSave>['run'];
}

/** Loads the folder's files against the project's ticks, and saves them, keeping the server's reason when it refuses. */
export function useFilePicker(folder: PickFolder, { project, onSaved }: PickerProps): FilePicker {
  const [rows, setRows] = useState<FileRow[]>([]);
  const [loadError, setLoadError] = useState<string>();
  const { error, busy, run } = useSave(onSaved);
  const ticked = project[folder];
  useEffect(() => {
    LOAD[folder]().then(
      (files) => {
        setRows(fileRows(folder, files, ticked));
      },
      (e: unknown) => {
        setLoadError(String(e));
      },
    );
  }, [folder, ticked]);
  return { rows, setRows, error: error ?? loadError, busy, run };
}

interface ListProps {
  readonly folder: PickFolder;
  readonly rows: readonly FileRow[];
  readonly onRows: (rows: FileRow[]) => void;
}

/** Every file in the folder, each with a tick box, and what it is for or why it cannot be used. */
export function FileList({ folder, rows, onRows }: ListProps): ReactElement {
  return (
    <>
      {rows.length === 0 && <p className="dim">No files in {folder}/.</p>}
      <ul>
        {rows.map((row) => (
          <FileLine
            key={`${row.kind}-${row.name}`}
            row={row}
            onTick={(on) => {
              onRows(tickFile(rows, row.name, on));
            }}
          />
        ))}
      </ul>
    </>
  );
}

function FileLine({ row, onTick }: { row: FileRow; onTick: (on: boolean) => void }): ReactElement {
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
