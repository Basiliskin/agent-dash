'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import type { ProjectFields, ProjectView } from '@agent-board/events';
import { projectLine } from '../../lib/projects';
import { serverApi } from '../server-api';

interface PaneProps {
  /** The project to edit; none for a new one. */
  readonly project: ProjectView | undefined;
  readonly onSaved: (project: ProjectView) => void;
}

/** One project's name, description and folder, saved together, and archiving or restoring it. */
export function ProjectPane({ project, onSaved }: PaneProps): ReactElement {
  const [fields, setFields] = useState<ProjectFields>(project ?? { name: '', description: '', folder: '' });
  const { error, busy, run } = useSave(onSaved);
  const change = (key: keyof ProjectFields) => (value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
  };
  return (
    <form
      className="project-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => (project ? serverApi.editProject(project.id, fields) : serverApi.createProject(fields)));
      }}
    >
      <h2>{project ? project.name : 'New project'}</h2>
      {project && <p className="dim">{projectLine(project)}</p>}
      <Field label="Name" value={fields.name} onChange={change('name')} />
      <Field
        label="Description"
        value={fields.description}
        onChange={change('description')}
        hint="Shown on the board and given to every agent working on this project."
        long
      />
      <Field
        label="Folder"
        value={fields.folder}
        onChange={change('folder')}
        hint="The full path of a git repo on this machine, with at least one commit. A new folder applies to new cards only."
      />
      {error && <p className="error">{error}</p>}
      <div className="project-actions">
        <button type="submit" className="primary" disabled={busy}>
          {project ? 'Save' : 'Add project'}
        </button>
        {project && <ArchiveButton project={project} busy={busy} run={run} />}
      </div>
      {project?.archived && <p className="hint">Archived: no new card can go to this project. Its cards stay.</p>}
    </form>
  );
}

/** Archives an active project, or restores an archived one. */
function ArchiveButton(props: {
  readonly project: ProjectView;
  readonly busy: boolean;
  readonly run: (call: () => Promise<ProjectView>) => void;
}): ReactElement {
  const { project } = props;
  return (
    <button
      type="button"
      disabled={props.busy}
      onClick={() => {
        props.run(() => serverApi.archiveProject(project.id, !project.archived));
      }}
    >
      {project.archived ? 'Restore' : 'Archive'}
    </button>
  );
}

/** Runs one save at a time, and keeps the server's reason when it refuses. */
export function useSave(onSaved: (project: ProjectView) => void): {
  error: string | undefined;
  busy: boolean;
  run: (call: () => Promise<ProjectView>) => void;
} {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = (call: () => Promise<ProjectView>) => {
    setBusy(true);
    setError(undefined);
    call().then(
      (saved) => {
        setBusy(false);
        onSaved(saved);
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };
  return { error, busy, run };
}

interface FieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string;
  readonly long?: boolean;
}

function Field({ label, value, onChange, hint, long }: FieldProps): ReactElement {
  const props = {
    value,
    onChange: (e: { target: { value: string } }) => {
      onChange(e.target.value);
    },
  };
  return (
    <label className="project-field">
      <span>{label}</span>
      {long ? <textarea rows={4} {...props} /> : <input {...props} required />}
      {hint && <small className="hint">{hint}</small>}
    </label>
  );
}

/** A labelled tick box, for the project's pickers. */
export function TickBox({
  on,
  onTick,
  children,
}: {
  on: boolean;
  onTick: (on: boolean) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <label>
      <input
        type="checkbox"
        checked={on}
        onChange={(e) => {
          onTick(e.target.checked);
        }}
      />
      {children}
    </label>
  );
}
