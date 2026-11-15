'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type MouseEvent, type ReactElement, type SyntheticEvent } from 'react';
import type { AgentView, ProjectView, TemplateView } from '@agent-board/events';
import { removePlaceholder, type AttachmentBody } from '../lib/attachments';
import { WORK_CHOICES, chainChoices, needsProject, newCardInput, type NewCardInput } from '../lib/new-card';
import { pickedProject, projectChoices } from '../lib/projects';
import { AttachableTextarea, AttachmentTray, useAttachmentDraft, type AttachmentDraft } from './attachments';

interface NewCardFormProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly projects: readonly ProjectView[];
  /** The project the form starts on: the one the board is filtered to, else the first. */
  readonly startProject: string;
  /** Why this dialog's last add failed, shown inside it, since the page behind it is covered. */
  readonly error: string | undefined;
  /** `files` reads the goal's attachments for the request. */
  readonly onCreate: (input: NewCardInput, files: () => Promise<AttachmentBody[]>) => void;
  readonly onClose: () => void;
  /** The card is being added: the form takes no second submit. */
  readonly busy: boolean;
}

/**
 * A new card in Backlog, in a dialog over the board: its title and goal, its chain, and where it works. Repo work
 * needs an active project. Esc or a click outside closes it; ⌘/Ctrl+Enter adds the card.
 */
export function NewCardForm(props: NewCardFormProps): ReactElement {
  const { onCreate, onClose } = props;
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [choice, setChoice] = useState('agent:builder');
  const draft = useAttachmentDraft();
  const place = useCardPlace(props.projects, props.startProject);
  const modal = useModal(onClose);
  return (
    <dialog className="new-card" aria-label="New card" {...modal}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // ⌘/Ctrl+Enter submits past the disabled Add button, so the same rule is checked here.
          if (place.noProject || props.busy) return;
          onCreate(newCardInput(title, goal, choice, { general: place.general, projectId: place.project }), draft.body);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }}
      >
        <div className="new-card-body">
          <PlaceLine place={place} />
          <CardText title={title} goal={goal} setTitle={setTitle} setGoal={setGoal} draft={draft} />
        </div>
        <ChainPicker agents={props.agents} templates={props.templates} choice={choice} onChoose={setChoice} />
        {props.error !== undefined && <p className="error new-card-error">{props.error}</p>}
        <FormFoot place={place} busy={props.busy} />
      </form>
    </dialog>
  );
}

interface CardTextProps {
  readonly title: string;
  readonly goal: string;
  readonly setTitle: (title: string) => void;
  readonly setGoal: (goal: string) => void;
  readonly draft: AttachmentDraft;
}

/** The title, set like a heading, and the goal, set like plain text, with the files pasted or dropped into it. */
function CardText({ title, goal, setTitle, setGoal, draft }: CardTextProps): ReactElement {
  return (
    <>
      <input
        className="new-card-title"
        aria-label="Title"
        placeholder="Card title"
        value={title}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
        autoFocus
        required
      />
      <AttachableTextarea
        className="new-card-goal"
        aria-label="Goal"
        placeholder="What should the agents do? Paste or drop screenshots and files here."
        value={goal}
        onChange={setGoal}
        draft={draft}
        required
      />
      <AttachmentTray
        draft={draft}
        onRemoved={(attachment) => {
          setGoal(removePlaceholder(goal, attachment));
        }}
      />
    </>
  );
}

/** The kind of work, the keys, and the add button, which takes no second click while the card is being added. */
function FormFoot({ place, busy }: { readonly place: CardPlace; readonly busy: boolean }): ReactElement {
  return (
    <div className="new-card-foot">
      <WorkToggle place={place} />
      <span className="hint new-card-keys">
        <kbd>esc</kbd> close · <kbd>⌘</kbd>
        <kbd>↵</kbd> add
      </span>
      <button type="submit" className="primary" disabled={place.noProject || busy} aria-busy={busy}>
        {busy ? 'Adding…' : 'Add to Backlog'}
      </button>
    </div>
  );
}

/**
 * The props for a dialog that opens as a modal when it mounts, so focus stays in it. Esc closes it, and so does a
 * click on the backdrop, but not a text selection that started inside and ended outside.
 */
function useModal(onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return {
    ref,
    onCancel: (event: SyntheticEvent) => {
      event.preventDefault();
      onClose();
    },
    onMouseDown: (event: MouseEvent) => {
      pressedOutside.current = event.target === event.currentTarget;
    },
    onClick: (event: MouseEvent) => {
      if (pressedOutside.current && event.target === event.currentTarget) onClose();
    },
  };
}

/** The kind of work and the project picked in the form; repo work can only pick an active project. */
function useCardPlace(projects: readonly ProjectView[], startProject: string) {
  const [work, setWork] = useState<string>('repo');
  const [picked, setPicked] = useState(startProject);
  const general = work === 'general';
  const options = projectChoices(projects, general);
  const project = pickedProject(options, picked);
  return { work, setWork, setPicked, general, options, project, noProject: needsProject(general, options.length) };
}

type CardPlace = ReturnType<typeof useCardPlace>;

/** Where the card works, above its title: the project it is in, or no repo. */
function PlaceLine({ place }: { readonly place: CardPlace }): ReactElement {
  if (place.general) return <div className="new-card-place">No repo: files and a report</div>;
  if (place.noProject)
    return (
      <div className="new-card-place hint">
        Repo work needs a project. <Link href="/projects">Add one</Link>
      </div>
    );
  return (
    <div className="new-card-place">
      In
      <select
        aria-label="Project"
        value={place.project}
        onChange={(e) => {
          place.setPicked(e.target.value);
        }}
      >
        {place.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function WorkToggle({ place }: { readonly place: CardPlace }): ReactElement {
  return (
    <div className="new-card-work" role="group" aria-label="Work">
      {WORK_CHOICES.map((w) => (
        <button
          key={w.value}
          type="button"
          title={w.hint}
          aria-pressed={place.work === w.value}
          onClick={() => {
            place.setWork(w.value);
          }}
        >
          {w.label}
        </button>
      ))}
    </div>
  );
}

interface ChainPickerProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly choice: string;
  readonly onChoose: (choice: string) => void;
}

/** The chain templates as tiles showing their agents, then a row for picking one agent alone. */
function ChainPicker({ agents, templates, choice, onChoose }: ChainPickerProps): ReactElement {
  const choices = chainChoices(templates, agents);
  return (
    <div className="new-card-chain" role="group" aria-label="Chain">
      <div className="new-card-tiles">
        {choices.chains.map((c) => (
          <button
            key={c.value}
            type="button"
            title={c.summary}
            aria-pressed={choice === c.value}
            onClick={() => {
              onChoose(c.value);
            }}
          >
            <span className="new-card-tile-name">{c.name}</span>
            <span className="new-card-tile-agents">{c.agents.join(' → ')}</span>
            <span className="new-card-tile-when">{c.when}</span>
          </button>
        ))}
      </div>
      <div className="new-card-alone">
        One agent alone:
        {choices.agents.map((a) => (
          <button
            key={a.value}
            type="button"
            title={a.summary}
            aria-pressed={choice === a.value}
            onClick={() => {
              onChoose(a.value);
            }}
          >
            {a.name}
          </button>
        ))}
      </div>
    </div>
  );
}
