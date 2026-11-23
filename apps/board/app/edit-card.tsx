'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { AgentView, CardDetailView, TemplateView } from '@agent-board/events';
import { removePlaceholder } from '../lib/attachments';
import { canEdit, canSaveEdit, textEditRefusal } from '../lib/edit-card';
import { chainDraft, chainEditRefusal, editedChain } from '../lib/edit-chain';
import { ActButton } from './act-button';
import { AttachableTextarea, AttachmentTray, useAttachmentDraft, type AttachmentDraft } from './attachments';
import { ChainEditor } from './chain-editor';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import { useServerAction, type ServerAction } from './use-server-action';

interface EditCardProps {
  readonly card: CardDetailView;
  readonly server: ServerAction;
  /** The form's class: a box that floats below the card page's header, or one in the Board's panel. */
  readonly formClassName: string;
}

interface FormProps {
  readonly card: CardDetailView;
  readonly server: ServerAction;
  readonly className: string;
  readonly onClose: () => void;
}

/**
 * Edit: opens a form for a queued card's title and goal, and for the tasks of the card's chain that have not started,
 * on any card not Done that has some.
 */
export function EditCard({ card, server, formClassName }: EditCardProps): ReactElement | null {
  const [open, setOpen] = useState(false);
  if (!canEdit(card)) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        disabled={server.busy}
        onClick={() => {
          setOpen(!open);
        }}
      >
        Edit
      </button>
      {open && (
        <EditForm
          card={card}
          server={server}
          className={formClassName}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * The card's title and goal to change while it is queued, and its waiting tasks, with Save once they differ from
 * what it has. Files pasted, dropped or picked go with the goal, numbered after the card's own, as when the card was
 * made. Save makes its own call, so a refusal shows under the form, not at the top of the page, and goes when the
 * form closes. It waits while another of the card's calls runs.
 */
function EditForm({ card, server, className, onClose }: FormProps): ReactElement {
  const [title, setTitle] = useState(card.title);
  const [goal, setGoal] = useState(card.goal);
  const [steps, setSteps] = useState(() => chainDraft(card));
  const draft = useAttachmentDraft(card.attachments);
  const save = useServerAction(useShell().refresh);
  const catalog = useCatalog();
  const textRefusal = textEditRefusal(card);
  const chain = chainEditRefusal(card) === undefined ? steps : undefined;
  return (
    <div className={`edit-card ${className}`} role="dialog" aria-label="Edit card">
      {textRefusal === undefined ? (
        <>
          <label>
            Title
            <input
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
            />
          </label>
          <GoalField goal={goal} setGoal={setGoal} draft={draft} busy={server.busy} />
        </>
      ) : (
        <p className="hint">{textRefusal}</p>
      )}
      {chain !== undefined && <ChainEditor {...catalog} steps={chain} onSteps={setSteps} />}
      <div className="edit-card-buttons">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <ActButton
          server={save}
          id={`edit:${card.id}`}
          label="Save"
          busyLabel="Saving…"
          toast="Card saved"
          className="primary"
          disabled={server.busy || !canSaveEdit(card, title, goal, chain)}
          call={async () =>
            serverApi.editCard(card.id, { title, goal, tasks: chain && editedChain(chain) }, await draft.body())
          }
          done={onClose}
        />
      </div>
      {save.error !== undefined && <p className="error">{save.error}</p>}
    </div>
  );
}

/** The agents and templates, read when the form opens; a failure leaves them empty and shows in the shell. */
function useCatalog(): { agents: AgentView[]; templates: TemplateView[] } {
  const { fail } = useShell();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [templates, setTemplates] = useState<TemplateView[]>([]);
  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    serverApi.templates().then(setTemplates, fail);
  }, [fail]);
  return { agents, templates };
}

interface GoalFieldProps {
  readonly goal: string;
  readonly setGoal: (goal: string) => void;
  readonly draft: AttachmentDraft;
  readonly busy: boolean;
}

/** The goal, taking pasted and dropped files, with the files waiting to go and the 📎 button below it. */
function GoalField({ goal, setGoal, draft, busy }: GoalFieldProps): ReactElement {
  return (
    <>
      <label>
        Goal
        <AttachableTextarea
          rows={8}
          placeholder="Paste or drop screenshots and files here."
          value={goal}
          onChange={setGoal}
          draft={draft}
        />
      </label>
      <AttachmentTray
        draft={draft}
        disabled={busy}
        onRemoved={(attachment) => {
          setGoal(removePlaceholder(goal, attachment));
        }}
      />
    </>
  );
}
