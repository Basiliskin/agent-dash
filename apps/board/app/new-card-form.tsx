'use client';

import Link from 'next/link';
import { useState, type ReactElement } from 'react';
import type { AgentView, ProjectView, TemplateView } from '@agent-board/events';
import { WORK_CHOICES, chainChoices, newCardInput, type NewCardInput } from '../lib/new-card';
import { pickedProject, projectChoices } from '../lib/projects';

interface NewCardFormProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly projects: readonly ProjectView[];
  /** The project the form starts on: the one the board is filtered to, else the first. */
  readonly startProject: string;
  readonly onCreate: (input: NewCardInput) => void;
  /** The card is being added: the form takes no second submit. */
  readonly busy: boolean;
}

/** A new card in Backlog: its title and goal, its chain, and where it works. Repo work needs an active project. */
export function NewCardForm({
  agents,
  templates,
  projects,
  startProject,
  onCreate,
  busy,
}: NewCardFormProps): ReactElement {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [choice, setChoice] = useState('agent:builder');
  const place = useCardPlace(projects, startProject);
  const { general, project, noProject } = place;
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        // The form closes once the card is added; on an error it keeps what was typed.
        onCreate(newCardInput(title, goal, choice, { general, projectId: project }));
      }}
    >
      <input
        aria-label="Title"
        placeholder="Card title"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
        required
      />
      <textarea
        aria-label="Goal"
        placeholder="What should the agent do?"
        value={goal}
        onChange={(e) => {
          setGoal(e.target.value);
        }}
        required
      />
      <ChoiceSelect label="Chain" value={choice} onChange={setChoice} options={chainChoices(templates, agents)} />
      <PlaceSelects place={place} />
      <button type="submit" className="primary" disabled={noProject || busy} aria-busy={busy}>
        {busy ? 'Adding…' : 'Add to Backlog'}
      </button>
    </form>
  );
}

/** The kind of work and the project picked in the form; repo work can only pick an active project. */
function useCardPlace(projects: readonly ProjectView[], startProject: string) {
  const [work, setWork] = useState<string>('repo');
  const [picked, setPicked] = useState(startProject);
  const general = work === 'general';
  const options = projectChoices(projects, general);
  const project = pickedProject(options, picked);
  return { work, setWork, setPicked, general, options, project, noProject: !general && options.length === 0 };
}

function PlaceSelects({ place }: { readonly place: ReturnType<typeof useCardPlace> }): ReactElement {
  return (
    <>
      <ChoiceSelect label="Work" value={place.work} onChange={place.setWork} options={WORK_CHOICES} />
      {place.noProject ? (
        <span className="hint">
          Repo work needs a project. <Link href="/projects">Add one</Link>
        </span>
      ) : (
        <ChoiceSelect label="Project" value={place.project} onChange={place.setPicked} options={place.options} />
      )}
    </>
  );
}

interface ChoiceSelectProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly { readonly value: string; readonly label: string; readonly hint?: string }[];
}

function ChoiceSelect({ label, value, onChange, options }: ChoiceSelectProps): ReactElement {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value} title={o.hint}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
