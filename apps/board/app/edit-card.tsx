'use client';

import { useState, type ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { removePlaceholder } from '../lib/attachments';
import { canEdit, canSaveEdit } from '../lib/edit-card';
import { ActButton } from './act-button';
import { AttachableTextarea, AttachmentTray, useAttachmentDraft, type AttachmentDraft } from './attachments';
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

/** Edit, on a queued card: opens a form for its title and goal, saved before the card starts. */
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
 * The card's title and goal to change, with Save once they differ from what it has. Files pasted, dropped or picked
 * go with the goal, numbered after the card's own, as when the card was made. Save makes its own call, so a
 * refusal shows under the form, not at the top of the page, and goes when the form closes. It waits while another
 * of the card's calls runs.
 */
function EditForm({ card, server, className, onClose }: FormProps): ReactElement {
  const [title, setTitle] = useState(card.title);
  const [goal, setGoal] = useState(card.goal);
  const draft = useAttachmentDraft(card.attachments);
  const save = useServerAction(useShell().refresh);
  return (
    <div className={`edit-card ${className}`} role="dialog" aria-label="Edit card">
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
          disabled={server.busy || !canSaveEdit(card, title, goal)}
          call={async () => serverApi.editCard(card.id, title, goal, await draft.body())}
          done={onClose}
        />
      </div>
      {save.error !== undefined && <p className="error">{save.error}</p>}
    </div>
  );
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
