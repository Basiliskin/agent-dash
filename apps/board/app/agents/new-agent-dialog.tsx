'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import { toBase64 } from '../../lib/attachments';
import {
  newAgentBody,
  newAgentForm,
  newAgentProblem,
  skillPaths,
  type NewAgentForm,
  type SkillPath,
} from '../../lib/new-agent';
import { serverApi } from '../server-api';
import { useModal } from '../use-modal';
import { useServerAction } from '../use-server-action';

interface DialogProps {
  /** The agents there now, whose names a new one cannot take. */
  readonly taken: readonly string[];
  readonly onClose: () => void;
  readonly onCreated: (name: string) => void;
}

interface Picked {
  readonly form: NewAgentForm;
  readonly files: readonly SkillPath<File>[];
}

/**
 * Makes an agent from a skill folder: pick the folder, check what SKILL.md filled in, then Create. The server writes
 * `agents/<name>/` with the skill copied under its `skills/`, for the user to commit.
 */
export function NewAgentDialog({ taken, onClose, onCreated }: DialogProps): ReactElement {
  const modal = useModal(onClose);
  const { picked, setPicked, pickError, pick } = usePickedSkill(taken);
  const { busy, error, act } = useServerAction();
  const problem = picked && newAgentProblem(picked.form, taken);
  const create = (form: NewAgentForm, files: readonly SkillPath<File>[]) => {
    act(() => send(form, files), {
      toast: `Made ${form.name.trim()}; commit agents/${form.name.trim()}/ to keep it`,
      done: () => {
        onCreated(form.name.trim());
      },
    });
  };
  return (
    <dialog className="new-agent" aria-label="New agent from a skill" {...modal}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (picked && problem === undefined) create(picked.form, picked.files);
        }}
      >
        <h2>Agent from a skill</h2>
        <FolderPicker onPick={pick} />
        {pickError && <p className="error">{pickError}</p>}
        {picked && (
          <AgentFields
            picked={picked}
            onChange={(form) => {
              setPicked({ ...picked, form });
            }}
          />
        )}
        {(problem ?? error) && <p className="error">{problem ?? error}</p>}
        <div className="new-agent-actions">
          <button type="submit" className="primary" disabled={!picked || problem !== undefined || busy}>
            Create
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** The skill folder the user picked, read into the dialog's fields, or why it is not a skill folder. */
function usePickedSkill(taken: readonly string[]) {
  const [picked, setPicked] = useState<Picked>();
  const [pickError, setPickError] = useState<string>();
  const pick = (files: FileList | null) => {
    setPickError(undefined);
    readSkill([...(files ?? [])], taken).then(setPicked, (e: unknown) => {
      setPicked(undefined);
      setPickError(e instanceof Error ? e.message : String(e));
    });
  };
  return { picked, setPicked, pickError, pick };
}

/** A file input that picks a whole folder. */
function FolderPicker({ onPick }: { readonly onPick: (files: FileList | null) => void }): ReactElement {
  return (
    <Field label="Skill folder" hint="A folder with SKILL.md at its top, such as one under .claude/skills.">
      <input
        type="file"
        ref={(input) => {
          if (input) input.webkitdirectory = true;
        }}
        onChange={(e) => {
          onPick(e.target.files);
        }}
      />
    </Field>
  );
}

/** The picked folder's files, refused without SKILL.md, and the fields its SKILL.md fills in. */
async function readSkill(picked: readonly File[], taken: readonly string[]): Promise<Picked> {
  const { folder, files } = skillPaths(picked.map((file) => ({ relativePath: file.webkitRelativePath, file })));
  const skillMd = files.find((f) => f.path === 'SKILL.md');
  if (!skillMd) throw new Error(`${folder || 'This folder'} has no SKILL.md at its top, so it is not a skill folder`);
  return { form: newAgentForm(folder, await skillMd.file.text(), taken), files };
}

async function send(form: NewAgentForm, files: readonly SkillPath<File>[]): Promise<unknown> {
  const bodies = await Promise.all(
    files.map(async ({ path, file }) => ({ path, data: toBase64(new Uint8Array(await file.arrayBuffer())) })),
  );
  return serverApi.createAgent(newAgentBody(form, bodies));
}

const MODELS = ['', 'opus', 'sonnet', 'haiku'];

function AgentFields({
  picked,
  onChange,
}: {
  readonly picked: Picked;
  readonly onChange: (form: NewAgentForm) => void;
}): ReactElement {
  const { form, files } = picked;
  const set: Setter = (key) => (e) => {
    onChange({ ...form, [key]: e.target.value });
  };
  const name = form.name.trim() || '<name>';
  return (
    <>
      <Field label="Name" hint={`Its folder is agents/${name}/.`}>
        <input value={form.name} onChange={set('name')} />
      </Field>
      <Field label="Role" hint="role.md: the agent's first line here shows on the board.">
        <textarea rows={5} value={form.role} onChange={set('role')} />
      </Field>
      <Field
        label="Tools"
        hint={form.toolsFrom === 'skill' ? 'From allowed-tools in SKILL.md.' : 'SKILL.md names none: the default set.'}
      >
        <input value={form.tools} onChange={set('tools')} />
      </Field>
      <Limits form={form} set={set} />
      <p className="dim">
        Copies {files.length} {files.length === 1 ? 'file' : 'files'} to{' '}
        <code>
          agents/{name}/skills/{form.skill}/
        </code>
        ; its sessions get the skill.
      </p>
    </>
  );
}

type Setter = (key: keyof NewAgentForm) => (e: { target: { value: string } }) => void;

function Limits({ form, set }: { readonly form: NewAgentForm; readonly set: Setter }): ReactElement {
  return (
    <div className="new-agent-limits">
      <Field label="Max turns">
        <input type="number" min={1} value={form.maxTurns} onChange={set('maxTurns')} />
      </Field>
      <Field label="Minutes">
        <input type="number" min={1} value={form.timeLimitMinutes} onChange={set('timeLimitMinutes')} />
      </Field>
      <Field label="Model">
        <select value={form.model} onChange={set('model')}>
          {MODELS.map((model) => (
            <option key={model} value={model}>
              {model || 'Default'}
            </option>
          ))}
        </select>
      </Field>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  readonly label: string;
  readonly hint?: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <label className="new-agent-field">
      <span>{label}</span>
      {children}
      {hint && <small className="dim">{hint}</small>}
    </label>
  );
}
