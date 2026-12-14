'use client';

import Link from 'next/link';
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import type { AgentView, ProjectView, TemplateView } from '@agent-board/events';
import { removePlaceholder, type AttachmentBody } from '../lib/attachments';
import { chainPick, type ComposedStep, type NewTemplateBody } from '../lib/chain-composer';
import { WORK_CHOICES, needsProject, newCardInput, type NewCardInput } from '../lib/new-card';
import { pickedProject, projectChoices } from '../lib/projects';
import { ChainComposer } from './chain-composer';
import { useModal } from './use-modal';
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
  /** Saves the composed chain as a template; the templates come back with it. */
  readonly onSaveTemplate: (body: NewTemplateBody) => void;
  readonly onClose: () => void;
  /** The card is being added: the form takes no second submit. */
  readonly busy: boolean;
}

/**
 * A new card in Backlog, in a dialog over the board: its title and goal on the left, its chain on the right (one
 * column on a narrow window, the whole screen on a phone), and where it works. Repo work needs an active project. Esc or a click outside closes
 * it; ⌘/Ctrl+Enter adds the card.
 */
export function NewCardForm(props: NewCardFormProps): ReactElement {
  const { onCreate, onClose } = props;
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState('');
  const [steps, setSteps] = useState<readonly ComposedStep[]>([]);
  const [autoMerge, setAutoMerge] = useState(false);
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
          const chain = chainPick(steps, props.templates);
          const where = { general: place.general, projectId: place.project, autoMerge };
          onCreate(newCardInput(title, goal, chain, where), draft.body);
        }}
        onKeyDown={submitOnModEnter}
      >
        <div className="new-card-columns">
          <div className="new-card-body">
            <PlaceLine place={place} />
            <CardText title={title} goal={goal} setTitle={setTitle} setGoal={setGoal} draft={draft} />
          </div>
          <ChainComposer
            agents={props.agents}
            templates={props.templates}
            steps={steps}
            onSteps={setSteps}
            onSaveTemplate={props.onSaveTemplate}
            busy={props.busy}
          />
        </div>
        {props.error !== undefined && <p className="error new-card-error">{props.error}</p>}
        <FormFoot place={place} busy={props.busy} autoMerge={autoMerge} setAutoMerge={setAutoMerge} onClose={onClose} />
      </form>
    </dialog>
  );
}

/** ⌘/Ctrl+Enter anywhere in the form adds the card. */
function submitOnModEnter(event: KeyboardEvent<HTMLFormElement>): void {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    event.currentTarget.requestSubmit();
  }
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

interface FormFootProps {
  readonly place: CardPlace;
  readonly busy: boolean;
  readonly autoMerge: boolean;
  readonly setAutoMerge: (on: boolean) => void;
  readonly onClose: () => void;
}

/**
 * The kind of work, Auto merge for repo work, the keys, and the add button, which takes no second click while the
 * card is being added. On a phone the keys give way to Cancel, since the dialog fills the screen and there is no Esc.
 */
function FormFoot({ place, busy, autoMerge, setAutoMerge, onClose }: FormFootProps): ReactElement {
  return (
    <div className="new-card-foot">
      <WorkToggle place={place} />
      {!place.general && (
        <label
          className="new-card-auto-merge"
          title="Merge the pull request by itself once GitHub can merge it and every check passed"
        >
          <input
            type="checkbox"
            checked={autoMerge}
            onChange={(e) => {
              setAutoMerge(e.target.checked);
            }}
          />
          Auto merge
        </label>
      )}
      <span className="hint new-card-keys">
        <kbd>esc</kbd> close · <kbd>⌘</kbd>
        <kbd>↵</kbd> add
      </span>
      <button type="button" className="new-card-cancel" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="primary" disabled={place.noProject || busy} aria-busy={busy}>
        {busy ? 'Adding…' : 'Add to Backlog'}
      </button>
    </div>
  );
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
