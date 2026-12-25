'use client';

import { useState, type ReactElement } from 'react';
import { namesToSave } from '../../lib/file-picks';
import { serverApi } from '../server-api';
import { FileList, useFilePicker, type PickerProps } from './file-picker';
import { TickBox } from './project-pane';

/**
 * The project's "Toolchains" picker: every file in `toolchains/`, each with a tick box, and whether each task builds
 * in its own folder. Toolchains are added by hand in `toolchains/`, never here. They apply from each task's next session.
 */
export function ProjectToolchains(props: PickerProps): ReactElement {
  const { project } = props;
  const { rows, setRows, error, busy, run } = useFilePicker('toolchains', props);
  const [perTask, setPerTask] = useState(project.buildPerTask);
  return (
    <section className="project-toolchains">
      <h2>Toolchains</h2>
      <p className="hint">The languages this project’s agents may build and test with, from toolchains/.</p>
      <FileList folder="toolchains" rows={rows} onRows={setRows} />
      <TickBox on={perTask} onTick={setPerTask}>
        Build folder per task
        <small className="dim">Faster when cards run at once, but each task takes its own disk space.</small>
      </TickBox>
      {error && <p className="error">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(() => serverApi.setProjectToolchains(project.id, namesToSave(rows), perTask));
        }}
      >
        Save toolchains
      </button>
    </section>
  );
}
