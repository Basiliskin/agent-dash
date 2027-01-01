'use client';

import { useState, type ReactElement } from 'react';
import { routineBody, type RoutineForm } from '../../lib/routine-form';
import { cronHint, nameProblem } from '../../lib/trigger-form';
import { TextField } from '../schedules/trigger-form';
import { serverApi } from '../server-api';
import { useServerAction } from '../use-server-action';
import '../schedules/schedules.css';

interface FieldsProps {
  readonly form: RoutineForm;
  /** A new file, which takes a name. */
  readonly created: boolean;
  readonly onChange: (form: RoutineForm) => void;
}

/** Everything a routine's file sets, for the user to change. */
export function RoutineFields({ form, created, onChange }: FieldsProps): ReactElement {
  const set = (key: keyof RoutineForm) => (value: string) => {
    onChange({ ...form, [key]: value });
  };
  return (
    <>
      {created && (
        <TextField
          label="Name"
          value={form.name}
          onChange={set('name')}
          hint={nameProblem(form.name) ?? 'Its file is routines/<name>.json; it cannot be renamed later.'}
        />
      )}
      <TextField label="Title" value={form.title} onChange={set('title')} />
      <TextField label="When" value={form.cron} onChange={set('cron')} hint={cronHint(form.cron)} />
      <TextField
        label="Instructions"
        value={form.instructions}
        onChange={set('instructions')}
        hint="What to watch and what needs you. Name each GitHub repo as owner/name."
        long
      />
      <TextField label="Model" value={form.model} onChange={set('model')} hint="sonnet if left empty" optional />
      <TextField
        label="Cost limit"
        value={form.costLimit}
        onChange={set('costLimit')}
        hint="The most one briefing may cost, in US dollars; 1 if left empty"
        optional
      />
    </>
  );
}

interface ChangeProps {
  readonly start: RoutineForm;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}

/** Changes a routine's file, all but its name. */
export function ChangeRoutine({ start, onSaved, onClose }: ChangeProps): ReactElement {
  const [form, setForm] = useState(start);
  const { act, busy, error } = useServerAction(onSaved);
  return (
    <form
      className="trigger-form"
      onSubmit={(event) => {
        event.preventDefault();
        act(() => serverApi.saveRoutine(start.name, routineBody(form, false)), { toast: `Saved ${start.name}` });
      }}
    >
      <h2>Change {start.name}</h2>
      <RoutineFields form={form} created={false} onChange={setForm} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="trigger-actions">
        <button type="submit" className="primary" disabled={busy}>
          Save
        </button>
        <button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
