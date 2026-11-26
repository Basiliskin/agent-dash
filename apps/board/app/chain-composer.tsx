'use client';

import { useState, type KeyboardEvent, type ReactElement } from 'react';
import type { AgentView, TemplateView } from '@agent-board/events';
import {
  addStep,
  exactTemplate,
  newTemplateBody,
  removeStep,
  startsLike,
  templateName,
  templateProblem,
  templateSteps,
  toggleCheckpoint,
  type ComposedStep,
  type NewTemplateBody,
} from '../lib/chain-composer';
import { chainChoices, type ChainTile } from '../lib/new-card';

interface ChainComposerProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly steps: readonly ComposedStep[];
  readonly onSteps: (steps: readonly ComposedStep[]) => void;
  readonly onSaveTemplate: (body: NewTemplateBody) => void;
  /** A save is under way: Save takes no second click. */
  readonly busy: boolean;
}

/**
 * The new card's chain, composed by clicking agents in order or by picking a template to start from. Only templates
 * that start the same way stay, so composing is also how to find one. A chain no template matches goes to this card
 * only, or can be saved as a template.
 */
export function ChainComposer(props: ChainComposerProps): ReactElement {
  const { agents, templates, steps, onSteps } = props;
  const exact = exactTemplate(templates, steps);
  const tiles = chainChoices(
    templates.filter((t) => startsLike(t, steps)),
    agents,
  );
  return (
    <div className="new-card-chain" role="group" aria-label="Chain">
      <ComposedSteps steps={steps} onSteps={onSteps} />
      <div className="new-card-alone">
        Add:
        {tiles.agents.map((a) => (
          <button
            key={a.value}
            type="button"
            title={a.summary}
            onClick={() => {
              onSteps(addStep(steps, a.name, templates, agents));
            }}
          >
            + {a.name}
          </button>
        ))}
      </div>
      <TemplateTiles tiles={tiles.chains} exact={exact} {...props} />
      {exact !== undefined ? (
        <p className="new-card-verdict">
          This card gets the <b>{exact.name}</b> template.
        </p>
      ) : (
        steps.length > 0 && <SaveTemplate {...props} />
      )}
    </div>
  );
}

interface TemplateTilesProps extends ChainComposerProps {
  readonly tiles: readonly ChainTile[];
  readonly exact: TemplateView | undefined;
}

/**
 * The templates that start like the chain, one line each: name, agents (`*` where the card stops), what it is for.
 * Picking one loads its steps, and the one the chain is shows pressed.
 */
function TemplateTiles({ tiles, exact, templates, onSteps }: TemplateTilesProps): ReactElement {
  if (tiles.length === 0) return <p className="hint new-card-none">No template starts like this.</p>;
  return (
    <div className="new-card-tiles">
      {tiles.map((c) => (
        <button
          key={c.value}
          type="button"
          title={c.summary}
          aria-pressed={exact?.name === c.name}
          onClick={() => {
            const template = templates.find((t) => t.name === c.name);
            if (template) onSteps(templateSteps(template));
          }}
        >
          <span className="new-card-tile-name">{c.name}</span>
          <span className="new-card-tile-agents">{c.chain}</span>
          <span className="new-card-tile-when">{c.when}</span>
        </button>
      ))}
    </div>
  );
}

/** The chain so far, each step with its checkpoint switch and a remove button; a hint when it is empty. */
function ComposedSteps({ steps, onSteps }: Pick<ChainComposerProps, 'steps' | 'onSteps'>): ReactElement {
  if (steps.length === 0) {
    return (
      <p className="hint new-card-steps">
        Pick a template below, or add agents in order. With none, builder works alone.
      </p>
    );
  }
  return (
    <div className="new-card-steps" aria-label="Composed chain">
      {steps.map((step, i) => (
        <span className="new-card-step" key={`${String(i)}-${step.agent}`}>
          {i > 0 && <span aria-hidden="true">→</span>}
          <span title={step.title}>{step.agent}</span>
          {i < steps.length - 1 && (
            <button
              type="button"
              aria-pressed={step.checkpoint !== undefined}
              title="Stop the card for you after this task"
              onClick={() => {
                onSteps(toggleCheckpoint(steps, i));
              }}
            >
              stop after
            </button>
          )}
          <button
            type="button"
            aria-label={`Remove ${step.agent}`}
            onClick={() => {
              onSteps(removeStep(steps, i));
            }}
          >
            ✕
          </button>
        </span>
      ))}
      <button
        type="button"
        className="new-card-clear"
        onClick={() => {
          onSteps([]);
        }}
      >
        Clear
      </button>
    </div>
  );
}

/** What a chain no template matches does: it goes to this card only, and can be kept as a template. */
function SaveTemplate(props: ChainComposerProps): ReactElement {
  const [open, setOpen] = useState(false);
  const { steps } = props;
  const alone = steps.length === 1 ? `${steps[0]?.agent ?? ''} works alone` : 'this chain';
  return (
    <div className="new-card-verdict">
      <p>
        This card gets {alone}, for this card only.{' '}
        {!open && (
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Save as template…
          </button>
        )}
      </p>
      {open && <SaveTemplateForm {...props} />}
    </div>
  );
}

/** The new template's name and what it is for, checked as they are typed. */
function SaveTemplateForm({ steps, templates, onSaveTemplate, busy }: ChainComposerProps): ReactElement {
  const [name, setName] = useState('');
  const [when, setWhen] = useState('');
  const problem = templateProblem(name, when, steps, templates);
  const save = () => {
    if (problem === undefined && !busy) onSaveTemplate(newTemplateBody(name, when, steps));
  };
  // Enter in these fields saves the template rather than adding the card; ⌘/Ctrl+Enter still adds the card.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    save();
  };
  return (
    <div className="new-card-save">
      <input
        aria-label="Template name"
        placeholder="Name, e.g. investigate-build"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <input
        aria-label="What it is for"
        placeholder="for …, e.g. for a bug that needs finding first"
        value={when}
        onChange={(e) => {
          setWhen(e.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <button type="button" className="primary" disabled={problem !== undefined || busy} onClick={save}>
        {busy ? 'Saving…' : 'Save template'}
      </button>
      <span className="hint">{problem ?? `Saves templates/${templateName(name)}.json`}</span>
    </div>
  );
}
