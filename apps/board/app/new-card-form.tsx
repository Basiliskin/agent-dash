'use client';

import { useState, type ReactElement } from 'react';
import type { AgentView, TemplateView } from '@agent-board/events';
import { WORK_CHOICES, chainChoices, newCardInput, type NewCardInput } from '../lib/new-card';

interface NewCardFormProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly onCreate: (input: NewCardInput) => void;
}

export function NewCardForm({ agents, templates, onCreate }: NewCardFormProps): ReactElement {
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [choice, setChoice] = useState('agent:builder');
  const [work, setWork] = useState<string>('repo');
  return (
    <form
      className="new-card"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(newCardInput(title, goal, choice, work === 'general'));
        setTitle('');
        setGoal('');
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
      <ChoiceSelect label="Work" value={work} onChange={setWork} options={WORK_CHOICES} />
      <button type="submit" className="primary">
        Add to Backlog
      </button>
    </form>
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
