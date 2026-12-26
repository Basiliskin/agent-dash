'use client';

import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { AgentView, ProjectView, TemplateView } from '@agent-board/events';
import { cronHint, nameProblem, triggerBody, type TriggerForm } from '../../lib/trigger-form';
import { serverApi } from '../server-api';

interface FormProps {
  readonly start: TriggerForm;
  /** A new file, which takes a name; otherwise the named file is changed. */
  readonly created: boolean;
  readonly onDone: (name: string | undefined) => void;
}

/** Makes or changes a schedule's or webhook's file: when it runs, and the card each run or call makes. */
export function TriggerFormPane({ start, created, onDone }: FormProps): ReactElement {
  const [form, setForm] = useState(start);
  const { error, busy, run } = useRun();
  const set: Setter = (key) => (value) => {
    setForm((f) => ({ ...f, [key]: value }));
  };
  const badName = created && form.name !== '' ? nameProblem(form.name) : undefined;
  const save = () => serverApi.saveTrigger(form.kind, created ? undefined : form.name, triggerBody(form, created));
  return (
    <form
      className="trigger-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(save, () => {
          onDone(form.name.trim());
        });
      }}
    >
      <h2>{created ? `New ${form.kind}` : `Change ${form.name}`}</h2>
      {created && (
        <TextField
          label="Name"
          value={form.name}
          onChange={set('name')}
          hint={badName ?? `Its file is ${form.kind}s/<name>.json; it cannot be renamed later.`}
        />
      )}
      {form.kind === 'schedule' && (
        <TextField label="When" value={form.cron} onChange={set('cron')} hint={cronHint(form.cron)} />
      )}
      <CardFields form={form} set={set} />
      {error && <p className="error">{error}</p>}
      <div className="trigger-actions">
        <button type="submit" className="primary" disabled={busy || badName !== undefined}>
          {created ? `Add ${form.kind}` : 'Save'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            onDone(undefined);
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

type Setter = <K extends keyof TriggerForm>(key: K) => (value: TriggerForm[K]) => void;

/** The card each run or call makes: its title and goal, its chain, and where it works. */
function CardFields({ form, set }: { readonly form: TriggerForm; readonly set: Setter }): ReactElement {
  const choices = useChoices();
  const hint = form.kind === 'webhook' ? 'Text the caller sends is added after it.' : undefined;
  return (
    <>
      <TextField label="Card title" value={form.title} onChange={set('title')} />
      <TextField label="Goal" value={form.goal} onChange={set('goal')} hint={hint} long />
      <Field label="Chain">
        <ChainSelect value={form.choice} choices={choices} onChange={set('choice')} />
      </Field>
      <Field label="Where">
        <select
          value={form.general ? 'general' : 'repo'}
          onChange={(e) => {
            set('general')(e.target.value === 'general');
          }}
        >
          <option value="repo">In a repo, on its own branch</option>
          <option value="general">No repo: files and a report</option>
        </select>
      </Field>
      <Field label="Project">
        <select
          value={form.project}
          onChange={(e) => {
            set('project')(e.target.value);
          }}
        >
          <option value="">{form.general ? 'None' : 'The board’s own repo'}</option>
          {withCurrent(choices.projects, form.project).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

interface Choices {
  readonly templates: readonly string[];
  readonly agents: readonly string[];
  readonly projects: readonly string[];
}

/** The templates, agents and active projects a file can name, read once. */
function useChoices(): Choices {
  const [choices, setChoices] = useState<Choices>({ templates: [], agents: [], projects: [] });
  useEffect(() => {
    Promise.all([serverApi.templates(), serverApi.agents(), serverApi.projects()]).then(
      ([templates, agents, projects]: [TemplateView[], AgentView[], ProjectView[]]) => {
        setChoices({
          templates: templates.map((t) => t.name),
          agents: agents.map((a) => a.name),
          projects: projects.filter((p) => !p.archived).map((p) => p.name),
        });
      },
      () => undefined,
    );
  }, []);
  return choices;
}

/** A template, or an agent alone; a name the file holds but the board does not know stays listed. */
export function ChainSelect(props: {
  readonly value: string;
  readonly choices: Pick<Choices, 'templates' | 'agents'>;
  readonly onChange: (value: string) => void;
  /** Values without the `template:`/`agent:` prefix, for a setting that takes the bare name. */
  readonly bare?: boolean;
}): ReactElement {
  const prefix = (kind: string) => (props.bare ? '' : `${kind}:`);
  const known = [
    ...props.choices.templates.map((t) => prefix('template') + t),
    ...props.choices.agents.map((a) => prefix('agent') + a),
  ];
  return (
    <select
      value={props.value}
      onChange={(e) => {
        props.onChange(e.target.value);
      }}
    >
      {!props.bare && <option value="">builder alone</option>}
      {props.value !== '' && !known.includes(props.value) && <option value={props.value}>{props.value}</option>}
      <optgroup label="Templates">
        {props.choices.templates.map((t) => (
          <option key={t} value={prefix('template') + t}>
            {t}
          </option>
        ))}
      </optgroup>
      <optgroup label="One agent alone">
        {props.choices.agents.map((a) => (
          <option key={a} value={prefix('agent') + a}>
            {a}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

function withCurrent(names: readonly string[], current: string): readonly string[] {
  return current === '' || names.includes(current) ? names : [current, ...names];
}

/** The templates and agents, for the issue sync's chain. */
export function useChains(): Pick<Choices, 'templates' | 'agents'> {
  const { templates, agents } = useChoices();
  return { templates, agents };
}

/** Runs one change at a time, and keeps the server's reason when it refuses. */
export function useRun(): {
  error: string | undefined;
  busy: boolean;
  run: (call: () => Promise<unknown>, done: () => void) => void;
} {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const run = (call: () => Promise<unknown>, done: () => void) => {
    setBusy(true);
    setError(undefined);
    call().then(
      () => {
        setBusy(false);
        done();
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : String(e));
      },
    );
  };
  return { error, busy, run };
}

/** One labelled field, a line or a box of text. */
export function TextField(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: string | undefined;
  readonly long?: boolean;
  /** May be left empty. */
  readonly optional?: boolean;
}): ReactElement {
  const input = {
    value: props.value,
    required: !props.optional,
    onChange: (e: { target: { value: string } }) => {
      props.onChange(e.target.value);
    },
  };
  return (
    <Field label={props.label} hint={props.hint}>
      {props.long ? <textarea rows={4} {...input} /> : <input {...input} />}
    </Field>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  readonly label: string;
  readonly hint?: string | undefined;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <label className="trigger-field">
      <span>{label}</span>
      {children}
      {hint && <small className="hint">{hint}</small>}
    </label>
  );
}
