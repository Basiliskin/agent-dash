'use client';

import type { ReactElement } from 'react';
import { namesToSave } from '../../lib/file-picks';
import { serverApi } from '../server-api';
import { FileList, useFilePicker, type PickerProps } from './file-picker';

/**
 * The project's "Services" picker: every file in `services/`, each with a tick box. Services are added by hand in
 * `services/` and started by the user, never here. They apply from each task's next session.
 */
export function ProjectServices(props: PickerProps): ReactElement {
  const { rows, setRows, error, busy, run } = useFilePicker('services', props);
  return (
    <section className="project-services">
      <h2>Services</h2>
      <p className="hint">
        The database servers this project uses, from services/. You start them; the board does not.
      </p>
      <FileList folder="services" rows={rows} onRows={setRows} />
      {error && <p className="error">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(() => serverApi.setProjectServices(props.project.id, namesToSave(rows)));
        }}
      >
        Save services
      </button>
    </section>
  );
}
